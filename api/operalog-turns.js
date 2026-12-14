// api/operalog-turns.js
// Endpoint Proxy autenticado para consultar turnos del día desde OperaLog GAS con aislamiento estricto por contratista

const { verifyAuthToken } = require('./_lib/auth-token');
const { readLocalConfig } = require('./_lib/local-config');
const { parseEnabledContractors } = require('./_lib/config-builder');
const { getLimaTodayStr, getLimaHour } = require('./_lib/lima-time');
const { fetchUpstream, coalesceInFlight } = require('./_lib/upstream-fetch');

function sendRawJson(res, statusCode, payload) {
    if (typeof res.status === 'function') return res.status(statusCode).send(payload);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(payload);
}

function sendJson(res, statusCode, obj) {
    return sendRawJson(res, statusCode, JSON.stringify(obj));
}

function getEnabledContractors(cfg) {
    if (Object.prototype.hasOwnProperty.call(process.env, 'CONTRACTOR_SUPERVISION_ENABLED')) {
        return parseEnabledContractors(process.env.CONTRACTOR_SUPERVISION_ENABLED);
    }
    if (cfg && Object.prototype.hasOwnProperty.call(cfg, 'contractor_supervision_enabled')) {
        return parseEnabledContractors(cfg.contractor_supervision_enabled);
    }
    return ['ALFACO'];
}

function extractToken(req) {
    let token = '';
    if (req.headers && req.headers['authorization']) {
        const authHeader = String(req.headers['authorization']).trim();
        if (authHeader.toLowerCase().startsWith('bearer ')) {
            token = authHeader.slice(7).trim();
        } else {
            token = authHeader;
        }
    }
    if (!token && req.headers && req.headers['x-auth-token']) {
        token = String(req.headers['x-auth-token']).trim();
    }
    return token;
}

function getQueryParam(req, name) {
    if (req.query && req.query[name] !== undefined && req.query[name] !== null) {
        return String(req.query[name]).trim();
    }
    if (req.url && req.url.includes('?')) {
        try {
            const parsed = new URL(req.url, 'http://localhost');
            return String(parsed.searchParams.get(name) || '').trim();
        } catch (_) {}
    }
    return '';
}

function getRowContractor(row) {
    if (!row || typeof row !== 'object') return '';
    const val = row.contratista ?? row.Contratista ?? row.CONTRATISTA ??
                row.empresa ?? row.Empresa ?? row.EMPRESA ?? '';
    return String(val).trim().toUpperCase();
}

const MORNING_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000;
const STALE_MAX_AGE_MS = 6 * 60 * 60 * 1000; // Hasta 6h de respaldo stale ante caídas/timeouts de GAS
const OPERALOG_UPSTREAM_TIMEOUT_MS = 20000;
const turnApiCache = new Map(); // cacheKey -> { ts, rawRows, serializedByScope: Map }

function getEffectiveOperaLogCacheTtlMs(nowDate = new Date()) {
    const limaHour = getLimaHour(nowDate);
    return (limaHour >= 6 && limaHour <= 10)
        ? MORNING_CACHE_TTL_MS
        : DEFAULT_CACHE_TTL_MS;
}

function buildSerializedTurnResponse(cacheEntry, role, tokenContractorUpper, requestedContractor) {
    const outContractor = role === 'contractor' ? tokenContractorUpper : requestedContractor;
    const scopeKey = `${role}:${outContractor}`;
    if (cacheEntry.serializedByScope && cacheEntry.serializedByScope.has(scopeKey)) {
        return cacheEntry.serializedByScope.get(scopeKey);
    }
    const filteredRows = role === 'contractor'
        ? cacheEntry.rawRows.filter(row => getRowContractor(row) === tokenContractorUpper)
        : cacheEntry.rawRows;
    const serialized = JSON.stringify({
        ok: true,
        rows: filteredRows,
        contratista: outContractor
    });
    if (cacheEntry.serializedByScope) {
        cacheEntry.serializedByScope.set(scopeKey, serialized);
    }
    return serialized;
}

const handler = async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Auth-Token, X-User-Role');
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');

    if (req.method === 'OPTIONS') {
        if (typeof res.status === 'function') return res.status(200).end();
        res.writeHead(200);
        return res.end();
    }

    if (req.method !== 'GET') {
        return sendJson(res, 405, { ok: false, rows: [], message: 'Método no permitido' });
    }

    try {
        // 1. Autenticación estricta vía HMAC token
        const token = extractToken(req);
        if (!token) {
            return sendJson(res, 401, { ok: false, rows: [], message: 'Token de autenticación requerido.' });
        }

        const authResult = verifyAuthToken(token);
        if (!authResult.valid || !authResult.payload) {
            return sendJson(res, 401, { ok: false, rows: [], message: authResult.error || 'Token inválido o expirado.' });
        }

        const role = String(authResult.payload.role || '').trim().toLowerCase();
        const tokenContractorUpper = String(authResult.payload.contractor || '').trim().toUpperCase();

        if (role !== 'admin' && role !== 'contractor') {
            return sendJson(res, 403, { ok: false, rows: [], message: 'Rol no autorizado.' });
        }

        const localCfg = readLocalConfig();
        const enabledList = getEnabledContractors(localCfg);

        if (role === 'contractor' && (!tokenContractorUpper || !enabledList.includes(tokenContractorUpper))) {
            return sendJson(res, 403, {
                ok: false,
                rows: [],
                message: 'Contratista no habilitado para consultar turnos de OperaLog.'
            });
        }

        // 2. Resolver URL de OperaLog GAS
        let operalogGasUrl = process.env.OPERALOG_GAS_URL || '';
        if (!operalogGasUrl && localCfg && localCfg.operalog_gas_url) {
            operalogGasUrl = String(localCfg.operalog_gas_url).trim();
        }

        if (!operalogGasUrl) {
            return sendJson(res, 200, { ok: false, rows: [], message: 'OperaLog no configurado' });
        }

        // 3. Construir URL objetivo (contrato real de OperaLog GAS: action=getTurn, fecha, rol, contratista, grupo)
        const grupo = getQueryParam(req, 'grupo') || getQueryParam(req, 'servicio') || 'BT';
        const fecha = getQueryParam(req, 'fecha') || getLimaTodayStr();
        const requestedContractor = role === 'contractor'
            ? tokenContractorUpper
            : (getQueryParam(req, 'contratista') || 'ALL').toUpperCase();
        const forceParam = getQueryParam(req, 'force');
        const forceRefresh = forceParam === '1' || forceParam.toLowerCase() === 'true';
        const cacheKey = `${operalogGasUrl}|${fecha}|${requestedContractor}|${grupo}`;

        const effectiveTtlMs = getEffectiveOperaLogCacheTtlMs();
        const existingCached = turnApiCache.get(cacheKey);
        if (!forceRefresh && existingCached && (Date.now() - existingCached.ts) < effectiveTtlMs && Array.isArray(existingCached.rawRows)) {
            res.setHeader('Cache-Control', 'private, max-age=300');
            const payload = buildSerializedTurnResponse(existingCached, role, tokenContractorUpper, requestedContractor);
            return sendRawJson(res, 200, payload);
        }

        const flightKey = `operalog:${cacheKey}:${forceRefresh ? 'force' : 'normal'}`;
        const fetchOutcome = await coalesceInFlight(flightKey, async () => {
            if (!forceRefresh) {
                const warm = turnApiCache.get(cacheKey);
                if (warm && (Date.now() - warm.ts) < effectiveTtlMs && Array.isArray(warm.rawRows)) {
                    return { ok: true, entry: warm };
                }
            }

            const targetUrl = new URL(operalogGasUrl);
            targetUrl.searchParams.set('action', 'getTurn');
            targetUrl.searchParams.set('fecha', fecha);
            targetUrl.searchParams.set('rol', 'ADMIN');
            targetUrl.searchParams.set('contratista', requestedContractor);
            targetUrl.searchParams.set('grupo', grupo);

            try {
                const gasResp = await fetchUpstream(targetUrl.toString(), {
                    method: 'GET',
                    redirect: 'follow'
                }, OPERALOG_UPSTREAM_TIMEOUT_MS);

                if (!gasResp || !gasResp.ok) {
                    return { ok: false, status: 502, message: 'Error consultando OperaLog GAS.' };
                }

                let data = {};
                if (typeof gasResp.json === 'function') {
                    data = await gasResp.json();
                } else if (typeof gasResp.text === 'function') {
                    const rawText = await gasResp.text();
                    data = rawText ? JSON.parse(rawText) : {};
                }

                const rawRows = Array.isArray(data && data.rows)
                    ? data.rows
                    : (Array.isArray(data && data.data) ? data.data : []);

                const entry = {
                    ts: Date.now(),
                    rawRows,
                    serializedByScope: new Map()
                };
                turnApiCache.set(cacheKey, entry);
                return { ok: true, entry };
            } catch (upstreamErr) {
                return {
                    ok: false,
                    status: 500,
                    error: upstreamErr,
                    message: 'Error interno consultando OperaLog: ' + upstreamErr.message
                };
            }
        });

        if (!fetchOutcome.ok) {
            // Respaldo stale-if-error para evitar picos de error 502/504 cuando GAS está saturado o lento
            if (!forceRefresh && existingCached && Array.isArray(existingCached.rawRows) && (Date.now() - existingCached.ts) < STALE_MAX_AGE_MS) {
                res.setHeader('Cache-Control', 'private, max-age=300');
                const stalePayload = buildSerializedTurnResponse(existingCached, role, tokenContractorUpper, requestedContractor);
                return sendRawJson(res, 200, stalePayload);
            }
            if (fetchOutcome.error) {
                console.error('Error en operalog-turns:', fetchOutcome.error);
            }
            return sendJson(res, fetchOutcome.status || 502, {
                ok: false,
                rows: [],
                message: fetchOutcome.message || 'Error consultando OperaLog GAS.'
            });
        }

        if (!forceRefresh) {
            res.setHeader('Cache-Control', 'private, max-age=300');
        }
        const payload = buildSerializedTurnResponse(fetchOutcome.entry, role, tokenContractorUpper, requestedContractor);
        return sendRawJson(res, 200, payload);
    } catch (error) {
        console.error('Error en operalog-turns:', error);
        return sendJson(res, 500, { ok: false, rows: [], message: 'Error interno consultando OperaLog: ' + error.message });
    }
};

handler._clearOperaLogTurnsCache = () => turnApiCache.clear();
handler._getEffectiveCacheTtlMs = getEffectiveOperaLogCacheTtlMs;
module.exports = handler;
