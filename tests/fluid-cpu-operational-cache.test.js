const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthToken } = require('../api/_lib/auth-token.js');

function createMockRes() {
    let statusCode = 200;
    let rawBody = null;
    const headers = {};
    return {
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        writeHead(code, h) {
            statusCode = code;
            if (h) Object.assign(headers, h);
        },
        end(data) { rawBody = data; },
        status(code) {
            statusCode = code;
            return {
                send(data) { rawBody = data; },
                end(data) { rawBody = data; }
            };
        },
        getStatus() { return statusCode; },
        getHeaders() { return headers; },
        getJson() { return rawBody ? JSON.parse(rawBody) : null; }
    };
}

function withEnv(overrides, fn) {
    const saved = {};
    for (const key of Object.keys(overrides)) {
        saved[key] = Object.prototype.hasOwnProperty.call(process.env, key)
            ? process.env[key]
            : undefined;
        if (overrides[key] === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = overrides[key];
        }
    }
    return Promise.resolve()
        .then(fn)
        .finally(() => {
            for (const key of Object.keys(overrides)) {
                if (saved[key] === undefined) {
                    delete process.env[key];
                } else {
                    process.env[key] = saved[key];
                }
            }
        });
}

// ---------------------------------------------------------------------------
// 1. api/update-contractor-status.js — Live logs cache & role isolation
// ---------------------------------------------------------------------------

test('update-contractor-status (live logs): 2 consecutive GETs make 1 fetch and isolate ALFACO vs admin from raw cache', async () => {
    const handler = require('../api/update-contractor-status.js');
    assert.equal(typeof handler._clearContractorStatusCache, 'function');
    handler._clearContractorStatusCache();

    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;
    let fetchCount = 0;

    global.fetch = async () => {
        fetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({
                    success: true,
                    rows: [
                        { Ticket: 'LIVE-1', Empresa: 'ALFACO', Estado: 'EN CAMINO' },
                        { Ticket: 'LIVE-2', Empresa: 'COBRA', Estado: 'EJECUTADO' },
                        { Ticket: 'LIVE-3', empresa: ' alfaco ', Estado: 'PENDIENTE' }
                    ]
                });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/fluid-cpu-live/exec'
        }, async () => {
            // 1. Contractor populates cache -> must store raw unfiltered rows, return only ALFACO
            const resContractor = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resContractor);
            assert.equal(resContractor.getStatus(), 200);
            assert.equal(fetchCount, 1);
            assert.deepEqual(
                resContractor.getJson().rows.map((r) => r.Ticket),
                ['LIVE-1', 'LIVE-3']
            );

            // 2. Admin hits same cache -> 0 new fetches, receives ALL companies
            const resAdmin = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${adminToken}` }
            }, resAdmin);
            assert.equal(resAdmin.getStatus(), 200);
            assert.equal(fetchCount, 1, 'Second GET within 45s TTL should reuse raw cache');
            assert.deepEqual(
                resAdmin.getJson().rows.map((r) => r.Ticket),
                ['LIVE-1', 'LIVE-2', 'LIVE-3']
            );

            // 3. Contractor hits again -> still isolated to ALFACO
            const resContractor2 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resContractor2);
            assert.equal(fetchCount, 1);
            assert.deepEqual(
                resContractor2.getJson().rows.map((r) => r.Ticket),
                ['LIVE-1', 'LIVE-3']
            );
        });
    } finally {
        handler._clearContractorStatusCache();
        global.fetch = originalFetch;
    }
});

test('update-contractor-status (live logs): ?force=1 and ?force=true bypass cache', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();

    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;
    let fetchCount = 0;

    global.fetch = async () => {
        fetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({
                    success: true,
                    rows: [{ Ticket: `LIVE-CALL-${fetchCount}`, Empresa: 'ALFACO', Estado: 'EN CAMINO' }]
                });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/fluid-cpu-force/exec'
        }, async () => {
            const res1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${adminToken}` }
            }, res1);
            assert.equal(fetchCount, 1);
            assert.equal(res1.getJson().rows[0].Ticket, 'LIVE-CALL-1');

            const resForce1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?force=1',
                headers: { authorization: `Bearer ${adminToken}` }
            }, resForce1);
            assert.equal(fetchCount, 2, '?force=1 must bypass liveLogsCache');
            assert.equal(resForce1.getJson().rows[0].Ticket, 'LIVE-CALL-2');

            const resForceTrue = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?force=true',
                headers: { authorization: `Bearer ${adminToken}` }
            }, resForceTrue);
            assert.equal(fetchCount, 3, '?force=true must bypass liveLogsCache');
            assert.equal(resForceTrue.getJson().rows[0].Ticket, 'LIVE-CALL-3');
        });
    } finally {
        handler._clearContractorStatusCache();
        global.fetch = originalFetch;
    }
});

test('update-contractor-status: POST upsert and POST delete patch liveLogsCache in memory while preserving closuresCache', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();

    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;
    let liveFetchCount = 0;
    let closureFetchCount = 0;

    global.fetch = async (url, opts) => {
        if (opts && opts.method === 'POST') {
            return {
                ok: true,
                status: 200,
                async text() {
                    return JSON.stringify({ success: true, message: 'OK', deleted: 1 });
                }
            };
        }
        if (String(url).includes('gviz/tq')) {
            closureFetchCount += 1;
            return {
                ok: true,
                status: 200,
                async text() {
                    return `Ticket,Empresa,Estado\nCL-${closureFetchCount},ALFACO,EJECUTADO`;
                }
            };
        }
        if (String(url).includes('action=get_contractor_closures')) {
            return {
                ok: true,
                status: 200,
                async text() {
                    return JSON.stringify({ success: true, status: 'OK' });
                }
            };
        }
        liveFetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({
                    success: true,
                    rows: [{ Ticket: `LV-${liveFetchCount}`, Empresa: 'ALFACO', Estado: 'EN CAMINO' }]
                });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/fluid-cpu-invalidation/exec',
            CERRAR_OMS_SPREADSHEET_ID: 'INV_CIERRE_ID',
            CLOSED_CONTRACTOR_SPREADSHEET_ID: 'INV_CLOSED_ID',
            VERCEL: '1'
        }, async () => {
            // Prime both caches
            const resLive1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resLive1);
            assert.equal(liveFetchCount, 1);

            const resCl1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resCl1);
            assert.equal(closureFetchCount, 2);

            // POST individual upsert must invalidate both caches
            const resUpsert = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: { ticket: 'T-NEW-1', estado: 'EN CAMINO' }
            }, resUpsert);
            assert.equal(resUpsert.getStatus(), 200);

            // Next GETs must serve patched liveLogsCache without extra GAS fetch
            const resLive2 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resLive2);
            assert.equal(liveFetchCount, 1, 'POST upsert must patch liveLogsCache without re-fetching GAS');
            const rows2 = resLive2.getJson().rows || [];
            assert.ok(rows2.some(r => r.Ticket === 'T-NEW-1' && r.Estado === 'EN CAMINO'), 'patched ticket must appear in GET');

            const resCl2 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resCl2);
            assert.equal(closureFetchCount, 2, 'POST upsert normal must preserve closuresCache');

            // POST delete must remove ticket from liveLogsCache without extra GAS fetch while preserving closuresCache
            const resDelete = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: { action: 'delete', ticket: 'T-NEW-1' }
            }, resDelete);
            assert.equal(resDelete.getStatus(), 200);

            const resLive3 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resLive3);
            assert.equal(liveFetchCount, 1, 'POST delete must patch liveLogsCache without re-fetching GAS');
            const rows3 = resLive3.getJson().rows || [];
            assert.ok(!rows3.some(r => r.Ticket === 'T-NEW-1'), 'deleted ticket must be removed from liveLogsCache');

            const resCl3 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resCl3);
            assert.equal(closureFetchCount, 2, 'POST delete must preserve closuresCache');

            // POST with closeOms:true MUST invalidate closuresCache
            const resClose = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    ticket: 'T-NEW-1',
                    estado: 'EJECUTADO',
                    tecnico: 'JUAN',
                    codigo: '01',
                    horaRestauracion: '10/12/2026 12:00',
                    descargo: 'OK',
                    closeOms: true
                }
            }, resClose);
            assert.equal(resClose.getStatus(), 200);

            const resCl4 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resCl4);
            assert.equal(closureFetchCount, 4, 'POST closeOms:true must invalidate closuresCache');
        });
    } finally {
        handler._clearContractorStatusCache();
        global.fetch = originalFetch;
    }
});

// ---------------------------------------------------------------------------
// 2. api/update-contractor-status.js — Closures cache & role isolation
// ---------------------------------------------------------------------------

test('update-contractor-status (scope=closures): 2 GETs make 2 fetches total, force=1 refreshes, ALFACO vs admin isolated', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();

    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;
    let fetchCount = 0;

    global.fetch = async (url) => {
        const u = String(url);
        if (!u.includes('/gviz/tq')) {
            return { ok: false, status: 404, async text() { return ''; } };
        }
        fetchCount += 1;
        if (u.includes('sheet=CIERRE_OMS')) {
            return {
                ok: true,
                status: 200,
                async text() {
                    return [
                        'Ticket,Empresa,Estado',
                        `CIERRE-A-${fetchCount},ALFACO,EJECUTADO`,
                        `CIERRE-C-${fetchCount},CAM,EJECUTADO`
                    ].join('\n');
                }
            };
        }
        return {
            ok: true,
            status: 200,
            async text() {
                return [
                    'Ticket,Contratista,Estado',
                    `HIST-A-${fetchCount},ALFACO,C. CAMPO`,
                    `HIST-D-${fetchCount},DELCROSA,C. CAMPO`
                ].join('\n');
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            CERRAR_OMS_SPREADSHEET_ID: 'CACHE_CIERRE_SHEET',
            CLOSED_CONTRACTOR_SPREADSHEET_ID: 'CACHE_CLOSED_SHEET'
        }, async () => {
            // 1. ALFACO populates closuresCache (2 fetches: 1 per CSV)
            const resAlfaco = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resAlfaco);
            assert.equal(resAlfaco.getStatus(), 200);
            assert.equal(fetchCount, 2);
            assert.equal(resAlfaco.getJson().cierreOmsRows.length, 1);
            assert.equal(resAlfaco.getJson().contractorClosedRows.length, 1);

            // 2. Admin hits same cache (still 2 fetches total, NOT 4) and receives ALL rows
            const resAdmin = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${adminToken}` }
            }, resAdmin);
            assert.equal(resAdmin.getStatus(), 200);
            assert.equal(fetchCount, 2, '2 consecutive closures GETs must make 2 fetches total, not 4');
            assert.equal(resAdmin.getJson().cierreOmsRows.length, 2);
            assert.equal(resAdmin.getJson().contractorClosedRows.length, 2);

            // 3. ?scope=closures&force=1 triggers 2 fresh fetches
            const resForce = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures&force=1',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resForce);
            assert.equal(resForce.getStatus(), 200);
            assert.equal(fetchCount, 4, 'force=1 must trigger 2 fresh CSV fetches');
            assert.equal(resForce.getJson().cierreOmsRows.length, 1);
            assert.equal(resForce.getJson().contractorClosedRows.length, 1);
        });
    } finally {
        handler._clearContractorStatusCache();
        global.fetch = originalFetch;
    }
});

// ---------------------------------------------------------------------------
// 3. api/operalog-turns.js — Adaptive Lima-hour TTL & cache behavior
// ---------------------------------------------------------------------------

test('operalog-turns: _getEffectiveCacheTtlMs returns 5m during 06:00-10:59 Lima and 30m otherwise', () => {
    const handler = require('../api/operalog-turns.js');
    assert.equal(typeof handler._getEffectiveCacheTtlMs, 'function');

    // 08:30 America/Lima = 13:30 UTC
    assert.equal(handler._getEffectiveCacheTtlMs(new Date('2026-12-08T13:30:00Z')), 5 * 60 * 1000);
    // 06:00 America/Lima = 11:00 UTC (lower bound inclusive)
    assert.equal(handler._getEffectiveCacheTtlMs(new Date('2026-12-08T11:00:00Z')), 5 * 60 * 1000);
    // 10:59 America/Lima = 15:59 UTC (upper bound inclusive)
    assert.equal(handler._getEffectiveCacheTtlMs(new Date('2026-12-08T15:59:00Z')), 5 * 60 * 1000);

    // 14:00 America/Lima = 19:00 UTC
    assert.equal(handler._getEffectiveCacheTtlMs(new Date('2026-12-08T19:00:00Z')), 30 * 60 * 1000);
    // 11:00 America/Lima = 16:00 UTC (outside morning window)
    assert.equal(handler._getEffectiveCacheTtlMs(new Date('2026-12-08T16:00:00Z')), 30 * 60 * 1000);
    // 05:59 America/Lima = 10:59 UTC (outside morning window)
    assert.equal(handler._getEffectiveCacheTtlMs(new Date('2026-12-08T10:59:00Z')), 30 * 60 * 1000);
});

test('operalog-turns: consecutive GET reuses cache and ?force=1 bypasses cache', async () => {
    const handler = require('../api/operalog-turns.js');
    handler._clearOperaLogTurnsCache();

    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;
    let fetchCount = 0;

    global.fetch = async () => {
        fetchCount += 1;
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    ok: true,
                    rows: [
                        { tecnico: `TURN_${fetchCount}`, contratista: 'ALFACO' },
                        { tecnico: 'OTHER_CO', contratista: 'COBRA' }
                    ]
                };
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            OPERALOG_GAS_URL: 'https://script.google.com/macros/s/fluid-cpu-operalog/exec'
        }, async () => {
            const res1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-08&grupo=BT',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, res1);
            assert.equal(res1.getStatus(), 200);
            assert.equal(fetchCount, 1);
            assert.deepEqual(res1.getJson().rows.map((r) => r.tecnico), ['TURN_1']);

            const res2 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-08&grupo=BT',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, res2);
            assert.equal(res2.getStatus(), 200);
            assert.equal(fetchCount, 1);
            assert.deepEqual(res2.getJson().rows.map((r) => r.tecnico), ['TURN_1']);

            const resForce = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-08&grupo=BT&force=1',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resForce);
            assert.equal(resForce.getStatus(), 200);
            assert.equal(fetchCount, 2);
            assert.deepEqual(resForce.getJson().rows.map((r) => r.tecnico), ['TURN_2']);
        });
    } finally {
        handler._clearOperaLogTurnsCache();
        global.fetch = originalFetch;
    }
});
