const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthToken } = require('../api/_lib/auth-token');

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

function makeFakeHmacToken(payloadObj) {
    const b64 = Buffer.from(JSON.stringify(payloadObj), 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    return `${b64}.fakesig`;
}

function createMockRes() {
    const headers = {};
    let statusCode = 200;
    let rawBody = '';
    return {
        setHeader(k, v) { headers[String(k).toLowerCase()] = v; },
        getHeaders() { return headers; },
        status(code) { statusCode = code; return this; },
        writeHead(code, hdrs) {
            statusCode = code;
            if (hdrs) {
                for (const [k, v] of Object.entries(hdrs)) {
                    headers[String(k).toLowerCase()] = v;
                }
            }
        },
        send(body) { rawBody = typeof body === 'string' ? body : JSON.stringify(body); return this; },
        end(body) { if (body !== undefined) rawBody = typeof body === 'string' ? body : JSON.stringify(body); return this; },
        getStatus() { return statusCode; },
        getJson() { return rawBody ? JSON.parse(rawBody) : null; }
    };
}

test('Nivel B (1): hydrateSessionFromLocalStorage descarta token expirado que quedó en sessionStorage tras F5', () => {
    const prevSession = global.sessionStorage;
    const prevLocal = global.localStorage;
    global.sessionStorage = new MockStorage();
    global.localStorage = new MockStorage();

    try {
        const authMod = require('../assets/js/60-auth.js');
        const expiredTok = makeFakeHmacToken({ user: 'ALFACO', role: 'contractor', exp: Date.now() - 10000 });
        global.sessionStorage.setItem('oms_auth_token', expiredTok);
        global.localStorage.setItem('oms_persisted_session_v1', JSON.stringify({
            token: expiredTok,
            user: 'ALFACO',
            exp: Date.now() - 10000
        }));

        const ok = authMod.hydrateSessionFromLocalStorage();
        assert.equal(ok, false, 'Debe rechazar token vencido en sessionStorage');
        assert.equal(global.sessionStorage.getItem('oms_auth_token'), null);
        assert.equal(global.localStorage.getItem('oms_persisted_session_v1'), null);
    } finally {
        global.sessionStorage = prevSession;
        global.localStorage = prevLocal;
    }
});

test('Nivel B (2): respuesta HTTP 401 en loadContractorLogsLive o closures limpia sesión y frena timer zombi', async () => {
    const prevSession = global.sessionStorage;
    const prevLocal = global.localStorage;
    const prevFetch = global.fetch;
    global.sessionStorage = new MockStorage();
    global.localStorage = new MockStorage();

    const authMod = require('../assets/js/60-auth.js');
    const ContractorSupervisionService = require('../assets/js/services/contractorSupervisionService.js');
    ContractorSupervisionService._resetContractorServiceStateForTests();

    const validLookingTok = makeFakeHmacToken({ user: 'ALFACO', role: 'contractor', exp: Date.now() + 60000 });
    global.sessionStorage.setItem('oms_auth_token', validLookingTok);
    global.sessionStorage.setItem('oms_user_role', 'contractor');
    authMod.persistSessionToLocalStorage({
        token: validLookingTok,
        user: 'ALFACO',
        contractor: 'ALFACO',
        role: 'contractor'
    });
    authMod.startLiveOmsAutoRefresh();

    global.fetch = async () => ({
        ok: false,
        status: 401,
        async json() {
            return { success: false, message: 'Token expirado' };
        }
    });

    try {
        const res = await ContractorSupervisionService.loadContractorLogsLive({ forceRefresh: true });
        assert.equal(res.ok, false);
        assert.equal(res.status, 401);
        assert.equal(global.sessionStorage.getItem('oms_auth_token'), null, '401 debe limpiar oms_auth_token para frenar polling');
        assert.equal(global.localStorage.getItem('oms_persisted_session_v1'), null, '401 debe limpiar sesión persistida');
    } finally {
        authMod.stopLiveOmsAutoRefresh();
        global.fetch = prevFetch;
        global.sessionStorage = prevSession;
        global.localStorage = prevLocal;
    }
});

test('Nivel B (3): saveContractorLog y deleteContractorLog parchean caché local sin invalidarla, y F5 usa cache: reload', async () => {
    const prevSession = global.sessionStorage;
    const prevLocal = global.localStorage;
    const prevFetch = global.fetch;
    const prevActive = global.CONTRACTOR_SUPERVISION_ACTIVE;
    const prevEnabled = global.CONTRACTOR_SUPERVISION_ENABLED;

    global.sessionStorage = new MockStorage();
    global.localStorage = new MockStorage();
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.CONTRACTOR_SUPERVISION_ENABLED = ['ALFACO'];

    const ContractorSupervisionService = require('../assets/js/services/contractorSupervisionService.js');
    ContractorSupervisionService._resetContractorServiceStateForTests();

    global.sessionStorage.setItem('oms_auth_token', 'tok-alfaco-1');
    global.sessionStorage.setItem('oms_user_role', 'contractor');
    global.sessionStorage.setItem('oms_assigned_contractor', 'ALFACO');
    global.sessionStorage.setItem('oms_user_id', 'sup_alfaco');

    let getCalls = 0;
    let lastGetOpts = null;
    let postCalls = 0;

    global.fetch = async (url, opts = {}) => {
        const method = String(opts.method || 'GET').toUpperCase();
        if (method === 'GET') {
            getCalls += 1;
            lastGetOpts = opts;
            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        success: true,
                        liveSupported: true,
                        rows: [
                            { Ticket: 'T-1', Empresa: 'ALFACO', Estado: 'PENDIENTE' },
                            { Ticket: 'T-2', Empresa: 'ALFACO', Estado: 'EN CAMINO' }
                        ]
                    };
                }
            };
        }
        postCalls += 1;
        const body = opts.body ? JSON.parse(opts.body) : {};
        if (body.action === 'delete') {
            return {
                ok: true,
                status: 200,
                async json() {
                    return { success: true, deletedTickets: body.tickets };
                }
            };
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    syncedToSheets: true,
                    entry: {
                        ticket: body.ticket,
                        empresa: 'ALFACO',
                        estado: body.estado,
                        tecnico: body.tecnico || 'JUAN'
                    }
                };
            }
        };
    };

    try {
        // 1. Carga inicial llena caché local (1 GET)
        const initRes = await ContractorSupervisionService.loadContractorLogsLive();
        assert.equal(initRes.ok, true);
        assert.equal(getCalls, 1);

        // 2. Guardar estado (1 POST) -> debe parchear oms_contractor_live_logs_v1 en sitio, NO borrarla
        const saveRes = await ContractorSupervisionService.saveContractorLog({
            ticket: 'T-1',
            estado: 'EN CAMPO',
            tecnico: 'JUAN'
        });
        assert.equal(saveRes.success, true);
        assert.equal(postCalls, 1);

        // 3. Siguiente lectura silenciosa debe servirse desde caché local parcheada (0 GET nuevos)
        const afterSaveLive = await ContractorSupervisionService.loadContractorLogsLive();
        assert.equal(afterSaveLive.fromCache, true);
        assert.equal(getCalls, 1, 'No debe disparar otro GET tras POST porque la caché fue parcheada en sitio');
        const patchedT1 = afterSaveLive.rows.find((r) => (r.Ticket || r.ticket) === 'T-1');
        assert.equal(patchedT1.Estado, 'EN CAMPO');

        // 4. Eliminar T-2 también parchea caché en sitio sin disparar GET
        const delRes = await ContractorSupervisionService.deleteContractorLog('T-2');
        assert.equal(delRes.success, true);
        const afterDelLive = await ContractorSupervisionService.loadContractorLogsLive();
        assert.equal(afterDelLive.fromCache, true);
        assert.equal(getCalls, 1);
        assert.equal(afterDelLive.rows.some((r) => (r.Ticket || r.ticket) === 'T-2'), false);

        // 5. Si el usuario hace F5 (se limpia caché JS/storage pero hay mutación reciente), fetch usa cache: 'reload'
        ContractorSupervisionService.clearContractorLiveLogsClientCache();
        await ContractorSupervisionService.loadContractorLogsLive();
        assert.equal(getCalls, 2);
        assert.equal(lastGetOpts.cache, 'reload', 'Tras mutación reciente, F5 debe saltar caché HTTP del navegador hacia RAM de Vercel');
    } finally {
        ContractorSupervisionService._resetContractorServiceStateForTests();
        global.fetch = prevFetch;
        global.sessionStorage = prevSession;
        global.localStorage = prevLocal;
        global.CONTRACTOR_SUPERVISION_ACTIVE = prevActive;
        global.CONTRACTOR_SUPERVISION_ENABLED = prevEnabled;
    }
});

test('Nivel B (4): GET /api/district-alerts y GET /api/sed-bitacora emiten Cache-Control private, max-age=300 sin force', async () => {
    const alertsHandler = require('../api/district-alerts.js');
    const bitacoraHandler = require('../api/sed-bitacora.js');
    if (typeof alertsHandler._clearDistrictAlertsCache === 'function') alertsHandler._clearDistrictAlertsCache();
    if (typeof bitacoraHandler._clearSedBitacoraCache === 'function') bitacoraHandler._clearSedBitacoraCache();

    const adminToken = createAuthToken({ user: 'PLUZ', role: 'admin', contractor: '*' });
    const prevFetch = global.fetch;
    global.fetch = async () => ({
        ok: true,
        status: 200,
        async json() {
            return { success: true, districts: ['COMAS'], entries: [] };
        }
    });

    try {
        const rAlerts = createMockRes();
        await alertsHandler({
            method: 'GET',
            url: '/api/district-alerts',
            headers: { authorization: `Bearer ${adminToken}` }
        }, rAlerts);
        assert.equal(rAlerts.getStatus(), 200);
        assert.equal(rAlerts.getHeaders()['cache-control'], 'private, max-age=300');

        const rAlertsForce = createMockRes();
        await alertsHandler({
            method: 'GET',
            url: '/api/district-alerts?force=1',
            headers: { authorization: `Bearer ${adminToken}` }
        }, rAlertsForce);
        assert.equal(rAlertsForce.getStatus(), 200);
        assert.equal(rAlertsForce.getHeaders()['cache-control'], 'private, no-cache, no-store, must-revalidate');

        const rBitacora = createMockRes();
        await bitacoraHandler({
            method: 'GET',
            url: '/api/sed-bitacora',
            headers: { authorization: `Bearer ${adminToken}` }
        }, rBitacora);
        assert.equal(rBitacora.getStatus(), 200);
        assert.equal(rBitacora.getHeaders()['cache-control'], 'private, max-age=300');
    } finally {
        global.fetch = prevFetch;
    }
});
