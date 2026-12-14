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
        getJson() { return rawBody ? JSON.parse(rawBody) : null; }
    };
}

test('Task 1: POST normal (estado en curso) parchea liveLogsCache sin re-consultar GAS y preserva closuresCache; closeOms invalida closuresCache', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();

    const originalFetch = global.fetch;
    let gvizFetches = 0;
    let gasGetFetches = 0;

    global.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.includes('/gviz/tq')) {
            gvizFetches++;
            return { ok: true, status: 200, text: async () => 'Ticket,Empresa\nT1,ALFACO\n' };
        }
        if ((opts.method || 'GET').toUpperCase() === 'GET') {
            if (u.includes('action=get_contractor_closures')) {
                // Simula GAS legacy que aún no soporta closuresSupported
                return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, status: 'OK' }) };
            }
            gasGetFetches++;
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    success: true,
                    liveSupported: true,
                    filteredByEmpresa: 'ALFACO',
                    rows: [{ Ticket: 'T1', Empresa: 'ALFACO', Estado: 'EN RUTA' }]
                })
            };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, message: 'OK' }) };
    };

    try {
        const token = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });

        // 1. Calentar ambos cachés
        const rClosures1 = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status?scope=closures', headers: { authorization: `Bearer ${token}` } }, rClosures1);
        assert.equal(rClosures1.getStatus(), 200);
        assert.equal(gvizFetches, 2);

        const rLive1 = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status', headers: { authorization: `Bearer ${token}` } }, rLive1);
        assert.equal(rLive1.getStatus(), 200);
        assert.equal(gasGetFetches, 1);

        // 2. POST normal (NO es closeOms)
        const rPost = createMockRes();
        await handler({
            method: 'POST',
            url: '/api/update-contractor-status',
            headers: { authorization: `Bearer ${token}` },
            body: { ticket: 'T1', estado: 'EN CAMPO' }
        }, rPost);
        assert.equal(rPost.getStatus(), 200);

        // 3. closuresCache debe seguir caliente (0 fetches gviz nuevos)
        const rClosures2 = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status?scope=closures', headers: { authorization: `Bearer ${token}` } }, rClosures2);
        assert.equal(gvizFetches, 2, 'POST normal no debe invalidar closuresCache');

        // 4. liveLogsCache debe haberse actualizado por patch incremental (0 fetches GAS nuevos) y reflejar el nuevo estado
        const rLive2 = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status', headers: { authorization: `Bearer ${token}` } }, rLive2);
        assert.equal(gasGetFetches, 1, 'POST normal debe parchear liveLogsCache sin re-consultar GAS');
        const patchedRow = (rLive2.getJson().rows || []).find(r => r.Ticket === 'T1');
        assert.equal(patchedRow && patchedRow.Estado, 'EN CAMPO', 'GET debe reflejar el estado parcheado');

        // 5. POST con closeOms=true sí debe invalidar closuresCache
        const rClose = createMockRes();
        await handler({
            method: 'POST',
            url: '/api/update-contractor-status',
            headers: { authorization: `Bearer ${token}` },
            body: {
                ticket: 'T1',
                estado: 'EJECUTADO',
                tecnico: 'JUAN',
                codigo: '01',
                horaRestauracion: '10/12/2026 12:00',
                descargo: 'OK',
                closeOms: true
            }
        }, rClose);
        assert.equal(rClose.getStatus(), 200);

        const rClosures3 = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status?scope=closures', headers: { authorization: `Bearer ${token}` } }, rClosures3);
        assert.equal(gvizFetches, 4, 'POST con closeOms=true sí debe invalidar closuresCache');
    } finally {
        global.fetch = originalFetch;
    }
});

test('Task 2 & 5: shouldLoadContractorLogsInCurrentView y canUseDirectGvizForContractorLogs en 60-auth.js', () => {
    const authMod = require('../assets/js/60-auth.js');
    assert.equal(typeof authMod.shouldLoadContractorLogsInCurrentView, 'function');
    assert.equal(typeof authMod.canUseDirectGvizForContractorLogs, 'function');

    // Task 2
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'calls' }), false);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'creacionOrdenes' }), false);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'technicians' }), false);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'productivity' }), false);

    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'map' }), true);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'contratista' }), true);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: false, activeView: 'tdOms' }), true);

    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: false, forceApiRefresh: false, activeView: 'calls' }), true);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: true, isSilent: true, forceApiRefresh: true, activeView: 'calls' }), true);
    assert.equal(authMod.shouldLoadContractorLogsInCurrentView({ isAdmin: false, isSilent: true, forceApiRefresh: false, activeView: 'productivity' }), true);

    // Task 5
    const gvizUrl = 'https://docs.google.com/spreadsheets/d/1ABC123/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA';
    const pubUrl = 'https://docs.google.com/spreadsheets/d/e/2PACX-xxx/pub?gid=1402435644&single=true&output=csv';
    assert.equal(authMod.canUseDirectGvizForContractorLogs({ isAdmin: true, sheetUrl: gvizUrl }), true);
    assert.equal(authMod.canUseDirectGvizForContractorLogs({ isAdmin: true, sheetUrl: pubUrl }), false);
    assert.equal(authMod.canUseDirectGvizForContractorLogs({ isAdmin: false, sheetUrl: gvizUrl }), false);
    assert.equal(authMod.canUseDirectGvizForContractorLogs({ isAdmin: true, sheetUrl: '' }), false);
});

test('Task 3: config-builder expone URLs gviz de closures solo a admin y las oculta a contractor/oca', () => {
    const { buildUserConfigResult, _clearConfigMemoCache } = require('../api/_lib/config-builder.js');
    _clearConfigMemoCache();

    const adminCfg = buildUserConfigResult({ role: 'admin', contractor: '*' }).obj;
    assert.match(adminCfg.sheets_url_cierre_oms, /\/gviz\/tq\?tqx=out:csv&sheet=CIERRE_OMS$/);
    assert.match(adminCfg.sheets_url_contractor_closed, /\/gviz\/tq\?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA_CERRADOS$/);

    const alfacoCfg = buildUserConfigResult({ role: 'contractor', contractor: 'ALFACO' }).obj;
    assert.equal(alfacoCfg.sheets_url_cierre_oms, '');
    assert.equal(alfacoCfg.sheets_url_contractor_closed, '');

    const ocaCfg = buildUserConfigResult({ role: 'oca', contractor: '*' }).obj;
    assert.equal(ocaCfg.sheets_url_cierre_oms, '');
    assert.equal(ocaCfg.sheets_url_contractor_closed, '');
});

test('Task 3b: loadContractorClosureHistory usa descarga directa gviz/tq para admin sin llamar a Vercel', async () => {
    const authMod = require('../assets/js/60-auth.js');
    const prevFetch = global.fetch;
    const prevSession = global.sessionStorage;
    const prevPapa = global.Papa;
    const prevFlag = global.CONTRACTOR_SUPERVISION_ACTIVE;
    const prevCierreUrl = global.GOOGLE_SHEET_CIERRE_OMS_URL;
    const prevClosedUrl = global.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL;

    const storeMap = new Map([
        ['oms_auth_token', 'tok-admin'],
        ['oms_user_role', 'admin']
    ]);
    global.sessionStorage = {
        getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
        setItem: (k, v) => storeMap.set(k, String(v)),
        removeItem: (k) => storeMap.delete(k)
    };
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.GOOGLE_SHEET_CIERRE_OMS_URL = 'https://docs.google.com/spreadsheets/d/1ABC/gviz/tq?tqx=out:csv&sheet=CIERRE_OMS';
    global.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL = 'https://docs.google.com/spreadsheets/d/1DEF/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA_CERRADOS';
    global.Papa = {
        parse: (text, opts) => {
            if (opts && typeof opts.complete === 'function') {
                opts.complete({ data: [{ Ticket: 'T100', Empresa: 'ALFACO' }] });
            }
        }
    };

    const fetchedUrls = [];
    global.fetch = async (url) => {
        fetchedUrls.push(String(url));
        return { ok: true, status: 200, text: async () => 'Ticket,Empresa\nT100,ALFACO\n' };
    };

    try {
        const res = await authMod.loadContractorClosureHistory({ forceRefresh: true });
        assert.equal(res.success, true);
        assert.equal(res.directGviz, true);
        assert.equal(res.cierreOmsRows.length, 1);
        assert.equal(res.contractorClosedRows.length, 1);
        assert.ok(fetchedUrls.every((u) => u.includes('/gviz/tq')), 'No debe invocar /api/update-contractor-status');
    } finally {
        global.fetch = prevFetch;
        global.sessionStorage = prevSession;
        global.Papa = prevPapa;
        global.CONTRACTOR_SUPERVISION_ACTIVE = prevFlag;
        global.GOOGLE_SHEET_CIERRE_OMS_URL = prevCierreUrl;
        global.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL = prevClosedUrl;
    }
});

test('Task 4: GET live logs y closures de contratista envían ?empresa=ALFACO a GAS y hacen pass-through, con fallback seguro', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();

    const originalFetch = global.fetch;
    const capturedUrls = [];

    global.fetch = async (url) => {
        const u = String(url);
        capturedUrls.push(u);
        if (u.includes('action=get_contractor_logs')) {
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    success: true,
                    liveSupported: true,
                    filteredByEmpresa: 'ALFACO',
                    rows: [{ Ticket: 'T99', Empresa: 'ALFACO', Estado: 'EN CAMPO' }]
                })
            };
        }
        if (u.includes('action=get_contractor_closures')) {
            return {
                ok: true,
                status: 200,
                text: async () => JSON.stringify({
                    success: true,
                    closuresSupported: true,
                    scope: 'closures',
                    filteredByEmpresa: 'ALFACO',
                    cierreOmsRows: [{ Ticket: 'C1', Empresa: 'ALFACO' }],
                    contractorClosedRows: [{ Ticket: 'C2', Empresa: 'ALFACO' }]
                })
            };
        }
        throw new Error('No debería llamar gviz si GAS ya devolvió closuresSupported');
    };

    try {
        const token = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });

        const resLive = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status', headers: { authorization: `Bearer ${token}` } }, resLive);
        assert.equal(resLive.getStatus(), 200);
        assert.ok(capturedUrls.some((u) => u.includes('action=get_contractor_logs') && u.includes('empresa=ALFACO')));
        assert.equal(resLive.getJson().rows[0].Ticket, 'T99');

        const resClosures = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status?scope=closures', headers: { authorization: `Bearer ${token}` } }, resClosures);
        assert.equal(resClosures.getStatus(), 200);
        assert.ok(capturedUrls.some((u) => u.includes('action=get_contractor_closures') && u.includes('empresa=ALFACO')));
        const closuresJson = resClosures.getJson();
        assert.equal(closuresJson.cierreOmsRows.length, 1);
        assert.equal(closuresJson.contractorClosedRows.length, 1);

        // Fallback de seguridad si GAS aún es legacy (sin filteredByEmpresa) -> Node debe filtrar otras empresas
        handler._clearContractorStatusCache();
        global.fetch = async (url) => {
            if (String(url).includes('action=get_contractor_logs')) {
                return {
                    ok: true,
                    status: 200,
                    text: async () => JSON.stringify({
                        success: true,
                        rows: [
                            { Ticket: 'T1', Empresa: 'ALFACO', Estado: 'EN CAMPO' },
                            { Ticket: 'T2', Empresa: 'OTRA_EMPRESA', Estado: 'EN RUTA' }
                        ]
                    })
                };
            }
            return { ok: false, status: 500, text: async () => '' };
        };

        const resLegacy = createMockRes();
        await handler({ method: 'GET', url: '/api/update-contractor-status', headers: { authorization: `Bearer ${token}` } }, resLegacy);
        assert.equal(resLegacy.getStatus(), 200);
        const legacyRows = resLegacy.getJson().rows;
        assert.equal(legacyRows.length, 1);
        assert.equal(legacyRows[0].Ticket, 'T1');
    } finally {
        global.fetch = originalFetch;
    }
});
