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
    } finally {
        globalThis.fetch = prevFetch;
    }
});
