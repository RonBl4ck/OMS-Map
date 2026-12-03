// api/config-data.js
// Endpoint Serverless que entrega URLs de Google Sheets de datos y configuraciones públicas sin exponer contraseñas
// Valida roles mediante token stateless HMAC-SHA256 con fallback para retrocompatibilidad

const { verifyAuthToken } = require('./_lib/auth-token');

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
        let user = '';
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

        // Si se proporciona un token válido, usamos el rol, contratista y usuario firmados en el token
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
                if (authResult.payload.user) {
                    user = String(authResult.payload.user).trim();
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

        const isAdmin = role === 'admin';
        const contractorUpper = String(contractor || '').trim().toUpperCase();

        let sheetsUrl = process.env.SHEETS_URL_BASE || process.env.SHEETS_URL || "";
        let sheetsUrlEjecutados = process.env.SHEETS_URL_EJECUTADOS || "";
        let sheetsUrlLlamadas = process.env.SHEETS_URL_LLAMADAS || "";
        let sheetsUrlTecnicos = process.env.SHEETS_URL_TECNICOS || "";
        let sheetsUrlSedCriticas = process.env.SHEETS_URL_SED_CRITICAS || "";
        let sheetsUrlSuministrosImportantes = process.env.SHEETS_URL_SUMINISTROS_IMPORTANTES || "";
        let sheetsUrlSupervisor = process.env.SHEETS_URL_SUPERVISOR || "";
        let sheetsUrlContractorSupervisor = process.env.SHEETS_URL_CONTRACTOR_SUPERVISOR || "";
        let sheetsUrlBitacoraSed = process.env.SHEETS_URL_BITACORA_SED || "";
        let sheetsUrlCreacionOdm = process.env.SHEETS_URL_CREACION_ODM || "";
        let operalogGasUrl = process.env.OPERALOG_GAS_URL || "";

        let enabledList = Object.prototype.hasOwnProperty.call(process.env, 'CONTRACTOR_SUPERVISION_ENABLED')
            ? parseEnabledContractors(process.env.CONTRACTOR_SUPERVISION_ENABLED)
            : null;

        let cartoApiKey = process.env.CARTO_API_KEY || 
                          process.env.CARTO_KEY || 
                          process.env.CARTO_APIKEY || 
                          process.env.CARTODB_API_KEY || 
                          process.env.CARTO_TOKEN || 
                          process.env.CARTO_MAP_KEY || 
                          process.env.CARTO_BASEMAP_KEY || 
                          process.env.CARTO_CLIENT_ID ||
                          process.env.NEXT_PUBLIC_CARTO_API_KEY || 
                          process.env.NEXT_PUBLIC_CARTO_KEY || "";

        // Fallback a config.json si alguna variable no está en process.env
        if (!sheetsUrl || !sheetsUrlEjecutados || !sheetsUrlLlamadas || !sheetsUrlTecnicos || !sheetsUrlSedCriticas || !sheetsUrlSuministrosImportantes || !sheetsUrlSupervisor || !sheetsUrlContractorSupervisor || !sheetsUrlBitacoraSed || !sheetsUrlCreacionOdm || !operalogGasUrl || !cartoApiKey || enabledList === null) {
            const fs = require('fs');
            const path = require('path');
            try {
                const configPath = path.join(process.cwd(), 'config.json');
                if (fs.existsSync(configPath)) {
                    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
                    if (!sheetsUrl && cfg.sheets_url) sheetsUrl = cfg.sheets_url;
                    if (!sheetsUrlEjecutados && cfg.sheets_url_ejecutados) sheetsUrlEjecutados = cfg.sheets_url_ejecutados;
                    if (!sheetsUrlLlamadas && cfg.sheets_url_llamadas) sheetsUrlLlamadas = cfg.sheets_url_llamadas;
                    if (!sheetsUrlTecnicos && cfg.sheets_url_tecnicos) sheetsUrlTecnicos = cfg.sheets_url_tecnicos;
                    if (!sheetsUrlSedCriticas && cfg.sheets_url_sed_criticas) sheetsUrlSedCriticas = cfg.sheets_url_sed_criticas;
                    if (!sheetsUrlSuministrosImportantes && cfg.sheets_url_suministros_importantes) sheetsUrlSuministrosImportantes = cfg.sheets_url_suministros_importantes;
                    if (!sheetsUrlSupervisor && cfg.sheets_url_supervisor) sheetsUrlSupervisor = cfg.sheets_url_supervisor;
                    if (!sheetsUrlContractorSupervisor && cfg.sheets_url_contractor_supervisor) sheetsUrlContractorSupervisor = cfg.sheets_url_contractor_supervisor;
                    if (!sheetsUrlBitacoraSed && cfg.sheets_url_bitacora_sed) sheetsUrlBitacoraSed = cfg.sheets_url_bitacora_sed;
                    if (!sheetsUrlCreacionOdm && cfg.sheets_url_creacion_odm) sheetsUrlCreacionOdm = cfg.sheets_url_creacion_odm;
                    if (!operalogGasUrl && cfg.operalog_gas_url) operalogGasUrl = cfg.operalog_gas_url;
                    if (enabledList === null && Object.prototype.hasOwnProperty.call(cfg, 'contractor_supervision_enabled')) {
                        enabledList = parseEnabledContractors(cfg.contractor_supervision_enabled);
                    }
                    if (!cartoApiKey && (cfg.carto_api_key || cfg.cartoApiKey || cfg.carto_key)) {
                        cartoApiKey = cfg.carto_api_key || cfg.cartoApiKey || cfg.carto_key;
                    }
                }
            } catch (_) {}
        }

        if (enabledList === null) {
            enabledList = ['ALFACO'];
        }

        // Si no hay URL explícita de supervisión pero tenemos la URL base del Spreadsheet tradicional (/d/<ID>/...), derivamos la pestaña SEGUIMIENTO_SUPERVISOR
        // Nota: NO aplica a URLs publicadas (/d/e/2PACX-...) porque retornarían 404 en gviz.
        if (!sheetsUrlSupervisor && sheetsUrl && sheetsUrl.includes('docs.google.com/spreadsheets') && !sheetsUrl.includes('/d/e/')) {
            const match = sheetsUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
            if (match && match[1] !== 'e') {
                sheetsUrlSupervisor = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_SUPERVISOR`;
            }
        }

        if (!sheetsUrlContractorSupervisor && sheetsUrl && sheetsUrl.includes('docs.google.com/spreadsheets') && !sheetsUrl.includes('/d/e/')) {
            const match = sheetsUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
            if (match && match[1] !== 'e') {
                sheetsUrlContractorSupervisor = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA`;
            }
        }

        if (!sheetsUrlSedCriticas) {
            sheetsUrlSedCriticas = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRzHH9n7otRwazt1x3iWe9qDNVHeHBo0oMGM4i9LiO-Y3VM504bgNx7GihLR0Yb81DtqoiLt3QIRrmY/pub?output=csv&single=true&gid=1398943131";
        }

        if (!sheetsUrlSuministrosImportantes) {
            sheetsUrlSuministrosImportantes = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRzHH9n7otRwazt1x3iWe9qDNVHeHBo0oMGM4i9LiO-Y3VM504bgNx7GihLR0Yb81DtqoiLt3QIRrmY/pub?output=csv&single=true&gid=1845027694";
        }

        if (!sheetsUrlSupervisor) {
            sheetsUrlSupervisor = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRzHH9n7otRwazt1x3iWe9qDNVHeHBo0oMGM4i9LiO-Y3VM504bgNx7GihLR0Yb81DtqoiLt3QIRrmY/pub?output=csv&single=true&gid=143086031";
        }

        const contractorSupervisionActive = enabledList.length > 0 && (
            isAdmin || (role === 'contractor' && enabledList.includes(contractorUpper))
        );

        const payload = JSON.stringify({
            sheets_url: sheetsUrl,
            sheets_url_ejecutados: sheetsUrlEjecutados,
            sheets_url_llamadas: isAdmin ? sheetsUrlLlamadas : "",
            sheets_url_tecnicos: sheetsUrlTecnicos,
            sheets_url_sed_criticas: isAdmin ? sheetsUrlSedCriticas : "",
            sheets_url_suministros_importantes: isAdmin ? sheetsUrlSuministrosImportantes : "",
            sheets_url_supervisor: isAdmin ? sheetsUrlSupervisor : "",
            sheets_url_contractor_supervisor: contractorSupervisionActive ? sheetsUrlContractorSupervisor : "",
            contractor_supervision_enabled: isAdmin ? enabledList : (contractorSupervisionActive ? [contractorUpper] : []),
            contractor_supervision_active: contractorSupervisionActive,
            sheets_url_bitacora_sed: isAdmin ? sheetsUrlBitacoraSed : "",
            sheets_url_creacion_odm: isAdmin ? sheetsUrlCreacionOdm : "",
            operalog_gas_url: isAdmin ? operalogGasUrl : "",
            carto_api_key: cartoApiKey
        });

        if (typeof res.status === 'function') return res.status(200).send(payload);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(payload);
    } catch (error) {
        console.error("Error en config-data:", error);
        const payload = JSON.stringify({ success: false, message: 'Error obteniendo configuración' });
        if (typeof res.status === 'function') return res.status(500).send(payload);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(payload);
    }
};
