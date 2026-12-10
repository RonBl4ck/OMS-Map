const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const indexHtmlPath = path.join(ROOT, 'index.html');
const dashboardCssPath = path.join(ROOT, 'assets', 'css', '20-dashboard.css');
const domUtilsPath = path.join(ROOT, 'assets', 'js', 'utils', 'domUtils.js');
const contractorSvcPath = path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js');
const mapBulkPath = path.join(ROOT, 'assets', 'js', 'components', 'contractorMapBulkManager.js');
const excelBulkPath = path.join(ROOT, 'assets', 'js', 'components', 'contractorExcelBulkManager.js');

function createMemoryStorage(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); },
        clear: () => { store.clear(); }
    };
}

function resetGlobals() {
    delete global.window;
    delete global.document;
    delete global.sessionStorage;
    delete global.fetch;
    delete global.confirm;
    delete global.DomUtils;
    delete global.getOmsStatusClass;
    delete global.ContractorSupervisionService;
    delete global.ContractorMapBulkManager;
    delete global.ContractorExcelBulkManager;
    delete global.tdOmsRecords;
    delete global.mapLocations;
    delete global.markerMap;
    delete global.contractorRecordsMap;
    delete global.CONTRACTOR_SUPERVISION_ACTIVE;
    delete global.CONTRACTOR_SUPERVISION_ENABLED;
    delete global.showAppNotification;
    delete require.cache[domUtilsPath];
    delete require.cache[contractorSvcPath];
    delete require.cache[mapBulkPath];
    delete require.cache[excelBulkPath];
}

function loadFreshEnv(overrides = {}) {
    resetGlobals();
    global.window = global;
    const domUtils = require(domUtilsPath);
    global.DomUtils = domUtils;
    global.getOmsStatusClass = domUtils.getOmsStatusClass;
    global.showAppNotification = () => {};
    global.sessionStorage = createMemoryStorage({
        oms_user_role: 'contractor',
        oms_assigned_contractor: 'ALFACO',
        oms_auth_token: 'test-token'
    });
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.CONTRACTOR_SUPERVISION_ENABLED = ['ALFACO'];
    global.contractorRecordsMap = new Map();
    Object.assign(global, overrides);
    const svc = require(contractorSvcPath);
    global.ContractorSupervisionService = svc;
    const mapBulk = require(mapBulkPath);
    global.ContractorMapBulkManager = mapBulk;
    const excelBulk = require(excelBulkPath);
    global.ContractorExcelBulkManager = excelBulk;
    return { svc, mapBulk, excelBulk };
}

function makeMockElement(id, tag = 'div') {
    const listeners = {};
    return {
        id,
        tagName: tag.toUpperCase(),
        value: '',
        textContent: '',
        innerHTML: '',
        hidden: false,
        disabled: false,
        checked: false,
        style: { display: '' },
        attributes: {},
        classList: { toggle: () => {}, add: () => {}, remove: () => {} },
        setAttribute(k, v) { this.attributes[k] = String(v); },
        getAttribute(k) { return this.attributes[k] || null; },
        removeAttribute(k) { delete this.attributes[k]; },
        addEventListener(type, fn) {
            listeners[type] = listeners[type] || [];
            listeners[type].push(fn);
        },
        dispatchEvent(evt) {
            const list = listeners[evt.type] || [];
            list.forEach((fn) => fn(evt));
        },
        focus() {},
        contains(target) { return target === this; },
        querySelectorAll() { return []; }
    };
}

test('1. getSapFsmAssignmentInfo clasifica Asignado, En Ejecución, Escalado Asignado, Tecnico SAP y excluye Por Fuera / Sin asignar', () => {
    const { svc } = loadFreshEnv({
        tdOmsRecords: [
            { ticket: 'TK-ASIG', estado: 'Asignado', tecnico_fsm: 'PEREZ LOPEZ JUAN' },
            { ticket: 'TK-EJEC', estado: 'En Ejecución', tecnico_fsm: 'GOMEZ LUIS' },
            { ticket: 'TK-ESC', estado: 'Escalado Asignado', tecnico_fsm: '' },
            { ticket: 'TK-SAP-TEC', estado: 'Pendiente', Tecnico: 'ROJAS MARIO' },
            { ticket: 'TK-PEND', estado: 'Pendiente', Tecnico: 'Sin asignar' },
            { ticket: 'TK-PEND-NA', estado: 'Pendiente', Tecnico: '--' },
            { ticket: 'TK-FUERA', estado: 'Asignado por fuera', Tecnico: 'EXTERNO UNO' }
        ]
    });

    const rAsig = svc.getSapFsmAssignmentInfo('TK-ASIG');
    assert.equal(rAsig.isAssigned, true);
    assert.equal(rAsig.omsEstado, 'Asignado');
    assert.equal(rAsig.fsmTecnico, 'PEREZ LOPEZ JUAN');
    assert.ok(rAsig.summary.includes('Asignado'));
    assert.ok(rAsig.summary.includes('PEREZ LOPEZ JUAN'));

    const rEjec = svc.getSapFsmAssignmentInfo('TK-EJEC');
    assert.equal(rEjec.isAssigned, true);
    assert.equal(rEjec.omsEstado, 'En Ejecución');

    const rEsc = svc.getSapFsmAssignmentInfo('TK-ESC');
    assert.equal(rEsc.isAssigned, true);
    assert.equal(rEsc.omsEstado, 'Escalado Asignado');
    assert.equal(rEsc.fsmTecnico, '');

    const rSapTec = svc.getSapFsmAssignmentInfo('TK-SAP-TEC');
    assert.equal(rSapTec.isAssigned, true);
    assert.equal(rSapTec.fsmTecnico, 'ROJAS MARIO');

    const rPend = svc.getSapFsmAssignmentInfo('TK-PEND');
    assert.equal(rPend.isAssigned, false);
    assert.equal(rPend.fsmTecnico, '');
    assert.equal(rPend.summary, '');

    const rPendNa = svc.getSapFsmAssignmentInfo('TK-PEND-NA');
    assert.equal(rPendNa.isAssigned, false);

    const rFuera = svc.getSapFsmAssignmentInfo('TK-FUERA');
    assert.equal(rFuera.isAssigned, false);

    // Override explícito
    const rOverride = svc.getSapFsmAssignmentInfo('TK-X', { Estados: 'Escalado Asignado', Técnico: 'DIAZ ANA' });
    assert.equal(rOverride.isAssigned, true);
    assert.equal(rOverride.omsEstado, 'Escalado Asignado');
    assert.equal(rOverride.fsmTecnico, 'DIAZ ANA');
});

test('2. Modal individual muestra #contractorSupSapWarning y solicita confirmación no bloqueante al guardar tickets asignados en SAP/FSM', async () => {
    const elements = {};
    const ids = [
        'contractorSupModalOverlay',
        'contractorSupModalTicketNum',
        'contractorSupPillTicket',
        'contractorSupPillOdm',
        'contractorSupPillSed',
        'contractorSupPillSuministro',
        'contractorSupPillIntervalo',
        'contractorSupPillHoraInicio',
        'contractorSupSapWarning',
        'contractorSupInputEstado',
        'contractorSupInputTecnico',
        'contractorSupInputCodigo',
        'contractorSupInputHoraRest',
        'contractorSupInputDescargo',
        'contractorSupFeedback',
        'contractorSupJcDropdown',
        'btnRefreshContractorOperaLogJc',
        'btnSaveContractorSupLog',
        'btnCloseOmsContractor',
        'btnDeleteContractorSupLog',
        'btnCloseContractorSupModal',
        'btnCancelContractorSupModal',
        'contractorSupForm',
        'contractorSupEstadoChips'
    ];
    ids.forEach((id) => {
        elements[id] = makeMockElement(id);
    });
    elements.contractorSupModalOverlay.style.display = 'none';
    elements.contractorSupSapWarning.style.display = 'none';

    const confirmPrompts = [];
    let confirmReturnValue = false;
    const fetchCalls = [];

    const { svc } = loadFreshEnv({
        document: {
            readyState: 'complete',
            activeElement: null,
            getElementById: (id) => elements[id] || null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        tdOmsRecords: [
            { ticket: 'TK-SAP-1', estado: 'Escalado Asignado', tecnico_fsm: 'PEREZ JUAN' },
            { ticket: 'TK-FREE-1', estado: 'Pendiente', tecnico_fsm: '' }
        ],
        confirm: (msg) => {
            confirmPrompts.push(msg);
            return confirmReturnValue;
        },
        fetch: async (url, opts) => {
            fetchCalls.push({ url, method: opts && opts.method });
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true, entry: { ticket: 'TK-SAP-1', estado: 'EN CAMINO', tecnico: 'CARLOS RUIZ' } })
            };
        }
    });

    // 2a. Abrir modal con ticket asignado en SAP/FSM -> banner visible
    svc.openContractorSupModal('TK-SAP-1');
    assert.equal(elements.contractorSupSapWarning.style.display, 'block');
    assert.ok(elements.contractorSupSapWarning.textContent.includes('SAP/FSM'));
    assert.ok(elements.contractorSupSapWarning.textContent.includes('Escalado Asignado'));
    assert.ok(elements.contractorSupSapWarning.textContent.includes('PEREZ JUAN'));

    // 2b. Enviar formulario pero usuario cancela confirm -> NO guarda ni cierra modal
    elements.contractorSupInputEstado.value = 'EN CAMINO';
    elements.contractorSupInputTecnico.value = 'CARLOS RUIZ';
    confirmReturnValue = false;

    const saveCallsBeforeCancel = fetchCalls.filter((c) => c.url === '/api/update-contractor-status').length;
    elements.contractorSupForm.dispatchEvent({ type: 'submit', preventDefault() {} });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(confirmPrompts.length, 1);
    assert.ok(confirmPrompts[0].includes('#TK-SAP-1'));
    assert.ok(confirmPrompts[0].includes('¿Deseas continuar de todos modos?'));
    assert.equal(fetchCalls.filter((c) => c.url === '/api/update-contractor-status').length, saveCallsBeforeCancel);
    assert.equal(elements.contractorSupModalOverlay.style.display, 'flex', 'Modal debe permanecer abierto si cancela');

    // 2c. Enviar formulario y usuario acepta confirm -> guarda y cierra modal
    confirmReturnValue = true;
    elements.contractorSupForm.dispatchEvent({ type: 'submit', preventDefault() {} });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(confirmPrompts.length, 2);
    assert.equal(fetchCalls.filter((c) => c.url === '/api/update-contractor-status').length, saveCallsBeforeCancel + 1);
    assert.equal(elements.contractorSupModalOverlay.style.display, 'none', 'Modal debe cerrarse al confirmar');

    // 2d. Ticket libre (Pendiente) -> banner oculto y NO pide confirmación al guardar
    svc.openContractorSupModal('TK-FREE-1');
    assert.equal(elements.contractorSupSapWarning.style.display, 'none');
    assert.equal(elements.contractorSupSapWarning.textContent, '');

    elements.contractorSupInputEstado.value = 'PENDIENTE';
    elements.contractorSupForm.dispatchEvent({ type: 'submit', preventDefault() {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(confirmPrompts.length, 2, 'No debe pedir confirmación SAP/FSM para ticket Pendiente');
});

test('3. Map Bulk detectAlreadyAssignedConflicts detecta Escalado Asignado, Tecnico SAP y caso con mismo JC en sistema', () => {
    const { mapBulk } = loadFreshEnv();

    const contractorRecordsMap = new Map([
        ['tk-same-jc', { latest: { tecnico: 'CARLOS RUIZ', estado: 'PENDIENTE' } }]
    ]);

    const omsRecords = [
        { ticket: 'TK-ESC', estado: 'Escalado Asignado', tecnico_fsm: '' },
        { ticket: 'TK-ONLY-SAP', estado: 'Pendiente', Tecnico: 'PEDRO SAP' },
        { ticket: 'TK-SAME-JC', estado: 'Asignado', tecnico_fsm: 'OTRO SAP' },
        { ticket: 'TK-FUERA', estado: 'Asignado por fuera', Tecnico: 'EXTERNO' }
    ];

    const conflicts = mapBulk.detectAlreadyAssignedConflicts(
        ['TK-ESC', 'TK-ONLY-SAP', 'TK-SAME-JC', 'TK-FUERA'],
        'CARLOS RUIZ',
        contractorRecordsMap,
        omsRecords
    );

    assert.equal(conflicts.length, 3);

    const cEsc = conflicts.find((c) => c.key === 'tk-esc');
    assert.ok(cEsc);
    assert.equal(cEsc.source, 'fsm');
    assert.equal(cEsc.fsmEstado, 'Escalado Asignado');
    assert.equal(cEsc.currentTecnico, 'Asignado en FSM (SAP)');

    const cOnlySap = conflicts.find((c) => c.key === 'tk-only-sap');
    assert.ok(cOnlySap);
    assert.equal(cOnlySap.source, 'fsm');
    assert.equal(cOnlySap.currentTecnico, 'PEDRO SAP');

    const cSameJc = conflicts.find((c) => c.key === 'tk-same-jc');
    assert.ok(cSameJc, 'Aunque el ticket tenga el mismo JC en SEGUIMIENTO_CONTRATISTA, debe advertir asignación SAP/FSM');
    assert.equal(cSameJc.source, 'fsm');
    assert.equal(cSameJc.currentTecnico, 'OTRO SAP');

    assert.equal(conflicts.find((c) => c.key === 'tk-fuera'), undefined, 'Asignado por fuera no es conflicto SAP/FSM');

    // Fallback sin ContractorSupervisionService
    delete global.ContractorSupervisionService;
    const fallbackConflicts = mapBulk.detectAlreadyAssignedConflicts(
        ['TK-ESC', 'TK-ONLY-SAP'],
        'CARLOS RUIZ',
        new Map(),
        omsRecords
    );
    assert.equal(fallbackConflicts.length, 2);
    assert.equal(fallbackConflicts[0].source, 'fsm');
    assert.equal(fallbackConflicts[1].source, 'fsm');
});

test('4. Excel Bulk detectExcelAssignedConflicts y updateContractorExcelPreview detectan y muestran badge SAP/FSM sin bloquear guardado', async () => {
    const elements = {
        contractorExcelTicketsInput: makeMockElement('contractorExcelTicketsInput', 'textarea'),
        contractorExcelDetectionCount: makeMockElement('contractorExcelDetectionCount'),
        contractorExcelMatchedCount: makeMockElement('contractorExcelMatchedCount'),
        contractorExcelBulkPreviewContainer: makeMockElement('contractorExcelBulkPreviewContainer'),
        contractorExcelBulkPreviewSummary: makeMockElement('contractorExcelBulkPreviewSummary'),
        contractorExcelBulkPreviewList: makeMockElement('contractorExcelBulkPreviewList'),
        contractorExcelBulkAlert: makeMockElement('contractorExcelBulkAlert'),
        btnSaveContractorExcelBulk: makeMockElement('btnSaveContractorExcelBulk', 'button'),
        chkContractorExcelAssignRoute: makeMockElement('chkContractorExcelAssignRoute', 'input')
    };

    let modalPayload = null;
    let savedEntries = null;

    const { svc, excelBulk } = loadFreshEnv({
        document: {
            readyState: 'complete',
            getElementById: (id) => elements[id] || null,
            addEventListener: () => {}
        },
        tdOmsRecords: [
            { ticket: 'TK-EX-FSM', estado: 'Escalado Asignado', tecnico_fsm: 'PEREZ SAP' },
            { ticket: 'TK-EX-SAP-ONLY', estado: 'Pendiente', Tecnico: 'GOMEZ SAP' },
            { ticket: 'TK-EX-FREE', estado: 'Pendiente', tecnico_fsm: '' }
        ]
    });

    // Registrar conflicto en sistema para TK-EX-SYS
    svc.addContractorLogOptimistic({
        ticket: 'TK-EX-SYS',
        estado: 'EN CAMINO',
        tecnico: 'ANA SISTEMA'
    });

    // 4a. Unit check de detectExcelAssignedConflicts
    const items = [
        { ticket: 'TK-EX-SYS', resolvedJc: 'CARLOS NUEVO' },
        { ticket: 'TK-EX-FSM', resolvedJc: 'CARLOS NUEVO' },
        { ticket: 'TK-EX-SAP-ONLY', resolvedJc: 'CARLOS NUEVO' },
        { ticket: 'TK-EX-FREE', resolvedJc: 'CARLOS NUEVO' }
    ];
    const conflicts = excelBulk.detectExcelAssignedConflicts(items);
    assert.equal(conflicts.length, 3);

    const cSys = conflicts.find((c) => c.key === 'tk-ex-sys');
    assert.ok(cSys);
    assert.equal(cSys.source, 'sistema');
    assert.equal(cSys.currentTecnico, 'ANA SISTEMA');

    const cFsm = conflicts.find((c) => c.key === 'tk-ex-fsm');
    assert.ok(cFsm);
    assert.equal(cFsm.source, 'fsm');
    assert.equal(cFsm.currentTecnico, 'PEREZ SAP');
    assert.equal(cFsm.fsmEstado, 'Escalado Asignado');

    const cSapOnly = conflicts.find((c) => c.key === 'tk-ex-sap-only');
    assert.ok(cSapOnly);
    assert.equal(cSapOnly.source, 'fsm');
    assert.equal(cSapOnly.currentTecnico, 'GOMEZ SAP');

    // 4b. Preview renderiza badge SAP/FSM y resumen
    elements.contractorExcelTicketsInput.value = [
        'TK-EX-SYS\tCARLOS NUEVO',
        'TK-EX-FSM\tCARLOS NUEVO',
        'TK-EX-FREE\tCARLOS NUEVO'
    ].join('\n');

    const preview = excelBulk.updateContractorExcelPreview();
    assert.equal(preview.conflicts.length, 2);
    assert.ok(elements.contractorExcelBulkPreviewSummary.textContent.includes('⚠️ 2 ya asignado(s)'));
    assert.ok(elements.contractorExcelBulkPreviewList.innerHTML.includes('excel-bulk-badge-fsm'));
    assert.ok(elements.contractorExcelBulkPreviewList.innerHTML.includes('🔵 SAP/FSM: PEREZ SAP'));
    assert.ok(elements.contractorExcelBulkPreviewList.innerHTML.includes('⚠️ Ya asignado: ANA SISTEMA'));

    // 4c. Flujo de guardado no bloqueante: muestra modal de conflicto y permite reasignar todos
    global.ContractorMapBulkManager = {
        showReassignConflictModal: (opts) => {
            modalPayload = opts;
            return true;
        }
    };
    global.ContractorSupervisionService.saveContractorBatchLog = async (entries) => {
        savedEntries = entries;
        return { success: true, count: entries.length };
    };
    global.ContractorSupervisionService.loadContractorOperaLogTurns = async () => ({ ok: true, rows: [] });

    await excelBulk.handleSaveContractorExcelBulk();
    assert.ok(modalPayload, 'Debe mostrar modal de conflictos no bloqueante');
    assert.equal(modalPayload.conflicts.length, 2);

    // Usuario elige continuar / reasignar todos
    await modalPayload.onReassignAll();
    assert.ok(Array.isArray(savedEntries));
    assert.equal(savedEntries.length, 3);
});

test('5. Contratos HTML y CSS para #contractorSupSapWarning, .contractor-sap-warning-banner y .excel-bulk-badge-fsm', () => {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const idxModal = html.indexOf('id="contractorSupModalOverlay"');
    const idxBanner = html.indexOf('id="contractorSupSapWarning"');
    const idxForm = html.indexOf('id="contractorSupForm"');

    assert.ok(idxModal > -1, 'Debe existir #contractorSupModalOverlay');
    assert.ok(idxBanner > -1, 'Debe existir #contractorSupSapWarning');
    assert.ok(idxBanner > idxForm, '#contractorSupSapWarning debe estar dentro de #contractorSupForm');

    const bannerMatch = html.match(/<div[^>]*id="contractorSupSapWarning"[^>]*>/);
    assert.ok(bannerMatch);
    assert.match(bannerMatch[0], /class="[^"]*contractor-sap-warning-banner/);
    assert.match(bannerMatch[0], /role="alert"/);
    assert.match(bannerMatch[0], /\bhidden\b|style="[^"]*display:\s*none/i);

    const css = fs.readFileSync(dashboardCssPath, 'utf8');
    assert.match(css, /\.contractor-sap-warning-banner\b/);
    assert.match(css, /\.excel-bulk-badge-fsm\b/);
});
