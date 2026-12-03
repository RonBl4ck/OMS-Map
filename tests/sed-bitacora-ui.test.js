const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('index.html define el modal de Supervisión en 2 columnas con la Bitácora SED y preserva IDs existentes', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');

    // Clases de layout 2 columnas
    const requiredClasses = [
        'sup-modal-wide-dialog',
        'sup-modal-two-col',
        'sup-col-ticket',
        'sup-col-sed-bitacora'
    ];
    for (const cls of requiredClasses) {
        assert.ok(html.includes(cls), `index.html debe incluir la clase "${cls}"`);
    }

    // IDs y atributos nuevos de Bitácora SED
    const requiredBitacoraTokens = [
        'id="supBitacoraSedCode"',
        'id="supBitacoraSedCount"',
        'id="supBitacoraLlave"',
        'id="supBitacoraFallaChips"',
        'data-falla="SECCIONADOR"',
        'data-falla="FUSIBLE"',
        'data-falla="RED MONTADA"',
        'id="supBitacoraDescripcion"',
        'id="btnSaveSedBitacora"',
        'id="supBitacoraFeedback"',
        'id="supBitacoraHistoryContainer"',
        'id="btnToggleSedBitacoraConfig"',
        'id="supBitacoraBdConfig"',
        'id="inputSedBitacoraScriptUrl"',
        'id="btnSaveSedBitacoraConfig"'
    ];
    for (const token of requiredBitacoraTokens) {
        assert.ok(html.includes(token), `index.html debe contener ${token}`);
    }

    // Compatibilidad 100% con IDs existentes del modal de supervisión
    const preservedIds = [
        'id="supervisorModalOverlay"',
        'id="supModalTicketNum"',
        'id="supModalBadgeEmpresa"',
        'id="supModalBadgeEstadoOms"',
        'id="supModalSed"',
        'id="supModalAlimentador"',
        'id="supModalFalla"',
        'id="supHeroLatestContainer"',
        'id="supQuickOperativoChips"',
        'id="supInputJefeCuadrilla"',
        'id="supJcDropdown"',
        'id="supInputFinEstimado"',
        'id="supJcContactCard"',
        'id="supInputEstadoOperativo"',
        'id="supInputDetalleOperativo"',
        'id="supQuickCriticoChips"',
        'id="supInputEstadoCritico"',
        'id="supInputDetalleCritico"',
        'id="supSaveFeedback"',
        'id="btnSaveSupervisorLog"',
        'id="supTimelineCount"',
        'id="supTimelineContainer"'
    ];
    for (const token of preservedIds) {
        assert.ok(html.includes(token), `index.html debe preservar ${token}`);
    }
});

test('assets/css/30-tables-modals.css define estilos de 2 columnas, Bitácora SED y responsive @media (max-width: 1024px)', () => {
    const css = fs.readFileSync(path.join(root, 'assets', 'css', '30-tables-modals.css'), 'utf-8');

    assert.ok(css.includes('.sup-modal-wide-dialog'), 'CSS debe definir .sup-modal-wide-dialog');
    assert.ok(css.includes('.sup-modal-two-col'), 'CSS debe definir .sup-modal-two-col');
    assert.ok(css.includes('.sup-col-sed-bitacora'), 'CSS debe definir .sup-col-sed-bitacora');
    assert.ok(css.includes('.sup-sed-falla-chip'), 'CSS debe definir .sup-sed-falla-chip');
    assert.ok(css.includes('.sup-sed-history-card'), 'CSS debe definir .sup-sed-history-card');
    assert.ok(css.includes('.sup-timeline-latest-badge'), 'CSS debe definir .sup-timeline-latest-badge');
    assert.match(css, /@media\s*\(\s*max-width\s*:\s*1024px\s*\)/, 'CSS debe incluir breakpoint responsive @media (max-width: 1024px)');
});

test('assets/js/components/modalsManager.js define renderSedBitacoraPanel, maneja btnSaveSedBitacora y destaca ÚLTIMA en renderSupervisorTimeline', () => {
    const js = fs.readFileSync(path.join(root, 'assets', 'js', 'components', 'modalsManager.js'), 'utf-8');

    assert.ok(js.includes('function renderSedBitacoraPanel'), 'modalsManager.js debe definir renderSedBitacoraPanel');
    assert.ok(js.includes('btnSaveSedBitacora'), 'modalsManager.js debe manejar btnSaveSedBitacora');
    assert.ok(js.includes('is-latest-entry'), 'renderSupervisorTimeline debe marcar la última entrada con is-latest-entry');
    assert.ok(js.includes('ÚLTIMA'), 'renderSupervisorTimeline debe mostrar el badge ÚLTIMA');

    // Verificar exportación del módulo y renderizado funcional básico con DOM simulado
    const ModalsManager = require('../assets/js/components/modalsManager.js');
    assert.equal(typeof ModalsManager.renderSedBitacoraPanel, 'function', 'ModalsManager debe exportar renderSedBitacoraPanel');
    assert.equal(typeof ModalsManager.renderSupervisorTimeline, 'function', 'ModalsManager debe exportar renderSupervisorTimeline');

    const SedBitacoraService = require('../assets/js/services/sedBitacoraService.js');
    SedBitacoraService.setSedBitacoraEntries([
        {
            fecha: '2026-11-29 10:00:00',
            sed: '04123A',
            alimentador: 'SJL-04',
            ticket: '2600999',
            llave: 'L2',
            tipoFalla: 'SECCIONADOR, FUSIBLE',
            descripcion: 'Seccionador con falso contacto en fase R',
            usuario: 'PLUZ'
        }
    ], 'sheets');

    const fakeNodes = {
        supBitacoraSedCode: { textContent: '' },
        supBitacoraSedCount: { textContent: '' },
        supBitacoraHistoryContainer: { innerHTML: '' },
        supBitacoraBdStatus: { textContent: '' },
        supTimelineContainer: { innerHTML: '' },
        supTimelineCount: { textContent: '' }
    };

    const prevDoc = global.document;
    const prevSedSvc = global.SedBitacoraService;
    const prevGetSupData = global.getSupervisorDataForTicket;

    try {
        global.document = {
            getElementById(id) { return fakeNodes[id] || null; },
            querySelectorAll() { return []; }
        };
        global.SedBitacoraService = SedBitacoraService;
        global.getSupervisorDataForTicket = () => ({
            latest: {
                fecha: '2026-11-30 14:20:00',
                estadoOperativo: 'EN EJECUCION',
                jefeCuadrilla: 'PEREZ',
                detalleOperativo: 'En maniobras',
                usuario: 'PLUZ'
            },
            history: [
                {
                    fecha: '2026-11-30 14:20:00',
                    estadoOperativo: 'EN EJECUCION',
                    jefeCuadrilla: 'PEREZ',
                    detalleOperativo: 'En maniobras',
                    usuario: 'PLUZ'
                },
                {
                    fecha: '2026-11-30 13:00:00',
                    estadoOperativo: 'EN CAMINO',
                    jefeCuadrilla: 'PEREZ',
                    detalleOperativo: 'Saliendo',
                    usuario: 'PLUZ'
                }
            ]
        });

        ModalsManager.renderSedBitacoraPanel('SED 04123A');
        assert.equal(fakeNodes.supBitacoraSedCode.textContent, '04123A');
        assert.equal(fakeNodes.supBitacoraSedCount.textContent, '1');
        assert.ok(fakeNodes.supBitacoraHistoryContainer.innerHTML.includes('L2'));
        assert.ok(fakeNodes.supBitacoraHistoryContainer.innerHTML.includes('SECCIONADOR'));
        assert.ok(fakeNodes.supBitacoraHistoryContainer.innerHTML.includes('falso contacto'));

        ModalsManager.renderSupervisorTimeline('2600999');
        assert.equal(String(fakeNodes.supTimelineCount.textContent), '2');
        assert.ok(fakeNodes.supTimelineContainer.innerHTML.includes('is-latest-entry'));
        assert.ok(fakeNodes.supTimelineContainer.innerHTML.includes('ÚLTIMA'));
    } finally {
        global.document = prevDoc;
        global.SedBitacoraService = prevSedSvc;
        global.getSupervisorDataForTicket = prevGetSupData;
    }
});

test('20-dashboard.js conecta initSedBitacoraEvents y syncSedBitacoraContext al abrir Supervisión PLUZ', () => {
    const dashSrc = fs.readFileSync(path.join(process.cwd(), 'assets/js/20-dashboard.js'), 'utf-8');
    assert.match(dashSrc, /ModalsManager\.initSedBitacoraEvents\(\)/);
    assert.match(dashSrc, /ModalsManager\.syncSedBitacoraContext\(/);
    assert.match(dashSrc, /sup-timeline-latest-badge/);
});
