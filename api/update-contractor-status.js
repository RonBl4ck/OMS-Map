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
        const {
            ticket,
            odm,
            estado,
            tecnico,
            tecnicoTelefono,
            tecnicoInfo,
            codigo,
            horaRestauracion,
            descargo,
            sed,
            suministro,
            intervalo,
            scriptUrl
        } = body || {};

        const sanitize = (val) => {
            if (val === undefined || val === null || val === '') return '';
            const s = String(val).trim();
            return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
        };

        const cleanTicket = sanitize(ticket);
        const cleanOdm = sanitize(odm);
        const cleanEstado = sanitize(estado);
        const cleanTecnico = sanitize(tecnico);
        const cleanTecnicoTelefono = sanitize(tecnicoTelefono);
        const cleanTecnicoInfo = sanitize(tecnicoInfo);
        const cleanCodigo = sanitize(codigo);
        const cleanHoraRestauracion = sanitize(horaRestauracion);
        const cleanDescargo = sanitize(descargo);
        const cleanSed = sanitize(sed);
        const cleanSuministro = sanitize(suministro);
        const cleanIntervalo = sanitize(intervalo);

        if (!cleanTicket || !cleanEstado) {
            return sendJson(res, 400, {
                success: false,
                message: 'Los campos ticket y estado son obligatorios.'
            });
        }

        // 3. Construcción del registro forzando empresa y usuario desde el token (nunca desde el cliente)
        const entry = {
            fecha: getPeruDateTimeString(),
            ticket: cleanTicket,
            odm: cleanOdm,
            empresa: tokenContractorUpper,
            estado: cleanEstado.toUpperCase(),
            tecnico: cleanTecnico.toUpperCase(),
            tecnicoTelefono: cleanTecnicoTelefono,
            tecnicoInfo: cleanTecnicoInfo,
            codigo: cleanCodigo,
            horaRestauracion: cleanHoraRestauracion,
            descargo: cleanDescargo,
            sed: cleanSed,
            suministro: cleanSuministro,
            intervalo: cleanIntervalo,
            usuario: tokenUser || tokenContractorUpper
        };

        // 4. Resolver webhook URL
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

        let syncedToSheets = false;
        let syncMsg = '';

        // 5. Envío a Google Apps Script
        if (webhookUrl && webhookUrl.startsWith('http')) {
            try {
                const gasResp = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'upsert_contractor_status',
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
                            : `Estado de ticket ${cleanTicket} sincronizado con Google Sheets.`;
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

        // 6. Respaldo local (solo fuera de Vercel)
        if (process.env.VERCEL !== '1') {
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
                logs.push(entry);
                fs.writeFileSync(backupPath, JSON.stringify(logs, null, 2), 'utf-8');
            } catch (_) {}
        }

        return sendJson(res, 200, {
            success: true,
            syncedToSheets,
            message: syncMsg || `Estado de ticket ${cleanTicket} registrado exitosamente.`,
            entry
        });
    } catch (error) {
        console.error('Error en update-contractor-status:', error);
        return sendJson(res, 500, { success: false, message: 'Error interno del servidor: ' + error.message });
    }
};
