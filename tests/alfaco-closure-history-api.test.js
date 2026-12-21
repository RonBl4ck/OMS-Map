const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthToken } = require('../api/_lib/auth-token.js');
const { createStore, attachGlobalBindings } = require('../assets/js/state/store.js');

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

test('closures scope: contratista ALFACO recibe SOLO filas ALFACO de CIERRE_OMS y SEGUIMIENTO_CONTRATISTA_CERRADOS (CAM y DELCROSA excluidos)', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'alfaco' });
    const originalFetch = global.fetch;
    const fetchedUrls = [];

    const cierreOmsCsv = [
        'Fecha_Hora,Ticket,Empresa,Estado,Tecnico,Codigo,Hora_Restauracion,Descargo',
        '2026-12-04 08:15:00,2640001,ALFACO,EJECUTADO,JUAN PEREZ,C-10,2026-12-04 08:10:00,Normalizado BT',
        '2026-12-04 09:00:00,2640002,CAM,EJECUTADO,PEDRO RUIZ,C-11,2026-12-04 08:55:00,Cambio fusible',
        '2026-12-04 10:30:00,2640003,DELCROSA,C. CAMPO,MARIA LOPEZ,C-12,2026-12-04 10:20:00,Reconexión',
        '2026-12-04 11:00:00,2640004, alfaco ,C. CAMPO,LUIS DIAZ,C-13,2026-12-04 10:50:00,Cierre en campo'
    ].join('\r\n');

    const closedContractorCsv = [
        'Fecha_Cierre,Ticket,Contratista,Estado,Tecnico,Descargo',
        '04/12/2026 12:00:00,2640010,ALFACO,EJECUTADO,CARLOS VERA,Reposición acometida',
        '04/12/2026 12:30:00,2640011,CAM,EJECUTADO,ANA TORRES,Trabajo CAM',
        '04/12/2026 13:00:00,2640012,DELCROSA,EJECUTADO,JOSE CRUZ,Trabajo DELCROSA'
    ].join('\n');

    global.fetch = async (url) => {
        fetchedUrls.push(url);
        if (url.includes('sheet=CIERRE_OMS')) {
            return { ok: true, status: 200, async text() { return cierreOmsCsv; } };
        }
        if (url.includes('sheet=SEGUIMIENTO_CONTRATISTA_CERRADOS')) {
            return { ok: true, status: 200, async text() { return closedContractorCsv; } };
        }
        return { ok: false, status: 404, async text() { return ''; } };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            CERRAR_OMS_SPREADSHEET_ID: 'TEST_CIERRE_SHEET_ID',
            CLOSED_CONTRACTOR_SPREADSHEET_ID: 'TEST_CLOSED_SHEET_ID'
        }, async () => {
            // 1) Via req.url query string
            const resUrl = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resUrl);

            assert.equal(resUrl.getStatus(), 200);
            const body = resUrl.getJson();
            assert.equal(body.success, true);
            assert.equal(body.scope, 'closures');
            assert.equal(body.cierreOmsRows.length, 2);
            assert.deepEqual(body.cierreOmsRows.map(r => r.Ticket), ['2640001', '2640004']);
            assert.equal(body.contractorClosedRows.length, 1);
            assert.deepEqual(body.contractorClosedRows.map(r => r.Ticket), ['2640010']);

            const gvizUrls = fetchedUrls.filter(u => u.includes('/gviz/tq'));
            assert.equal(gvizUrls.length, 2);
            assert.ok(gvizUrls.some(u => u === 'https://docs.google.com/spreadsheets/d/TEST_CIERRE_SHEET_ID/gviz/tq?tqx=out:csv&sheet=CIERRE_OMS'));
            assert.ok(gvizUrls.some(u => u === 'https://docs.google.com/spreadsheets/d/TEST_CLOSED_SHEET_ID/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA_CERRADOS&tq=select%20B%2CD%2CH'));

            // 2) Via req.query.scope
            const resQuery = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status',
                query: { scope: 'closures' },
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resQuery);

            assert.equal(resQuery.getStatus(), 200);
            const bodyQuery = resQuery.getJson();
            assert.equal(bodyQuery.scope, 'closures');
            assert.equal(bodyQuery.cierreOmsRows.length, 2);
            assert.equal(bodyQuery.contractorClosedRows.length, 1);
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('closures scope: admin recibe todas las filas sin filtrar por empresa', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;

    const cierreOmsCsv = [
        'Ticket,Empresa,Estado',
        '2640101,ALFACO,EJECUTADO',
        '2640102,CAM,EJECUTADO',
        '2640103,DELCROSA,C. CAMPO'
    ].join('\n');

    const closedContractorCsv = [
        'Ticket,Empresa,Estado',
        '2640201,ALFACO,EJECUTADO',
        '2640202,DELCROSA,EJECUTADO'
    ].join('\n');

    global.fetch = async (url) => {
        if (url.includes('sheet=CIERRE_OMS')) {
            return { ok: true, status: 200, async text() { return cierreOmsCsv; } };
        }
        return { ok: true, status: 200, async text() { return closedContractorCsv; } };
    };

    try {
        await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
            const res = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${adminToken}` }
            }, res);

            assert.equal(res.getStatus(), 200);
            const body = res.getJson();
            assert.equal(body.success, true);
            assert.equal(body.scope, 'closures');
            assert.equal(body.cierreOmsRows.length, 3);
            assert.equal(body.contractorClosedRows.length, 2);
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('closures scope: contratista NO habilitado recibe 403 y sin token recibe 401', async () => {
    const handler = require('../api/update-contractor-status.js');
    const cobraToken = createAuthToken({ user: 'sup_cobra', role: 'contractor', contractor: 'COBRA' });
    const camToken = createAuthToken({ user: 'sup_cam', role: 'contractor', contractor: 'CAM' });

    const res401 = createMockRes();
    await handler({
        method: 'GET',
        url: '/api/update-contractor-status?scope=closures',
        headers: {}
    }, res401);
    assert.equal(res401.getStatus(), 401);

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
        const resCobra = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/update-contractor-status?scope=closures',
            headers: { authorization: `Bearer ${cobraToken}` }
        }, resCobra);
        assert.equal(resCobra.getStatus(), 403);
        assert.equal(resCobra.getJson().success, false);

        const resCam = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/update-contractor-status?scope=closures',
            headers: { authorization: `Bearer ${camToken}` }
        }, resCam);
        assert.equal(resCam.getStatus(), 403);
        assert.equal(resCam.getJson().success, false);
    });
});

test('closures scope: parser CSV RFC-4180 maneja BOM, comas, comillas escapadas, saltos de línea en Descargo y fechas mixtas', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;

    const cierreOmsCsv =
        '\uFEFFFecha_Hora,Ticket,Empresa,Hora_Restauracion,Descargo\r\n' +
        '2026-12-04 14:22:10,2650001,ALFACO,2026-12-04 14:15:00,"Se cambió fusible ""Tipo K"", se revisó fase R, S y T.\nCliente conforme."\r\n' +
        '04/12/2026 16:05:30,2650002,ALFACO,04/12/2026 15:58:00,"Trabajo en poste #4, tablero ""A"", sin novedad"\r\n' +
        '04/12/2026 17:00:00,2650003,CAM,04/12/2026 16:50:00,"Otro contratista, ignorar"\r\n';

    const closedContractorCsv =
        '\uFEFFFecha_Hora,Ticket,Empresa,Hora_Restauracion,Descargo\n' +
        '04/12/2026 18:10:05,2650010,ALFACO,2026-12-04 18:00:00,"Cerrado OK, ""verificado"" en sitio"\n';

    global.fetch = async (url) => {
        if (url.includes('sheet=CIERRE_OMS')) {
            return { ok: true, status: 200, async text() { return cierreOmsCsv; } };
        }
        return { ok: true, status: 200, async text() { return closedContractorCsv; } };
    };

    try {
        await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
            const res = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, res);

            assert.equal(res.getStatus(), 200);
            const body = res.getJson();
            assert.equal(body.cierreOmsRows.length, 2);

            assert.equal(body.cierreOmsRows[0].Fecha_Hora, '2026-12-04 14:22:10');
            assert.equal(body.cierreOmsRows[0].Hora_Restauracion, '2026-12-04 14:15:00');
            assert.equal(
                body.cierreOmsRows[0].Descargo,
                'Se cambió fusible "Tipo K", se revisó fase R, S y T.\nCliente conforme.'
            );

            assert.equal(body.cierreOmsRows[1].Fecha_Hora, '04/12/2026 16:05:30');
            assert.equal(body.cierreOmsRows[1].Hora_Restauracion, '04/12/2026 15:58:00');
            assert.equal(
                body.cierreOmsRows[1].Descargo,
                'Trabajo en poste #4, tablero "A", sin novedad'
            );

            assert.equal(body.contractorClosedRows.length, 1);
            assert.equal(body.contractorClosedRows[0].Fecha_Hora, '04/12/2026 18:10:05');
            assert.equal(body.contractorClosedRows[0].Hora_Restauracion, '2026-12-04 18:00:00');
            assert.equal(body.contractorClosedRows[0].Descargo, 'Cerrado OK, "verificado" en sitio');
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('closures scope: resiliencia cuando una hoja falla (error red, non-OK o HTML) retorna 200 con [] para la hoja fallida y filas válidas para la otra', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;

    const validClosedCsv = [
        'Ticket,Empresa,Estado',
        '2660001,ALFACO,EJECUTADO',
        '2660002,CAM,EJECUTADO'
    ].join('\n');

    // Escenario A: CIERRE_OMS lanza error de red, CERRADOS responde válido
    global.fetch = async (url) => {
        if (url.includes('sheet=CIERRE_OMS')) {
            throw new Error('Network timeout');
        }
        return { ok: true, status: 200, async text() { return validClosedCsv; } };
    };

    try {
        await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
            const resNet = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resNet);

            assert.equal(resNet.getStatus(), 200);
            const bodyNet = resNet.getJson();
            assert.equal(bodyNet.success, true);
            assert.equal(bodyNet.scope, 'closures');
            assert.deepEqual(bodyNet.cierreOmsRows, []);
            assert.equal(bodyNet.contractorClosedRows.length, 1);
            assert.equal(bodyNet.contractorClosedRows[0].Ticket, '2660001');

            // Escenario B: CIERRE_OMS responde HTML (p. ej. login Google) y CERRADOS responde HTTP 500
            handler._clearContractorStatusCache();
            global.fetch = async (url) => {
                if (url.includes('sheet=CIERRE_OMS')) {
                    return { ok: true, status: 200, async text() { return '<!DOCTYPE html><html><body>Sign in</body></html>'; } };
                }
                return { ok: false, status: 500, async text() { return 'Internal Error'; } };
            };

            const resHtml = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/update-contractor-status?scope=closures',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resHtml);

            assert.equal(resHtml.getStatus(), 200);
            const bodyHtml = resHtml.getJson();
            assert.equal(bodyHtml.success, true);
            assert.equal(bodyHtml.scope, 'closures');
            assert.deepEqual(bodyHtml.cierreOmsRows, []);
            assert.deepEqual(bodyHtml.contractorClosedRows, []);
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('omsStore: inicializa y sincroniza contractorCierreOmsRecords y contractorClosedHistoryRecords', () => {
    const store = createStore();
    assert.deepEqual(store.get('contractorCierreOmsRecords'), []);
    assert.deepEqual(store.get('contractorClosedHistoryRecords'), []);

    const mockGlobal = {};
    attachGlobalBindings(store, mockGlobal);
    mockGlobal.contractorCierreOmsRecords = [{ Ticket: '2670001', Empresa: 'ALFACO' }];
    mockGlobal.contractorClosedHistoryRecords = [{ Ticket: '2670002', Empresa: 'ALFACO' }];

    assert.equal(store.get('contractorCierreOmsRecords').length, 1);
    assert.equal(store.get('contractorClosedHistoryRecords').length, 1);
    assert.equal(store.get('contractorCierreOmsRecords')[0].Ticket, '2670001');
    assert.equal(store.get('contractorClosedHistoryRecords')[0].Ticket, '2670002');
});
