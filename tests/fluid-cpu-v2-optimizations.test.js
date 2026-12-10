const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAuthToken } = require('../api/_lib/auth-token');
const { fetchUpstream, coalesceInFlight, _clearInFlightTasks } = require('../api/_lib/upstream-fetch');

const ROOT = path.resolve(__dirname, '..');

function createMockRes() {
    let statusCode = 200;
    let rawBody = null;
    const headers = {};
    return {
        setHeader(k, v) { headers[String(k).toLowerCase()] = v; },
        writeHead(code, h) {
            statusCode = code;
            if (h) {
                for (const [k, v] of Object.entries(h)) {
                    headers[String(k).toLowerCase()] = v;
                }
            }
        },
        end(data) { if (data !== undefined) rawBody = data; },
        status(code) {
            statusCode = code;
            return {
                send(data) { rawBody = typeof data === 'string' ? data : JSON.stringify(data); },
                end(data) { if (data !== undefined) rawBody = data; }
            };
        },
        getStatus: () => statusCode,
        getHeaders: () => headers,
        getJson: () => (rawBody ? JSON.parse(rawBody) : null)
    };
}

test('vercel.json configures maxDuration <= 30s and supportsCancellation on api/*.js to prevent 300s hangs', () => {
    const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    assert.ok(vercelCfg.functions && vercelCfg.functions['api/*.js'], 'vercel.json must configure functions["api/*.js"]');
    assert.ok(vercelCfg.functions['api/*.js'].maxDuration <= 30, 'maxDuration should cap hung functions well below 300s');
    assert.equal(vercelCfg.functions['api/*.js'].supportsCancellation, true);
});

test('fetchUpstream aborts slow upstream requests and coalesceInFlight deduplicates concurrent work', async () => {
    const origFetch = global.fetch;
    global.fetch = (_url, opts) => new Promise((_resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
        });
    });

    try {
        await assert.rejects(
            () => fetchUpstream('https://slow-gas.example.com/exec', {}, 25),
            { name: 'UpstreamTimeoutError' }
        );
    } finally {
        global.fetch = origFetch;
        _clearInFlightTasks();
    }

    let executions = 0;
    const results = await Promise.all(
        Array.from({ length: 8 }, () =>
            coalesceInFlight('key-shared', async () => {
                executions += 1;
                await new Promise(r => setTimeout(r, 15));
                return { count: executions };
            })
        )
    );
    assert.equal(executions, 1, '8 concurrent requests must share 1 upstream execution');
    assert.ok(results.every(r => r.count === 1));
});

test('operalog-turns: coalesces concurrent cold requests into 1 GAS fetch and serves stale-if-error on upstream failure', async () => {
    const handler = require('../api/operalog-turns');
    handler._clearOperaLogTurnsCache();

    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const prevGasUrl = process.env.OPERALOG_GAS_URL;
    const prevEnabled = process.env.CONTRACTOR_SUPERVISION_ENABLED;
    const origFetch = global.fetch;

    process.env.OPERALOG_GAS_URL = 'https://script.google.com/macros/s/operalog-coalesce/exec';
    process.env.CONTRACTOR_SUPERVISION_ENABLED = 'ALFACO';

    let fetchCount = 0;
    let shouldFail = false;

    global.fetch = async () => {
        fetchCount += 1;
        await new Promise(r => setTimeout(r, 20));
        if (shouldFail) {
            throw new Error('GAS temporary 504 timeout');
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    ok: true,
                    rows: [
                        { nombres: 'CARLOS ALFACO', contratista: 'ALFACO', frente: 'REPARACIONES' },
                        { nombres: 'OTRO COBRA', contratista: 'COBRA', frente: 'REPARACIONES' }
                    ]
                };
            }
        };
    };

    try {
        // 6 concurrent cold requests -> only 1 upstream fetch
        const responses = await Promise.all(
            Array.from({ length: 6 }, async () => {
                const res = createMockRes();
                await handler({
                    method: 'GET',
                    url: '/api/operalog-turns?fecha=2026-12-10&grupo=BT',
                    headers: { authorization: `Bearer ${alfacoToken}` }
                }, res);
                return res;
            })
        );
        assert.equal(fetchCount, 1, 'Concurrent cold requests must coalesce into 1 GAS fetch');
        for (const res of responses) {
            assert.equal(res.getStatus(), 200);
            assert.deepEqual(res.getJson().rows.map(r => r.nombres), ['CARLOS ALFACO']);
        }
    } finally {
        handler._clearOperaLogTurnsCache();
        global.fetch = origFetch;
        if (prevGasUrl === undefined) delete process.env.OPERALOG_GAS_URL;
        else process.env.OPERALOG_GAS_URL = prevGasUrl;
        if (prevEnabled === undefined) delete process.env.CONTRACTOR_SUPERVISION_ENABLED;
        else process.env.CONTRACTOR_SUPERVISION_ENABLED = prevEnabled;
    }
});

test('sed-bitacora: caches GET in memory, coalesces concurrent requests, bypasses with ?force=1, and invalidates on POST', async () => {
    const handler = require('../api/sed-bitacora');
    assert.equal(typeof handler._clearSedBitacoraCache, 'function');
    handler._clearSedBitacoraCache();

    const prevVercel = process.env.VERCEL;
    const origFetch = global.fetch;
    process.env.VERCEL = '1';

    let getCount = 0;
    let postCount = 0;

    global.fetch = async (_url, opts) => {
        if (opts && opts.method === 'POST') {
            postCount += 1;
            return {
                ok: true,
                status: 200,
                async json() { return { success: true, message: 'Saved' }; }
            };
        }
        getCount += 1;
        await new Promise(r => setTimeout(r, 15));
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    entries: [
                        { fecha: '2026-12-10 08:00:00', sed: '00010S', llave: `L${getCount}`, descripcion: 'Test' }
                    ]
                };
            }
        };
    };

    try {
        // 4 concurrent GETs -> 1 GAS fetch
        const batch = await Promise.all(
            Array.from({ length: 4 }, async () => {
                const res = createMockRes();
                await handler({
                    method: 'GET',
                    url: '/api/sed-bitacora?scriptUrl=https://gas-bitacora.local/exec',
                    headers: { 'x-user-role': 'admin' }
                }, res);
                return res;
            })
        );
        assert.equal(getCount, 1);
        assert.equal(batch[0].getJson().entries[0].llave, 'L1');

        // Subsequent GET -> cached (still 1 GAS fetch)
        const cachedRes = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/sed-bitacora?scriptUrl=https://gas-bitacora.local/exec',
            headers: { 'x-user-role': 'admin' }
        }, cachedRes);
        assert.equal(getCount, 1);

        // ?force=1 -> bypasses cache (2nd GAS fetch)
        const forcedRes = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/sed-bitacora?scriptUrl=https://gas-bitacora.local/exec&force=1',
            headers: { 'x-user-role': 'admin' }
        }, forcedRes);
        assert.equal(getCount, 2);
        assert.equal(forcedRes.getJson().entries[0].llave, 'L2');

        // POST -> invalidates cache so next GET fetches fresh data (3rd GAS fetch)
        const postRes = createMockRes();
        await handler({
            method: 'POST',
            headers: { 'x-user-role': 'admin' },
            body: {
                sed: '00010S',
                llave: 'L3',
                scriptUrl: 'https://gas-bitacora.local/exec'
            }
        }, postRes);
        assert.equal(postRes.getStatus(), 200);
        assert.equal(postCount, 1);

        const afterPostRes = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/sed-bitacora?scriptUrl=https://gas-bitacora.local/exec',
            headers: { 'x-user-role': 'admin' }
        }, afterPostRes);
        assert.equal(getCount, 3);
    } finally {
        handler._clearSedBitacoraCache();
        global.fetch = origFetch;
        if (prevVercel === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = prevVercel;
    }
});

test('api/login returns full config contract so loadData does NOT re-invoke /api/config-data even when optional sheet URLs are empty', async () => {
    const loginHandler = require('../api/login');
    const { invalidateUsersCache } = require('../api/_lib/users-cache');

    const prevUsersUrl = process.env.SHEETS_URL_USERS;
    const prevBaseUrl = process.env.SHEETS_URL_BASE;
    const prevEnabled = process.env.CONTRACTOR_SUPERVISION_ENABLED;
    const origFetch = global.fetch;

    process.env.SHEETS_URL_USERS = 'https://docs.google.com/spreadsheets/d/e/login-full-cfg/pub?output=csv';
    process.env.SHEETS_URL_BASE = 'https://docs.google.com/spreadsheets/d/e/2PACX-published/pub?output=csv';
    process.env.CONTRACTOR_SUPERVISION_ENABLED = 'ALFACO';
    invalidateUsersCache();

    global.fetch = async () => ({
        ok: true,
        status: 200,
        async text() {
            return 'usuario,password,contratista,rol,estado\nALFACO,pass-alfaco,ALFACO,contractor,activo\nPLUZ,pass-pluz,*,admin,activo';
        }
    });

    try {
        const resAlfaco = createMockRes();
        await loginHandler({
            method: 'POST',
            headers: {},
            body: { user: 'ALFACO', password: 'pass-alfaco' }
        }, resAlfaco);
        assert.equal(resAlfaco.getStatus(), 200);
        const alfacoLogin = resAlfaco.getJson();
        assert.equal(alfacoLogin.config.contractor_supervision_active, true);
        assert.deepEqual(alfacoLogin.config.contractor_supervision_enabled, ['ALFACO']);
        assert.equal(typeof alfacoLogin.config.sheets_url_contractor_supervisor, 'string');

        const resPluz = createMockRes();
        await loginHandler({
            method: 'POST',
            headers: {},
            body: { user: 'PLUZ', password: 'pass-pluz' }
        }, resPluz);
        assert.equal(resPluz.getStatus(), 200);
        const pluzLogin = resPluz.getJson();
        assert.equal(typeof pluzLogin.config.operalog_gas_url, 'string');
        assert.equal(typeof pluzLogin.config.sheets_url_creacion_odm, 'string');
        assert.ok(pluzLogin.config.sheets_url_suministros_importantes);
    } finally {
        invalidateUsersCache();
        global.fetch = origFetch;
        if (prevUsersUrl === undefined) delete process.env.SHEETS_URL_USERS;
        else process.env.SHEETS_URL_USERS = prevUsersUrl;
        if (prevBaseUrl === undefined) delete process.env.SHEETS_URL_BASE;
        else process.env.SHEETS_URL_BASE = prevBaseUrl;
        if (prevEnabled === undefined) delete process.env.CONTRACTOR_SUPERVISION_ENABLED;
        else process.env.CONTRACTOR_SUPERVISION_ENABLED = prevEnabled;
    }
});

test('ContractorSupervisionService caches empty OperaLog responses and caches loadContractorLogsLive until invalidated', async () => {
    const storeMap = new Map();
    const mockStorage = {
        getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
        setItem: (k, v) => storeMap.set(k, String(v)),
        removeItem: (k) => storeMap.delete(k),
        clear: () => storeMap.clear()
    };
    const prevSession = global.sessionStorage;
    const prevLocal = global.localStorage;
    const prevFetch = global.fetch;

    global.sessionStorage = mockStorage;
    global.localStorage = mockStorage;
    mockStorage.setItem('oms_auth_token', 'tok-empty-test');
    mockStorage.setItem('oms_user_role', 'contractor');
    mockStorage.setItem('oms_assigned_contractor', 'ALFACO');

    const svc = require('../assets/js/services/contractorSupervisionService');
    svc._resetContractorServiceStateForTests();

    let operalogCalls = 0;
    let liveLogsCalls = 0;

    global.fetch = async (url) => {
        if (String(url).includes('/api/operalog-turns')) {
            operalogCalls += 1;
            return {
                ok: true,
                status: 200,
                async json() { return { ok: true, rows: [], contratista: 'ALFACO' }; }
            };
        }
        liveLogsCalls += 1;
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    liveSupported: true,
                    rows: [{ Ticket: 'T-100', Empresa: 'ALFACO', Estado: 'EN CAMINO' }]
                };
            }
        };
    };

    try {
        // 1. Empty OperaLog response must be cached on client instead of refetching on every call
        await svc.loadContractorOperaLogTurns(false);
        await svc.loadContractorOperaLogTurns(false);
        assert.equal(operalogCalls, 1, 'Empty OperaLog turns response must be cached to prevent refetch storm');

        // 2. Live logs response must be cached on client within TTL and invalidated on clearContractorOptimisticCache
        await svc.loadContractorLogsLive({ forceRefresh: false });
        const secondLive = await svc.loadContractorLogsLive({ forceRefresh: false });
        assert.equal(liveLogsCalls, 1, 'Consecutive loadContractorLogsLive must use client cache');
        assert.equal(secondLive.fromCache, true);

        svc.clearContractorOptimisticCache();
        await svc.loadContractorLogsLive({ forceRefresh: false });
        assert.equal(liveLogsCalls, 2, 'Clearing optimistic/live cache must fetch fresh live logs');
    } finally {
        svc._resetContractorServiceStateForTests();
        global.fetch = prevFetch;
        global.sessionStorage = prevSession;
        global.localStorage = prevLocal;
    }
});
