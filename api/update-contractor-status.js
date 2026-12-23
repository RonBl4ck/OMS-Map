// api/update-contractor-status.js
// Endpoint Serverless para registrar estados de supervisión de contratistas habilitados (p. ej. ALFACO) en Google Sheets

const fs = require('fs');
const path = require('path');
const { verifyAuthToken } = require('./_lib/auth-token');
const { readLocalConfig } = require('./_lib/local-config');
const { parseEnabledContractors } = require('./_lib/config-builder');
const { getPeruDateTimeString } = require('./_lib/lima-time');
const { fetchUpstream, coalesceInFlight } = require('./_lib/upstream-fetch');

const DEFAULT_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbyUkkCUBRkPU6q0mM36l43LPWc5vUiKVlB2uz0d8p942T37B7YEz75w2YIl8K_O9X__/exec";
const DEFAULT_CERRAR_OMS_SPREADSHEET_ID = "1hR3RHiGCnW9sstyz0VFRK41Nez2BIvqxxWwTyYQJjtU";
const DEFAULT_CLOSED_CONTRACTOR_SPREADSHEET_ID = "1aGzQcrE_bRONsWSygQPK_J2wfjoZRz0uZkVIdkupqy0";

function sendRawJson(res, statusCode, payload) {
    if (typeof res.status === 'function') return res.status(statusCode).send(payload);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(payload);
}

function sendJson(res, statusCode, obj) {
    return sendRawJson(res, statusCode, JSON.stringify(obj));
}

const LIVE_LOGS_CACHE_TTL_MS = 5 * 60 * 1000;
const CLOSURES_CACHE_TTL_MS = 15 * 60 * 1000;
const STALE_FALLBACK_MAX_AGE_MS = 30 * 60 * 1000;
const liveLogsCache = new Map();
const closuresCache = new Map();

function clearLiveLogsCache() {
    liveLogsCache.clear();
}

function clearClosuresCache() {
    closuresCache.clear();
}

function clearContractorStatusCache() {
    clearLiveLogsCache();
    clearClosuresCache();
}

function entryToLiveCacheRow(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const row = {
        Fecha_Hora: entry.fecha || '',
        Ticket: entry.ticket || '',
        ODM: entry.odm || '',
        Empresa: entry.empresa || '',
        Estado: entry.estado || '',
        Tecnico: entry.tecnico || '',
        Telefono_Tecnico: entry.tecnicoTelefono || '',
        Info_Tecnico: entry.tecnicoInfo || '',
        Codigo: entry.codigo || '',
        Hora_Inicio: entry.horaInicio || '',
        Hora_Restauracion: entry.horaRestauracion || '',
        Descargo: entry.descargo || '',
        SED: entry.sed || '',
        Suministro: entry.suministro || '',
        Intervalo: entry.intervalo || '',
        Usuario: entry.usuario || ''
    };
    if (entry.ordenRuta !== undefined) {
        row.Orden_Ruta = entry.ordenRuta;
    }
    if (entry.closedOms === true || entry.closeOms === true) {
        row.Cerrado_OMS = 'SI';
    }
    return row;
}

function getRowTicketUpper(row) {
    if (!row || typeof row !== 'object') return '';
    return String(row.Ticket ?? row.ticket ?? row.TICKET ?? '').trim().toUpperCase();
}

function extractScopedContractorFromCacheKey(cacheKey) {
    const marker = '|contractor:';
    const idx = String(cacheKey || '').lastIndexOf(marker);
    if (idx === -1) return '';
    return String(cacheKey).slice(idx + marker.length).trim().toUpperCase();
}

function patchLiveLogsCacheOnUpsert(entries) {
    if (liveLogsCache.size === 0 || !Array.isArray(entries) || entries.length === 0) return;

    for (const [cacheKey, cacheEntry] of liveLogsCache.entries()) {
        if (!cacheEntry || !Array.isArray(cacheEntry.rawRows)) continue;
        const scopedContractor = extractScopedContractorFromCacheKey(cacheKey);
        let modified = false;

        for (const entry of entries) {
            if (!entry || typeof entry !== 'object') continue;
            const entryEmpresa = String(entry.empresa || '').trim().toUpperCase();
            if (scopedContractor && entryEmpresa !== scopedContractor) continue;

            const row = entryToLiveCacheRow(entry);
            if (!row) continue;
            const targetTicketUpper = getRowTicketUpper(row);
            if (!targetTicketUpper) continue;

            const existingIdx = cacheEntry.rawRows.findIndex((r) => {
                if (getRowTicketUpper(r) !== targetTicketUpper) return false;
                if (!entryEmpresa) return true;
                return getRowCompanyUpper(r) === entryEmpresa;
            });

            if (existingIdx >= 0) {
                cacheEntry.rawRows[existingIdx] = row;
            } else {
                cacheEntry.rawRows.push(row);
            }
            modified = true;
        }

        if (modified && cacheEntry.serializedByScope && typeof cacheEntry.serializedByScope.clear === 'function') {
            cacheEntry.serializedByScope.clear();
        }
    }
}

function patchLiveLogsCacheOnDelete(tickets, targetEmpresa) {
    if (liveLogsCache.size === 0 || !Array.isArray(tickets) || tickets.length === 0) return;
    const targetSet = new Set(tickets.map(t => String(t || '').trim().toUpperCase()).filter(Boolean));
    if (targetSet.size === 0) return;
    const empUpper = String(targetEmpresa || '').trim().toUpperCase();

    for (const cacheEntry of liveLogsCache.values()) {
        if (!cacheEntry || !Array.isArray(cacheEntry.rawRows)) continue;
        const prevLen = cacheEntry.rawRows.length;
        cacheEntry.rawRows = cacheEntry.rawRows.filter((row) => {
            const ticketUpper = getRowTicketUpper(row);
            if (!targetSet.has(ticketUpper)) return true;
            if (empUpper) {
                return getRowCompanyUpper(row) !== empUpper;
            }
            return false;
        });
        if (cacheEntry.rawRows.length !== prevLen && cacheEntry.serializedByScope && typeof cacheEntry.serializedByScope.clear === 'function') {
            cacheEntry.serializedByScope.clear();
        }
    }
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

function sanitize(val) {
    if (val === undefined || val === null || val === '') return '';
    const s = String(val).trim();
    return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
}

function isClosureState(estado) {
    const normalized = String(estado || '').trim().toUpperCase();
    return normalized === 'C. CAMPO' || normalized === 'C.CAMPO' || normalized === 'EJECUTADO';
}

function parseComparableTimestamp(raw) {
    const str = String(raw || '').trim();
    if (!str) return NaN;

    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (dmyMatch) {
        const dd = Number(dmyMatch[1]);
        const mm = Number(dmyMatch[2]);
        const yyyy = Number(dmyMatch[3]);
        const hh = dmyMatch[4] !== undefined ? Number(dmyMatch[4]) : 0;
        const min = dmyMatch[5] !== undefined ? Number(dmyMatch[5]) : 0;
        const ss = dmyMatch[6] !== undefined ? Number(dmyMatch[6]) : 0;
        const ts = Date.UTC(yyyy, mm - 1, dd, hh, min, ss);
        const check = new Date(ts);
        if (check.getUTCFullYear() === yyyy && check.getUTCMonth() === mm - 1 && check.getUTCDate() === dd) {
            return ts;
        }
        return NaN;
    }

    const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (ymdMatch) {
        const yyyy = Number(ymdMatch[1]);
        const mm = Number(ymdMatch[2]);
        const dd = Number(ymdMatch[3]);
        const hh = ymdMatch[4] !== undefined ? Number(ymdMatch[4]) : 0;
        const min = ymdMatch[5] !== undefined ? Number(ymdMatch[5]) : 0;
        const ss = ymdMatch[6] !== undefined ? Number(ymdMatch[6]) : 0;
        const ts = Date.UTC(yyyy, mm - 1, dd, hh, min, ss);
        const check = new Date(ts);
        if (check.getUTCFullYear() === yyyy && check.getUTCMonth() === mm - 1 && check.getUTCDate() === dd) {
            return ts;
        }
        return NaN;
    }

    const parsed = Date.parse(str);
    return Number.isNaN(parsed) ? NaN : parsed;
}

function validateClosureAndDates(entry, options) {
    const opts = (options && typeof options === 'object') ? options : {};
    const requireClosureFields = opts.requireClosureFields === true;
    if (!entry || typeof entry !== 'object') {
        return { valid: false, message: 'Registro inválido.' };
    }
    if (requireClosureFields && isClosureState(entry.estado)) {
        if (!entry.tecnico || !entry.codigo || !entry.horaRestauracion || !entry.descargo) {
            return {
                valid: false,
                message: 'Para Cerrar OMS (C. CAMPO o EJECUTADO) son obligatorios: Técnico (JC), Código, Hora de Restauración y Descargo.'
            };
        }
    }
    if (entry.horaRestauracion) {
        const tsRest = parseComparableTimestamp(entry.horaRestauracion);
        if (!Number.isNaN(tsRest)) {
            if (entry.horaInicio) {
                const tsInicio = parseComparableTimestamp(entry.horaInicio);
                if (!Number.isNaN(tsInicio) && tsRest < tsInicio) {
                    return {
                        valid: false,
                        message: 'La hora de restauración no puede ser menor a la hora de inicio del ticket.'
                    };
                }
            }
            const peruNowUtcEquiv = (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()) - 5 * 60 * 60 * 1000;
            const maxAllowed = peruNowUtcEquiv + 2 * 60 * 60 * 1000;
            if (tsRest > maxAllowed) {
                return {
                    valid: false,
                    message: 'La hora de restauración no puede ser una fecha futura.'
                };
            }
        }
    }
    return { valid: true };
}

function buildSanitizedEntry(raw, tokenContractorUpper, tokenUser, fechaStr) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const cleanTicket = sanitize(src.ticket);
    const cleanEstado = sanitize(src.estado);
    if (!cleanTicket || !cleanEstado) return null;

    const entryObj = {
        fecha: fechaStr || getPeruDateTimeString(),
        ticket: cleanTicket,
        odm: sanitize(src.odm),
        empresa: tokenContractorUpper,
        estado: cleanEstado.toUpperCase(),
        tecnico: sanitize(src.tecnico).toUpperCase(),
        tecnicoTelefono: sanitize(src.tecnicoTelefono),
        tecnicoInfo: sanitize(src.tecnicoInfo),
        codigo: sanitize(src.codigo),
        horaInicio: sanitize(src.horaInicio || src.fechaInicio || src.fecha_inicio),
        horaRestauracion: sanitize(src.horaRestauracion),
        descargo: sanitize(src.descargo),
        sed: sanitize(src.sed),
        suministro: sanitize(src.suministro),
        intervalo: sanitize(src.intervalo),
        usuario: tokenUser || tokenContractorUpper
    };

    const rawOrden = src.ordenRuta !== undefined ? src.ordenRuta : src.Orden_Ruta;
    if (rawOrden !== undefined) {
        if (rawOrden === null || String(rawOrden).trim() === '' || rawOrden === 0 || String(rawOrden).trim() === '0') {
            entryObj.ordenRuta = '';
        } else {
            const numOrden = Number(rawOrden);
            if (!Number.isNaN(numOrden) && Number.isFinite(numOrden) && Math.floor(numOrden) >= 1) {
                entryObj.ordenRuta = Math.floor(numOrden);
            }
        }
    }

    return entryObj;
}

function resolveWebhookUrl(scriptUrl, localCfg) {
    let webhookUrl = process.env.GOOGLE_SCRIPT_CONTRACTOR_URL ||
                     process.env.GOOGLE_SCRIPT_SUPERVISOR_URL ||
                     process.env.GOOGLE_SCRIPT_USERS_URL ||
                     scriptUrl || '';

    if (!webhookUrl && localCfg) {
        webhookUrl = localCfg.google_script_contractor_url ||
                     localCfg.google_script_supervisor_url ||
                     localCfg.google_script_url ||
                     localCfg.sheets_webhook_url || '';
    }

    if (!webhookUrl) {
        webhookUrl = DEFAULT_WEBHOOK_URL;
    }

    return webhookUrl;
}

function appendLocalBackup(entriesToAppend) {
    if (process.env.VERCEL === '1' || !Array.isArray(entriesToAppend) || entriesToAppend.length === 0) return;
    try {
        const backupPath = path.join(process.cwd(), 'data_contractor_logs.json');
        let logs = [];
        if (fs.existsSync(backupPath)) {
            try {
                logs = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
                if (!Array.isArray(logs)) logs = [];
            } catch (_) {
                logs = [];
            }
        }
        logs.push(...entriesToAppend);
        fs.writeFileSync(backupPath, JSON.stringify(logs, null, 2), 'utf-8');
    } catch (_) {}
}

function deleteFromLocalBackup(ticketsToDelete, empresaRestriction) {
    if (process.env.VERCEL === '1' || !Array.isArray(ticketsToDelete) || ticketsToDelete.length === 0) return;
    try {
        const backupPath = path.join(process.cwd(), 'data_contractor_logs.json');
        if (!fs.existsSync(backupPath)) return;
        const logs = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
        if (!Array.isArray(logs)) return;
        const targetSet = new Set(ticketsToDelete.map(t => String(t || '').trim().toUpperCase()).filter(Boolean));
        const empFilter = String(empresaRestriction || '').trim().toUpperCase();
        const filtered = logs.filter((item) => {
            if (!item || typeof item !== 'object') return true;
            const itemTicket = String(item.ticket || item.Ticket || '').trim().toUpperCase();
            if (!targetSet.has(itemTicket)) return true;
            if (empFilter) {
                const itemEmp = String(item.empresa || item.Empresa || item.contratista || item.Contratista || '').trim().toUpperCase();
                return itemEmp !== empFilter;
            }
            return false;
        });
        if (filtered.length !== logs.length) {
            fs.writeFileSync(backupPath, JSON.stringify(filtered, null, 2), 'utf-8');
        }
    } catch (_) {}
}

async function parseGasJsonResponse(gasResp) {
    if (!gasResp) return null;
    try {
        if (typeof gasResp.text === 'function') {
            const rawText = await gasResp.text();
            return rawText ? JSON.parse(rawText) : null;
        }
        if (typeof gasResp.json === 'function') {
            return await gasResp.json();
        }
    } catch (_) {}
    return null;
}

function getQueryParam(req, name) {
    if (req && req.query && req.query[name] !== undefined && req.query[name] !== null) {
        return String(req.query[name]).trim();
    }
    if (req && req.url) {
        try {
            const parsed = new URL(req.url, 'http://localhost');
            const val = parsed.searchParams.get(name);
            return val !== null ? String(val).trim() : '';
        } catch (_) {}
    }
    return '';
}

function parseRfc4180Csv(csvText) {
    if (typeof csvText !== 'string' || !csvText) return [];
    let text = csvText;
    if (text.charCodeAt(0) === 0xFEFF) {
        text = text.slice(1);
    }

    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (i + 1 < text.length && text[i + 1] === '"') {
                    currentField += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                currentField += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === ',') {
                currentRow.push(currentField);
                currentField = '';
            } else if (ch === '\r') {
                if (i + 1 < text.length && text[i + 1] === '\n') {
                    i++;
                }
                currentRow.push(currentField);
                rows.push(currentRow);
                currentRow = [];
                currentField = '';
            } else if (ch === '\n') {
                currentRow.push(currentField);
                rows.push(currentRow);
                currentRow = [];
                currentField = '';
            } else {
                currentField += ch;
            }
        }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
        currentRow.push(currentField);
        rows.push(currentRow);
    }

    if (rows.length < 2) return [];

    const headers = rows[0].map((h) => String(h || '').trim());
    const records = [];
    for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        const hasContent = cols.some((c) => String(c || '').trim() !== '');
        if (!hasContent) continue;

        const obj = {};
        for (let c = 0; c < headers.length; c++) {
            const header = headers[c];
            if (!header) continue;
            obj[header] = cols[c] !== undefined ? String(cols[c]).trim() : '';
        }
        records.push(obj);
    }
    return records;
}

function getRowCompanyUpper(row) {
    if (!row || typeof row !== 'object') return '';
    const direct = row.Empresa || row.empresa || row.EMPRESA || row.Contratista || row.contratista || row.CONTRATISTA;
    if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
        return String(direct).trim().toUpperCase();
    }
    for (const key of Object.keys(row)) {
        const lower = key.trim().toLowerCase();
        if (lower === 'empresa' || lower === 'contratista') {
            const val = String(row[key] || '').trim().toUpperCase();
            if (val) return val;
        }
    }
    return '';
}

function filterRowsForRole(rows, tokenRole, tokenContractorUpper) {
    if (!Array.isArray(rows)) return [];
    if (tokenRole !== 'contractor') return rows;
    return rows.filter((r) => getRowCompanyUpper(r) === tokenContractorUpper);
}

function buildSerializedLiveResponse(cacheEntry, tokenRole, tokenContractorUpper) {
    const scopeKey = tokenRole === 'contractor' ? `contractor:${tokenContractorUpper}` : 'admin:*';
    if (cacheEntry.serializedByScope && cacheEntry.serializedByScope.has(scopeKey)) {
        return cacheEntry.serializedByScope.get(scopeKey);
    }
    const filteredRows = filterRowsForRole(cacheEntry.rawRows, tokenRole, tokenContractorUpper);
    const serialized = JSON.stringify({
        success: true,
        liveSupported: true,
        rows: filteredRows
    });
    if (cacheEntry.serializedByScope) {
        cacheEntry.serializedByScope.set(scopeKey, serialized);
    }
    return serialized;
}

function buildSerializedClosuresResponse(cacheEntry, tokenRole, tokenContractorUpper) {
    const scopeKey = tokenRole === 'contractor' ? `contractor:${tokenContractorUpper}` : 'admin:*';
    if (cacheEntry.serializedByScope && cacheEntry.serializedByScope.has(scopeKey)) {
        return cacheEntry.serializedByScope.get(scopeKey);
    }
    const cierreOmsRows = filterRowsForRole(cacheEntry.rawCierreOmsRows, tokenRole, tokenContractorUpper);
    const contractorClosedRows = filterRowsForRole(cacheEntry.rawContractorClosedRows, tokenRole, tokenContractorUpper);
    const serialized = JSON.stringify({
        success: true,
        scope: 'closures',
        cierreOmsRows,
        contractorClosedRows
    });
    if (cacheEntry.serializedByScope) {
        cacheEntry.serializedByScope.set(scopeKey, serialized);
    }
    return serialized;
}

async function fetchGvizCsvRows(spreadsheetId, sheetName, tqQuery = '') {
    const cleanId = String(spreadsheetId || '').trim();
    if (!cleanId) return { ok: true, rows: [] };
    const tqParam = tqQuery ? `&tq=${encodeURIComponent(tqQuery)}` : '';
    const url = `https://docs.google.com/spreadsheets/d/${cleanId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}${tqParam}`;
    try {
        const resp = await fetchUpstream(url, {
            method: 'GET',
            redirect: 'follow'
        }, 14000);
        if (!resp || !resp.ok) return { ok: false, rows: [] };
        const rawText = typeof resp.text === 'function' ? await resp.text() : '';
        if (!rawText || typeof rawText !== 'string') return { ok: true, rows: [] };
        const trimmed = rawText.replace(/^\uFEFF/, '').trimStart();
        if (!trimmed || trimmed.startsWith('<')) return { ok: false, rows: [] };
        return { ok: true, rows: parseRfc4180Csv(rawText) };
    } catch (_) {
        return { ok: false, rows: [] };
    }
}

function authenticateContractorRequest(req, localCfg) {
    const token = extractToken(req);
    if (!token) {
        return { ok: false, status: 401, message: 'Token de autenticación requerido.' };
    }
    const authResult = verifyAuthToken(token);
    if (!authResult.valid || !authResult.payload) {
        return { ok: false, status: 401, message: authResult.error || 'Token inválido o expirado.' };
    }
    const tokenRole = String(authResult.payload.role || '').trim().toLowerCase();
    const tokenContractorUpper = String(authResult.payload.contractor || '').trim().toUpperCase();
    const tokenUser = String(authResult.payload.user || '').trim();
    const enabledList = getEnabledContractors(localCfg) || [];
    const isEnabledContractor = tokenRole === 'contractor' && Boolean(tokenContractorUpper) && enabledList.includes(tokenContractorUpper);
    return {
        ok: true,
        tokenRole,
        tokenContractorUpper,
        tokenUser,
        enabledList,
        isEnabledContractor
    };
}

const handler = async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Auth-Token, X-User-Role');
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');

    if (req.method === 'OPTIONS') {
        if (typeof res.status === 'function') return res.status(200).end();
        res.writeHead(200);
        return res.end();
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        return sendJson(res, 405, { success: false, message: 'Método no permitido' });
    }

    try {
        const localCfg = readLocalConfig();
        const auth = authenticateContractorRequest(req, localCfg);
        if (!auth.ok) {
            return sendJson(res, auth.status, { success: false, message: auth.message });
        }

        const { tokenRole, tokenContractorUpper, tokenUser, isEnabledContractor } = auth;

        // 1A. Lectura en vivo desde GAS (GET /api/update-contractor-status)
        if (req.method === 'GET') {
            if (tokenRole !== 'admin' && !isEnabledContractor) {
                return sendJson(res, 403, {
                    success: false,
                    message: 'No autorizado para consultar estados de supervisión de contratistas.'
                });
            }

            const scope = getQueryParam(req, 'scope').toLowerCase();
            const forceParam = getQueryParam(req, 'force');
            const forceRefresh = forceParam === '1' || forceParam.toLowerCase() === 'true';

            if (scope === 'closures') {
                const cerrarOmsSpreadsheetId =
                    process.env.CERRAR_OMS_SPREADSHEET_ID ||
                    (localCfg && localCfg.cerrar_oms_spreadsheet_id) ||
                    DEFAULT_CERRAR_OMS_SPREADSHEET_ID;
                const closedContractorSpreadsheetId =
                    process.env.CLOSED_CONTRACTOR_SPREADSHEET_ID ||
                    (localCfg && localCfg.closed_contractor_spreadsheet_id) ||
                    DEFAULT_CLOSED_CONTRACTOR_SPREADSHEET_ID;

                const scopeSuffix = tokenRole === 'contractor' ? `contractor:${tokenContractorUpper}` : 'admin:*';
                const sharedClosuresKey = `${cerrarOmsSpreadsheetId}|${closedContractorSpreadsheetId}`;
                const scopedClosuresKey = `${sharedClosuresKey}|${scopeSuffix}`;
                const existingClosures = closuresCache.get(scopedClosuresKey) || closuresCache.get(sharedClosuresKey);

                if (
                    !forceRefresh &&
                    existingClosures &&
                    (Date.now() - existingClosures.ts) < CLOSURES_CACHE_TTL_MS &&
                    (existingClosures.serializedByScope.has(scopeSuffix) ||
                        (Array.isArray(existingClosures.rawCierreOmsRows) && Array.isArray(existingClosures.rawContractorClosedRows)))
                ) {
                    res.setHeader('Cache-Control', 'private, max-age=300');
                    return sendRawJson(res, 200, buildSerializedClosuresResponse(existingClosures, tokenRole, tokenContractorUpper));
                }

                const webhookUrl = resolveWebhookUrl('', localCfg);
                const closuresFlightKey = `contractor-closures:${scopedClosuresKey}:${forceRefresh ? 'force' : 'normal'}`;
                const closuresEntry = await coalesceInFlight(closuresFlightKey, async () => {
                    if (!forceRefresh) {
                        const warm = closuresCache.get(scopedClosuresKey) || closuresCache.get(sharedClosuresKey);
                        if (
                            warm &&
                            (Date.now() - warm.ts) < CLOSURES_CACHE_TTL_MS &&
                            (warm.serializedByScope.has(scopeSuffix) ||
                                (Array.isArray(warm.rawCierreOmsRows) && Array.isArray(warm.rawContractorClosedRows)))
                        ) {
                            return warm;
                        }
                    }

                    // Para contratistas, intentar primero filtrado en Google Apps Script (pass-through sin parseo CSV en Vercel)
                    if (tokenRole === 'contractor' && webhookUrl && webhookUrl.startsWith('http')) {
                        const sep = webhookUrl.includes('?') ? '&' : '?';
                        const gasClosuresUrl = `${webhookUrl}${sep}action=get_contractor_closures&empresa=${encodeURIComponent(tokenContractorUpper)}`;
                        try {
                            const gasResp = await fetchUpstream(gasClosuresUrl, {
                                method: 'GET',
                                redirect: 'follow'
                            }, 14000);
                            if (gasResp && gasResp.ok) {
                                const rawText = typeof gasResp.text === 'function' ? await gasResp.text() : '';
                                let gasData = null;
                                if (rawText) {
                                    try { gasData = JSON.parse(rawText); } catch (_) {}
                                }
                                if (
                                    gasData &&
                                    gasData.success &&
                                    gasData.closuresSupported === true &&
                                    String(gasData.filteredByEmpresa || '').trim().toUpperCase() === tokenContractorUpper &&
                                    Array.isArray(gasData.cierreOmsRows) &&
                                    Array.isArray(gasData.contractorClosedRows)
                                ) {
                                    const passThroughEntry = {
                                        ts: Date.now(),
                                        rawCierreOmsRows: gasData.cierreOmsRows,
                                        rawContractorClosedRows: gasData.contractorClosedRows,
                                        serializedByScope: new Map([[scopeSuffix, rawText]])
                                    };
                                    closuresCache.set(scopedClosuresKey, passThroughEntry);
                                    return passThroughEntry;
                                }
                            }
                        } catch (_) {}
                    }

                    const [cierreRes, closedRes] = await Promise.all([
                        fetchGvizCsvRows(cerrarOmsSpreadsheetId, 'CIERRE_OMS'),
                        fetchGvizCsvRows(closedContractorSpreadsheetId, 'SEGUIMIENTO_CONTRATISTA_CERRADOS', 'select B,D,H')
                    ]);

                    if (
                        !forceRefresh &&
                        (!cierreRes.ok || !closedRes.ok) &&
                        existingClosures &&
                        (Date.now() - existingClosures.ts) < STALE_FALLBACK_MAX_AGE_MS
                    ) {
                        return existingClosures;
                    }

                    const entry = {
                        ts: Date.now(),
                        rawCierreOmsRows: cierreRes.rows,
                        rawContractorClosedRows: closedRes.rows,
                        serializedByScope: new Map()
                    };
                    closuresCache.set(sharedClosuresKey, entry);
                    return entry;
                });

                if (!forceRefresh) {
                    res.setHeader('Cache-Control', 'private, max-age=300');
                }
                return sendRawJson(res, 200, buildSerializedClosuresResponse(closuresEntry, tokenRole, tokenContractorUpper));
            }

            const webhookUrl = resolveWebhookUrl('', localCfg);
            if (!webhookUrl || !webhookUrl.startsWith('http')) {
                return sendJson(res, 200, { success: true, liveSupported: false, rows: [] });
            }

            const liveScopeSuffix = tokenRole === 'contractor' ? `contractor:${tokenContractorUpper}` : 'admin:*';
            const scopedLiveCacheKey = `${webhookUrl}|${liveScopeSuffix}`;
            const sharedLiveCacheKey = webhookUrl;
            const existingLive = liveLogsCache.get(scopedLiveCacheKey) || liveLogsCache.get(sharedLiveCacheKey);
            if (
                !forceRefresh &&
                existingLive &&
                (Date.now() - existingLive.ts) < LIVE_LOGS_CACHE_TTL_MS &&
                (existingLive.serializedByScope.has(liveScopeSuffix) || Array.isArray(existingLive.rawRows))
            ) {
                res.setHeader('Cache-Control', 'private, max-age=120');
                return sendRawJson(res, 200, buildSerializedLiveResponse(existingLive, tokenRole, tokenContractorUpper));
            }

            const liveFlightKey = `contractor-live:${scopedLiveCacheKey}:${forceRefresh ? 'force' : 'normal'}`;
            const liveOutcome = await coalesceInFlight(liveFlightKey, async () => {
                if (!forceRefresh) {
                    const warm = liveLogsCache.get(scopedLiveCacheKey) || liveLogsCache.get(sharedLiveCacheKey);
                    if (
                        warm &&
                        (Date.now() - warm.ts) < LIVE_LOGS_CACHE_TTL_MS &&
                        (warm.serializedByScope.has(liveScopeSuffix) || Array.isArray(warm.rawRows))
                    ) {
                        return { supported: true, entry: warm };
                    }
                }

                const sep = webhookUrl.includes('?') ? '&' : '?';
                const liveUrl = tokenRole === 'contractor'
                    ? `${webhookUrl}${sep}action=get_contractor_logs&empresa=${encodeURIComponent(tokenContractorUpper)}`
                    : `${webhookUrl}${sep}action=get_contractor_logs`;

                try {
                    const gasResp = await fetchUpstream(liveUrl, {
                        method: 'GET',
                        redirect: 'follow'
                    }, 14000);
                    if (gasResp && gasResp.ok) {
                        const rawText = typeof gasResp.text === 'function' ? await gasResp.text() : '';
                        let data = null;
                        if (rawText) {
                            try { data = JSON.parse(rawText); } catch (_) {}
                        }
                        if (data && data.success && Array.isArray(data.rows)) {
                            const isPreFilteredPassThrough =
                                tokenRole === 'contractor' &&
                                data.liveSupported === true &&
                                String(data.filteredByEmpresa || '').trim().toUpperCase() === tokenContractorUpper;
                            const entry = {
                                ts: Date.now(),
                                rawRows: data.rows,
                                serializedByScope: isPreFilteredPassThrough
                                    ? new Map([[liveScopeSuffix, rawText]])
                                    : new Map()
                            };
                            liveLogsCache.set(isPreFilteredPassThrough ? scopedLiveCacheKey : sharedLiveCacheKey, entry);
                            return { supported: true, entry };
                        }
                    }
                } catch (_) {}

                if (
                    !forceRefresh &&
                    existingLive &&
                    (existingLive.serializedByScope.has(liveScopeSuffix) || Array.isArray(existingLive.rawRows)) &&
                    (Date.now() - existingLive.ts) < STALE_FALLBACK_MAX_AGE_MS
                ) {
                    return { supported: true, entry: existingLive };
                }

                return { supported: false, entry: null };
            });

            if (liveOutcome.supported && liveOutcome.entry) {
                if (!forceRefresh) {
                    res.setHeader('Cache-Control', 'private, max-age=120');
                }
                return sendRawJson(res, 200, buildSerializedLiveResponse(liveOutcome.entry, tokenRole, tokenContractorUpper));
            }
            return sendJson(res, 200, { success: true, liveSupported: false, rows: [] });
        }

        // 2. Parsear y sanitizar body para POST
        let body = req.body;
        if (typeof body === 'string') {
            try {
                body = JSON.parse(body);
            } catch (_) {
                body = {};
            }
        }
        const parsedBody = (body && typeof body === 'object') ? body : {};
        const webhookUrl = resolveWebhookUrl(parsedBody.scriptUrl, localCfg);
        const isDeleteAction = String(parsedBody.action || '').trim().toLowerCase() === 'delete';

        // 2A. Ruta de eliminación (POST con action === 'delete')
        if (isDeleteAction) {
            if (tokenRole !== 'admin' && !isEnabledContractor) {
                return sendJson(res, 403, {
                    success: false,
                    message: 'No autorizado para eliminar registros de supervisión.'
                });
            }

            const rawTicketsInput = Array.isArray(parsedBody.tickets)
                ? parsedBody.tickets
                : (parsedBody.ticket !== undefined && parsedBody.ticket !== null ? [parsedBody.ticket] : []);
            const seenTicketUpper = new Set();
            const tickets = [];
            for (const rawT of rawTicketsInput) {
                const cleanT = sanitize(rawT);
                if (!cleanT) continue;
                const upperT = cleanT.toUpperCase();
                if (!seenTicketUpper.has(upperT)) {
                    seenTicketUpper.add(upperT);
                    tickets.push(cleanT);
                }
            }

            if (tickets.length === 0) {
                return sendJson(res, 400, {
                    success: false,
                    message: 'Debes especificar al menos un ticket válido para eliminar.'
                });
            }

            const cleanEmpresaOptional = sanitize(parsedBody.empresa || parsedBody.contratista).toUpperCase();
            const targetEmpresa = tokenRole === 'contractor' ? tokenContractorUpper : cleanEmpresaOptional;

            let syncedToSheets = false;
            let syncMsg = '';
            let gasData = null;

            if (webhookUrl && webhookUrl.startsWith('http')) {
                try {
                    const gasResp = await fetchUpstream(webhookUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            action: 'delete_contractor_status',
                            tickets,
                            empresa: targetEmpresa
                        }),
                        redirect: 'follow'
                    }, 18000);

                    if (gasResp && gasResp.ok) {
                        gasData = await parseGasJsonResponse(gasResp);
                        if (!gasData || gasData.success !== false) {
                            syncedToSheets = true;
                            syncMsg = (gasData && gasData.message)
                                ? gasData.message
                                : `${tickets.length} registro(s) eliminado(s) en Google Sheets.`;
                        } else {
                            syncMsg = gasData.message || 'Google Sheets rechazó la eliminación.';
                        }
                    } else {
                        syncMsg = 'No se pudo conectar con Google Sheets para eliminar.';
                    }
                } catch (err) {
                    console.error('Error eliminando estado de contratista en Google Apps Script:', err);
                    syncMsg = 'No se pudo conectar con Google Sheets para eliminar.';
                }
            }

            deleteFromLocalBackup(tickets, targetEmpresa);
            patchLiveLogsCacheOnDelete(tickets, targetEmpresa);

            return sendJson(res, 200, {
                success: true,
                syncedToSheets,
                deletedTickets: tickets,
                deleted: gasData?.deleted ?? tickets.length,
                message: syncMsg || `${tickets.length} registro(s) eliminado(s) exitosamente.`
            });
        }

        // Regla estricta para upsert / close (solo rol contractor habilitado)
        if (!isEnabledContractor) {
            return sendJson(res, 403, {
                success: false,
                message: 'No autorizado. Tu contratista no está habilitado para registrar supervisión.'
            });
        }

        // 2b. Ruta batch cuando body.entries es un arreglo
        if (Array.isArray(parsedBody.entries)) {
            const fechaStr = getPeruDateTimeString();
            const sanitizedEntries = parsedBody.entries
                .map((raw) => buildSanitizedEntry(raw, tokenContractorUpper, tokenUser, fechaStr))
                .filter(Boolean);

            if (parsedBody.entries.length === 0 || sanitizedEntries.length === 0) {
                return sendJson(res, 400, {
                    success: false,
                    message: 'Debes enviar al menos un registro válido con ticket y estado.'
                });
            }

            for (const item of sanitizedEntries) {
                const validation = validateClosureAndDates(item);
                if (!validation.valid) {
                    return sendJson(res, 400, {
                        success: false,
                        message: validation.message
                    });
                }
            }

            let syncedToSheets = false;
            let syncMsg = '';
            let gasData = null;

            if (webhookUrl && webhookUrl.startsWith('http')) {
                try {
                    const gasResp = await fetchUpstream(webhookUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            action: 'upsert_contractor_batch',
                            entries: sanitizedEntries
                        }),
                        redirect: 'follow'
                    }, 18000);

                    if (gasResp && gasResp.ok) {
                        try {
                            const rawText = typeof gasResp.text === 'function' ? await gasResp.text() : '';
                            if (rawText) gasData = JSON.parse(rawText);
                        } catch (_) {}

                        if (!gasData || gasData.success !== false) {
                            syncedToSheets = true;
                            syncMsg = (gasData && gasData.message)
                                ? gasData.message
                                : `${sanitizedEntries.length} registro(s) sincronizados con Google Sheets.`;
                        } else {
                            syncMsg = gasData.message || 'Google Sheets rechazó la actualización masiva (guardado localmente).';
                        }
                    } else {
                        syncMsg = 'No se pudo conectar con Google Sheets (guardado localmente).';
                    }
                } catch (err) {
                    console.error('Error enviando lote de contratista a Google Apps Script:', err);
                    syncMsg = 'No se pudo conectar con Google Sheets (guardado localmente).';
                }
            }

            if (gasData && gasData.success === false && Number(gasData.locked) > 0) {
                return sendJson(res, 409, {
                    success: false,
                    locked: true,
                    lockedTickets: Array.isArray(gasData.lockedTickets) ? gasData.lockedTickets : [],
                    message: gasData.message || 'Ticket(s) ya cerrado(s) en OMS y bloqueado(s) contra edición.'
                });
            }

            let entriesToPersist = sanitizedEntries;
            const lockedTickets = (gasData && Array.isArray(gasData.lockedTickets)) ? gasData.lockedTickets : [];
            const lockedSet = new Set(lockedTickets.map((t) => String(t || '').trim().toUpperCase()).filter(Boolean));
            if (lockedSet.size > 0) {
                entriesToPersist = sanitizedEntries.filter((e) => !lockedSet.has(String(e.ticket || '').trim().toUpperCase()));
            }

            appendLocalBackup(entriesToPersist);
            patchLiveLogsCacheOnUpsert(entriesToPersist);
            if (entriesToPersist.some(e => e && e.closeOms === true)) {
                clearClosuresCache();
            }

            const batchResponse = {
                success: true,
                syncedToSheets,
                count: entriesToPersist.length,
                entries: entriesToPersist,
                message: syncMsg || `${entriesToPersist.length} registro(s) registrados exitosamente.`
            };
            if (lockedSet.size > 0) {
                batchResponse.locked = Number(gasData.locked) || lockedSet.size;
                batchResponse.lockedTickets = lockedTickets;
            }
            return sendJson(res, 200, batchResponse);
        }

        // 3. Ruta individual (backward compatible) forzando empresa y usuario desde el token
        const entry = buildSanitizedEntry(parsedBody, tokenContractorUpper, tokenUser, getPeruDateTimeString());
        if (!entry) {
            return sendJson(res, 400, {
                success: false,
                message: 'Los campos ticket y estado son obligatorios.'
            });
        }

        const isCloseOms = parsedBody.closeOms === true;
        if (isCloseOms && !isClosureState(entry.estado)) {
            return sendJson(res, 400, {
                success: false,
                message: 'Solo se puede usar Cerrar OMS con estado C. CAMPO o EJECUTADO.'
            });
        }

        const validation = validateClosureAndDates(entry, { requireClosureFields: isCloseOms });
        if (!validation.valid) {
            return sendJson(res, 400, {
                success: false,
                message: validation.message
            });
        }

        if (isCloseOms) {
            entry.closeOms = true;
            entry.closedOms = true;
        }

        let syncedToSheets = false;
        let syncMsg = '';
        let gasData = null;

        // 4. Envío a Google Apps Script
        if (webhookUrl && webhookUrl.startsWith('http')) {
            try {
                const gasAction = isCloseOms ? 'close_oms_contractor' : 'upsert_contractor_status';
                const gasResp = await fetchUpstream(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: gasAction,
                        entry
                    }),
                    redirect: 'follow'
                }, 18000);

                if (gasResp && gasResp.ok) {
                    try {
                        const rawText = typeof gasResp.text === 'function' ? await gasResp.text() : '';
                        if (rawText) gasData = JSON.parse(rawText);
                    } catch (_) {}

                    if (!gasData || gasData.success !== false) {
                        syncedToSheets = true;
                        syncMsg = (gasData && gasData.message)
                            ? gasData.message
                            : `Estado de ticket ${entry.ticket} sincronizado con Google Sheets.`;
                    } else {
                        syncMsg = gasData.message || 'Google Sheets rechazó la actualización (guardado localmente).';
                    }
                } else {
                    syncMsg = 'No se pudo conectar con Google Sheets (guardado localmente).';
                }
            } catch (err) {
                console.error('Error enviando estado de contratista a Google Apps Script:', err);
                syncMsg = 'No se pudo conectar con Google Sheets (guardado localmente).';
            }
        }

        if (gasData && gasData.success === false && Number(gasData.locked) > 0) {
            return sendJson(res, 409, {
                success: false,
                locked: true,
                lockedTickets: Array.isArray(gasData.lockedTickets) ? gasData.lockedTickets : [entry.ticket],
                message: gasData.message || 'El ticket ya está cerrado en OMS y bloqueado contra edición.'
            });
        }

        // 5. Respaldo local (solo fuera de Vercel)
        appendLocalBackup([entry]);
        patchLiveLogsCacheOnUpsert([entry]);
        if (isCloseOms) {
            clearClosuresCache();
        }

        const responsePayload = {
            success: true,
            syncedToSheets,
            message: syncMsg || `Estado de ticket ${entry.ticket} registrado exitosamente.`,
            entry
        };
        if (isCloseOms) {
            responsePayload.closedOms = syncedToSheets;
        }
        return sendJson(res, 200, responsePayload);
    } catch (error) {
        console.error('Error en update-contractor-status:', error);
        return sendJson(res, 500, { success: false, message: 'Error interno del servidor: ' + error.message });
    }
};

handler._clearLiveLogsCache = clearLiveLogsCache;
handler._clearClosuresCache = clearClosuresCache;
handler._clearContractorStatusCache = clearContractorStatusCache;
module.exports = handler;
