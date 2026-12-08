// api/operalog-turns.js
// Endpoint Proxy autenticado para consultar turnos del día desde OperaLog GAS con aislamiento estricto por contratista

const fs = require('fs');
const path = require('path');
const { verifyAuthToken } = require('./_lib/auth-token');

function sendJson(res, statusCode, obj) {
    const payload = JSON.stringify(obj);
    if (typeof res.status === 'function') return res.status(statusCode).send(payload);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(payload);
}

function parseEnabledContractors(raw) {
    if (raw === undefined || raw === null) return null;
    if (Array.isArray(raw)) {
        return Array.from(new Set(
            raw
                .map(v => String(v || '').trim().toUpperCase())
                .filter(v => v && v !== 'NONE' && v !== 'OFF')
        ));
    }
    const trimmed = String(raw).trim();
    if (!trimmed) return [];
    const upper = trimmed.toUpperCase();
    if (upper === 'NONE' || upper === 'OFF' || upper === 'FALSE' || trimmed === '[]') {
        return [];
    }
    if (trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
                return Array.from(new Set(
                    parsed
                        .map(v => String(v || '').trim().toUpperCase())
                        .filter(v => v && v !== 'NONE' && v !== 'OFF')
                ));
            }
        } catch (_) {}
    }
    return Array.from(new Set(
        trimmed
            .split(',')
            .map(v => v.trim().toUpperCase())
            .filter(v => v && v !== 'NONE' && v !== 'OFF')
    ));
}

let localConfigCache = { path: '', mtimeMs: -1, value: null };
function readLocalConfig() {
    try {
        const configPath = path.join(process.cwd(), 'config.json');
        if (!fs.existsSync(configPath)) {
            localConfigCache = { path: configPath, mtimeMs: -1, value: null };
            return null;
        }
        const stat = fs.statSync(configPath);
        if (localConfigCache.path === configPath && localConfigCache.mtimeMs === stat.mtimeMs) {
            return localConfigCache.value;
        }
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        localConfigCache = { path: configPath, mtimeMs: stat.mtimeMs, value: parsed };
        return parsed;
    } catch (_) {}
    return null;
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

function getLimaTodayStr() {
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Lima',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());
    } catch (_) {
        const now = new Date();
        const utcMs = now.getTime() + (now.getTimezoneOffset() * 60000);
        const lima = new Date(utcMs - (5 * 3600000));
        const pad = n => String(n).padStart(2, '0');
        return `${lima.getFullYear()}-${pad(lima.getMonth() + 1)}-${pad(lima.getDate())}`;
    }
}

const MORNING_CACHE_TTL_MS = 60 * 1000;
const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;
const turnApiCache = new Map();

function getLimaHour(nowDate = new Date()) {
    const dateObj = nowDate instanceof Date ? nowDate : new Date(nowDate);
    try {
        const hourStr = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/Lima',
            hour: '2-digit',
            hour12: false
        }).format(dateObj);
        const parsed = Number.parseInt(hourStr, 10);
        if (Number.isFinite(parsed)) {
            return parsed === 24 ? 0 : parsed;
        }
    } catch (_) {}
    const limaMs = dateObj.getTime() - (5 * 60 * 60 * 1000);
    return new Date(limaMs).getUTCHours();
}

function getEffectiveOperaLogCacheTtlMs(nowDate = new Date()) {
    const limaHour = getLimaHour(nowDate);
    return (limaHour >= 6 && limaHour <= 10)
        ? MORNING_CACHE_TTL_MS
        : DEFAULT_CACHE_TTL_MS;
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
        let rawRows = null;
        if (!forceRefresh) {
            const cached = turnApiCache.get(cacheKey);
            if (cached && (Date.now() - cached.ts) < effectiveTtlMs && Array.isArray(cached.rawRows)) {
                rawRows = cached.rawRows;
            }
        }

        if (!rawRows) {
            const targetUrl = new URL(operalogGasUrl);
            targetUrl.searchParams.set('action', 'getTurn');
            targetUrl.searchParams.set('fecha', fecha);
            targetUrl.searchParams.set('rol', 'ADMIN');
            targetUrl.searchParams.set('contratista', requestedContractor);
            targetUrl.searchParams.set('grupo', grupo);

            // 4. Consultar OperaLog GAS
            const gasResp = await fetch(targetUrl.toString(), {
                method: 'GET',
                redirect: 'follow'
            });

            if (!gasResp || !gasResp.ok) {
                return sendJson(res, 502, {
                    ok: false,
                    rows: [],
                    message: 'Error consultando OperaLog GAS.'
                });
            }

            let data = {};
            if (typeof gasResp.json === 'function') {
                data = await gasResp.json();
            } else if (typeof gasResp.text === 'function') {
                const rawText = await gasResp.text();
                data = rawText ? JSON.parse(rawText) : {};
            }

            rawRows = Array.isArray(data && data.rows)
                ? data.rows
                : (Array.isArray(data && data.data) ? data.data : []);

            turnApiCache.set(cacheKey, {
                ts: Date.now(),
                rawRows
            });
        }

        // 5. Filtro crítico server-side para contratistas (evita fuga de datos de otros contratistas)
        const filteredRows = role === 'contractor'
            ? rawRows.filter(row => getRowContractor(row) === tokenContractorUpper)
            : rawRows;

        return sendJson(res, 200, {
            ok: true,
            rows: filteredRows,
            contratista: role === 'contractor' ? tokenContractorUpper : requestedContractor
        });
    } catch (error) {
        console.error('Error en operalog-turns:', error);
        return sendJson(res, 500, { ok: false, rows: [], message: 'Error interno consultando OperaLog: ' + error.message });
    }
};

handler._clearOperaLogTurnsCache = () => turnApiCache.clear();
handler._getEffectiveCacheTtlMs = getEffectiveOperaLogCacheTtlMs;
module.exports = handler;
