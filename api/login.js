// api/login.js
// Endpoint Serverless compatible con Vercel y Node.js para autenticación con tokens HMAC-SHA256

const { createAuthToken } = require('./_lib/auth-token');
const { getCachedUsers } = require('./_lib/users-cache');
const { readLocalConfig } = require('./_lib/local-config');
const { buildUserConfigResult, resolveCartoApiKeyFromEnv } = require('./_lib/config-builder');

const LOGIN_FAIL_REFRESH_COOLDOWN_MS = 60 * 1000;
const lastFailedRefreshAtByUrl = new Map();

const handler = async (req, res) => {
    // Cabeceras CORS
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

    if (req.method === 'OPTIONS') {
        if (typeof res.status === 'function') {
            return res.status(200).end();
        } else {
            res.writeHead(200);
            return res.end();
        }
    }

    if (req.method !== 'POST') {
        const payload = JSON.stringify({ success: false, message: 'Método no permitido' });
        if (typeof res.status === 'function') return res.status(405).send(payload);
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(payload);
    }

    try {
        let body = req.body;
        if (typeof body === 'string') {
            try { body = JSON.parse(body); } catch(e) {}
        }
        const { user, password } = body || {};

        if (!user || !password) {
            const payload = JSON.stringify({ success: false, message: 'Falta usuario o contraseña' });
            if (typeof res.status === 'function') return res.status(400).send(payload);
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(payload);
        }

        const usersSheetUrl = process.env.SHEETS_URL_USERS || process.env.SHEETS_URL_ACCESOS;
        let users = [];
        let usersFromCache = false;

        // 1. Si existe la URL de la hoja de Google Sheets para usuarios, la consultamos con cache en memoria
        if (usersSheetUrl) {
            const cachedResult = await getCachedUsers({ sheetUrl: usersSheetUrl, parseUsersCsv });
            users = cachedResult.users;
            usersFromCache = cachedResult.fromCache;
        }

        // Obtener Carto Key de entorno o config local
        let resolvedCartoKey = resolveCartoApiKeyFromEnv();

        // 2. Fallback con variables de entorno o archivo local si la hoja no está configurada aún
        if (!users || users.length === 0 || !resolvedCartoKey) {
            const cfg = readLocalConfig();
            if (cfg) {
                if ((!users || users.length === 0) && Array.isArray(cfg.users) && cfg.users.length > 0) {
                    users = cfg.users;
                }
                if (!resolvedCartoKey && (cfg.carto_api_key || cfg.cartoApiKey || cfg.carto_key)) {
                    resolvedCartoKey = cfg.carto_api_key || cfg.cartoApiKey || cfg.carto_key;
                }
            }
        }

        const cleanUser = String(user).trim().toUpperCase();
        const cleanPass = String(password).trim();
        if (process.env.VERCEL === '1') {
            const reqIp = (req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || '-';
            const reqUa = (req.headers && req.headers['user-agent']) || '-';
            const reqOrigin = (req.headers && (req.headers['origin'] || req.headers['referer'])) || '-';
            console.log(`[diag:login] user=${cleanUser} ip=${reqIp} origin=${reqOrigin} ua=${reqUa}`);
        }

        // 3. Cuando no hay usuarios configurados en Sheets ni config.json
        if (!users || users.length === 0) {
            // Perfil de desarrollo ALFACO / FACO con contraseña estricta
            if (cleanUser === 'ALFACO' || cleanUser === 'FACO') {
                if (cleanPass !== 'alfaco-2026') {
                    const payload = JSON.stringify({ success: false, message: 'Usuario o contraseña incorrectos' });
                    if (typeof res.status === 'function') return res.status(401).send(payload);
                    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
                    return res.end(payload);
                }
                const canonicalUser = 'ALFACO';
                const resolvedRole = 'contractor';
                const token = createAuthToken({ user: canonicalUser, role: resolvedRole, contractor: canonicalUser });
                const configObj = buildUserConfigResult({
                    role: resolvedRole,
                    contractor: canonicalUser,
                    cartoApiKeyOverride: resolvedCartoKey
                }).obj;
                const resObj = {
                    success: true,
                    user: canonicalUser,
                    contractor: canonicalUser,
                    role: resolvedRole,
                    cartoApiKey: resolvedCartoKey,
                    token: token,
                    config: configObj
                };
                const payload = JSON.stringify(resObj);
                if (typeof res.status === 'function') return res.status(200).send(payload);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(payload);
            }

            // Se elimina el fallback vulnerable donde perfiles entraban sin contraseña
            const payload = JSON.stringify({
                success: false,
                message: 'No hay accesos configurados. Configura SHEETS_URL_USERS en Vercel.'
            });
            if (typeof res.status === 'function') return res.status(503).send(payload);
            res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(payload);
        }

        // 4. Validación contra usuarios registrados (con refresco automático ante fallo de auth si vino de cache)
        const findUserMatch = (list) => list.find(u => 
            String(u.user || '').trim().toUpperCase() === cleanUser &&
            String(u.password || '').trim() === cleanPass &&
            (u.estado ? String(u.estado).trim().toLowerCase() !== 'inactivo' : true)
        );

        let match = findUserMatch(users);

        if (!match && usersSheetUrl && usersFromCache) {
            const now = Date.now();
            const lastRefreshAt = lastFailedRefreshAtByUrl.get(usersSheetUrl) || 0;
            if ((now - lastRefreshAt) >= LOGIN_FAIL_REFRESH_COOLDOWN_MS) {
                lastFailedRefreshAtByUrl.set(usersSheetUrl, now);
                const refreshed = await getCachedUsers({ sheetUrl: usersSheetUrl, parseUsersCsv, forceRefresh: true });
                if (refreshed.users && refreshed.users.length > 0) {
                    users = refreshed.users;
                    match = findUserMatch(users);
                }
            }
        }

        if (match) {
            const resolvedUser = match.user;
            const resolvedRole = normalizeUserRole(match.role, resolvedUser);
            const normalizedContractor = String(match.contractor || '')
                .trim()
                .toUpperCase()
                .split(/[;,]+/)
                .map(s => s.trim())
                .filter(Boolean)
                .join(',');
            const resolvedContractor = normalizedContractor || ((resolvedRole === 'admin' || resolvedRole === 'oca') ? '*' : resolvedUser);
            const token = createAuthToken({ user: resolvedUser, role: resolvedRole, contractor: resolvedContractor });
            const configObj = buildUserConfigResult({
                role: resolvedRole,
                contractor: resolvedContractor,
                cartoApiKeyOverride: resolvedCartoKey
            }).obj;

            const resObj = {
                success: true,
                user: resolvedUser,
                contractor: resolvedContractor,
                role: resolvedRole,
                cartoApiKey: resolvedCartoKey,
                token: token,
                config: configObj
            };
            const payload = JSON.stringify(resObj);
            if (typeof res.status === 'function') return res.status(200).send(payload);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(payload);
        } else {
            const payload = JSON.stringify({
                success: false,
                message: 'Usuario o contraseña incorrectos'
            });
            if (typeof res.status === 'function') return res.status(401).send(payload);
            res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(payload);
        }
    } catch (error) {
        console.error("Error en login:", error);
        const payload = JSON.stringify({ success: false, message: 'Error interno del servidor' });
        if (typeof res.status === 'function') return res.status(500).send(payload);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(payload);
    }
};

handler._clearLoginFailRefreshCooldown = () => lastFailedRefreshAtByUrl.clear();
module.exports = handler;

function normalizeUserRole(rawRole, user) {
    const clean = String(rawRole || '').trim().toLowerCase();
    if (clean === 'admin') return 'admin';
    if (clean === 'oca') return 'oca';
    if (clean === 'contractor') return 'contractor';
    return String(user || '').trim().toUpperCase() === 'PLUZ' ? 'admin' : 'contractor';
}

function parseUsersCsv(csvText) {
    if (!csvText) return [];
    const lines = csvText.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) return [];

    const headers = splitCsvLine(lines[0]).map(h => h.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    
    const userIdx = headers.findIndex(h => h === 'usuario' || h === 'user' || h === 'perfil');
    const passIdx = headers.findIndex(h => h === 'password' || h === 'contrasena' || h === 'clave' || h === 'pass');
    const contrIdx = headers.findIndex(h => h === 'contratista' || h === 'contractor' || h === 'empresa');
    const roleIdx = headers.findIndex(h => h === 'rol' || h === 'role' || h === 'tipo');
    const estadoIdx = headers.findIndex(h => h === 'estado' || h === 'status' || h === 'activo');

    if (userIdx === -1 || passIdx === -1) return [];

    const result = [];
    for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        if (cols.length > Math.max(userIdx, passIdx)) {
            const u = (cols[userIdx] || '').trim();
            const p = (cols[passIdx] || '').trim();
            if (u && p) {
                result.push({
                    user: u,
                    password: p,
                    contractor: contrIdx !== -1 ? (cols[contrIdx] || u).trim() : (u.toUpperCase() === 'PLUZ' ? '*' : u),
                    role: normalizeUserRole(roleIdx !== -1 ? cols[roleIdx] : '', u),
                    estado: estadoIdx !== -1 ? (cols[estadoIdx] || 'activo').trim() : 'activo'
                });
            }
        }
    }
    return result;
}

function splitCsvLine(line) {
    const res = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (char === ',' && !inQuotes) {
            res.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    res.push(current);
    return res.map(s => s.trim().replace(/^"(.*)"$/, '$1'));
}
