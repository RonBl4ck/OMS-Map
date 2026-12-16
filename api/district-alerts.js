// api/district-alerts.js
// Endpoint Serverless para leer y guardar distritos vigilados globalmente (PLUZ)
// en la hoja ALERTAS_DISTRITOS de Google Sheets (con respaldo local y caché en memoria).

const fs = require('fs');
const path = require('path');
const { verifyAuthToken } = require('./_lib/auth-token');
const { readLocalConfig } = require('./_lib/local-config');
const { fetchUpstream, coalesceInFlight } = require('./_lib/upstream-fetch');

const DISTRICT_ALERTS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos
const districtAlertsCache = new Map(); // webhookUrl -> { districts, serialized, fetchedAt }
let localAlertsMemo = { backupPath: '', mtimeMs: -1, districts: [] };

function sendRawJson(res, statusCode, payload) {
    if (typeof res.status === 'function') return res.status(statusCode).send(payload);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(payload);
}

function normalizeDistrictKey(val) {
    if (val === null || val === undefined) return '';
    return String(val)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

function normalizeDistrictsArray(raw) {
    let list = raw;
    if (typeof list === 'string') {
        list = list.split(/[\r\n,;]+/);
    }
    if (!Array.isArray(list)) return [];

    const unique = [];
    const seen = new Set();

    list.forEach(item => {
        const rawVal = (item && typeof item === 'object')
            ? (item.district || item.distrito || item.Distrito || item.name || '')
            : item;
        const cleanDisplay = String(rawVal || '').replace(/\s+/g, ' ').trim().toUpperCase();
        if (!cleanDisplay || cleanDisplay === 'N/A' || cleanDisplay === '--' || cleanDisplay === '-') return;
        const key = normalizeDistrictKey(cleanDisplay);
        if (!key || seen.has(key)) return;
        seen.add(key);
        unique.push(cleanDisplay);
    });

    return unique;
}

function resolveWebhookUrl(scriptUrlOverride) {
    let webhookUrl = process.env.GOOGLE_SCRIPT_SUPERVISOR_URL ||
                     process.env.GOOGLE_SCRIPT_USERS_URL ||
                     scriptUrlOverride || '';

    if (!webhookUrl) {
        const cfg = readLocalConfig();
        if (cfg) {
            webhookUrl = cfg.google_script_supervisor_url || cfg.google_script_url || cfg.sheets_webhook_url || '';
        }
    }

    if (!webhookUrl) {
        webhookUrl = 'https://script.google.com/macros/s/AKfycbyUkkCUBRkPU6q0mM36l43LPWc5vUiKVlB2uz0d8p942T37B7YEz75w2YIl8K_O9X__/exec';
    }
    return webhookUrl;
}

function readLocalBackupDistricts() {
    try {
        const backupPath = path.join(process.cwd(), 'data_district_alerts.json');
        if (!fs.existsSync(backupPath)) {
            localAlertsMemo = { backupPath, mtimeMs: -1, districts: [] };
            return [];
        }
        const stat = fs.statSync(backupPath);
        if (localAlertsMemo.backupPath === backupPath && localAlertsMemo.mtimeMs === stat.mtimeMs) {
            return localAlertsMemo.districts;
        }
        const parsed = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
        const districts = normalizeDistrictsArray(Array.isArray(parsed) ? parsed : (parsed && parsed.districts));
        localAlertsMemo = { backupPath, mtimeMs: stat.mtimeMs, districts };
        return districts;
    } catch (_) {}
    return [];
}

function writeLocalBackupDistricts(districts) {
    if (process.env.VERCEL === '1') return;
    try {
        const backupPath = path.join(process.cwd(), 'data_district_alerts.json');
        fs.writeFileSync(backupPath, JSON.stringify(districts, null, 2), 'utf-8');
        const stat = fs.statSync(backupPath);
        localAlertsMemo = { backupPath, mtimeMs: stat.mtimeMs, districts };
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

function verifyConfigPin(req, body) {
    const headerPin = req.headers && (req.headers['x-config-pin'] || req.headers['X-Config-Pin']);
    const inputPin = String(headerPin || (body && (body.pin || body.password)) || '').trim();
    const masterPin = process.env.CONFIG_MASTER_PASSWORD || process.env.PLUZ_CONFIG_PIN || 'PLUZ_2026_PLUZ';
    return Boolean(masterPin && inputPin && inputPin === masterPin);
}

function isForceRefreshRequested(req, body) {
    if (body && body.force === true) return true;
    const rawQueryForce = req.query && req.query.force;
    if (rawQueryForce === '1' || rawQueryForce === 'true' || rawQueryForce === true) return true;
    if (req.url && req.url.includes('?')) {
        try {
            const parsedUrl = new URL(req.url, 'http://localhost');
            const qForce = String(parsedUrl.searchParams.get('force') || '').trim().toLowerCase();
            if (qForce === '1' || qForce === 'true') return true;
        } catch (_) {}
    }
    return false;
}

const handler = async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, X-User-Role, X-Config-Pin, Authorization, X-Auth-Token');
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');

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
    const isGetAction = req.method === 'GET' || body.action === 'get_district_alerts' || body.action === 'get';

    if (effectiveRole !== 'admin') {
        const payload = JSON.stringify({
            success: false,
            message: 'No autorizado. Solo el perfil PLUZ puede acceder o gestionar alertas de distritos.',
            districts: []
        });
        return sendRawJson(res, 403, payload);
    }

    if (isGetAction) {
        const webhookUrl = resolveWebhookUrl(body.scriptUrl);
        const forceRefresh = isForceRefreshRequested(req, body);

        if (!forceRefresh && webhookUrl) {
            const cached = districtAlertsCache.get(webhookUrl);
            if (cached && (Date.now() - cached.fetchedAt) < DISTRICT_ALERTS_CACHE_TTL_MS && cached.serialized) {
                if (req.method === 'GET') {
                    res.setHeader('Cache-Control', 'private, max-age=300');
                }
                return sendRawJson(res, 200, cached.serialized);
            }
        }

        const flightKey = `district-alerts:${webhookUrl}:${forceRefresh ? 'force' : 'normal'}`;
        const serializedPayload = await coalesceInFlight(flightKey, async () => {
            if (!forceRefresh && webhookUrl) {
                const warm = districtAlertsCache.get(webhookUrl);
                if (warm && (Date.now() - warm.fetchedAt) < DISTRICT_ALERTS_CACHE_TTL_MS && warm.serialized) {
                    return warm.serialized;
                }
            }

            if (webhookUrl && webhookUrl.startsWith('http')) {
                try {
                    const gasResp = await fetchUpstream(webhookUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'get_district_alerts' }),
                        redirect: 'follow'
                    }, 12000);
                    if (gasResp && gasResp.ok) {
                        const data = await gasResp.json().catch(() => null);
                        if (data && data.success && Array.isArray(data.districts)) {
                            const districts = normalizeDistrictsArray(data.districts);
                            const serialized = JSON.stringify({ success: true, districts });
                            districtAlertsCache.set(webhookUrl, { districts, serialized, fetchedAt: Date.now() });
                            return serialized;
                        }
                    }
                } catch (_) {}
            }

            const stale = webhookUrl ? districtAlertsCache.get(webhookUrl) : null;
            if (!forceRefresh && stale && stale.serialized) {
                return stale.serialized;
            }

            const backupDistricts = readLocalBackupDistricts();
            return JSON.stringify({ success: true, districts: backupDistricts });
        });

        if (req.method === 'GET' && !forceRefresh) {
            res.setHeader('Cache-Control', 'private, max-age=300');
        }
        return sendRawJson(res, 200, serializedPayload);
    }

    if (req.method !== 'POST') {
        return sendRawJson(res, 405, JSON.stringify({ success: false, message: 'Método no permitido' }));
    }

    if (!verifyConfigPin(req, body)) {
        return sendRawJson(res, 401, JSON.stringify({ success: false, message: 'Contraseña de configuración incorrecta' }));
    }

    try {
        const normalizedDistricts = normalizeDistrictsArray(body.districts);
        const webhookUrl = resolveWebhookUrl(body.scriptUrl);

        let syncedToSheets = false;
        let syncMsg = '';

        if (webhookUrl && webhookUrl.startsWith('http')) {
            try {
                const gasResp = await fetchUpstream(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'save_district_alerts',
                        districts: normalizedDistricts,
                        usuario: 'PLUZ'
                    }),
                    redirect: 'follow'
                }, 15000);
                if (gasResp && gasResp.ok) {
                    const gasData = await gasResp.json().catch(() => ({}));
                    if (gasData && gasData.success === true) {
                        syncedToSheets = true;
                        syncMsg = gasData.message || 'Alertas sincronizadas en Google Sheets (ALERTAS_DISTRITOS).';
                    }
                }
            } catch (_) {
                syncMsg = 'Guardado localmente (no se pudo conectar con Google Sheets).';
            }
        }

        writeLocalBackupDistricts(normalizedDistricts);
        districtAlertsCache.clear();
        if (webhookUrl) {
            const serialized = JSON.stringify({ success: true, districts: normalizedDistricts });
            districtAlertsCache.set(webhookUrl, { districts: normalizedDistricts, serialized, fetchedAt: Date.now() });
        }

        const payload = JSON.stringify({
            success: true,
            syncedToSheets,
            districts: normalizedDistricts,
            message: syncMsg || (syncedToSheets
                ? 'Alertas de distritos actualizadas en Google Sheets.'
                : 'Alertas guardadas localmente (actualiza el Apps Script para sincronizar con ALERTAS_DISTRITOS).')
        });
        return sendRawJson(res, 200, payload);
    } catch (error) {
        return sendRawJson(res, 500, JSON.stringify({
            success: false,
            message: 'Error al guardar alertas de distritos: ' + error.message
        }));
    }
};

handler._clearDistrictAlertsCache = () => {
    districtAlertsCache.clear();
    localAlertsMemo = { backupPath: '', mtimeMs: -1, districts: [] };
};
handler._normalizeDistrictsArray = normalizeDistrictsArray;
handler._normalizeDistrictKey = normalizeDistrictKey;

module.exports = handler;
