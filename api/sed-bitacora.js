// api/sed-bitacora.js
// Endpoint Serverless para leer y registrar observaciones permanentes por SED en la hoja BITACORA_SED de Google Sheets

const fs = require('fs');
const path = require('path');
const { verifyAuthToken } = require('./_lib/auth-token');

const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyUkkCUBRkPU6q0mM36l43LPWc5vUiKVlB2uz0d8p942T37B7YEz75w2YIl8K_O9X__/exec';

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

function normalizeSedCode(val) {
    if (!val) return '';
    let s = String(val).trim().toUpperCase();
    s = s.replace(/^SED[\s\.\:\-_]*/i, '').trim();
    s = s.replace(/\s+/g, ' ');
    if (!s || /^N\/?A$/i.test(s) || s === 'SED' || s === '--' || s === '-') {
        return '';
    }
    return s;
}

function cleanField(val) {
    if (val === null || val === undefined) return '';
    const s = String(val).trim();
    if (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') return '';
    return s;
}

function normalizeTipoFalla(raw) {
    if (Array.isArray(raw)) {
        return raw.map(x => cleanField(x).toUpperCase()).filter(Boolean).join(', ');
    }
    return cleanField(raw).toUpperCase();
}

function normalizeEntry(raw, fallbackDate) {
    if (!raw || typeof raw !== 'object') return null;
    const sed = normalizeSedCode(raw.sed || raw.SED);
    if (!sed) return null;
    return {
        fecha: cleanField(raw.fecha || raw.Fecha_Hora) || fallbackDate || getPeruDateTimeString(),
        sed,
        alimentador: cleanField(raw.alimentador || raw.Alimentador).toUpperCase(),
        ticket: cleanField(raw.ticket || raw.Ticket),
        llave: cleanField(raw.llave || raw.Llave).toUpperCase(),
        tipoFalla: normalizeTipoFalla(raw.tipoFalla !== undefined ? raw.tipoFalla : raw.Tipo_Falla),
        descripcion: cleanField(raw.descripcion !== undefined ? raw.descripcion : raw.Descripcion),
        usuario: cleanField(raw.usuario || raw.Usuario) || 'PLUZ'
    };
}

function normalizeEntriesArray(rawEntries) {
    if (!Array.isArray(rawEntries)) return [];
    const out = [];
    for (const item of rawEntries) {
        const norm = normalizeEntry(item, '');
        if (norm) out.push(norm);
    }
    return out;
}

function parseQueryParam(req, name) {
    if (req && req.query && req.query[name] !== undefined && req.query[name] !== null) {
        return String(req.query[name]).trim();
    }
    if (req && req.url && req.url.includes('?')) {
        try {
            const parsedUrl = new URL(req.url, 'http://localhost');
            return String(parsedUrl.searchParams.get(name) || '').trim();
        } catch (_) {}
    }
    return '';
}

function resolveWebhookUrl(scriptUrlOverride) {
    let webhookUrl = String(scriptUrlOverride || '').trim() ||
                     process.env.GOOGLE_SCRIPT_BITACORA_SED_URL ||
                     process.env.GOOGLE_SCRIPT_SUPERVISOR_URL ||
                     process.env.GOOGLE_SCRIPT_USERS_URL || '';

    if (!webhookUrl) {
        try {
            const configPath = path.join(process.cwd(), 'config.json');
            if (fs.existsSync(configPath)) {
                const cfg = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
                webhookUrl = cfg.google_script_bitacora_sed_url ||
                             cfg.google_script_supervisor_url ||
                             cfg.google_script_url ||
                             cfg.sheets_webhook_url || '';
            }
        } catch (_) {}
    }

    if (!webhookUrl) {
        webhookUrl = DEFAULT_SCRIPT_URL;
    }
    return webhookUrl;
}

function readLocalBackupEntries() {
    try {
        const backupPath = path.join(process.cwd(), 'data_sed_bitacora.json');
        if (fs.existsSync(backupPath)) {
            const parsed = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
            return normalizeEntriesArray(parsed);
        }
    } catch (_) {}
    return [];
}

function writeLocalBackupEntries(entries) {
    if (process.env.VERCEL === '1') return;
    try {
        const backupPath = path.join(process.cwd(), 'data_sed_bitacora.json');
        fs.writeFileSync(backupPath, JSON.stringify(entries, null, 2), 'utf-8');
    } catch (_) {}
}

function resolveEffectiveRole(req, body) {
    let role = '';
    let token = '';

    if (req.headers && req.headers['authorization']) {
        const authHeader = String(req.headers['authorization']).trim();
        token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : authHeader;
    }
    if (!token && req.headers && req.headers['x-auth-token']) {
        token = String(req.headers['x-auth-token']).trim();
    }

    if (token) {
        const authResult = verifyAuthToken(token);
        if (authResult && authResult.valid && authResult.payload && authResult.payload.role) {
            role = String(authResult.payload.role).trim().toLowerCase();
        }
    }

    if (!role && req.headers && req.headers['x-user-role']) {
        role = String(req.headers['x-user-role']).trim().toLowerCase();
    }
    if (!role && req.query && req.query.role) {
        role = String(req.query.role).trim().toLowerCase();
    }
    if (!role && body && body.role) {
        role = String(body.role).trim().toLowerCase();
    }
    if (!role && req.url && req.url.includes('?')) {
        try {
            const parsedUrl = new URL(req.url, 'http://localhost');
            role = String(parsedUrl.searchParams.get('role') || '').trim().toLowerCase();
        } catch (_) {}
    }
    return role;
}

function sendJson(res, statusCode, obj) {
    const payload = JSON.stringify(obj);
    if (typeof res.status === 'function') return res.status(statusCode).send(payload);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(payload);
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, X-User-Role, Authorization, X-Auth-Token');

    if (req.method === 'OPTIONS') {
        if (typeof res.status === 'function') return res.status(200).end();
        res.writeHead(200);
        return res.end();
    }

    let body = req.body;
    if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (_) { body = {}; }
    }
    body = body || {};

    const effectiveRole = resolveEffectiveRole(req, body);

    if (effectiveRole !== 'admin') {
        return sendJson(res, 403, {
            success: false,
            message: 'No autorizado. Solo el perfil PLUZ puede acceder o registrar en la Bitácora SED.',
            entries: []
        });
    }

    const scriptUrlOverride = parseQueryParam(req, 'scriptUrl') || cleanField(body.scriptUrl);
    const isGetAction = req.method === 'GET' || body.action === 'get_sed_bitacora' || body.action === 'get';

    if (isGetAction) {
        const webhookUrl = resolveWebhookUrl(scriptUrlOverride);
        const sedFilter = normalizeSedCode(parseQueryParam(req, 'sed') || body.sed);
        let entries = null;
        let source = 'local';

        if (webhookUrl && webhookUrl.startsWith('http')) {
            try {
                const sep = webhookUrl.includes('?') ? '&' : '?';
                const gasResp = await fetch(`${webhookUrl}${sep}action=get_sed_bitacora`, {
                    method: 'GET',
                    redirect: 'follow'
                });
                if (gasResp && gasResp.ok) {
                    const data = await gasResp.json().catch(() => null);
                    if (data && data.success && Array.isArray(data.entries) && data.entries.length > 0) {
                        entries = normalizeEntriesArray(data.entries);
                        source = 'sheets';
                    }
                }
            } catch (_) {}
        }

        if (!entries || entries.length === 0) {
            const localEntries = readLocalBackupEntries();
            if (localEntries.length > 0 || !entries) {
                entries = localEntries;
                source = 'local';
            }
        }

        const filteredEntries = sedFilter
            ? entries.filter(e => normalizeSedCode(e.sed) === sedFilter)
            : entries;

        return sendJson(res, 200, {
            success: true,
            entries: filteredEntries,
            source
        });
    }

    if (req.method !== 'POST') {
        return sendJson(res, 405, {
            success: false,
            message: 'Método no permitido'
        });
    }

    try {
        const sed = normalizeSedCode(body.sed || body.SED);
        if (!sed) {
            return sendJson(res, 400, {
                success: false,
                message: 'El código de SED es obligatorio.'
            });
        }

        const llave = cleanField(body.llave || body.Llave).toUpperCase();
        const tipoFalla = normalizeTipoFalla(body.tipoFalla !== undefined ? body.tipoFalla : body.Tipo_Falla);
        const descripcion = cleanField(body.descripcion !== undefined ? body.descripcion : body.Descripcion);

        if (!llave && !tipoFalla && !descripcion) {
            return sendJson(res, 400, {
                success: false,
                message: 'Debe ingresar al menos llave, tipo de falla o descripción.'
            });
        }

        const entry = {
            fecha: getPeruDateTimeString(),
            sed,
            alimentador: cleanField(body.alimentador || body.Alimentador).toUpperCase(),
            ticket: cleanField(body.ticket || body.Ticket),
            llave,
            tipoFalla,
            descripcion,
            usuario: cleanField(body.usuario || body.Usuario) || 'PLUZ'
        };

        const webhookUrl = resolveWebhookUrl(scriptUrlOverride);
        let syncedToSheets = false;
        let syncMsg = '';

        if (webhookUrl && webhookUrl.startsWith('http')) {
            try {
                const gasResp = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'append_sed_bitacora',
                        entry
                    }),
                    redirect: 'follow'
                });
                if (gasResp && gasResp.ok) {
                    const gasData = await gasResp.json().catch(() => ({}));
                    if (gasData && gasData.success !== false) {
                        syncedToSheets = true;
                        syncMsg = gasData.message || `Registro guardado en Google Sheets (BITACORA_SED) para SED ${sed}.`;
                    }
                }
            } catch (_) {
                syncMsg = 'Guardado localmente (no se pudo conectar con Google Sheets).';
            }
        }

        const existingEntries = readLocalBackupEntries();
        const updatedEntries = existingEntries.concat([entry]);
        writeLocalBackupEntries(updatedEntries);

        return sendJson(res, 200, {
            success: true,
            syncedToSheets,
            entry,
            entries: updatedEntries,
            message: syncMsg || `Registro guardado en Bitácora SED para ${sed}.`
        });
    } catch (error) {
        return sendJson(res, 500, {
            success: false,
            message: 'Error al guardar en Bitácora SED: ' + error.message
        });
    }
};
