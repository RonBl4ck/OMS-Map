const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const authJsPath = path.join(__dirname, '..', 'assets', 'js', '60-auth.js');
const authJsCode = fs.readFileSync(authJsPath, 'utf8');

// Mock simple de sessionStorage para tests en Node.js
class MockSessionStorage {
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

// Configurar global sessionStorage antes de cargar el módulo
global.sessionStorage = new MockSessionStorage();

const authModule = require('../assets/js/60-auth.js');

test('60-auth.js define o exporta funciones utilitarias y mapa global', () => {
    // Verificación estática en el código fuente
    assert.match(authJsCode, /function\s+getSessionCache\s*\(/, 'Debe definir getSessionCache');
    assert.match(authJsCode, /function\s+setSessionCache\s*\(/, 'Debe definir setSessionCache');
    assert.match(authJsCode, /async\s+function\s+fetchWithTimeout\s*\(/, 'Debe definir fetchWithTimeout');
    assert.match(authJsCode, /function\s+rebuildOmsTicketIndex\s*\(/, 'Debe definir rebuildOmsTicketIndex');
    assert.match(authJsCode, /window\.omsRecordsByTicketMap\s*=/, 'Debe declarar omsRecordsByTicketMap');

    // Verificación en exportaciones del módulo
    assert.equal(typeof authModule.getSessionCache, 'function', 'getSessionCache debe ser función');
    assert.equal(typeof authModule.setSessionCache, 'function', 'setSessionCache debe ser función');
    assert.equal(typeof authModule.fetchWithTimeout, 'function', 'fetchWithTimeout debe ser función');
    assert.equal(typeof authModule.rebuildOmsTicketIndex, 'function', 'rebuildOmsTicketIndex debe ser función');
});

test('omsRecordsByTicketMap es un Map y está disponible globalmente', () => {
    assert.ok(authModule.omsRecordsByTicketMap instanceof Map, 'omsRecordsByTicketMap debe ser una instancia de Map');
    assert.ok(globalThis.omsRecordsByTicketMap instanceof Map, 'globalThis.omsRecordsByTicketMap debe ser una instancia de Map');
});

test('loadData implementa carga paralela con Promise.allSettled', () => {
    assert.match(authJsCode, /Promise\.allSettled\s*\(\s*\[\s*sedsCriticasPromise\s*,\s*supervisorPromise\s*\]\s*\)/, 
        'loadData debe descargar SEDS_CRITICAS y SEGUIMIENTO_SUPERVISOR en paralelo con Promise.allSettled');
    assert.match(authJsCode, /getSessionCache\s*\(\s*['"]oms_config_data_['"]/,
        'loadData debe revisar el caché de config antes de invocar la Serverless function');
    assert.match(authJsCode, /rebuildOmsTicketIndex\s*\(\s*\)/,
        'loadData debe invocar rebuildOmsTicketIndex tras parsear los registros');
});

test('Caché con TTL: getSessionCache y setSessionCache gestionan expiración y errores', async () => {
    global.sessionStorage.clear();

    const testData = { role: 'admin', sheets_url: 'https://example.com/sheet' };
    authModule.setSessionCache('test_cfg', testData);

    // Recuperar antes del TTL
    const cached = authModule.getSessionCache('test_cfg', 1000);
    assert.deepEqual(cached, testData, 'Debe retornar los datos cacheados correctamente');

    // Simular expiración de TTL de 10ms
    await new Promise(r => setTimeout(r, 20));
    const expired = authModule.getSessionCache('test_cfg', 10);
    assert.equal(expired, null, 'Debe retornar null cuando el TTL ha expirado');

    // Manejo de JSON corrupto sin lanzar error
    global.sessionStorage.setItem('corrupt_key', '{not_valid_json');
    assert.equal(authModule.getSessionCache('corrupt_key', 5000), null, 'Debe manejar JSON malformado devolviendo null');
});

test('fetchWithTimeout cancela petición cuando se excede timeoutMs', async () => {
    // Simular un fetch que tarda 100ms pero con timeout de 20ms
    const slowFetch = (url, opts) => new Promise((resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
        });
    });

    const origFetch = global.fetch;
    global.fetch = slowFetch;

    try {
        await assert.rejects(
            async () => {
                await authModule.fetchWithTimeout('https://fake-endpoint.com', {}, 25);
            },
            { name: 'TimeoutError' },
            'fetchWithTimeout debe lanzar TimeoutError si excede el tiempo límite'
        );
    } finally {
        global.fetch = origFetch;
    }
});

test('rebuildOmsTicketIndex indexa tickets por ticket, caso, nro_caso e incidencia en O(1)', () => {
    global.tdOmsRecords = [
        { ticket: '1001', caso: 'C-200', nro_caso: 'NC-300', incidencia: 'INC-400', falla: 'BT' },
        { Ticket: '1002', Caso: 'C-201', Nro_Caso: 'NC-301', Incidencia: 'INC-401', falla: 'MT' }
    ];
    global.ejecutadosRecords = [
        { nro_ticket: '5001', nro_caso: 'NC-700', incidencia: 'INC-800', empresa: 'LARI' }
    ];
    global.llamadasRecords = [
        { ticket: '9001', caso: 'C-900', incidencia: 'INC-999' }
    ];

    authModule.rebuildOmsTicketIndex();
    const map = authModule.omsRecordsByTicketMap;

    // Búsqueda O(1) exacta y lowercase
    assert.ok(map.has('1001'), 'Debe indexar ticket 1001');
    assert.ok(map.has('c-200'), 'Debe indexar caso C-200 en lowercase');
    assert.ok(map.has('NC-300'), 'Debe indexar nro_caso NC-300');
    assert.ok(map.has('INC-400'), 'Debe indexar incidencia INC-400');

    assert.equal(map.get('1001').falla, 'BT');
    assert.equal(map.get('NC-301').falla, 'MT');
    assert.equal(map.get('5001').empresa, 'LARI');
    assert.equal(map.get('INC-999').ticket, '9001');
});

test('handleLogin guarda data.config en sesión si viene en la respuesta', async () => {
    global.sessionStorage.clear();

    const origFetch = global.fetch;
    global.fetch = async (url, opts) => {
        return {
            ok: true,
            json: async () => ({
                success: true,
                user: 'ADMIN_TEST',
                contractor: '*',
                role: 'admin',
                config: { sheets_url: 'https://test-sheet.com' }
            })
        };
    };

    try {
        await authModule.handleLogin('ADMIN_TEST', 'secret');
        const cachedConfig = authModule.getSessionCache('oms_config_data_admin', 15 * 60 * 1000);
        assert.deepEqual(cachedConfig, { sheets_url: 'https://test-sheet.com' }, 
            'handleLogin debe cachear data.config bajo oms_config_data_admin');
    } finally {
        global.fetch = origFetch;
    }
});

test('loadData invalida oms_contractor_supervisor_csv y oms_supervisor_csv una sola vez en recarga F5 (reload)', async () => {
    const origPerformance = global.performance;
    const origFetch = global.fetch;
    const origPapa = global.Papa;

    global.GOOGLE_SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/123/pub?output=csv';
    global.GOOGLE_SHEET_EJECUTADOS_URL = '';
    global.GOOGLE_SHEET_LLAMADAS_URL = '';
    global.GOOGLE_SHEET_TECNICOS_URL = '';
    global.GOOGLE_SHEET_SED_CRITICAS_URL = '';
    global.GOOGLE_SHEET_SUMINISTROS_IMPORTANTES_URL = '';
    global.GOOGLE_SHEET_SUPERVISOR_URL = '';
    global.GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL = '';
    global.GOOGLE_SHEET_CREACION_ODM_URL = '';
    global.CONTRACTOR_SUPERVISION_ACTIVE = false;
    global.CONTRACTOR_SUPERVISION_ENABLED = [];

    global.Papa = {
        parse: (_input, opts) => {
            if (opts && typeof opts.complete === 'function') {
                opts.complete({ data: [] });
            }
        }
    };
    global.fetch = async () => ({
        ok: true,
        json: async () => ({
            sheets_url: 'https://docs.google.com/spreadsheets/d/123/pub?output=csv',
            contractor_supervision_active: false,
            contractor_supervision_enabled: []
        }),
        text: async () => ''
    });

    try {
        // 1) Normal navigation ('navigate') must NOT clear caches
        if (typeof authModule._resetReloadCacheFlagForTests === 'function') {
            authModule._resetReloadCacheFlagForTests();
        }
        global.performance = {
            getEntriesByType: (type) => (type === 'navigation' ? [{ type: 'navigate' }] : [])
        };
        assert.equal(authModule.isPageReloadNavigation(), false);
        global.sessionStorage.clear();
        global.sessionStorage.setItem('oms_user_role', 'contractor');
        global.sessionStorage.setItem('oms_contractor_supervisor_csv', 'cached_contractor_csv');
        global.sessionStorage.setItem('oms_supervisor_csv', 'cached_pluz_csv');

        await authModule.loadData();
        assert.equal(global.sessionStorage.getItem('oms_contractor_supervisor_csv'), 'cached_contractor_csv');
        assert.equal(global.sessionStorage.getItem('oms_supervisor_csv'), 'cached_pluz_csv');

        // 2) Reload ('reload') clears both caches on the first loadData() call, but NOT on the second call
        if (typeof authModule._resetReloadCacheFlagForTests === 'function') {
            authModule._resetReloadCacheFlagForTests();
        }
        global.performance = {
            getEntriesByType: (type) => (type === 'navigation' ? [{ type: 'reload' }] : [])
        };
        assert.equal(authModule.isPageReloadNavigation(), true);

        await authModule.loadData();
        assert.equal(global.sessionStorage.getItem('oms_contractor_supervisor_csv'), null, 'Reload must clear oms_contractor_supervisor_csv');
        assert.equal(global.sessionStorage.getItem('oms_supervisor_csv'), null, 'Reload must clear oms_supervisor_csv');

        // Repopulate and call loadData() again in same page lifecycle -> must NOT clear again
        global.sessionStorage.setItem('oms_contractor_supervisor_csv', 'fresh_in_session');
        global.sessionStorage.setItem('oms_supervisor_csv', 'fresh_pluz_in_session');
        await authModule.loadData();
        assert.equal(global.sessionStorage.getItem('oms_contractor_supervisor_csv'), 'fresh_in_session');
        assert.equal(global.sessionStorage.getItem('oms_supervisor_csv'), 'fresh_pluz_in_session');
    } finally {
        global.performance = origPerformance;
        global.fetch = origFetch;
        global.Papa = origPapa;
    }
});

test('loadData precarga OperaLog para contratista y prioriza loadContractorLogsLive sobre CSV público', async () => {
    const origFetch = global.fetch;
    const origPapa = global.Papa;
    const origSvc = global.ContractorSupervisionService;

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

    let preloadCalledWith = null;
    let liveCalls = 0;
    let csvFetches = 0;
    let liveSupportedResponse = true;

    global.ContractorSupervisionService = {
        loadContractorOperaLogTurns: async (force) => {
            preloadCalledWith = force;
            return { ok: true, rows: [] };
        },
        loadContractorLogsLive: async () => {
            liveCalls++;
            if (liveSupportedResponse) {
                return { ok: true, liveSupported: true, rows: [{ Ticket: 'T-1' }] };
            }
            return { ok: false, liveSupported: false, rows: [] };
        },
        buildContractorMapFromRows: () => {}
    };

    global.Papa = {
        parse: (_input, opts) => {
            if (opts && typeof opts.complete === 'function') {
                opts.complete({ data: [{ Ticket: 'CSV-1' }] });
            }
        }
    };

    global.fetch = async (url) => {
        if (String(url).includes('contractor-csv-sheet')) {
            csvFetches++;
            return { ok: true, text: async () => 'Ticket\nCSV-1' };
        }
        return {
            ok: true,
            json: async () => ({
                sheets_url: 'https://docs.google.com/spreadsheets/d/123/pub?output=csv',
                contractor_supervision_active: true,
                contractor_supervision_enabled: ['ALFACO'],
                sheets_url_contractor_supervisor: 'https://example.com/contractor-csv-sheet'
            }),
            text: async () => ''
        };
    };

    try {
        global.sessionStorage.clear();
        global.sessionStorage.setItem('oms_user_role', 'contractor');
        global.sessionStorage.setItem('oms_assigned_contractor', 'ALFACO');

        // Case 1: Live read supported -> skips stale CSV fetch AND preloads OperaLog turns
        await authModule.loadData();
        assert.equal(preloadCalledWith, false, 'Should preload OperaLog turns with forceRefresh=false for contractor');
        assert.equal(liveCalls, 1);
        assert.equal(csvFetches, 0, 'Must skip CSV fetch when loadContractorLogsLive succeeds');

        // Case 2: Live read unsupported -> falls back seamlessly to CSV fetch
        liveSupportedResponse = false;
        await authModule.loadData();
        assert.equal(liveCalls, 2);
        assert.equal(csvFetches, 1, 'Must fall back to CSV fetch when live read is unsupported');
    } finally {
        global.fetch = origFetch;
        global.Papa = origPapa;
        global.ContractorSupervisionService = origSvc;
    }
});
