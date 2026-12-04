const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const svc = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));

function createMockSessionStorage(initial = {}) {
    const data = Object.assign({}, initial);
    return {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: (k) => { delete data[k]; },
        clear: () => { Object.keys(data).forEach(k => delete data[k]); }
    };
}

function setupGlobals({ role = 'admin', contractor = '*', active = true, enabled = ['ALFACO'] } = {}) {
    globalThis.sessionStorage = createMockSessionStorage({
        oms_user_role: role,
        oms_assigned_contractor: contractor,
        oms_auth_token: 'mock-token'
    });
    globalThis.CONTRACTOR_SUPERVISION_ACTIVE = active;
    globalThis.CONTRACTOR_SUPERVISION_ENABLED = enabled;
    globalThis.contractorRecordsMap = new Map();
    if (typeof globalThis.window === 'undefined') {
        globalThis.window = globalThis;
    }
    globalThis.window.CONTRACTOR_SUPERVISION_ACTIVE = active;
    globalThis.window.CONTRACTOR_SUPERVISION_ENABLED = enabled;
    globalThis.window.contractorRecordsMap = globalThis.contractorRecordsMap;
}

test('1. buildContractorMapFromRows parses all 14 columns and Historial_JSON', () => {
    setupGlobals({ role: 'admin' });
    const targetMap = new Map();
    const historial = JSON.stringify([
        {
            f: '2026-12-02 09:00:00',
            e: 'EN CAMINO',
            t: 'CARLOS PEREZ',
            c: '',
            hr: '',
            d: 'Saliendo a zona',
            u: 'ALFACO_SUP'
        },
        {
            f: '2026-12-02 10:15:00',
            e: 'EN EJECUCION',
            t: 'CARLOS PEREZ',
            c: 'C01',
            hr: '',
            d: 'Revisando fusible en SED',
            u: 'ALFACO_SUP'
        }
    ]);

    const rows = [
        {
            Fecha_Actualizacion: '2026-12-02 11:30:00',
            Ticket: '202600123',
            ODM: 'ODM-9988',
            Empresa: 'ALFACO',
            Estado: 'EJECUTADO',
            Tecnico: 'CARLOS PEREZ',
            Codigo: 'FUS-22',
            Hora_Restauracion: '11:25',
            Descargo: 'Se repuso fusible NH 160A y se normalizó circuito',
            SED: '1234S',
            Suministro: '9876543',
            Intervalo: '02:30',
            Usuario: 'ALFACO_SUP',
            Historial_JSON: historial
        }
    ];

    svc.buildContractorMapFromRows(rows, targetMap);

    assert.equal(targetMap.size, 1);
    const rec = targetMap.get('202600123');
    assert.ok(rec, 'Record should be keyed by lowercase trimmed ticket');
    assert.equal(rec.latest.fecha, '2026-12-02 11:30:00');
    assert.equal(rec.latest.ticket, '202600123');
    assert.equal(rec.latest.odm, 'ODM-9988');
    assert.equal(rec.latest.empresa, 'ALFACO');
    assert.equal(rec.latest.estado, 'EJECUTADO');
    assert.equal(rec.latest.tecnico, 'CARLOS PEREZ');
    assert.equal(rec.latest.codigo, 'FUS-22');
    assert.equal(rec.latest.horaRestauracion, '11:25');
    assert.equal(rec.latest.descargo, 'Se repuso fusible NH 160A y se normalizó circuito');
    assert.equal(rec.latest.sed, '1234S');
    assert.equal(rec.latest.suministro, '9876543');
    assert.equal(rec.latest.intervalo, '02:30');
    assert.equal(rec.latest.usuario, 'ALFACO_SUP');

    assert.equal(rec.history.length, 3);
    assert.equal(rec.history[0].estado, 'EJECUTADO');
    assert.equal(rec.history[1].estado, 'EN EJECUCION');
    assert.equal(rec.history[2].estado, 'EN CAMINO');
});

test('2. renderPluzContractorIndicatorHtml returns indicator for admin when ticket has contractor log, empty string when not', () => {
    setupGlobals({ role: 'admin', active: true });
    svc.addContractorLogOptimistic({
        ticket: 'TK-5001',
        empresa: 'ALFACO',
        estado: 'EN EJECUCION',
        tecnico: 'JUAN GOMEZ',
        codigo: 'COD-9',
        horaRestauracion: '13:10',
        descargo: 'Cambiando seccionador'
    });

    const htmlWithLog = svc.renderPluzContractorIndicatorHtml('TK-5001');
    assert.ok(htmlWithLog.includes('contractor-sup-indicator'), 'Should render contractor-sup-indicator class');
    assert.ok(htmlWithLog.includes('👷'), 'Should include worker icon');
    assert.ok(htmlWithLog.includes('ALFACO'), 'Should include contractor name');
    assert.ok(htmlWithLog.includes('EN EJECUCION'), 'Tooltip should include status');
    assert.ok(htmlWithLog.includes("openSupervisorModal('TK-5001')"), 'Should open supervisor modal on click');

    const htmlWithoutLog = svc.renderPluzContractorIndicatorHtml('TK-9999');
    assert.equal(htmlWithoutLog, '', 'Should return empty string when ticket has no contractor log');

    // Non-admin role should get empty string
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true });
    svc.addContractorLogOptimistic({ ticket: 'TK-5001', empresa: 'ALFACO', estado: 'EN EJECUCION' });
    assert.equal(svc.renderPluzContractorIndicatorHtml('TK-5001'), '', 'Contractor role should not see PLUZ indicator');

    // Feature disabled should get empty string
    setupGlobals({ role: 'admin', active: false });
    svc.addContractorLogOptimistic({ ticket: 'TK-5001', empresa: 'ALFACO', estado: 'EN EJECUCION' });
    assert.equal(svc.renderPluzContractorIndicatorHtml('TK-5001'), '', 'Should return empty string when feature is inactive');
});

test('3. renderPluzModalContractorCardHtml renders técnico, código, hora de restauración, descargo, SED, suministro, intervalo', () => {
    setupGlobals({ role: 'admin', active: true });
    svc.addContractorLogOptimistic({
        fecha: '2026-12-02 14:00:00',
        ticket: 'TK-7777',
        empresa: 'ALFACO',
        estado: 'C. CAMPO',
        tecnico: 'LUIS TORRES',
        codigo: 'C-404',
        horaRestauracion: '13:55',
        descargo: 'Normalizado por cambio de fusible en caja portafusible',
        sed: '5512B',
        suministro: '4455667',
        intervalo: '01:45'
    });

    const cardHtml = svc.renderPluzModalContractorCardHtml('TK-7777');
    assert.ok(cardHtml.includes('sup-contractor-card'), 'Should render sup-contractor-card');
    assert.ok(cardHtml.includes('ALFACO'), 'Should include empresa');
    assert.ok(cardHtml.includes('C. CAMPO'), 'Should include estado');
    assert.ok(cardHtml.includes('LUIS TORRES'), 'Should include técnico');
    assert.ok(cardHtml.includes('C-404'), 'Should include código');
    assert.ok(cardHtml.includes('13:55'), 'Should include hora de restauración');
    assert.ok(cardHtml.includes('Normalizado por cambio de fusible en caja portafusible'), 'Should include full descargo');
    assert.ok(cardHtml.includes('5512B'), 'Should include SED');
    assert.ok(cardHtml.includes('4455667'), 'Should include suministro');
    assert.ok(cardHtml.includes('01:45'), 'Should include intervalo');

    assert.equal(svc.renderPluzModalContractorCardHtml('TK-NO-EXIST'), '', 'Should return empty string for missing ticket');
});

test('4. renderContractorTableCellHtml renders ➕ Registrar when empty and badge/técnico/código/hora/descargo when populated', () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true, enabled: ['ALFACO'] });
    assert.equal(svc.canEditContractorSupervision(), true);

    const emptyHtml = svc.renderContractorTableCellHtml({ ticket: 'TK-EMPTY' });
    assert.ok(emptyHtml.includes('td-cell-contractor-sup'));
    assert.ok(emptyHtml.includes('➕ Registrar'));
    assert.ok(emptyHtml.includes("openContractorSupModal('TK-EMPTY')"));

    svc.addContractorLogOptimistic({
        ticket: 'TK-POP',
        empresa: 'ALFACO',
        estado: 'EN EJECUCION',
        tecnico: 'MARIO RUIZ',
        codigo: 'X-12',
        horaRestauracion: '15:20',
        descargo: 'Ejecutando empalme subterráneo en BT'
    });

    const populatedHtml = svc.renderContractorTableCellHtml({ ticket: 'TK-POP' });
    assert.ok(populatedHtml.includes('td-cell-contractor-sup'));
    assert.ok(populatedHtml.includes('EN EJECUCION'));
    assert.ok(populatedHtml.includes("openContractorSupModal('TK-POP')"));
    assert.ok(populatedHtml.includes('JC: MARIO RUIZ'));
    assert.ok(populatedHtml.includes('Cód: X-12'));
    assert.ok(populatedHtml.includes('Rest: 15:20'));
    assert.ok(populatedHtml.includes('Ejecutando empalme subterráneo en BT'));
});

test('5. Contract checks on index.html, 20-dashboard.js, dashboardManager.js, modalsManager.js, and 60-auth.js', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const dashboardJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', '20-dashboard.js'), 'utf8');
    const dashboardMgrJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'components', 'dashboardManager.js'), 'utf8');
    const modalsMgrJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'components', 'modalsManager.js'), 'utf8');
    const authJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', '60-auth.js'), 'utf8');
    const buildBundleJs = fs.readFileSync(path.join(ROOT, 'scripts', 'build-bundle.js'), 'utf8');

    // index.html contracts
    assert.ok(indexHtml.includes('id="thContractorSupCol"'), 'index.html must include #thContractorSupCol');
    assert.ok(indexHtml.includes('id="supContractorReportCard"'), 'index.html must include #supContractorReportCard');
    assert.ok(indexHtml.includes('id="contractorSupModalOverlay"'), 'index.html must include #contractorSupModalOverlay');

    // 20-dashboard.js contracts
    assert.ok(dashboardJs.includes('canEditContractorSupervision'), '20-dashboard.js must check canEditContractorSupervision');
    assert.ok(dashboardJs.includes('thContractorSupCol'), '20-dashboard.js must toggle #thContractorSupCol');
    assert.ok(dashboardJs.includes('renderPluzContractorIndicatorHtml'), '20-dashboard.js must render PLUZ contractor indicator');
    assert.ok(dashboardJs.includes('renderContractorTableCellHtml'), '20-dashboard.js must render contractor table cell');
    assert.ok(dashboardJs.includes('supContractorReportCard'), '20-dashboard.js must populate #supContractorReportCard');

    // dashboardManager.js contracts
    assert.ok(dashboardMgrJs.includes('canEditContractorSupervision'), 'dashboardManager.js must check canEditContractorSupervision');
    assert.ok(dashboardMgrJs.includes('thContractorSupCol'), 'dashboardManager.js must toggle #thContractorSupCol');
    assert.ok(dashboardMgrJs.includes('renderPluzContractorIndicatorHtml'), 'dashboardManager.js must render PLUZ contractor indicator');
    assert.ok(dashboardMgrJs.includes('renderContractorTableCellHtml'), 'dashboardManager.js must render contractor table cell');

    // modalsManager.js contracts
    assert.ok(modalsMgrJs.includes('supContractorReportCard'), 'modalsManager.js must populate #supContractorReportCard');
    assert.ok(modalsMgrJs.includes('renderPluzModalContractorCardHtml'), 'modalsManager.js must call renderPluzModalContractorCardHtml');

    // 60-auth.js contracts
    assert.ok(authJs.includes('contractor_supervision_active'), '60-auth.js must read contractor_supervision_active');
    assert.ok(authJs.includes('sheets_url_contractor_supervisor'), '60-auth.js must read sheets_url_contractor_supervisor');
    assert.ok(authJs.includes('oms_contractor_supervisor_csv'), '60-auth.js must cache SEGUIMIENTO_CONTRATISTA CSV');
    assert.ok(authJs.includes('buildContractorMapFromRows'), '60-auth.js must call buildContractorMapFromRows');
    assert.ok(authJs.includes('tabContratista'), '60-auth.js must toggle #tabContratista');

    // build-bundle.js contract
    assert.ok(
        buildBundleJs.includes("'assets/js/services/contractorSupervisionService.js'"),
        'build-bundle.js must include contractorSupervisionService.js in JS_MODULES'
    );
});

test('6. isClosureState identifies C. CAMPO, C.CAMPO, and EJECUTADO only', () => {
    assert.equal(svc.isClosureState('C. CAMPO'), true);
    assert.equal(svc.isClosureState('C.CAMPO'), true);
    assert.equal(svc.isClosureState('c.  campo'), true);
    assert.equal(svc.isClosureState('EJECUTADO'), true);
    assert.equal(svc.isClosureState('ejecutado'), true);

    assert.equal(svc.isClosureState('PENDIENTE'), false);
    assert.equal(svc.isClosureState('EN CAMINO'), false);
    assert.equal(svc.isClosureState('EN EJECUCION'), false);
    assert.equal(svc.isClosureState('IMPEDIDO'), false);
    assert.equal(svc.isClosureState(''), false);
    assert.equal(svc.isClosureState(null), false);
});

test('7. parseComparableDateTime and validateContractorClosureFields enforce required fields and restoration >= start time', () => {
    // parseComparableDateTime formats
    const tsSpace = svc.parseComparableDateTime('2026-12-03 14:30:00');
    const tsIsoLocal = svc.parseComparableDateTime('2026-12-03T14:30');
    const tsDmy = svc.parseComparableDateTime('03/12/2026 14:30:00');
    assert.ok(Number.isFinite(tsSpace));
    assert.equal(tsSpace, tsIsoLocal);
    assert.equal(tsSpace, tsDmy);
    assert.ok(Number.isFinite(svc.parseComparableDateTime('2026-12-03T14:30:00Z')));
    assert.ok(Number.isNaN(svc.parseComparableDateTime('')));
    assert.ok(Number.isNaN(svc.parseComparableDateTime('invalid-date')));

    // Non-closure state PENDIENTE allows empty fields
    assert.deepEqual(
        svc.validateContractorClosureFields({
            estado: 'PENDIENTE',
            tecnico: '',
            codigo: '',
            horaRestauracion: '',
            descargo: '',
            horaInicio: '03/12/2026 10:00:00'
        }),
        { valid: true }
    );

    // Closure state C. CAMPO missing all fields
    const resMissingCampo = svc.validateContractorClosureFields({
        estado: 'C. CAMPO',
        tecnico: '',
        codigo: '',
        horaRestauracion: '',
        descargo: '',
        horaInicio: '03/12/2026 10:00:00'
    });
    assert.equal(resMissingCampo.valid, false);
    assert.equal(resMissingCampo.missing.length, 4);
    assert.match(resMissingCampo.message, /Para Cerrar OMS \(C\. CAMPO o EJECUTADO\) debes completar:/);

    // Closure state EJECUTADO missing descargo and codigo
    const resMissingEjec = svc.validateContractorClosureFields({
        estado: 'EJECUTADO',
        tecnico: 'JUAN PEREZ',
        codigo: '',
        horaRestauracion: '2026-12-03 12:00',
        descargo: '',
        horaInicio: '03/12/2026 10:00:00'
    });
    assert.equal(resMissingEjec.valid, false);
    assert.deepEqual(resMissingEjec.missing, ['Código', 'Descargo']);

    // horaRestauracion < horaInicio is rejected
    const resEarlier = svc.validateContractorClosureFields({
        estado: 'C. CAMPO',
        tecnico: 'JUAN PEREZ',
        codigo: 'FUS-10',
        horaRestauracion: '2026-12-03 09:45',
        descargo: 'Normalizado',
        horaInicio: '03/12/2026 10:00:00'
    });
    assert.equal(resEarlier.valid, false);
    assert.match(resEarlier.message, /no puede ser menor a la hora de inicio del ticket \(03\/12\/2026 10:00:00\)/);

    // Valid horaRestauracion >= horaInicio is accepted
    const resValid = svc.validateContractorClosureFields({
        estado: 'EJECUTADO',
        tecnico: 'JUAN PEREZ',
        codigo: 'FUS-10',
        horaRestauracion: '2026-12-03 10:30',
        descargo: 'Se repuso fusible y se normalizó circuito',
        horaInicio: '03/12/2026 10:00:00'
    });
    assert.deepEqual(resValid, { valid: true });
});

test('8. getContractorStatusLabelForMap returns SIN ESTADO when untracked and uppercase estado when tracked', () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true });
    assert.equal(svc.getContractorStatusLabelForMap('TK-UNKNOWN'), 'SIN ESTADO');

    svc.addContractorLogOptimistic({
        ticket: 'TK-MAP-1',
        empresa: 'ALFACO',
        estado: 'pendiente'
    });
    assert.equal(svc.getContractorStatusLabelForMap('TK-MAP-1'), 'PENDIENTE');
});

test('9. closeOmsContractorLog sends closeOms: true and horaInicio to /api/update-contractor-status', async () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true });
    const prevFetch = globalThis.fetch;
    let capturedUrl = '';
    let capturedBody = null;

    globalThis.fetch = async (url, opts) => {
        capturedUrl = url;
        capturedBody = JSON.parse(opts.body);
        return {
            ok: true,
            status: 200,
            json: async () => ({
                success: true,
                entry: {
                    ticket: 'TK-CLOSE-1',
                    empresa: 'ALFACO',
                    estado: 'C. CAMPO',
                    tecnico: 'CARLOS PEREZ',
                    codigo: 'FUS-01',
                    horaRestauracion: '2026-12-03 15:10',
                    descargo: 'Cierre en campo completo'
                }
            })
        };
    };

    try {
        const result = await svc.closeOmsContractorLog({
            ticket: 'TK-CLOSE-1',
            odm: 'ODM-123',
            estado: 'C. CAMPO',
            tecnico: 'CARLOS PEREZ',
            codigo: 'FUS-01',
            horaRestauracion: '2026-12-03 15:10',
            descargo: 'Cierre en campo completo',
            horaInicio: '03/12/2026 13:00:00'
        });

        assert.equal(result.success, true);
        assert.equal(capturedUrl, '/api/update-contractor-status');
        assert.equal(capturedBody.closeOms, true);
        assert.equal(capturedBody.horaInicio, '03/12/2026 13:00:00');
        assert.equal(capturedBody.ticket, 'TK-CLOSE-1');
        assert.equal(svc.getContractorStatusLabelForMap('TK-CLOSE-1'), 'C. CAMPO');
        assert.equal(svc.isTicketClosedForContractor('TK-CLOSE-1'), true);
    } finally {
        globalThis.fetch = prevFetch;
    }
});

test('10. Option 4A closure lock: saving C. CAMPO / EJECUTADO stays editable until closeOmsContractorLog or Cerrado_OMS', async () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
        const body = JSON.parse(opts.body);
        return {
            ok: true,
            status: 200,
            json: async () => ({
                success: true,
                entry: Object.assign({ fecha: '2026-12-04 10:00:00', empresa: 'ALFACO' }, body)
            })
        };
    };

    try {
        await svc.saveContractorLog({
            ticket: 'TK-4A-1',
            estado: 'EJECUTADO',
            tecnico: 'JUAN PEREZ',
            codigo: 'FUS-10',
            horaRestauracion: '2026-12-04 09:50',
            descargo: 'Fusible cambiado'
        });

        assert.equal(svc.isTicketClosedForContractor('TK-4A-1'), false, 'saveContractorLog must NOT lock ticket even with all 4 fields');

        await svc.closeOmsContractorLog({
            ticket: 'TK-4A-1',
            estado: 'EJECUTADO',
            tecnico: 'JUAN PEREZ',
            codigo: 'FUS-10',
            horaRestauracion: '2026-12-04 09:50',
            descargo: 'Fusible cambiado'
        });

        assert.equal(svc.isTicketClosedForContractor('TK-4A-1'), true, 'closeOmsContractorLog MUST lock ticket with closedOms: true');

        // CSV / Rows parsing for Cerrado_OMS
        const mapRef = globalThis.contractorRecordsMap;
        svc.buildContractorMapFromRows([
            {
                Ticket: 'TK-ROW-OPEN',
                Estado: 'C. CAMPO',
                Tecnico: 'ANA DIAZ',
                Codigo: 'C1',
                Hora_Restauracion: '10:00',
                Descargo: 'En campo pero sin cerrar OMS',
                Cerrado_OMS: 'NO'
            },
            {
                Ticket: 'TK-ROW-CLOSED',
                Estado: 'C. CAMPO',
                Tecnico: 'ANA DIAZ',
                Codigo: 'C1',
                Hora_Restauracion: '10:00',
                Descargo: 'Cerrado definitivo',
                Cerrado_OMS: 'Sí'
            }
        ], mapRef);

        assert.equal(svc.isTicketClosedForContractor('TK-ROW-OPEN'), false);
        assert.equal(svc.isTicketClosedForContractor('TK-ROW-CLOSED'), true);
    } finally {
        globalThis.fetch = prevFetch;
    }
});

test('11. Historial_JSON supports GAS {f, est, tec, cod} and legacy {f, e, t, c} and deduplicates trailing snapshot', () => {
    setupGlobals({ role: 'admin', active: true });
    const targetMap = new Map();
    const historial = JSON.stringify([
        {
            f: '2026-12-04 08:00:00',
            est: 'EN CAMINO',
            tec: 'pedro soto',
            cod: 'C-01',
            hr: '',
            d: 'En ruta',
            u: 'ALFACO'
        },
        {
            f: '2026-12-04 09:30:00',
            est: 'EJECUTADO',
            tec: 'PEDRO SOTO',
            cod: 'C-99',
            hr: '09:20',
            d: 'Reparado empalme',
            u: 'ALFACO'
        }
    ]);

    svc.buildContractorMapFromRows([
        {
            Fecha_Actualizacion: '2026-12-04 09:30:00',
            Ticket: 'TK-HIST-DEDUP',
            Empresa: 'ALFACO',
            Estado: 'EJECUTADO',
            Tecnico: 'PEDRO SOTO',
            Codigo: 'C-99',
            Hora_Restauracion: '09:20',
            Descargo: 'Reparado empalme',
            Historial_JSON: historial
        }
    ], targetMap);

    const rec = targetMap.get('tk-hist-dedup');
    assert.ok(rec);
    assert.equal(rec.history.length, 2, 'Duplicate trailing snapshot in Historial_JSON must be dropped');
    assert.equal(rec.history[0].estado, 'EJECUTADO');
    assert.equal(rec.history[1].estado, 'EN CAMINO');
    assert.equal(rec.history[1].tecnico, 'PEDRO SOTO');
    assert.equal(rec.history[1].codigo, 'C-01');
});

test('12. Live read, tombstone optimistic cache, 15s grace window, and deleteContractorLog', async () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true, enabled: ['ALFACO'] });
    assert.equal(svc.canDeleteContractorSupervision(), true);

    setupGlobals({ role: 'admin', contractor: '*', active: true, enabled: ['ALFACO'] });
    assert.equal(svc.canDeleteContractorSupervision(), true);

    setupGlobals({ role: 'contractor', contractor: 'NO_HAB', active: true, enabled: ['ALFACO'] });
    assert.equal(svc.canDeleteContractorSupervision(), false);

    // Back to authorized contractor
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true, enabled: ['ALFACO'] });
    globalThis.sessionStorage.setItem('oms_contractor_supervisor_csv', 'Ticket,Tecnico\nTK-DEL-1,FEDERICO');
    svc.addContractorLogOptimistic({
        ticket: 'TK-DEL-1',
        estado: 'EN CAMINO',
        tecnico: 'FEDERICO'
    });
    assert.ok(svc.getContractorDataForTicket('TK-DEL-1'));

    const prevFetch = globalThis.fetch;
    let deleteBody = null;
    globalThis.fetch = async (url, opts) => {
        if (opts && opts.method === 'POST') {
            deleteBody = JSON.parse(opts.body);
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true, message: 'Eliminado OK' })
            };
        }
        return { ok: false, status: 500, json: async () => ({}) };
    };

    try {
        const delRes = await svc.deleteContractorLog('TK-DEL-1');
        assert.equal(delRes.success, true);
        assert.deepEqual(delRes.deletedTickets, ['TK-DEL-1']);
        assert.deepEqual(deleteBody, { action: 'delete', tickets: ['TK-DEL-1'] });
        assert.equal(svc.getContractorDataForTicket('TK-DEL-1'), null);
        assert.equal(globalThis.sessionStorage.getItem('oms_contractor_supervisor_csv'), null);

        // Stale 5-min CSV still has FEDERICO -> tombstone must keep it deleted!
        svc.buildContractorMapFromRows([
            { Ticket: 'TK-DEL-1', Estado: 'EN CAMINO', Tecnico: 'FEDERICO' },
            { Ticket: 'TK-KEEP-1', Estado: 'PENDIENTE', Tecnico: 'MARIO' }
        ], globalThis.contractorRecordsMap);

        assert.equal(svc.getContractorDataForTicket('TK-DEL-1'), null, 'Tombstone must suppress stale CSV row');
        assert.equal(svc.getContractorDataForTicket('TK-KEEP-1').latest.tecnico, 'MARIO');

        // Live API 15s grace window vs >15s deleted in Google Sheets
        const now = Date.now();
        globalThis.sessionStorage.setItem('oms_contractor_optimistic_v1', JSON.stringify({
            'tk-inflight': {
                ts: now - 3000,
                entry: { ticket: 'TK-INFLIGHT', estado: 'EN EJECUCION', tecnico: 'RECIENTE', fecha: '2026-12-04 12:00:00' }
            },
            'tk-stale-deleted': {
                ts: now - 25000,
                entry: { ticket: 'TK-STALE-DELETED', estado: 'EN CAMINO', tecnico: 'BORRADO_EN_SHEETS', fecha: '2026-12-04 11:00:00' }
            }
        }));

        globalThis.fetch = async (url, opts) => {
            assert.equal(url, '/api/update-contractor-status');
            assert.equal(opts.method, 'GET');
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    liveSupported: true,
                    rows: [
                        { Ticket: 'TK-LIVE-1', Estado: 'PENDIENTE', Tecnico: 'JUAN LIVE' }
                    ]
                })
            };
        };

        const liveRes = await svc.loadContractorLogsLive();
        assert.equal(liveRes.ok, true);
        assert.equal(liveRes.liveSupported, true);
        assert.ok(svc.getContractorDataForTicket('TK-LIVE-1'), 'Live row loaded');
        assert.ok(svc.getContractorDataForTicket('TK-INFLIGHT'), 'In-flight <=15s optimistic entry preserved');
        assert.equal(svc.getContractorDataForTicket('TK-STALE-DELETED'), null, '>15s optimistic entry missing from live GAS must NOT resurrect');

        const remainingOpt = JSON.parse(globalThis.sessionStorage.getItem('oms_contractor_optimistic_v1') || '{}');
        assert.equal(remainingOpt['tk-stale-deleted'], undefined, 'Stale deleted entry removed from optimistic storage');
    } finally {
        globalThis.fetch = prevFetch;
    }
});

test('13. Route order persistence (ordenRuta & saveContractorRouteOrder) and technician phone cleanup on JC change', async () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true, enabled: ['ALFACO'] });

    // Parse Orden_Ruta from rows
    svc.buildContractorMapFromRows([
        {
            Ticket: 'TK-RUTA-1',
            Estado: 'EN CAMINO',
            Tecnico: 'CARLOS PEREZ',
            Telefono_Tecnico: '999 888 777',
            Info_Tecnico: 'REPARACIONES · BT',
            Orden_Ruta: '3'
        }
    ], globalThis.contractorRecordsMap);

    assert.equal(svc.getContractorDataForTicket('TK-RUTA-1').latest.ordenRuta, 3);

    // Updating status without ordenRuta preserves existing ordenRuta = 3;
    // changing tecnico without phone clears old tecnicoTelefono & tecnicoInfo!
    svc.addContractorLogOptimistic({
        ticket: 'TK-RUTA-1',
        estado: 'EN EJECUCION',
        tecnico: 'NUEVO MANUAL'
    });
    const afterChange = svc.getContractorDataForTicket('TK-RUTA-1').latest;
    assert.equal(afterChange.ordenRuta, 3, 'Should preserve existing ordenRuta when undefined');
    assert.equal(afterChange.tecnicoTelefono, '', 'Should clear old phone when JC changed');
    assert.equal(afterChange.tecnicoInfo, '', 'Should clear old info when JC changed');

    // Clearing ordenRuta with '' sets null
    svc.addContractorLogOptimistic({
        ticket: 'TK-RUTA-1',
        estado: 'EN EJECUCION',
        tecnico: 'NUEVO MANUAL',
        ordenRuta: ''
    });
    assert.equal(svc.getContractorDataForTicket('TK-RUTA-1').latest.ordenRuta, null);

    // saveContractorRouteOrder batch save
    const prevFetch = globalThis.fetch;
    let capturedBatch = null;
    globalThis.fetch = async (url, opts) => {
        capturedBatch = JSON.parse(opts.body);
        return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, syncedToSheets: true, count: 2 })
        };
    };

    try {
        const res = await svc.saveContractorRouteOrder([
            { ticket: 'TK-RUTA-1', ordenRuta: 1 },
            { ticket: 'TK-RUTA-NEW', ordenRuta: 2 }
        ]);
        assert.equal(res.success, true);
        assert.equal(capturedBatch.entries.length, 2);
        assert.equal(capturedBatch.entries[0].ticket, 'TK-RUTA-1');
        assert.equal(capturedBatch.entries[0].estado, 'EN EJECUCION');
        assert.equal(capturedBatch.entries[0].ordenRuta, 1);
        assert.equal(capturedBatch.entries[1].ticket, 'TK-RUTA-NEW');
        assert.equal(capturedBatch.entries[1].estado, 'PENDIENTE');
        assert.equal(capturedBatch.entries[1].ordenRuta, 2);
        assert.equal(svc.getContractorDataForTicket('TK-RUTA-1').latest.ordenRuta, 1);
        assert.equal(svc.getContractorDataForTicket('TK-RUTA-NEW').latest.ordenRuta, 2);
    } finally {
        globalThis.fetch = prevFetch;
    }
});

test('14. OperaLog sessionStorage cache, force=1 refresh, loading UI, resolveJcTurnSmart, and modal delete button', async () => {
    setupGlobals({ role: 'contractor', contractor: 'ALFACO', active: true, enabled: ['ALFACO'] });
    if (typeof svc._resetContractorServiceStateForTests === 'function') {
        svc._resetContractorServiceStateForTests();
    }

    const sampleTurns = [
        { nombres: 'JUAN CARLOS PEREZ GOMEZ', frente: 'REPARACIONES', skill: 'BT', celular: '987654321', contratista: 'ALFACO' },
        { nombres: 'CARLOS PEREZ SOTO', frente: 'TEKO', skill: 'MT/BT', celular: '912345678', contratista: 'ALFACO' },
        { nombres: 'MIGUEL ÁNGEL NÚÑEZ', frente: 'ADMINISTRATIVO', skill: 'OFICINA', celular: '900111222', contratista: 'ALFACO' }
    ];

    // Smart JC resolution: accents, tokens, startsWith + shortest name
    const exactAccented = svc.resolveJcTurnSmart('miguel angel nunez', sampleTurns);
    assert.ok(exactAccented);
    assert.equal(exactAccented.nombres, 'MIGUEL ÁNGEL NÚÑEZ');
    assert.equal(exactAccented.tecnicoInfo, 'ADMINISTRATIVO · OFICINA');

    const tokenMatch = svc.resolveJcTurnSmart('carlos perez', sampleTurns);
    assert.ok(tokenMatch);
    assert.equal(tokenMatch.nombres, 'CARLOS PEREZ SOTO', 'Should prefer startsWith("CARLOS PEREZ") and shorter name');

    const nonConsecutiveTokens = svc.resolveJcTurnSmart('juan gomez', sampleTurns);
    assert.ok(nonConsecutiveTokens);
    assert.equal(nonConsecutiveTokens.nombres, 'JUAN CARLOS PEREZ GOMEZ');

    assert.equal(svc.resolveJcTurnSmart('NOMBRE INEXISTENTE', sampleTurns), null);

    // OperaLog sessionStorage caching & force=1 + loading state
    const prevFetch = globalThis.fetch;
    const prevDocument = globalThis.document;
    const prevConfirm = globalThis.confirm;
    let fetchCalls = [];
    let resolveInFlight;

    // Minimal DOM mock for modal + JC dropdown + delete button
    const elements = {};
    const makeEl = (id, tag = 'div') => {
        const listeners = {};
        const el = {
            id,
            tagName: tag.toUpperCase(),
            value: '',
            textContent: '',
            innerHTML: '',
            hidden: false,
            disabled: false,
            style: { display: '' },
            attributes: {},
            classList: { toggle: () => {}, add: () => {}, remove: () => {} },
            setAttribute(k, v) { this.attributes[k] = v; },
            removeAttribute(k) { delete this.attributes[k]; },
            addEventListener(type, fn) {
                listeners[type] = listeners[type] || [];
                listeners[type].push(fn);
            },
            dispatchEvent(evt) {
                const list = listeners[evt.type] || [];
                list.forEach(fn => fn(evt));
            },
            click() {
                this.dispatchEvent({ type: 'click', target: this, preventDefault() {} });
            },
            focus() {
                if (globalThis.document) {
                    globalThis.document.activeElement = this;
                }
                this.dispatchEvent({ type: 'focus', target: this });
            },
            contains(target) { return target === this; },
            querySelectorAll() { return []; }
        };
        elements[id] = el;
        return el;
    };

    const overlay = makeEl('contractorSupModalOverlay');
    overlay.style.display = 'none';
    makeEl('contractorSupModalTicketNum');
    makeEl('contractorSupPillTicket');
    makeEl('contractorSupPillOdm');
    makeEl('contractorSupPillSed');
    makeEl('contractorSupPillSuministro');
    makeEl('contractorSupPillIntervalo');
    makeEl('contractorSupPillHoraInicio');
    makeEl('contractorSupInputEstado', 'input');
    const inTecnico = makeEl('contractorSupInputTecnico', 'input');
    makeEl('contractorSupInputCodigo', 'input');
    makeEl('contractorSupInputHoraRest', 'input');
    makeEl('contractorSupInputDescargo', 'textarea');
    makeEl('contractorSupFeedback');
    const ddJc = makeEl('contractorSupJcDropdown');
    ddJc.hidden = true;
    makeEl('btnRefreshContractorOperaLogJc', 'button');
    makeEl('btnSaveContractorSupLog', 'button');
    makeEl('btnCloseOmsContractor', 'button');
    const btnDelete = makeEl('btnDeleteContractorSupLog', 'button');
    makeEl('btnCloseContractorSupModal', 'button');
    makeEl('btnCancelContractorSupModal', 'button');
    makeEl('contractorSupForm', 'form');
    makeEl('contractorSupEstadoChips');

    globalThis.document = {
        readyState: 'complete',
        activeElement: null,
        getElementById: (id) => elements[id] || null,
        querySelectorAll: () => [],
        addEventListener: () => {}
    };

    globalThis.fetch = (url, opts) => {
        fetchCalls.push({ url, method: (opts && opts.method) || 'GET' });
        if (url.startsWith('/api/operalog-turns')) {
            return new Promise((resolve) => {
                resolveInFlight = () => resolve({
                    ok: true,
                    status: 200,
                    json: async () => ({ ok: true, rows: sampleTurns, contratista: 'ALFACO' })
                });
            });
        }
        return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ success: true, message: 'OK' })
        });
    };

    try {
        svc.initContractorSupModalEvents();

        // Open modal for untracked ticket -> btnDelete must be hidden
        svc.openContractorSupModal('TK-MODAL-1');
        assert.equal(btnDelete.style.display, 'none', 'Delete button hidden when ticket has no log');
        assert.equal(svc.isOperaLogLoading(), true, 'OperaLog request should be in flight');

        // Focus technician input while in-flight -> shows loading message instead of Sin coincidencias
        inTecnico.focus();
        assert.equal(ddJc.hidden, false);
        assert.ok(ddJc.innerHTML.includes('Cargando cuadrillas en turno de OperaLog'), 'Should show loading message while in-flight');

        // Resolve OperaLog request -> dropdown automatically re-renders with candidates!
        resolveInFlight();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(svc.isOperaLogLoading(), false);
        assert.ok(ddJc.innerHTML.includes('CARLOS PEREZ SOTO'), 'Dropdown should re-render candidates once resolved');

        // Subsequent loadContractorOperaLogTurns(false) with fresh sessionStorage in a new service state should NOT hit network
        const callsAfterFirst = fetchCalls.length;
        await svc.loadContractorOperaLogTurns(false);
        assert.equal(fetchCalls.length, callsAfterFirst, 'Cached turns should avoid extra network fetch');

        // Force refresh hits ?servicio=BT&force=1
        const forcePromise = svc.loadContractorOperaLogTurns(true);
        resolveInFlight();
        await forcePromise;
        assert.equal(fetchCalls[fetchCalls.length - 1].url, '/api/operalog-turns?servicio=BT&force=1');

        // Submit form with partial JC name -> resolveJcTurnSmart normalizes to full name
        inTecnico.value = 'juan gomez';
        elements['contractorSupInputEstado'].value = 'EN CAMINO';
        elements['contractorSupForm'].dispatchEvent({ type: 'submit', preventDefault() {} });
        await new Promise((r) => setTimeout(r, 10));
        const saved = svc.getContractorDataForTicket('TK-MODAL-1');
        assert.ok(saved);
        assert.equal(saved.latest.tecnico, 'JUAN CARLOS PEREZ GOMEZ');
        assert.equal(saved.latest.tecnicoInfo, 'REPARACIONES · BT');

        // Re-open modal for existing unlocked ticket -> btnDelete is visible!
        svc.openContractorSupModal('TK-MODAL-1');
        assert.equal(btnDelete.style.display, '', 'Delete button visible for existing unlocked log');

        // Click btnDelete -> confirms, deletes log, closes modal
        let confirmCalled = false;
        globalThis.confirm = () => { confirmCalled = true; return true; };
        btnDelete.click();
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(confirmCalled, true);
        assert.equal(overlay.style.display, 'none');
        assert.equal(svc.getContractorDataForTicket('TK-MODAL-1'), null);
    } finally {
        globalThis.fetch = prevFetch;
        globalThis.document = prevDocument;
        globalThis.confirm = prevConfirm;
    }
});
