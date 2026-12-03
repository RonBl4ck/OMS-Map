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
// 1. api/config-data.js
// ---------------------------------------------------------------------------

test('config-data: contratista habilitado (ALFACO) recibe flag activo y URL derivada de SEGUIMIENTO_CONTRATISTA', async () => {
    const handler = require('../api/config-data.js');
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'alfaco' });

    await withEnv({
        CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO,CONCYSSA',
        SHEETS_URL_BASE: 'https://docs.google.com/spreadsheets/d/ABC123XYZ_test/edit#gid=0',
        SHEETS_URL_CONTRACTOR_SUPERVISOR: ''
    }, async () => {
        const req = {
            method: 'GET',
            url: '/api/config-data',
            headers: { authorization: `Bearer ${alfacoToken}` }
        };
        const res = createMockRes();
        await handler(req, res);

        assert.equal(res.getStatus(), 200);
        const body = res.getJson();
        assert.equal(body.contractor_supervision_active, true);
        assert.deepEqual(body.contractor_supervision_enabled, ['ALFACO']);
        assert.equal(
            body.sheets_url_contractor_supervisor,
            'https://docs.google.com/spreadsheets/d/ABC123XYZ_test/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA'
        );
        // No debe exponer URLs exclusivas de admin
        assert.equal(body.sheets_url_supervisor, '');
    });
});

test('config-data: contratista NO habilitado (COBRA) recibe feature inactivo y sin URL', async () => {
    const handler = require('../api/config-data.js');
    const cobraToken = createAuthToken({ user: 'sup_cobra', role: 'contractor', contractor: 'COBRA' });

    await withEnv({
        CONTRACTOR_SUPERVISION_ENABLED: '["ALFACO"]',
        SHEETS_URL_CONTRACTOR_SUPERVISOR: 'https://docs.google.com/spreadsheets/d/ABC123/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA'
    }, async () => {
        const req = {
            method: 'GET',
            url: '/api/config-data',
            headers: {
                authorization: `Bearer ${cobraToken}`,
                // Intento de spoofing de cabecera debe ser ignorado porque hay token válido
                'x-user-contractor': 'ALFACO'
            }
        };
        const res = createMockRes();
        await handler(req, res);

        assert.equal(res.getStatus(), 200);
        const body = res.getJson();
        assert.equal(body.contractor_supervision_active, false);
        assert.deepEqual(body.contractor_supervision_enabled, []);
        assert.equal(body.sheets_url_contractor_supervisor, '');
    });
});

test('config-data: admin recibe lista completa y URL cuando feature está habilitado', async () => {
    const handler = require('../api/config-data.js');
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });

    await withEnv({
        CONTRACTOR_SUPERVISION_ENABLED: 'alfaco, concyssa',
        SHEETS_URL_CONTRACTOR_SUPERVISOR: 'https://docs.google.com/spreadsheets/d/XYZ999/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA'
    }, async () => {
        const req = {
            method: 'GET',
            url: '/api/config-data',
            headers: { 'x-auth-token': adminToken }
        };
        const res = createMockRes();
        await handler(req, res);

        assert.equal(res.getStatus(), 200);
        const body = res.getJson();
        assert.equal(body.contractor_supervision_active, true);
        assert.deepEqual(body.contractor_supervision_enabled, ['ALFACO', 'CONCYSSA']);
        assert.equal(
            body.sheets_url_contractor_supervisor,
            'https://docs.google.com/spreadsheets/d/XYZ999/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA'
        );
    });
});

test('config-data: deshabilitación explícita ("", "NONE", "OFF", "[]") apaga feature para todos', async () => {
    const handler = require('../api/config-data.js');
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });

    for (const disabledVal of ['', 'NONE', 'OFF', '[]']) {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: disabledVal,
            SHEETS_URL_CONTRACTOR_SUPERVISOR: 'https://docs.google.com/spreadsheets/d/XYZ999/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA'
        }, async () => {
            for (const token of [alfacoToken, adminToken]) {
                const req = {
                    method: 'GET',
                    url: '/api/config-data',
                    headers: { authorization: `Bearer ${token}` }
                };
                const res = createMockRes();
                await handler(req, res);
                const body = res.getJson();
                assert.equal(body.contractor_supervision_active, false, `Debe estar inactivo para "${disabledVal}"`);
                assert.deepEqual(body.contractor_supervision_enabled, []);
                assert.equal(body.sheets_url_contractor_supervisor, '');
            }
        });
    }
});

// ---------------------------------------------------------------------------
// 2. api/update-contractor-status.js
// ---------------------------------------------------------------------------

test('update-contractor-status: rechaza sin token o token inválido (401)', async () => {
    const handler = require('../api/update-contractor-status.js');

    const resMissing = createMockRes();
    await handler({ method: 'POST', headers: {}, body: { ticket: '100', estado: 'EN SITIO' } }, resMissing);
    assert.equal(resMissing.getStatus(), 401);

    const resInvalid = createMockRes();
    await handler({
        method: 'POST',
        headers: { authorization: 'Bearer invalid.token' },
        body: { ticket: '100', estado: 'EN SITIO' }
    }, resInvalid);
    assert.equal(resInvalid.getStatus(), 401);
});

test('update-contractor-status: rechaza rol admin, contratista no habilitado o feature apagado (403)', async () => {
    const handler = require('../api/update-contractor-status.js');
    const adminToken = createAuthToken({ user: 'admin', role: 'admin', contractor: '*' });
    const cobraToken = createAuthToken({ user: 'u_cobra', role: 'contractor', contractor: 'COBRA' });
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
        // Admin no tiene rol contractor
        const resAdmin = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${adminToken}` },
            body: { ticket: '100', estado: 'EN SITIO' }
        }, resAdmin);
        assert.equal(resAdmin.getStatus(), 403);

        // COBRA no está en enabledList
        const resCobra = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${cobraToken}` },
            body: { ticket: '100', estado: 'EN SITIO' }
        }, resCobra);
        assert.equal(resCobra.getStatus(), 403);
    });

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'OFF' }, async () => {
        const resOff = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: { ticket: '100', estado: 'EN SITIO' }
        }, resOff);
        assert.equal(resOff.getStatus(), 403);
    });
});

test('update-contractor-status: valida ticket y estado obligatorios (400)', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
        const resNoTicket = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: { ticket: 'N/A', estado: 'EN CAMINO' }
        }, resNoTicket);
        assert.equal(resNoTicket.getStatus(), 400);

        const resNoEstado = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: { ticket: '2601234', estado: '--' }
        }, resNoEstado);
        assert.equal(resNoEstado.getStatus(), 400);
    });
});

test('update-contractor-status: fuerza empresa/usuario desde token, ignora empresa cliente y sincroniza con GAS (200)', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'j.perez', role: 'contractor', contractor: 'alfaco' });
    const originalFetch = global.fetch;
    const fetchCalls = [];

    global.fetch = async (url, opts) => {
        fetchCalls.push({ url, opts, body: JSON.parse(opts.body) });
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({ success: true, message: 'Actualizado en SEGUIMIENTO_CONTRATISTA' });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-contractor-gas/exec',
            VERCEL: '1'
        }, async () => {
            const req = {
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    ticket: '2609999',
                    odm: 'ODM-7788',
                    empresa: 'COBRA', // Intento de suplantación: debe ser ignorado
                    estado: 'en ejecucion',
                    tecnico: 'juan perez',
                    codigo: 'T-01',
                    horaRestauracion: '2026-12-02 20:30',
                    descargo: 'Cambio de fusible BT',
                    sed: 'SED-1234',
                    suministro: 'N/A',
                    intervalo: '18:00-20:00'
                }
            };
            const res = createMockRes();
            await handler(req, res);

            assert.equal(res.getStatus(), 200);
            const payload = res.getJson();
            assert.equal(payload.success, true);
            assert.equal(payload.syncedToSheets, true);
            assert.equal(payload.entry.empresa, 'ALFACO', 'Debe forzar empresa desde el token');
            assert.equal(payload.entry.usuario, 'j.perez', 'Debe forzar usuario desde el token');
            assert.equal(payload.entry.ticket, '2609999');
            assert.equal(payload.entry.odm, 'ODM-7788');
            assert.equal(payload.entry.estado, 'EN EJECUCION');
            assert.equal(payload.entry.tecnico, 'JUAN PEREZ');
            assert.equal(payload.entry.suministro, '', 'Debe sanitizar N/A a vacío');
            assert.match(payload.entry.fecha, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

            assert.equal(fetchCalls.length, 1);
            assert.equal(fetchCalls[0].url, 'https://script.google.com/macros/s/test-contractor-gas/exec');
            assert.equal(fetchCalls[0].body.action, 'upsert_contractor_status');
            assert.equal(fetchCalls[0].body.entry.empresa, 'ALFACO');
        });
    } finally {
        global.fetch = originalFetch;
    }
});

// ---------------------------------------------------------------------------
// 3. api/operalog-turns.js
// ---------------------------------------------------------------------------

test('operalog-turns: rechaza sin token (401) y contratista no habilitado o rol inválido (403)', async () => {
    const handler = require('../api/operalog-turns.js');
    const cobraToken = createAuthToken({ user: 'u_cobra', role: 'contractor', contractor: 'COBRA' });
    const guestToken = createAuthToken({ user: 'u_guest', role: 'guest', contractor: 'ALFACO' });

    const res401 = createMockRes();
    await handler({ method: 'GET', url: '/api/operalog-turns', headers: {} }, res401);
    assert.equal(res401.getStatus(), 401);

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO' }, async () => {
        const resCobra = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/operalog-turns',
            headers: { authorization: `Bearer ${cobraToken}` }
        }, resCobra);
        assert.equal(resCobra.getStatus(), 403);

        const resGuest = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/operalog-turns',
            headers: { authorization: `Bearer ${guestToken}` }
        }, resGuest);
        assert.equal(resGuest.getStatus(), 403);
    });
});

test('operalog-turns: retorna ok:false si OPERALOG_GAS_URL no está configurado', async () => {
    const handler = require('../api/operalog-turns.js');
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });

    await withEnv({
        CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
        OPERALOG_GAS_URL: ''
    }, async () => {
        const res = createMockRes();
        await handler({
            method: 'GET',
            url: '/api/operalog-turns',
            headers: { authorization: `Bearer ${alfacoToken}` }
        }, res);
        assert.equal(res.getStatus(), 200);
        const body = res.getJson();
        assert.equal(body.ok, false);
        assert.deepEqual(body.rows, []);
        assert.equal(body.message, 'OperaLog no configurado');
    });
});

test('operalog-turns: filtra estrictamente server-side para contratista aunque GAS devuelva otros contratistas', async () => {
    const handler = require('../api/operalog-turns.js');
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;
    const requestedUrls = [];

    global.fetch = async (url) => {
        requestedUrls.push(url);
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    ok: true,
                    rows: [
                        { tecnico: 'TECNICO ALFACO 1', telefono: '999111222', contratista: 'ALFACO' },
                        { tecnico: 'TECNICO COBRA 1', telefono: '999333444', contratista: 'COBRA' },
                        { tecnico: 'TECNICO DOMINION 1', telefono: '999555666', empresa: 'DOMINION' },
                        { tecnico: 'TECNICO ALFACO 2', telefono: '999777888', Empresa: ' alfaco ' }
                    ]
                };
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            OPERALOG_GAS_URL: 'https://script.google.com/macros/s/fake-operalog/exec'
        }, async () => {
            // Incluso si el contratista intenta pedir contratista=COBRA por query, se fuerza ALFACO
            const res = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?contratista=COBRA&servicio=BT',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, res);

            assert.equal(res.getStatus(), 200);
            const body = res.getJson();
            assert.equal(body.ok, true);
            assert.equal(body.contratista, 'ALFACO');
            assert.equal(body.rows.length, 2);
            assert.deepEqual(
                body.rows.map(r => r.tecnico),
                ['TECNICO ALFACO 1', 'TECNICO ALFACO 2']
            );

            const parsedReqUrl = new URL(requestedUrls[0]);
            assert.equal(parsedReqUrl.searchParams.get('action'), 'getTurn');
            assert.equal(parsedReqUrl.searchParams.get('grupo'), 'BT');
            assert.equal(parsedReqUrl.searchParams.get('contratista'), 'ALFACO');
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('operalog-turns: admin puede consultar contratista=ALL y recibir todas las filas sin filtrado', async () => {
    const handler = require('../api/operalog-turns.js');
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;
    const requestedUrls = [];

    global.fetch = async (url) => {
        requestedUrls.push(url);
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    data: [
                        { tecnico: 'TECNICO ALFACO 1', contratista: 'ALFACO' },
                        { tecnico: 'TECNICO COBRA 1', contratista: 'COBRA' }
                    ]
                };
            }
        };
    };

    try {
        await withEnv({
            OPERALOG_GAS_URL: 'https://script.google.com/macros/s/fake-operalog/exec'
        }, async () => {
            const res = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns',
                headers: { 'x-auth-token': adminToken }
            }, res);

            assert.equal(res.getStatus(), 200);
            const body = res.getJson();
            assert.equal(body.ok, true);
            assert.equal(body.contratista, 'ALL');
            assert.equal(body.rows.length, 2);

            const parsedReqUrl = new URL(requestedUrls[0]);
            assert.equal(parsedReqUrl.searchParams.get('contratista'), 'ALL');
            assert.equal(parsedReqUrl.searchParams.get('grupo'), 'BT');
        });
    } finally {
        global.fetch = originalFetch;
    }
});
