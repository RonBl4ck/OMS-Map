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

// ---------------------------------------------------------------------------
// 4. api/update-contractor-status.js — Batch mode
// ---------------------------------------------------------------------------

test('update-contractor-status (batch): acepta entries[], fuerza empresa ALFACO desde token, envia upsert_contractor_batch y retorna 200', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_lote', role: 'contractor', contractor: 'alfaco' });
    const originalFetch = global.fetch;
    const fetchCalls = [];

    global.fetch = async (url, opts) => {
        fetchCalls.push({ url, opts, body: JSON.parse(opts.body) });
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({ success: true, message: 'Lote actualizado en SEGUIMIENTO_CONTRATISTA' });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-batch-gas/exec',
            VERCEL: '1'
        }, async () => {
            const req = {
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    entries: [
                        {
                            ticket: '2610001',
                            odm: 'ODM-01',
                            empresa: 'COBRA',
                            usuario: 'hacker',
                            estado: 'en camino',
                            tecnico: 'carlos lopez',
                            sed: 'SED-100',
                            suministro: 'N/A',
                            intervalo: '08:00-10:00'
                        },
                        {
                            ticket: '2610002',
                            odm: 'ODM-02',
                            empresa: 'DOMINION',
                            estado: 'c. campo',
                            tecnico: 'maria ruiz',
                            codigo: 'C-12',
                            horaRestauracion: '2026-12-03 10:15',
                            descargo: 'Normalizado en campo'
                        }
                    ]
                }
            };
            const res = createMockRes();
            await handler(req, res);

            assert.equal(res.getStatus(), 200);
            const payload = res.getJson();
            assert.equal(payload.success, true);
            assert.equal(payload.syncedToSheets, true);
            assert.equal(payload.count, 2);
            assert.equal(Array.isArray(payload.entries), true);
            assert.equal(payload.entries.length, 2);

            assert.equal(payload.entries[0].ticket, '2610001');
            assert.equal(payload.entries[0].empresa, 'ALFACO');
            assert.equal(payload.entries[0].usuario, 'sup_lote');
            assert.equal(payload.entries[0].estado, 'EN CAMINO');
            assert.equal(payload.entries[0].tecnico, 'CARLOS LOPEZ');
            assert.equal(payload.entries[0].suministro, '');

            assert.equal(payload.entries[1].ticket, '2610002');
            assert.equal(payload.entries[1].empresa, 'ALFACO');
            assert.equal(payload.entries[1].usuario, 'sup_lote');
            assert.equal(payload.entries[1].estado, 'C. CAMPO');
            assert.equal(payload.entries[1].tecnico, 'MARIA RUIZ');

            assert.equal(fetchCalls.length, 1);
            assert.equal(fetchCalls[0].url, 'https://script.google.com/macros/s/test-batch-gas/exec');
            assert.equal(fetchCalls[0].body.action, 'upsert_contractor_batch');
            assert.equal(fetchCalls[0].body.entries.length, 2);
            assert.equal(fetchCalls[0].body.entries[0].empresa, 'ALFACO');
            assert.equal(fetchCalls[0].body.entries[1].empresa, 'ALFACO');
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('update-contractor-status (batch): rechaza entries vacío o sin registros válidos con 400', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_lote', role: 'contractor', contractor: 'ALFACO' });

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO', VERCEL: '1' }, async () => {
        const resEmpty = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: { entries: [] }
        }, resEmpty);
        assert.equal(resEmpty.getStatus(), 400);
        assert.equal(resEmpty.getJson().success, false);
        assert.equal(resEmpty.getJson().message, 'Debes enviar al menos un registro válido con ticket y estado.');

        const resInvalidEntries = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: {
                entries: [
                    { ticket: '', estado: 'PENDIENTE' },
                    { ticket: '2610003', estado: 'N/A' },
                    { ticket: '--', estado: '--' }
                ]
            }
        }, resInvalidEntries);
        assert.equal(resInvalidEntries.getStatus(), 400);
        assert.equal(resInvalidEntries.getJson().success, false);
        assert.equal(resInvalidEntries.getJson().message, 'Debes enviar al menos un registro válido con ticket y estado.');
    });
});

// ---------------------------------------------------------------------------
// 4B. api/update-contractor-status.js — Closure validation & Cerrar OMS
// ---------------------------------------------------------------------------

test('update-contractor-status: exige 4 campos obligatorios solo con closeOms:true y permite guardar C. CAMPO parcial sin closeOms', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_cierre', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;

    global.fetch = async () => ({
        ok: true,
        status: 200,
        async text() { return JSON.stringify({ success: true, message: 'OK' }); }
    });

    const baseValid = {
        closeOms: true,
        ticket: '2630001',
        estado: 'EJECUTADO',
        tecnico: 'CARLOS RUIZ',
        codigo: 'C-101',
        horaRestauracion: '2026-12-03 15:00',
        descargo: 'Servicio restablecido'
    };

    try {
        await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO', VERCEL: '1' }, async () => {
            for (const estado of ['C. CAMPO', 'EJECUTADO']) {
                for (const missingField of ['tecnico', 'codigo', 'horaRestauracion', 'descargo']) {
                    const payload = { ...baseValid, estado, [missingField]: '' };
                    const res = createMockRes();
                    await handler({
                        method: 'POST',
                        headers: { authorization: `Bearer ${alfacoToken}` },
                        body: payload
                    }, res);
                    assert.equal(res.getStatus(), 400, `Debe rechazar closeOms ${estado} sin ${missingField}`);
                    assert.equal(res.getJson().success, false);
                    assert.match(res.getJson().message, /obligatorios/i);
                }
            }

            // Sin closeOms (Guardar Supervisión normal), sí permite guardar C. CAMPO con campos vacíos
            const resPartial = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    ticket: '2630002',
                    estado: 'C. CAMPO',
                    tecnico: 'CARLOS RUIZ',
                    codigo: '',
                    horaRestauracion: '',
                    descargo: ''
                }
            }, resPartial);
            assert.equal(resPartial.getStatus(), 200);
            assert.equal(resPartial.getJson().success, true);
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('update-contractor-status: rechaza con 400 cuando horaRestauracion es menor a horaInicio', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_cierre', role: 'contractor', contractor: 'ALFACO' });

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO', VERCEL: '1' }, async () => {
        // Formato YYYY-MM-DD HH:mm
        const res1 = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: {
                ticket: '2630010',
                estado: 'EJECUTADO',
                tecnico: 'CARLOS RUIZ',
                codigo: 'C-101',
                horaInicio: '2026-12-03 14:00',
                horaRestauracion: '2026-12-03 13:55',
                descargo: 'Normalizado'
            }
        }, res1);
        assert.equal(res1.getStatus(), 400);
        assert.equal(res1.getJson().success, false);
        assert.equal(res1.getJson().message, 'La hora de restauración no puede ser menor a la hora de inicio del ticket.');

        // Formato DD/MM/YYYY HH:mm vs YYYY-MM-DDTHH:mm
        const res2 = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: {
                ticket: '2630011',
                estado: 'EN EJECUCION',
                fechaInicio: '03/12/2026 14:00:00',
                horaRestauracion: '2026-12-03T13:30'
            }
        }, res2);
        assert.equal(res2.getStatus(), 400);
        assert.equal(res2.getJson().success, false);
    });
});

test('update-contractor-status: acepta closeOms:true con EJECUTADO valido, envia action close_oms_contractor con horaInicio y retorna 200 closedOms:true', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_cierre', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;
    const fetchCalls = [];

    global.fetch = async (url, opts) => {
        fetchCalls.push({ url, opts, body: JSON.parse(opts.body) });
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({
                    success: true,
                    closedOms: true,
                    message: 'Ticket 2630099 guardado en SEGUIMIENTO_CONTRATISTA y enviado a CIERRE_OMS.'
                });
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-close-oms/exec',
            VERCEL: '1'
        }, async () => {
            const res = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    closeOms: true,
                    ticket: '2630099',
                    odm: 'ODM-999',
                    estado: 'EJECUTADO',
                    tecnico: 'luis mendoza',
                    codigo: 'C-500',
                    horaInicio: '2026-12-03 10:00',
                    horaRestauracion: '2026-12-03 11:30',
                    descargo: 'Reposicion de fusible y normalizacion completa.',
                    sed: 'S0999',
                    suministro: '9998887',
                    intervalo: '10:00 - 12:00'
                }
            }, res);

            assert.equal(res.getStatus(), 200);
            const payload = res.getJson();
            assert.equal(payload.success, true);
            assert.equal(payload.syncedToSheets, true);
            assert.equal(payload.closedOms, true);
            assert.equal(payload.entry.horaInicio, '2026-12-03 10:00');
            assert.equal(payload.entry.horaRestauracion, '2026-12-03 11:30');
            assert.equal(payload.entry.tecnico, 'LUIS MENDOZA');

            assert.equal(fetchCalls.length, 1);
            assert.equal(fetchCalls[0].url, 'https://script.google.com/macros/s/test-close-oms/exec');
            assert.equal(fetchCalls[0].body.action, 'close_oms_contractor');
            assert.equal(fetchCalls[0].body.entry.horaInicio, '2026-12-03 10:00');
            assert.equal(fetchCalls[0].body.entry.ticket, '2630099');
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('update-contractor-status: rechaza closeOms:true con 400 cuando estado es PENDIENTE', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'sup_cierre', role: 'contractor', contractor: 'ALFACO' });

    await withEnv({ CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO', VERCEL: '1' }, async () => {
        const res = createMockRes();
        await handler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: {
                closeOms: true,
                ticket: '2630100',
                estado: 'PENDIENTE',
                tecnico: 'LUIS MENDOZA',
                codigo: 'C-500',
                horaRestauracion: '2026-12-03 11:30',
                descargo: 'Intento invalido'
            }
        }, res);

        assert.equal(res.getStatus(), 400);
        assert.equal(res.getJson().success, false);
        assert.equal(res.getJson().message, 'Solo se puede usar Cerrar OMS con estado C. CAMPO o EJECUTADO.');
    });
});

// ---------------------------------------------------------------------------
// 4C. api/update-contractor-status.js — Live GET, Delete POST, ordenRuta & closedOms
// ---------------------------------------------------------------------------

test('update-contractor-status (GET): filtra estrictamente por contratista, permite admin ver todo y degrada con liveSupported:false en GAS antiguo', async () => {
    const handler = require('../api/update-contractor-status.js');
    handler._clearContractorStatusCache();
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const cobraToken = createAuthToken({ user: 'u_cobra', role: 'contractor', contractor: 'COBRA' });
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-live-get/exec'
        }, async () => {
            // 401 sin token
            const res401 = createMockRes();
            await handler({ method: 'GET', headers: {} }, res401);
            assert.equal(res401.getStatus(), 401);

            // 403 contratista no habilitado
            const res403 = createMockRes();
            await handler({ method: 'GET', headers: { authorization: `Bearer ${cobraToken}` } }, res403);
            assert.equal(res403.getStatus(), 403);

            // Live GAS con filas multi-contratista
            const requestedUrls = [];
            global.fetch = async (url) => {
                requestedUrls.push(url);
                return {
                    ok: true,
                    status: 200,
                    async text() {
                        return JSON.stringify({
                            success: true,
                            rows: [
                                { Ticket: 'T-1', Empresa: 'ALFACO', Estado: 'EN CAMINO', Orden_Ruta: '1' },
                                { Ticket: 'T-2', Empresa: 'COBRA', Estado: 'EJECUTADO', Orden_Ruta: '1' },
                                { Ticket: 'T-3', empresa: ' alfaco ', Estado: 'PENDIENTE', Cerrado_OMS: 'SI' }
                            ]
                        });
                    }
                };
            };

            const resContractor = createMockRes();
            await handler({ method: 'GET', headers: { authorization: `Bearer ${alfacoToken}` } }, resContractor);
            assert.equal(resContractor.getStatus(), 200);
            assert.equal(resContractor.getHeaders()['cache-control'], 'private, max-age=120');
            assert.match(resContractor.getHeaders()['access-control-allow-methods'] || '', /GET/);
            const bodyContractor = resContractor.getJson();
            assert.equal(bodyContractor.success, true);
            assert.equal(bodyContractor.liveSupported, true);
            assert.deepEqual(bodyContractor.rows.map((r) => r.Ticket), ['T-1', 'T-3'], 'Contratista solo debe recibir sus propias filas');
            assert.equal(requestedUrls[0], 'https://script.google.com/macros/s/test-live-get/exec?action=get_contractor_logs&empresa=ALFACO');

            const resAdmin = createMockRes();
            await handler({ method: 'GET', headers: { authorization: `Bearer ${adminToken}` } }, resAdmin);
            assert.equal(resAdmin.getStatus(), 200);
            const bodyAdmin = resAdmin.getJson();
            assert.equal(bodyAdmin.liveSupported, true);
            assert.equal(bodyAdmin.rows.length, 3, 'Admin debe recibir todas las filas');

            // Old GAS returning { success: true, status: "OK" } without rows[]
            handler._clearContractorStatusCache();
            global.fetch = async () => ({
                ok: true,
                status: 200,
                async text() {
                    return JSON.stringify({ success: true, status: 'OK' });
                }
            });
            const resLegacy = createMockRes();
            await handler({ method: 'GET', headers: { authorization: `Bearer ${alfacoToken}` } }, resLegacy);
            assert.equal(resLegacy.getStatus(), 200);
            assert.deepEqual(resLegacy.getJson(), {
                success: true,
                liveSupported: false,
                rows: []
            });
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('update-contractor-status (POST delete): permite contratista habilitado y admin, restringe empresa para contratista y limpia respaldo local', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const cobraToken = createAuthToken({ user: 'u_cobra', role: 'contractor', contractor: 'COBRA' });
    const adminToken = createAuthToken({ user: 'admin_pluz', role: 'admin', contractor: '*' });
    const originalFetch = global.fetch;
    const fetchCalls = [];

    const backupPath = path.join(process.cwd(), 'data_contractor_logs.json');
    const existedBefore = fs.existsSync(backupPath);
    const prevBackupBuffer = existedBefore ? fs.readFileSync(backupPath) : null;

    global.fetch = async (url, opts) => {
        const body = JSON.parse(opts.body);
        fetchCalls.push({ url, opts, body });
        return {
            ok: true,
            status: 200,
            async text() {
                return JSON.stringify({ success: true, deleted: body.tickets.length, tickets: body.tickets });
            }
        };
    };

    try {
        fs.writeFileSync(backupPath, JSON.stringify([
            { ticket: 'DEL-100', empresa: 'ALFACO', estado: 'EN CAMINO' },
            { ticket: 'DEL-100', empresa: 'COBRA', estado: 'EN CAMINO' },
            { ticket: 'KEEP-200', empresa: 'ALFACO', estado: 'PENDIENTE' }
        ], null, 2), 'utf-8');

        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-del-gas/exec',
            VERCEL: '0'
        }, async () => {
            // 403 COBRA
            const res403 = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${cobraToken}` },
                body: { action: 'delete', ticket: 'DEL-100' }
            }, res403);
            assert.equal(res403.getStatus(), 403);

            // 400 tickets vacíos
            const res400 = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: { action: 'delete', tickets: [' ', 'N/A', '--'] }
            }, res400);
            assert.equal(res400.getStatus(), 400);

            // Contratista ALFACO elimina DEL-100 (ignora empresa cliente COBRA)
            const resAlfaco = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: { action: 'delete', tickets: [' DEL-100 ', 'del-100'], empresa: 'COBRA' }
            }, resAlfaco);
            assert.equal(resAlfaco.getStatus(), 200);
            const payloadAlfaco = resAlfaco.getJson();
            assert.equal(payloadAlfaco.success, true);
            assert.equal(payloadAlfaco.syncedToSheets, true);
            assert.deepEqual(payloadAlfaco.deletedTickets, ['DEL-100']);
            assert.equal(payloadAlfaco.deleted, 1);

            assert.equal(fetchCalls[0].body.action, 'delete_contractor_status');
            assert.deepEqual(fetchCalls[0].body.tickets, ['DEL-100']);
            assert.equal(fetchCalls[0].body.empresa, 'ALFACO');

            const afterContractorDel = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
            assert.equal(afterContractorDel.length, 2, 'Solo debe borrar DEL-100 de ALFACO y preservar DEL-100 de COBRA');

            // Admin puede eliminar pasando empresa opcional o vacía
            const resAdmin = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${adminToken}` },
                body: { action: 'delete', ticket: 'DEL-100' }
            }, resAdmin);
            assert.equal(resAdmin.getStatus(), 200);
            assert.equal(fetchCalls[1].body.action, 'delete_contractor_status');
            assert.equal(fetchCalls[1].body.empresa, '');

            const afterAdminDel = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
            assert.deepEqual(afterAdminDel.map((r) => r.ticket), ['KEEP-200']);
        });
    } finally {
        global.fetch = originalFetch;
        if (existedBefore) {
            fs.writeFileSync(backupPath, prevBackupBuffer);
        } else if (fs.existsSync(backupPath)) {
            fs.unlinkSync(backupPath);
        }
    }
});

test('update-contractor-status: sanitiza ordenRuta (omisíon, entero positivo, limpieza explícita) y marca closeOms/closedOms en cierre', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;
    const fetchCalls = [];

    global.fetch = async (url, opts) => {
        fetchCalls.push(JSON.parse(opts.body));
        return {
            ok: true,
            status: 200,
            async text() { return JSON.stringify({ success: true }); }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-orden-gas/exec',
            VERCEL: '1'
        }, async () => {
            // 1. Batch con ordenRuta omitido, positivo y limpieza explícita (0, '', null, '0')
            const resBatch = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    entries: [
                        { ticket: 'OR-1', estado: 'EN CAMINO' },
                        { ticket: 'OR-2', estado: 'EN CAMINO', ordenRuta: '4' },
                        { ticket: 'OR-3', estado: 'EN CAMINO', ordenRuta: 0 },
                        { ticket: 'OR-4', estado: 'EN CAMINO', ordenRuta: null }
                    ]
                }
            }, resBatch);
            assert.equal(resBatch.getStatus(), 200);
            const sentEntries = fetchCalls[0].entries;
            assert.equal(Object.prototype.hasOwnProperty.call(sentEntries[0], 'ordenRuta'), false, 'ordenRuta omitido no debe incluirse');
            assert.equal(sentEntries[1].ordenRuta, 4);
            assert.equal(sentEntries[2].ordenRuta, '');
            assert.equal(sentEntries[3].ordenRuta, '');

            // 2. Single closeOms marca entry.closeOms = true y entry.closedOms = true
            const resClose = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    closeOms: true,
                    ticket: 'OR-CLOSE-1',
                    estado: 'EJECUTADO',
                    tecnico: 'JUAN',
                    codigo: 'C-1',
                    horaRestauracion: '2026-12-04 10:00',
                    descargo: 'OK',
                    ordenRuta: 2
                }
            }, resClose);
            assert.equal(resClose.getStatus(), 200);
            assert.equal(fetchCalls[1].entry.closeOms, true);
            assert.equal(fetchCalls[1].entry.closedOms, true);
            assert.equal(fetchCalls[1].entry.ordenRuta, 2);
            assert.equal(resClose.getJson().entry.closedOms, true);
        });
    } finally {
        global.fetch = originalFetch;
    }
});

test('operalog-turns: cachea en memoria por 90s, permite force=1 para refrescar y expone _clearOperaLogTurnsCache', async () => {
    const handler = require('../api/operalog-turns.js');
    assert.equal(typeof handler._clearOperaLogTurnsCache, 'function');
    handler._clearOperaLogTurnsCache();

    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });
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
                        { tecnico: `TEC_CALL_${fetchCount}`, contratista: 'ALFACO' },
                        { tecnico: 'OTRO_CONTRATISTA', contratista: 'COBRA' }
                    ]
                };
            }
        };
    };

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            OPERALOG_GAS_URL: 'https://script.google.com/macros/s/cache-test-operalog/exec'
        }, async () => {
            // 1. Primera llamada va a GAS
            const res1 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-04&grupo=BT',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, res1);
            assert.equal(fetchCount, 1);
            assert.deepEqual(res1.getJson().rows.map((r) => r.tecnico), ['TEC_CALL_1']);

            // 2. Segunda llamada usa caché (sin llamar fetch) y mantiene filtro por contratista
            const res2 = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-04&grupo=BT',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, res2);
            assert.equal(fetchCount, 1, 'Debe servir desde caché dentro del TTL de 90s');
            assert.deepEqual(res2.getJson().rows.map((r) => r.tecnico), ['TEC_CALL_1']);

            // 3. force=1 ignora caché y refresca
            const resForce = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-04&grupo=BT&force=1',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resForce);
            assert.equal(fetchCount, 2, 'force=1 debe consultar OperaLog nuevamente');
            assert.deepEqual(resForce.getJson().rows.map((r) => r.tecnico), ['TEC_CALL_2']);

            // 4. Siguiente llamada sin force obtiene el nuevo valor cacheado
            const resAfterForce = createMockRes();
            await handler({
                method: 'GET',
                url: '/api/operalog-turns?fecha=2026-12-04&grupo=BT',
                headers: { authorization: `Bearer ${alfacoToken}` }
            }, resAfterForce);
            assert.equal(fetchCount, 2);
            assert.deepEqual(resAfterForce.getJson().rows.map((r) => r.tecnico), ['TEC_CALL_2']);
        });
    } finally {
        handler._clearOperaLogTurnsCache();
        global.fetch = originalFetch;
    }
});

// ---------------------------------------------------------------------------
// 5. assets/js/services/contractorSupervisionService.js
// ---------------------------------------------------------------------------

test('ContractorSupervisionService.getContractorMapStatusCategory: mapea los 7 estados y valores desconocidos', () => {
    const service = require('../assets/js/services/contractorSupervisionService.js');
    assert.equal(typeof service.getContractorMapStatusCategory, 'function');

    assert.equal(service.getContractorMapStatusCategory('PENDIENTE'), 'pendiente');
    assert.equal(service.getContractorMapStatusCategory('  pendiente '), 'pendiente');
    assert.equal(service.getContractorMapStatusCategory('EN CAMINO'), 'encurso');
    assert.equal(service.getContractorMapStatusCategory('EN EJECUCION'), 'encurso');
    assert.equal(service.getContractorMapStatusCategory('En Ejecución'), 'encurso');
    assert.equal(service.getContractorMapStatusCategory('IMPEDIDO'), 'impedido');
    assert.equal(service.getContractorMapStatusCategory('DERIVADO'), 'derivado');
    assert.equal(service.getContractorMapStatusCategory('C. CAMPO'), 'cerrado');
    assert.equal(service.getContractorMapStatusCategory('C.CAMPO'), 'cerrado');
    assert.equal(service.getContractorMapStatusCategory('EJECUTADO'), 'cerrado');
    assert.equal(service.getContractorMapStatusCategory('DESCONOCIDO'), '');
    assert.equal(service.getContractorMapStatusCategory(''), '');
    assert.equal(service.getContractorMapStatusCategory(null), '');
});

test('ContractorSupervisionService.saveContractorBatchLog: actualiza estado optimista y envía un único POST { entries }', async () => {
    const service = require('../assets/js/services/contractorSupervisionService.js');
    assert.equal(typeof service.saveContractorBatchLog, 'function');

    const storageMap = new Map([
        ['oms_user_role', 'contractor'],
        ['oms_assigned_contractor', 'ALFACO'],
        ['oms_auth_token', 'fake-jwt-token'],
        ['oms_user_id', 'sup_alfaco']
    ]);
    const mockStorage = {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v)),
        removeItem: (k) => storageMap.delete(k)
    };

    const prevSessionStorage = global.sessionStorage;
    const prevFetch = global.fetch;
    const prevActive = global.CONTRACTOR_SUPERVISION_ACTIVE;
    const prevEnabled = global.CONTRACTOR_SUPERVISION_ENABLED;
    const prevRecordsMap = global.contractorRecordsMap;
    const prevRenderContratista = global.renderContratistaView;
    const prevApplyFilters = global.applyDashboardFilters;

    const fetchCalls = [];
    let renderCalls = 0;
    let filterCalls = 0;

    global.sessionStorage = mockStorage;
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.CONTRACTOR_SUPERVISION_ENABLED = ['ALFACO'];
    global.contractorRecordsMap = new Map();
    global.renderContratistaView = () => { renderCalls += 1; };
    global.applyDashboardFilters = () => { filterCalls += 1; };

    global.fetch = async (url, opts) => {
        fetchCalls.push({ url, opts, body: JSON.parse(opts.body) });
        // Verificar que la actualización optimista ya ocurrió antes de completarse el fetch
        assert.equal(service.getContractorDataForTicket('2620001')?.latest?.estado, 'EN CAMINO');
        assert.equal(service.getContractorDataForTicket('2620002')?.latest?.estado, 'EN CAMINO');
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    syncedToSheets: true,
                    count: 2,
                    entries: [
                        { ticket: '2620001', empresa: 'ALFACO', estado: 'EN CAMINO', tecnico: 'JC UNO', fecha: '2026-12-03 10:00:00' },
                        { ticket: '2620002', empresa: 'ALFACO', estado: 'EN CAMINO', tecnico: 'JC UNO', fecha: '2026-12-03 10:00:00' }
                    ],
                    message: '2 registros sincronizados'
                };
            }
        };
    };

    try {
        const res = await service.saveContractorBatchLog([
            { ticket: '2620001', estado: 'EN CAMINO', tecnico: 'JC UNO' },
            { ticket: '2620002', estado: 'EN CAMINO', tecnico: 'JC UNO' }
        ]);

        assert.equal(res.success, true);
        assert.equal(res.syncedToSheets, true);
        assert.equal(res.count, 2);
        assert.equal(res.entries.length, 2);
        assert.equal(fetchCalls.length, 1);
        assert.equal(fetchCalls[0].url, '/api/update-contractor-status');
        assert.equal(fetchCalls[0].opts.method, 'POST');
        assert.equal(fetchCalls[0].opts.headers.Authorization, 'Bearer fake-jwt-token');
        assert.equal(Array.isArray(fetchCalls[0].body.entries), true);
        assert.equal(fetchCalls[0].body.entries.length, 2);
        assert.ok(renderCalls >= 1);
        assert.ok(filterCalls >= 1);
        assert.equal(service.getContractorDataForTicket('2620001')?.latest?.empresa, 'ALFACO');
        assert.equal(service.getContractorDataForTicket('2620002')?.latest?.empresa, 'ALFACO');
    } finally {
        global.sessionStorage = prevSessionStorage;
        global.fetch = prevFetch;
        global.CONTRACTOR_SUPERVISION_ACTIVE = prevActive;
        global.CONTRACTOR_SUPERVISION_ENABLED = prevEnabled;
        global.contractorRecordsMap = prevRecordsMap;
        global.renderContratistaView = prevRenderContratista;
        global.applyDashboardFilters = prevApplyFilters;
    }
});

test('update-contractor-status: retorna 409 cuando GAS bloquea ticket individual o batch completo con Cerrado_OMS=SI, y 200 parcial en lote mixto', async () => {
    const handler = require('../api/update-contractor-status.js');
    const alfacoToken = createAuthToken({ user: 'u_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const originalFetch = global.fetch;

    try {
        await withEnv({
            CONTRACTOR_SUPERVISION_ENABLED: 'ALFACO',
            GOOGLE_SCRIPT_CONTRACTOR_URL: 'https://script.google.com/macros/s/test-locked-gas/exec',
            VERCEL: '1'
        }, async () => {
            // 1. POST individual bloqueado -> 409
            global.fetch = async () => ({
                ok: true,
                status: 200,
                async text() {
                    return JSON.stringify({
                        success: false,
                        locked: 1,
                        lockedTickets: ['T-LOCKED'],
                        message: 'Ticket(s) ya cerrado(s) en OMS (Cerrado_OMS=SI) y bloqueado(s) contra edición: T-LOCKED.'
                    });
                }
            });
            const resSingle = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: { ticket: 'T-LOCKED', estado: 'PENDIENTE', tecnico: 'BAQUERIZO' }
            }, resSingle);
            assert.equal(resSingle.getStatus(), 409);
            assert.equal(resSingle.getJson().success, false);
            assert.equal(resSingle.getJson().locked, true);
            assert.deepEqual(resSingle.getJson().lockedTickets, ['T-LOCKED']);

            // 2. POST batch todos bloqueados -> 409
            const resBatchAllLocked = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    entries: [{ ticket: 'T-LOCKED', estado: 'PENDIENTE', tecnico: 'BAQUERIZO' }]
                }
            }, resBatchAllLocked);
            assert.equal(resBatchAllLocked.getStatus(), 409);
            assert.equal(resBatchAllLocked.getJson().success, false);
            assert.equal(resBatchAllLocked.getJson().locked, true);

            // 3. POST batch mixto -> 200 filtrando ticket bloqueado
            global.fetch = async () => ({
                ok: true,
                status: 200,
                async text() {
                    return JSON.stringify({
                        success: true,
                        updated: 1,
                        locked: 1,
                        lockedTickets: ['T-LOCKED'],
                        message: 'SEGUIMIENTO_CONTRATISTA: 1 actualizados, 1 bloqueados (Cerrado_OMS).'
                    });
                }
            });
            const resBatchMixed = createMockRes();
            await handler({
                method: 'POST',
                headers: { authorization: `Bearer ${alfacoToken}` },
                body: {
                    entries: [
                        { ticket: 't-locked', estado: 'PENDIENTE', tecnico: 'BAQUERIZO' },
                        { ticket: 'T-OPEN', estado: 'EN CAMINO', tecnico: 'BAQUERIZO' }
                    ]
                }
            }, resBatchMixed);
            assert.equal(resBatchMixed.getStatus(), 200);
            const mixedPayload = resBatchMixed.getJson();
            assert.equal(mixedPayload.success, true);
            assert.equal(mixedPayload.count, 1);
            assert.deepEqual(mixedPayload.entries.map((e) => e.ticket), ['T-OPEN']);
            assert.equal(mixedPayload.locked, 1);
            assert.deepEqual(mixedPayload.lockedTickets, ['T-LOCKED']);
        });
    } finally {
        global.fetch = originalFetch;
    }
});
