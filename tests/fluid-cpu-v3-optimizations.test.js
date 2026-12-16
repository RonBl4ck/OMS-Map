const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { createAuthToken } = require('../api/_lib/auth-token');
const { invalidateUsersCache } = require('../api/_lib/users-cache');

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

async function withEnv(overrides, fn) {
    const prev = {};
    for (const [k, v] of Object.entries(overrides)) {
        prev[k] = Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined;
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    try {
        return await fn();
    } finally {
        for (const [k, v] of Object.entries(prev)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
}

test('v3: api/login aplica cooldown de 60s al forceRefresh tras múltiples 401 consecutivos', async () => {
    const loginHandler = require('../api/login.js');
    invalidateUsersCache();
    if (typeof loginHandler._clearLoginFailRefreshCooldown === 'function') {
        loginHandler._clearLoginFailRefreshCooldown();
    }

    const originalFetch = global.fetch;
    let sheetFetches = 0;
    global.fetch = async () => {
        sheetFetches += 1;
        return {
            ok: true,
            status: 200,
            async text() {
                return 'Usuario,Password,Rol,Contratista,Estado\nPLUZ,secret-1,admin,*,activo\n';
            }
        };
    };

    try {
        await withEnv({
            SHEETS_URL_USERS: 'https://docs.google.com/spreadsheets/d/e/test-cooldown/pub?output=csv'
        }, async () => {
            // 1. Login exitoso inicial llena el caché (fetch #1)
            const rOk = createMockRes();
            await loginHandler({ method: 'POST', body: { user: 'PLUZ', password: 'secret-1' } }, rOk);
            assert.equal(rOk.getStatus(), 200);
            assert.equal(sheetFetches, 1);

            // 2. Primer 401 desde caché dispara forceRefresh (fetch #2)
            const rFail1 = createMockRes();
            await loginHandler({ method: 'POST', body: { user: 'PLUZ', password: 'wrong-password' } }, rFail1);
            assert.equal(rFail1.getStatus(), 401);
            assert.equal(sheetFetches, 2);

            // 3. Segundo y tercer 401 dentro de 60s NO deben re-descargar Google Sheets
            const rFail2 = createMockRes();
            await loginHandler({ method: 'POST', body: { user: 'PLUZ', password: 'wrong-password-2' } }, rFail2);
            assert.equal(rFail2.getStatus(), 401);

            const rFail3 = createMockRes();
            await loginHandler({ method: 'POST', body: { user: 'PLUZ', password: 'wrong-password-3' } }, rFail3);
            assert.equal(rFail3.getStatus(), 401);

            assert.equal(sheetFetches, 2, 'Cooldown de 60s debe evitar forceRefresh repetidos ante ráfaga de 401');
        });
    } finally {
        invalidateUsersCache();
        if (typeof loginHandler._clearLoginFailRefreshCooldown === 'function') {
            loginHandler._clearLoginFailRefreshCooldown();
        }
        global.fetch = originalFetch;
    }
});

test('v3: api/config-data y api/operalog-turns emiten Cache-Control privado en GET exitosos', async () => {
    const configHandler = require('../api/config-data.js');
    const operalogHandler = require('../api/operalog-turns.js');
    operalogHandler._clearOperaLogTurnsCache();

    const adminToken = createAuthToken({ user: 'PLUZ', role: 'admin', contractor: '*' });
    const resCfg = createMockRes();
    await configHandler({
        method: 'GET',
        url: '/api/config-data?role=admin',
        headers: { authorization: `Bearer ${adminToken}` }
    }, resCfg);
    assert.equal(resCfg.getStatus(), 200);
    assert.equal(resCfg.getHeaders()['cache-control'], 'private, max-age=1800');

    const originalFetch = global.fetch;
    global.fetch = async () => ({
        ok: true,
        status: 200,
        async text() {
            return JSON.stringify({ ok: true, rows: [{ nombres: 'JUAN', contratista: 'ALFACO' }] });
        }
    });

    try {
        await withEnv({
            OPERALOG_GAS_URL: 'https://script.google.com/macros/s/test-operalog-cc/exec',
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO'
        }, async () => {
            const resNormal = createMockRes();
            await operalogHandler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-14&grupo=BT',
                headers: { authorization: `Bearer ${adminToken}` }
            }, resNormal);
            assert.equal(resNormal.getStatus(), 200);
            assert.equal(resNormal.getHeaders()['cache-control'], 'private, max-age=300');

            const resForce = createMockRes();
            await operalogHandler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-14&grupo=BT&force=1',
                headers: { authorization: `Bearer ${adminToken}` }
            }, resForce);
            assert.equal(resForce.getStatus(), 200);
            assert.equal(resForce.getHeaders()['cache-control'], 'private, no-cache, no-store, must-revalidate');
        });
    } finally {
        operalogHandler._clearOperaLogTurnsCache();
        global.fetch = originalFetch;
    }
});

test('v3: refreshLiveOmsData preserva caché de sed-layers y sed-bitacora y 60-auth.js usa TTL 6h para config-data', async () => {
    const authJsPath = path.join(__dirname, '..', 'assets', 'js', '60-auth.js');
    const authCode = fs.readFileSync(authJsPath, 'utf8');

    assert.match(authCode, /const\s+CONFIG_DATA_CACHE_TTL_MS\s*=\s*6\s*\*\s*60\s*\*\s*60\s*\*\s*1000\s*;/);
    assert.match(authCode, /const\s+CONTRACTOR_CLOSURES_CACHE_TTL_MS\s*=\s*20\s*\*\s*60\s*\*\s*1000\s*;/);

    const store = new Map([
        ['oms_seds_criticas_csv', 'x'],
        ['oms_supervisor_csv', 'x'],
        ['oms_contractor_supervisor_csv', 'x'],
        ['oms_contractor_live_logs_v1', 'x'],
        ['oms_contractor_closures_v1', 'x'],
        ['oms_sed_bitacora_cache_v1', 'keep-bitacora'],
        ['oms_config_data_sed_layers', 'keep-layers']
    ]);
    const prevSession = global.sessionStorage;
    const prevLoadData = global.loadData;
    global.sessionStorage = {
        getItem: (k) => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
    };
    global.loadData = async () => {};

    try {
        const authMod = require('../assets/js/60-auth.js');
        await authMod.refreshLiveOmsData({ silent: false });
        assert.equal(store.get('oms_sed_bitacora_cache_v1'), 'keep-bitacora', 'refreshLiveOmsData no debe borrar caché de bitácora SED');
        assert.equal(store.get('oms_config_data_sed_layers'), 'keep-layers', 'refreshLiveOmsData no debe borrar caché de capas SED');
        assert.equal(store.has('oms_contractor_live_logs_v1'), false, 'refreshLiveOmsData manual sí debe limpiar caché de logs en vivo');
    } finally {
        global.sessionStorage = prevSession;
        global.loadData = prevLoadData;
    }
});

test('v3: update-contractor-status emite Cache-Control private max-age=300 en closures y max-age=120 en live sin force (no-store con force=1)', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();

    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;

    global.fetch = async (url) => {
        const u = String(url);
        if (u.includes('action=get_contractor_closures')) {
            return {
                ok: true,
                status: 200,
                async text() {
                    return JSON.stringify({
                        success: true,
                        closuresSupported: true,
                        filteredByEmpresa: 'ALFACO',
                        cierreOmsRows: [{ Ticket: 'C-1', Empresa: 'ALFACO' }],
                        contractorClosedRows: []
                    });
                }
            };
        }
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({
                    success: true,
                    liveSupported: true,
                    filteredByEmpresa: 'ALFACO',
                    rows: [{ Ticket: 'L-1', Empresa: 'ALFACO', Estado: 'EN CAMINO' }]
                });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-cc-closures/exec'
        }, async () => {
            const rClosures1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, rClosures1);
            assert.equal(rClosures1.getStatus(), 200);
            assert.equal(rClosures1.getHeaders()['cache-control'], 'private, max-age=300');

            // Hit de caché en closures también mantiene private, max-age=300
            const rClosures2 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, rClosures2);
            assert.equal(rClosures2.getStatus(), 200);
            assert.equal(rClosures2.getHeaders()['cache-control'], 'private, max-age=300');

            // ?force=1 en closures mantiene no-store
            const rClosuresForce = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures&force=1',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, rClosuresForce);
            assert.equal(rClosuresForce.getStatus(), 200);
            assert.equal(rClosuresForce.getHeaders()['cache-control'], 'private, no-cache, no-store, must-revalidate');

            // scope=live sin force emite private, max-age=120; con force=1 mantiene no-store
            const rLive = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, rLive);
            assert.equal(rLive.getStatus(), 200);
            assert.equal(rLive.getHeaders()['cache-control'], 'private, max-age=120');

            const rLiveForce = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?force=1',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, rLiveForce);
            assert.equal(rLiveForce.getStatus(), 200);
            assert.equal(rLiveForce.getHeaders()['cache-control'], 'private, no-cache, no-store, must-revalidate');
        });
    } finally {
        handler._clearContractorStatusCache();
        global.fetch = originalFetch;
    }
});

test('v3: loadContractorClosureHistory usa caché en RAM (20m) incluso si sessionStorage.setItem falla por cuota', async () => {
    const prevSession = global.sessionStorage;
    const prevFetch = global.fetch;
    const prevActive = global.CONTRACTOR_SUPERVISION_ACTIVE;

    const sessionMap = new Map([
        ['oms_auth_token', 'tok-ram-test'],
        ['oms_user_role', 'contractor']
    ]);
    global.sessionStorage = {
        getItem: (k) => sessionMap.has(k) ? sessionMap.get(k) : null,
        setItem: () => { throw new Error('QuotaExceededError'); },
        removeItem: (k) => sessionMap.delete(k)
    };
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;

    let apiCalls = 0;
    global.fetch = async () => {
        apiCalls += 1;
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    cierreOmsRows: [{ Ticket: 'T-RAM-1' }],
                    contractorClosedRows: [{ Ticket: 'T-RAM-2' }]
                };
            }
        };
    };

    try {
        const authMod = require('../assets/js/60-auth.js');
        if (typeof authMod._clearContractorClosuresMemCache === 'function') {
            authMod._clearContractorClosuresMemCache();
        }

        const res1 = await authMod.loadContractorClosureHistory();
        assert.equal(res1.success, true);
        assert.equal(apiCalls, 1);

        // Segunda llamada sin forceRefresh debe usar RAM aunque sessionStorage falló
        const res2 = await authMod.loadContractorClosureHistory();
        assert.equal(res2.success, true);
        assert.equal(res2.fromCache, true);
        assert.equal(apiCalls, 1, 'Caché en RAM debe evitar segunda llamada a /api/update-contractor-status?scope=closures');
    } finally {
        const authMod = require('../assets/js/60-auth.js');
        if (typeof authMod._clearContractorClosuresMemCache === 'function') {
            authMod._clearContractorClosuresMemCache();
        }
        global.sessionStorage = prevSession;
        global.fetch = prevFetch;
        global.CONTRACTOR_SUPERVISION_ACTIVE = prevActive;
    }
});
