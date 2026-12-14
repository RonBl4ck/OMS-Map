// api/config-data.js
// Endpoint Serverless que entrega URLs de Google Sheets de datos y configuraciones públicas sin exponer contraseñas
// Valida roles mediante token stateless HMAC-SHA256 con fallback para retrocompatibilidad

const { verifyAuthToken } = require('./_lib/auth-token');
const { buildUserConfigResult } = require('./_lib/config-builder');

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, X-User-Role, X-User-Contractor, Authorization, X-Auth-Token');
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');

    if (req.method === 'OPTIONS') {
        if (typeof res.status === 'function') return res.status(200).end();
        res.writeHead(200);
        return res.end();
    }

    try {
        let role = '';
        let contractor = '';
        let hasValidToken = false;

        // 1. Extraer token de cabecera Authorization o query
        let token = '';
        if (req.headers && req.headers['authorization']) {
            const authHeader = String(req.headers['authorization']).trim();
            if (authHeader.toLowerCase().startsWith('bearer ')) {
                token = authHeader.slice(7).trim();
            } else {
                token = authHeader;
            }
        }
        if (!token && req.query && req.query.token) {
            token = String(req.query.token).trim();
        } else if (!token && req.url && req.url.includes('token=')) {
            try {
                const parsedUrl = new URL(req.url, 'http://localhost');
                token = String(parsedUrl.searchParams.get('token') || '').trim();
            } catch (_) {}
        }
        if (!token && req.headers && req.headers['x-auth-token']) {
            token = String(req.headers['x-auth-token']).trim();
        }

        // Si se proporciona un token válido, usamos el rol y contratista firmados en el token
        if (token) {
            const authResult = verifyAuthToken(token);
            if (authResult.valid && authResult.payload) {
                hasValidToken = true;
                if (authResult.payload.role) {
                    role = String(authResult.payload.role).trim().toLowerCase();
                }
                if (authResult.payload.contractor) {
                    contractor = String(authResult.payload.contractor).trim().toUpperCase();
                }
            }
        }

        // 2. Fallback para retrocompatibilidad con tests existentes si no se suministró token válido
        if (!hasValidToken) {
            try {
                if (req.query && req.query.role) {
                    role = String(req.query.role).trim().toLowerCase();
                } else if (req.url && req.url.includes('?')) {
                    const parsedUrl = new URL(req.url, 'http://localhost');
                    role = String(parsedUrl.searchParams.get('role') || '').trim().toLowerCase();
                }
            } catch (_) {}
            if (!role && req.headers && req.headers['x-user-role']) {
                role = String(req.headers['x-user-role']).trim().toLowerCase();
            }

            try {
                if (req.query && req.query.contractor) {
                    contractor = String(req.query.contractor).trim().toUpperCase();
                } else if (req.url && req.url.includes('?')) {
                    const parsedUrl = new URL(req.url, 'http://localhost');
                    contractor = String(parsedUrl.searchParams.get('contractor') || '').trim().toUpperCase();
                }
            } catch (_) {}
            if (!contractor && req.headers && req.headers['x-user-contractor']) {
                contractor = String(req.headers['x-user-contractor']).trim().toUpperCase();
            }
        }

        const result = buildUserConfigResult({ role, contractor });
        res.setHeader('Cache-Control', 'private, max-age=1800');
        if (typeof res.status === 'function') return res.status(200).send(result.json);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(result.json);
    } catch (error) {
        console.error("Error en config-data:", error);
        const payload = JSON.stringify({ success: false, message: 'Error obteniendo configuración' });
        if (typeof res.status === 'function') return res.status(500).send(payload);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(payload);
    }
};
