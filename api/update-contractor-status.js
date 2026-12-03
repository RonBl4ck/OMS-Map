// api/update-contractor-status.js
// Endpoint Serverless para registrar estados de supervisión de contratistas habilitados (p. ej. ALFACO) en Google Sheets

const fs = require('fs');
const path = require('path');
const { verifyAuthToken } = require('./_lib/auth-token');

const DEFAULT_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbyUkkCUBRkPU6q0mM36l43LPWc5vUiKVlB2uz0d8p942T37B7YEz75w2YIl8K_O9X__/exec";

function sendJson(res, statusCode, obj) {
    const payload = JSON.stringify(obj);
    if (typeof res.status === 'function') return res.status(statusCode).send(payload);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(payload);
}

function getPeruDateTimeString() {
    const now = new Date();
    const limaDate = new Date(now.toLocaleString('en-US', { timeZone: 'America/Lima' }));
    const pad = (n) => String(n).padStart(2, '0');
    const yyyy = limaDate.getFullYear();
    const mm = pad(limaDate.getMonth() + 1);
    const dd = pad(limaDate.getDate());
    const hh = pad(limaDate.getHours());
    const min = pad(limaDate.getMinutes());
    const ss = pad(limaDate.getSeconds());
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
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

function readLocalConfig() {
    try {
        const configPath = path.join(process.cwd(), 'config.json');
        if (fs.existsSync(configPath)) {
            return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        }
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
    if (entry.horaRestauracion && entry.horaInicio) {
        const tsRest = parseComparableTimestamp(entry.horaRestauracion);
        const tsInicio = parseComparableTimestamp(entry.horaInicio);
        if (!Number.isNaN(tsRest) && !Number.isNaN(tsInicio) && tsRest < tsInicio) {
            return {
                valid: false,
                message: 'La hora de restauración no puede ser menor a la hora de inicio del ticket.'
            };
        }
    }
    return { valid: true };
}

function buildSanitizedEntry(raw, tokenContractorUpper, tokenUser, fechaStr) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const cleanTicket = sanitize(src.ticket);
    const cleanEstado = sanitize(src.estado);
    if (!cleanTicket || !cleanEstado) return null;

    return {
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

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'OPTIONS,POST');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Auth-Token, X-User-Role');

    if (req.method === 'OPTIONS') {
        if (typeof res.status === 'function') return res.status(200).end();
        res.writeHead(200);
        return res.end();
    }

    if (req.method !== 'POST') {
        return sendJson(res, 405, { success: false, message: 'Método no permitido' });
    }

    try {
        // 1. Autenticación estricta mediante token HMAC-SHA256
        const token = extractToken(req);
        if (!token) {
            return sendJson(res, 401, { success: false, message: 'Token de autenticación requerido.' });
        }

        const authResult = verifyAuthToken(token);
        if (!authResult.valid || !authResult.payload) {
            return sendJson(res, 401, { success: false, message: authResult.error || 'Token inválido o expirado.' });
        }

        const tokenRole = String(authResult.payload.role || '').trim().toLowerCase();
        const tokenContractorUpper = String(authResult.payload.contractor || '').trim().toUpperCase();
        const tokenUser = String(authResult.payload.user || '').trim();

        const localCfg = readLocalConfig();
        const enabledList = getEnabledContractors(localCfg);

        if (tokenRole !== 'contractor' || !tokenContractorUpper || !enabledList.includes(tokenContractorUpper)) {
            return sendJson(res, 403, {
                success: false,
                message: 'No autorizado. Tu contratista no está habilitado para registrar supervisión.'
            });
        }

        // 2. Parsear y sanitizar body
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

            if (webhookUrl && webhookUrl.startsWith('http')) {
                try {
                    const gasResp = await fetch(webhookUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            action: 'upsert_contractor_batch',
                            entries: sanitizedEntries
                        }),
                        redirect: 'follow'
                    });

                    if (gasResp && gasResp.ok) {
                        let gasData = null;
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

            appendLocalBackup(sanitizedEntries);

            return sendJson(res, 200, {
                success: true,
                syncedToSheets,
                count: sanitizedEntries.length,
                entries: sanitizedEntries,
                message: syncMsg || `${sanitizedEntries.length} registro(s) registrados exitosamente.`
            });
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

        let syncedToSheets = false;
        let syncMsg = '';

        // 4. Envío a Google Apps Script
        if (webhookUrl && webhookUrl.startsWith('http')) {
            try {
                const gasAction = isCloseOms ? 'close_oms_contractor' : 'upsert_contractor_status';
                const gasResp = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: gasAction,
                        entry
                    }),
                    redirect: 'follow'
                });

                if (gasResp && gasResp.ok) {
                    let gasData = null;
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

        // 5. Respaldo local (solo fuera de Vercel)
        appendLocalBackup([entry]);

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
