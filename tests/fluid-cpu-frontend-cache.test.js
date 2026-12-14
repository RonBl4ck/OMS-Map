const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const authJsPath = path.join(ROOT, 'assets', 'js', '60-auth.js');
const navJsPath = path.join(ROOT, 'assets', 'js', '50-navigation.js');
const authJsCode = fs.readFileSync(authJsPath, 'utf8');
const navJsCode = fs.readFileSync(navJsPath, 'utf8');

class MockStorage {
    constructor() {
        this.store = new Map();
    }
    getItem(key) {
        return this.store.has(key) ? this.store.get(key) : null;
    }
    setItem(key, value) {
        this.store.set(key, String(value));
    }
    removeItem(key) {
        this.store.delete(key);
    }
    clear() {
        this.store.clear();
    }
}

global.sessionStorage = new MockStorage();
global.localStorage = new MockStorage();

const authModule = require('../assets/js/60-auth.js');
const ContractorSupervisionService = require('../assets/js/services/contractorSupervisionService.js');
const OperaLogService = require('../assets/js/services/operalogService.js');

function makeFakeHmacToken(payloadObj) {
    const b64 = Buffer.from(JSON.stringify(payloadObj), 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    return `${b64}.fakesig`;
}

test('hydrateSessionFromLocalStorage restores valid non-expired session and discards expired session', () => {
    assert.equal(typeof authModule.persistSessionToLocalStorage, 'function');
    assert.equal(typeof authModule.hydrateSessionFromLocalStorage, 'function');
    assert.equal(typeof authModule.clearPersistedSession, 'function');

    // 1. Valid non-expired session
    global.sessionStorage.clear();
    global.localStorage.clear();
    const validExp = Date.now() + 3600 * 1000;
    const validToken = makeFakeHmacToken({ user: 'PLUZ', role: 'admin', exp: validExp });

    authModule.persistSessionToLocalStorage({
        token: validToken,
        user: 'PLUZ',
        contractor: '*',
        role: 'admin',
        cartoApiKey: 'carto-123'
    });

    assert.equal(global.sessionStorage.getItem('oms_auth_token'), null);
    const restored = authModule.hydrateSessionFromLocalStorage();
    assert.equal(restored, true);
    assert.equal(global.sessionStorage.getItem('oms_auth_token'), validToken);
    assert.equal(global.sessionStorage.getItem('oms_user_id'), 'PLUZ');
    assert.equal(global.sessionStorage.getItem('oms_assigned_contractor'), '*');
    assert.equal(global.sessionStorage.getItem('oms_user_role'), 'admin');
    assert.equal(global.sessionStorage.getItem('oms_carto_key'), 'carto-123');

    // 2. Expired session is discarded and returns false
    global.sessionStorage.clear();
    global.localStorage.clear();
    const expiredToken = makeFakeHmacToken({ user: 'PLUZ', role: 'admin', exp: Date.now() - 5000 });
    authModule.persistSessionToLocalStorage({
        token: expiredToken,
        user: 'PLUZ',
        contractor: '*',
        role: 'admin'
    });

    const expiredResult = authModule.hydrateSessionFromLocalStorage();
    assert.equal(expiredResult, false);
    assert.equal(global.sessionStorage.getItem('oms_auth_token'), null);
    assert.equal(global.localStorage.getItem('oms_persisted_session_v1'), null);
});

test('clearPersistedSession removes persisted session from localStorage', () => {
    global.sessionStorage.clear();
    global.localStorage.clear();
    const validToken = makeFakeHmacToken({ user: 'ALFACO', role: 'contractor', exp: Date.now() + 60000 });
    authModule.persistSessionToLocalStorage({
        token: validToken,
        user: 'ALFACO',
        contractor: 'ALFACO',
        role: 'contractor'
    });
    assert.ok(global.localStorage.getItem('oms_persisted_session_v1'));

    authModule.clearPersistedSession();
    assert.equal(global.localStorage.getItem('oms_persisted_session_v1'), null);
});

test('loadContractorClosureHistory caches for 10 min and bypasses with forceRefresh=true', async () => {
    const origFetch = global.fetch;
    const origActive = global.CONTRACTOR_SUPERVISION_ACTIVE;
    const requestedUrls = [];

    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.sessionStorage.clear();
    global.sessionStorage.setItem('oms_auth_token', 'tok-closures');

    global.fetch = async (url) => {
        requestedUrls.push(String(url));
        return {
            ok: true,
            json: async () => ({
                success: true,
                cierreOmsRows: [{ Ticket: 'T-10' }],
                contractorClosedRows: [{ Ticket: 'T-20' }]
            })
        };
    };

    try {
        // First call -> hits network
        const res1 = await globalThis.loadContractorClosureHistory();
        assert.equal(res1.success, true);
        assert.equal(requestedUrls.length, 1);
        assert.equal(requestedUrls[0], '/api/update-contractor-status?scope=closures');

        // Second call within 10 min -> uses cache, does NOT hit network
        const res2 = await globalThis.loadContractorClosureHistory({ forceRefresh: false });
        assert.equal(res2.success, true);
        assert.equal(res2.cierreOmsRows.length, 1);
        assert.equal(res2.contractorClosedRows.length, 1);
        assert.equal(requestedUrls.length, 1, 'Should serve closures from session cache');

        // Third call with forceRefresh: true -> bypasses cache and appends &force=1
        const res3 = await globalThis.loadContractorClosureHistory({ forceRefresh: true });
        assert.equal(res3.success, true);
        assert.equal(requestedUrls.length, 2);
        assert.equal(requestedUrls[1], '/api/update-contractor-status?scope=closures&force=1');
    } finally {
        global.fetch = origFetch;
        global.CONTRACTOR_SUPERVISION_ACTIVE = origActive;
    }
});

test('ContractorSupervisionService.loadContractorLogsLive appends ?force=1 when forceRefresh=true', async () => {
    const origFetch = global.fetch;
    const requestedUrls = [];

    global.sessionStorage.clear();
    global.sessionStorage.setItem('oms_auth_token', 'tok-live');

    global.fetch = async (url) => {
        requestedUrls.push(String(url));
        return {
            ok: true,
            json: async () => ({
                success: true,
                liveSupported: true,
                rows: []
            })
        };
    };

    try {
        await ContractorSupervisionService.loadContractorLogsLive();
        await ContractorSupervisionService.loadContractorLogsLive({ forceRefresh: true });

        assert.equal(requestedUrls[0], '/api/update-contractor-status');
        assert.equal(requestedUrls[1], '/api/update-contractor-status?force=1');
    } finally {
        global.fetch = origFetch;
    }
});

test('Adaptive Lima-hour TTL returns 15 min during 06:00-10:59 Lima and 45 min during 11:00-05:59 Lima', () => {
    assert.equal(typeof ContractorSupervisionService.getOperaLogClientCacheTtlMs, 'function');
    assert.equal(typeof OperaLogService.getOperaLogClientCacheTtlMs, 'function');

    const lima0830 = new Date('2026-12-08T13:30:00Z'); // 08:30 America/Lima
    const lima1400 = new Date('2026-12-08T19:00:00Z'); // 14:00 America/Lima
    const lima0559 = new Date('2026-12-08T10:59:00Z'); // 05:59 America/Lima
    const lima1100 = new Date('2026-12-08T16:00:00Z'); // 11:00 America/Lima

    assert.equal(ContractorSupervisionService.getOperaLogClientCacheTtlMs(lima0830), 15 * 60 * 1000);
    assert.equal(ContractorSupervisionService.getOperaLogClientCacheTtlMs(lima1400), 45 * 60 * 1000);
    assert.equal(ContractorSupervisionService.getOperaLogClientCacheTtlMs(lima0559), 45 * 60 * 1000);
    assert.equal(ContractorSupervisionService.getOperaLogClientCacheTtlMs(lima1100), 45 * 60 * 1000);

    assert.equal(OperaLogService.getOperaLogClientCacheTtlMs(lima0830), 15 * 60 * 1000);
    assert.equal(OperaLogService.getOperaLogClientCacheTtlMs(lima1400), 45 * 60 * 1000);
    assert.equal(OperaLogService.getOperaLogClientCacheTtlMs(lima0559), 45 * 60 * 1000);
    assert.equal(OperaLogService.getOperaLogClientCacheTtlMs(lima1100), 45 * 60 * 1000);
});

test('50-navigation.js lazy-loads contractor closures in showContratistaView', () => {
    const startIdx = navJsCode.indexOf('function showContratistaView()');
    assert.ok(startIdx >= 0, 'showContratistaView must exist in 50-navigation.js');
    const nextIdx = navJsCode.indexOf("selectPrimaryView('map');", startIdx);
    const fnBody = navJsCode.slice(startIdx, nextIdx > startIdx ? nextIdx : startIdx + 900);
    assert.match(fnBody, /loadContractorClosureHistory\s*\(\s*\{\s*forceRefresh:\s*false\s*\}\s*\)/,
        'showContratistaView should lazy-load contractor closure history with forceRefresh: false');
});

test('60-auth.js uses 45-min SED_LAYERS_CACHE_TTL_MS and skips background OperaLog/closures/SedBitacora during silent: true', async () => {
    assert.match(authJsCode, /const\s+SED_LAYERS_CACHE_TTL_MS\s*=\s*45\s*\*\s*60\s*\*\s*1000\s*;/);
    assert.match(authJsCode, /getSessionCache\s*\(\s*['"]oms_config_data_sed_layers['"]\s*,\s*SED_LAYERS_CACHE_TTL_MS\s*\)/);

    const origFetch = global.fetch;
    const origPapa = global.Papa;
    const origContractorSvc = global.ContractorSupervisionService;
    const origOperaLogSvc = global.OperaLogService;
    const origSedBitacoraSvc = global.SedBitacoraService;

    global.GOOGLE_SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/123/pub?output=csv';
    global.GOOGLE_SHEET_EJECUTADOS_URL = '';
    global.GOOGLE_SHEET_LLAMADAS_URL = '';
    global.GOOGLE_SHEET_TECNICOS_URL = '';
    global.GOOGLE_SHEET_SED_CRITICAS_URL = '';
    global.GOOGLE_SHEET_SUMINISTROS_IMPORTANTES_URL = '';
    global.GOOGLE_SHEET_SUPERVISOR_URL = '';
    global.GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL = '';
    global.GOOGLE_SHEET_CREACION_ODM_URL = '';
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.CONTRACTOR_SUPERVISION_ENABLED = ['ALFACO'];

    let operaLogAdminCalls = [];
    let sedBitacoraCalls = 0;
    let liveLogsOpts = [];
    let closureFetches = 0;

    global.OperaLogService = {
        loadTodayTurns: async (force) => {
            operaLogAdminCalls.push(force);
            return { ok: true, rows: [] };
        }
    };
    global.SedBitacoraService = {
        loadSedBitacoraFromApi: async () => {
            sedBitacoraCalls++;
            return { ok: true, entries: [] };
        },
        setSedBitacoraEntries: () => {}
    };
    global.ContractorSupervisionService = {
        loadContractorOperaLogTurns: async () => ({ ok: true, rows: [] }),
        loadContractorLogsLive: async (opts) => {
            liveLogsOpts.push(opts);
            return { ok: true, liveSupported: true, rows: [] };
        },
        buildContractorMapFromRows: () => {}
    };
    global.Papa = {
        parse: (_input, opts) => {
            if (opts && typeof opts.complete === 'function') {
                opts.complete({ data: [] });
            }
        }
    };
    global.fetch = async (url) => {
        const u = String(url);
        if (u.includes('scope=closures')) {
            closureFetches++;
            return { ok: true, json: async () => ({ success: true, cierreOmsRows: [], contractorClosedRows: [] }) };
        }
        if (u.includes('/api/sed-layers')) {
            return { ok: true, json: async () => ({ layers: [] }) };
        }
        return {
            ok: true,
            json: async () => ({
                sheets_url: 'https://docs.google.com/spreadsheets/d/123/pub?output=csv',
                contractor_supervision_active: true,
                contractor_supervision_enabled: ['ALFACO'],
                sheets_url_contractor_supervisor: 'https://example.com/contractor-csv',
                sheets_url_suministros_importantes: 'https://example.com/sum-csv',
                operalog_gas_url: 'https://script.google.com/macros/s/test/exec',
                sheets_url_creacion_odm: 'https://example.com/odm-csv'
            }),
            text: async () => ''
        };
    };

    try {
        global.sessionStorage.clear();
        global.localStorage.clear();
        global.sessionStorage.setItem('oms_user_role', 'admin');
        global.sessionStorage.setItem('oms_auth_token', 'tok-admin');

        // Silent auto-refresh: must NOT call OperaLog, closures, or SedBitacora
        await authModule.loadData({ silent: true, forceApiRefresh: false });
        assert.equal(operaLogAdminCalls.length, 0, 'Silent refresh must skip OperaLogService.loadTodayTurns');
        assert.equal(sedBitacoraCalls, 0, 'Silent refresh must skip SedBitacoraService.loadSedBitacoraFromApi');
        assert.equal(closureFetches, 0, 'Silent refresh outside contratista view must skip closures fetch');
        assert.deepEqual(liveLogsOpts[0], { forceRefresh: false });

        // Manual refresh: forceApiRefresh=true calls OperaLog(true), SedBitacora, closures(force=1), liveLogs({forceRefresh:true})
        await authModule.loadData({ silent: false, forceApiRefresh: true });
        assert.deepEqual(operaLogAdminCalls, [true], 'Manual refresh must call OperaLogService.loadTodayTurns(true)');
        assert.equal(sedBitacoraCalls, 1, 'Manual refresh must call SedBitacoraService.loadSedBitacoraFromApi');
        assert.equal(closureFetches, 1, 'Manual refresh must fetch closures');
        assert.deepEqual(liveLogsOpts[1], { forceRefresh: true });
    } finally {
        global.fetch = origFetch;
        global.Papa = origPapa;
        global.ContractorSupervisionService = origContractorSvc;
        global.OperaLogService = origOperaLogSvc;
        global.SedBitacoraService = origSedBitacoraSvc;
    }
});
