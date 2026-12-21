// api/_lib/config-builder.js
// Constructor unificado y memoizado de configuración pública por rol y contratista.
// Compartido por /api/config-data y /api/login para:
// 1. Evitar lecturas repetidas a disco (fs.existsSync) cuando alguna variable opcional de Vercel está vacía.
// 2. Entregar en /api/login exactamente el mismo contrato completo que /api/config-data, eliminando la invocación extra post-login.

const { readLocalConfig } = require('./local-config');

const DEFAULT_SED_CRITICAS_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRzHH9n7otRwazt1x3iWe9qDNVHeHBo0oMGM4i9LiO-Y3VM504bgNx7GihLR0Yb81DtqoiLt3QIRrmY/pub?output=csv&single=true&gid=1398943131';
const DEFAULT_SUMINISTROS_IMPORTANTES_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRzHH9n7otRwazt1x3iWe9qDNVHeHBo0oMGM4i9LiO-Y3VM504bgNx7GihLR0Yb81DtqoiLt3QIRrmY/pub?output=csv&single=true&gid=1845027694';
const DEFAULT_SUPERVISOR_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRzHH9n7otRwazt1x3iWe9qDNVHeHBo0oMGM4i9LiO-Y3VM504bgNx7GihLR0Yb81DtqoiLt3QIRrmY/pub?output=csv&single=true&gid=143086031';
const DEFAULT_CERRAR_OMS_SPREADSHEET_ID = '1hR3RHiGCnW9sstyz0VFRK41Nez2BIvqxxWwTyYQJjtU';
const DEFAULT_CLOSED_CONTRACTOR_SPREADSHEET_ID = '1aGzQcrE_bRONsWSygQPK_J2wfjoZRz0uZkVIdkupqy0';

const CONFIG_MEMO_TTL_MS = 30 * 1000;
const MAX_MEMO_ENTRIES = 32;
const configMemoCache = new Map(); // cacheKey -> { ts, obj, json }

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

function resolveCartoApiKeyFromEnv() {
    return process.env.CARTO_API_KEY ||
        process.env.CARTO_KEY ||
        process.env.CARTO_APIKEY ||
        process.env.CARTODB_API_KEY ||
        process.env.CARTO_TOKEN ||
        process.env.CARTO_MAP_KEY ||
        process.env.CARTO_BASEMAP_KEY ||
        process.env.CARTO_CLIENT_ID ||
        process.env.NEXT_PUBLIC_CARTO_API_KEY ||
        process.env.NEXT_PUBLIC_CARTO_KEY || '';
}

function buildEnvSignature(cfgRef) {
    const hasEnabledEnv = Object.prototype.hasOwnProperty.call(process.env, 'CONTRACTOR_SUPERVISION_ENABLED');
    return [
        process.env.SHEETS_URL_BASE || process.env.SHEETS_URL || '',
        process.env.SHEETS_URL_EJECUTADOS || '',
        process.env.SHEETS_URL_LLAMADAS || '',
        process.env.SHEETS_URL_TECNICOS || '',
        process.env.SHEETS_URL_SED_CRITICAS || '',
        process.env.SHEETS_URL_SUMINISTROS_IMPORTANTES || '',
        process.env.SHEETS_URL_SUPERVISOR || '',
        process.env.SHEETS_URL_CONTRACTOR_SUPERVISOR || '',
        process.env.SHEETS_URL_BITACORA_SED || '',
        process.env.SHEETS_URL_CREACION_ODM || '',
        process.env.OPERALOG_GAS_URL || '',
        process.env.CERRAR_OMS_SPREADSHEET_ID || '',
        process.env.CLOSED_CONTRACTOR_SPREADSHEET_ID || '',
        hasEnabledEnv ? `1:${process.env.CONTRACTOR_SUPERVISION_ENABLED}` : '0',
        resolveCartoApiKeyFromEnv(),
        cfgRef ? 'cfg:1' : 'cfg:0'
    ].join('|');
}

function buildUserConfigResult({ role = '', contractor = '', cartoApiKeyOverride } = {}) {
    const normRole = String(role || '').trim().toLowerCase();
    const isAdmin = normRole === 'admin';
    const isOca = normRole === 'oca';
    const contractorUpper = String(contractor || '').trim().toUpperCase();
    const cfg = readLocalConfig();

    const sig = buildEnvSignature(cfg);
    const cacheKey = `${normRole}|${(isAdmin || isOca) ? (contractorUpper || '*') : contractorUpper}|${cartoApiKeyOverride !== undefined ? String(cartoApiKeyOverride) : '~'}|${sig}`;
    const now = Date.now();
    const cached = configMemoCache.get(cacheKey);
    if (cached && (now - cached.ts) < CONFIG_MEMO_TTL_MS && !cfg) {
        return cached;
    }

    let sheetsUrl = process.env.SHEETS_URL_BASE || process.env.SHEETS_URL || '';
    let sheetsUrlEjecutados = process.env.SHEETS_URL_EJECUTADOS || '';
    let sheetsUrlLlamadas = process.env.SHEETS_URL_LLAMADAS || '';
    let sheetsUrlTecnicos = process.env.SHEETS_URL_TECNICOS || '';
    let sheetsUrlSedCriticas = process.env.SHEETS_URL_SED_CRITICAS || '';
    let sheetsUrlSuministrosImportantes = process.env.SHEETS_URL_SUMINISTROS_IMPORTANTES || '';
    let sheetsUrlSupervisor = process.env.SHEETS_URL_SUPERVISOR || '';
    let sheetsUrlContractorSupervisor = process.env.SHEETS_URL_CONTRACTOR_SUPERVISOR || '';
    let sheetsUrlBitacoraSed = process.env.SHEETS_URL_BITACORA_SED || '';
    let sheetsUrlCreacionOdm = process.env.SHEETS_URL_CREACION_ODM || '';
    let operalogGasUrl = process.env.OPERALOG_GAS_URL || '';

    let enabledList = Object.prototype.hasOwnProperty.call(process.env, 'CONTRACTOR_SUPERVISION_ENABLED')
        ? parseEnabledContractors(process.env.CONTRACTOR_SUPERVISION_ENABLED)
        : null;

    let cartoApiKey = cartoApiKeyOverride !== undefined
        ? String(cartoApiKeyOverride || '')
        : resolveCartoApiKeyFromEnv();

    if (cfg) {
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

    if (enabledList === null) {
        enabledList = ['ALFACO'];
    }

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
        sheetsUrlSedCriticas = DEFAULT_SED_CRITICAS_URL;
    }
    if (!sheetsUrlSuministrosImportantes) {
        sheetsUrlSuministrosImportantes = DEFAULT_SUMINISTROS_IMPORTANTES_URL;
    }
    if (!sheetsUrlSupervisor) {
        sheetsUrlSupervisor = DEFAULT_SUPERVISOR_URL;
    }

    const contractorTokens = contractorUpper
        ? contractorUpper.split(',').map(s => s.trim()).filter(Boolean)
        : [];
    const matchedEnabledContractors = contractorTokens.filter(c => enabledList.includes(c));
    const isContractorEnabled = normRole === 'contractor' && matchedEnabledContractors.length > 0;

    const contractorSupervisionActive = enabledList.length > 0 && (isAdmin || isContractorEnabled);

    const cerrarOmsId = String(
        process.env.CERRAR_OMS_SPREADSHEET_ID ||
        (cfg && cfg.cerrar_oms_spreadsheet_id) ||
        DEFAULT_CERRAR_OMS_SPREADSHEET_ID
    ).trim();
    const closedContractorId = String(
        process.env.CLOSED_CONTRACTOR_SPREADSHEET_ID ||
        (cfg && cfg.closed_contractor_spreadsheet_id) ||
        DEFAULT_CLOSED_CONTRACTOR_SPREADSHEET_ID
    ).trim();
    const sheetsUrlCierreOms = cerrarOmsId
        ? `https://docs.google.com/spreadsheets/d/${cerrarOmsId}/gviz/tq?tqx=out:csv&sheet=CIERRE_OMS`
        : '';
    const sheetsUrlContractorClosed = closedContractorId
        ? `https://docs.google.com/spreadsheets/d/${closedContractorId}/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA_CERRADOS&tq=select%20B%2CD%2CH`
        : '';

    const obj = {
        sheets_url: sheetsUrl,
        sheets_url_ejecutados: isOca ? '' : sheetsUrlEjecutados,
        sheets_url_llamadas: isAdmin ? sheetsUrlLlamadas : '',
        sheets_url_tecnicos: isOca ? '' : sheetsUrlTecnicos,
        sheets_url_sed_criticas: isAdmin ? sheetsUrlSedCriticas : '',
        sheets_url_suministros_importantes: isAdmin ? sheetsUrlSuministrosImportantes : '',
        sheets_url_supervisor: (isAdmin || isOca) ? sheetsUrlSupervisor : '',
        sheets_url_contractor_supervisor: contractorSupervisionActive ? sheetsUrlContractorSupervisor : '',
        sheets_url_cierre_oms: contractorSupervisionActive ? sheetsUrlCierreOms : '',
        sheets_url_contractor_closed: contractorSupervisionActive ? sheetsUrlContractorClosed : '',
        contractor_supervision_enabled: isAdmin ? enabledList : (contractorSupervisionActive ? matchedEnabledContractors : []),
        contractor_supervision_active: contractorSupervisionActive,
        sheets_url_bitacora_sed: isAdmin ? sheetsUrlBitacoraSed : '',
        sheets_url_creacion_odm: isAdmin ? sheetsUrlCreacionOdm : '',
        operalog_gas_url: isAdmin ? operalogGasUrl : '',
        carto_api_key: cartoApiKey
    };

    const entry = {
        ts: now,
        obj,
        json: JSON.stringify(obj)
    };

    if (!cfg) {
        if (configMemoCache.size >= MAX_MEMO_ENTRIES) {
            const firstKey = configMemoCache.keys().next().value;
            if (firstKey !== undefined) configMemoCache.delete(firstKey);
        }
        configMemoCache.set(cacheKey, entry);
    }

    return entry;
}

function _clearConfigMemoCache() {
    configMemoCache.clear();
}

module.exports = {
    parseEnabledContractors,
    resolveCartoApiKeyFromEnv,
    buildUserConfigResult,
    _clearConfigMemoCache
};
