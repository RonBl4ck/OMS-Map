const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const indexHtmlPath = path.join(rootDir, 'index.html');
const mapLeafletCssPath = path.join(rootDir, 'assets', 'css', '20-map-leaflet.css');
const domUtilsPath = path.join(rootDir, 'assets', 'js', 'utils', 'domUtils.js');
const contractorSvcPath = path.join(rootDir, 'assets', 'js', 'services', 'contractorSupervisionService.js');
const mapPopupsPath = path.join(rootDir, 'assets', 'js', 'templates', 'mapPopups.js');
const bulkManagerPath = path.join(rootDir, 'assets', 'js', 'components', 'contractorMapBulkManager.js');

function resetGlobals() {
    delete global.window;
    delete global.document;
    delete global.sessionStorage;
    delete global.DomUtils;
    delete global.getOmsStatusClass;
    delete global.ContractorSupervisionService;
    delete global.ContractorMapBulkManager;
    delete global.MapPopups;
    delete global.isCurrentUserAdmin;
    delete global.mapCtrlEstado;
    delete global.mapCtrlEstadoContratista;
    delete global.applyMapFilters;
    delete global.mapLocations;
    delete global.tdOmsRecords;
    delete global.markerMap;
    delete global.CONTRACTOR_SUPERVISION_ACTIVE;
    delete global.CONTRACTOR_SUPERVISION_ENABLED;
    delete require.cache[domUtilsPath];
    delete require.cache[contractorSvcPath];
    delete require.cache[mapPopupsPath];
    delete require.cache[bulkManagerPath];
}

function createMemoryStorage(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); },
        clear: () => { store.clear(); }
    };
}

function loadFreshServices(overrides = {}) {
    resetGlobals();
    global.window = global;
    const domUtils = require(domUtilsPath);
    global.DomUtils = domUtils;
    global.getOmsStatusClass = domUtils.getOmsStatusClass;
    Object.assign(global, overrides);
    const contractorSvc = require(contractorSvcPath);
    global.ContractorSupervisionService = contractorSvc;
    const mapPopups = require(mapPopupsPath);
    const bulkManager = require(bulkManagerPath);
    return { domUtils, contractorSvc, mapPopups, bulkManager };
}

test('index.html incluye #btnFilterSinAsignarMap oculto por defecto antes de #btnToggleContractorBulkMap', () => {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const idxSinAsignar = html.indexOf('id="btnFilterSinAsignarMap"');
    const idxBulkToggle = html.indexOf('id="btnToggleContractorBulkMap"');

    assert.ok(idxSinAsignar > -1, 'Debe existir #btnFilterSinAsignarMap en index.html');
    assert.ok(idxBulkToggle > -1, 'Debe existir #btnToggleContractorBulkMap en index.html');
    assert.ok(idxSinAsignar < idxBulkToggle, '#btnFilterSinAsignarMap debe aparecer antes de #btnToggleContractorBulkMap');

    const btnMatch = html.match(/<button[^>]*id="btnFilterSinAsignarMap"[^>]*>[\s\S]*?<\/button>/);
    assert.ok(btnMatch, 'Debe existir el elemento <button> con id="btnFilterSinAsignarMap"');
    assert.match(btnMatch[0], /style="[^"]*display:\s*none/i);
    assert.match(btnMatch[0], /aria-pressed="false"/i);
    assert.match(btnMatch[0], /data-requires-primary-data/);
});

test('mapPopups.renderIncidentPopup muestra celda Técnico (FSM) para admin y contratista cuando loc.tecnico_fsm tiene valor', () => {
    const { mapPopups } = loadFreshServices({
        isCurrentUserAdmin: () => true
    });

    const baseLoc = {
        ticket: 'TK-FSM-1',
        odm: 'ODM-1',
        empresa: 'ALFACO',
        estado: 'Asignado',
        falla: 'SUMINISTRO',
        sed: '01234A',
        alimentador: 'AL-01',
        suministro: '9988776',
        llamadas: '2',
        fecha_inicio: '2026-12-04 08:00',
        distrito: 'COMAS',
        direccion: 'AV. TEST 123',
        lat: -11.95,
        lon: -77.05,
        tecnico_fsm: 'PEREZ LOPEZ JUAN',
        sla: { statusClass: 'sla-ok', elapsed: '1', maxHours: '4', label: 'En plazo' }
    };

    const adminHtml = mapPopups.renderIncidentPopup(baseLoc);
    assert.ok(adminHtml.includes('Técnico (FSM)'), 'Admin debe ver la celda Técnico (FSM)');
    assert.ok(adminHtml.includes('PEREZ LOPEZ JUAN'), 'Admin debe ver el nombre del técnico FSM');

    // Vista contratista
    global.isCurrentUserAdmin = () => false;
    global.CONTRACTOR_SUPERVISION_ACTIVE = true;
    global.CONTRACTOR_SUPERVISION_ENABLED = ['ALFACO'];
    global.sessionStorage = createMemoryStorage({
        oms_user_role: 'contractor',
        oms_assigned_contractor: 'ALFACO'
    });

    const contrHtml = mapPopups.renderIncidentPopup(baseLoc);
    assert.ok(contrHtml.includes('Técnico (FSM)'), 'Contratista debe ver la celda Técnico (FSM)');
    assert.ok(contrHtml.includes('PEREZ LOPEZ JUAN'), 'Contratista debe ver el nombre del técnico FSM');

    // Sin tecnico_fsm no renderiza la celda
    const noFsmHtml = mapPopups.renderIncidentPopup({ ...baseLoc, tecnico_fsm: '' });
    assert.ok(!noFsmHtml.includes('Técnico (FSM)'), 'Sin tecnico_fsm no debe renderizar celda Técnico (FSM)');
});

test('mapPopups.renderIncidentPopup muestra .oms-popup__fsm-mismatch solo cuando el JC del contratista difiere de loc.tecnico_fsm', () => {
    const { contractorSvc, mapPopups } = loadFreshServices({
        isCurrentUserAdmin: () => false,
        CONTRACTOR_SUPERVISION_ACTIVE: true,
        CONTRACTOR_SUPERVISION_ENABLED: ['ALFACO'],
        sessionStorage: createMemoryStorage({
            oms_user_role: 'contractor',
            oms_assigned_contractor: 'ALFACO'
        })
    });

    // Registrar JC distinto en sistema contratista
    contractorSvc.buildContractorMapFromRows([
        {
            Ticket: 'TK-DIFF',
            Estado: 'EN CAMINO',
            Tecnico: 'CARLOS RUIZ DIAZ',
            Empresa: 'ALFACO',
            Fecha_Actualizacion: '2026-12-04 09:00:00'
        },
        {
            Ticket: 'TK-SAME',
            Estado: 'EN CAMINO',
            Tecnico: 'JUAN PEREZ LOPEZ',
            Empresa: 'ALFACO',
            Fecha_Actualizacion: '2026-12-04 09:00:00'
        }
    ]);

    const diffHtml = mapPopups.renderIncidentPopup({
        ticket: 'TK-DIFF',
        estado: 'Asignado',
        falla: 'BT',
        tecnico_fsm: 'PEREZ LOPEZ JUAN',
        lat: -12.0,
        lon: -77.0,
        sla: { statusClass: 'sla-ok', elapsed: '1', maxHours: '4', label: 'OK' }
    });
    assert.ok(diffHtml.includes('oms-popup__fsm-mismatch'), 'Debe mostrar aviso .oms-popup__fsm-mismatch cuando JC difiere de FSM');
    assert.ok(diffHtml.includes('PEREZ LOPEZ JUAN'), 'El aviso debe incluir el nombre del técnico FSM');

    const sameHtml = mapPopups.renderIncidentPopup({
        ticket: 'TK-SAME',
        estado: 'Asignado',
        falla: 'BT',
        tecnico_fsm: 'PEREZ LOPEZ JUAN',
        lat: -12.0,
        lon: -77.0,
        sla: { statusClass: 'sla-ok', elapsed: '1', maxHours: '4', label: 'OK' }
    });
    assert.ok(!sameHtml.includes('oms-popup__fsm-mismatch'), 'NO debe mostrar .oms-popup__fsm-mismatch cuando JC coincide con FSM aunque el orden difiera');
});

test('ContractorMapBulkManager.detectAlreadyAssignedConflicts detecta conflictos FSM y sistema, e ignora coincidencia matchTechnicianNames', () => {
    const { bulkManager } = loadFreshServices();

    const contractorRecordsMap = new Map([
        ['tk-sys', { latest: { tecnico: 'CARLOS RUIZ', estado: 'EN CAMINO' } }]
    ]);

    const omsRecords = [
        { ticket: 'TK-FSM-ASIG', estado: 'Asignado', tecnico_fsm: 'PEREZ LOPEZ JUAN' },
        { ticket: 'TK-FSM-EJEC', estado: 'En Ejecución', tecnico_fsm: 'GOMEZ TORRES LUIS' },
        { ticket: 'TK-FSM-MATCH', estado: 'Asignado', tecnico_fsm: 'PEREZ LOPEZ JUAN' },
        { ticket: 'TK-FSM-PEND', estado: 'Pendiente', tecnico_fsm: '' },
        { ticket: 'TK-FSM-NONAME', estado: 'Asignado', tecnico_fsm: '' }
    ];

    // Target = "JUAN PEREZ LOPEZ" -> coincide con TK-FSM-ASIG y TK-FSM-MATCH (sin conflicto FSM)
    const conflictsMatch = bulkManager.detectAlreadyAssignedConflicts(
        ['TK-SYS', 'TK-FSM-ASIG', 'TK-FSM-EJEC', 'TK-FSM-MATCH', 'TK-FSM-PEND', 'TK-FSM-NONAME'],
        'JUAN PEREZ LOPEZ',
        contractorRecordsMap,
        omsRecords
    );

    assert.equal(conflictsMatch.length, 3);

    const cSys = conflictsMatch.find((c) => c.key === 'tk-sys');
    assert.ok(cSys, 'Debe mantener detección de conflicto en sistema');
    assert.equal(cSys.source, 'sistema');
    assert.equal(cSys.currentTecnico, 'CARLOS RUIZ');

    const cEjec = conflictsMatch.find((c) => c.key === 'tk-fsm-ejec');
    assert.ok(cEjec, 'Debe detectar conflicto FSM para En Ejecución con distinto técnico');
    assert.equal(cEjec.source, 'fsm');
    assert.equal(cEjec.fsmEstado, 'En Ejecución');
    assert.equal(cEjec.currentTecnico, 'GOMEZ TORRES LUIS');

    const cNoName = conflictsMatch.find((c) => c.key === 'tk-fsm-noname');
    assert.ok(cNoName, 'Debe detectar conflicto FSM cuando estado es Asignado sin nombre explícito');
    assert.equal(cNoName.source, 'fsm');
    assert.equal(cNoName.fsmEstado, 'Asignado');
    assert.equal(cNoName.currentTecnico, 'Asignado en FSM (SAP)');

    assert.equal(conflictsMatch.find((c) => c.key === 'tk-fsm-asig'), undefined, 'NO debe reportar conflicto FSM si matchTechnicianNames coincide');
    assert.equal(conflictsMatch.find((c) => c.key === 'tk-fsm-match'), undefined, 'NO debe reportar conflicto FSM si matchTechnicianNames coincide');
    assert.equal(conflictsMatch.find((c) => c.key === 'tk-fsm-pend'), undefined, 'NO debe reportar conflicto FSM para Pendiente');

    // Con otro targetTecnico, TK-FSM-ASIG sí es conflicto FSM
    const conflictsOtherTarget = bulkManager.detectAlreadyAssignedConflicts(
        ['TK-FSM-ASIG'],
        'OTRO TECNICO DIFERENTE',
        new Map(),
        omsRecords
    );
    assert.equal(conflictsOtherTarget.length, 1);
    assert.equal(conflictsOtherTarget[0].source, 'fsm');
    assert.equal(conflictsOtherTarget[0].fsmEstado, 'Asignado');
    assert.equal(conflictsOtherTarget[0].currentTecnico, 'PEREZ LOPEZ JUAN');
});

test('ContractorMapBulkManager.toggleSinAsignarFilter activa y desactiva filtros Pendiente + SIN ESTADO y llama applyMapFilters', () => {
    const calls = {
        estadoSet: [],
        estadoReset: 0,
        contrSet: [],
        contrReset: 0,
        applyMapFilters: 0
    };

    const classSet = new Set();
    const attrs = new Map([['aria-pressed', 'false']]);
    const mockBtn = {
        style: { display: '' },
        classList: {
            add: (c) => classSet.add(c),
            remove: (c) => classSet.delete(c),
            toggle: (c, force) => {
                if (force === undefined) {
                    if (classSet.has(c)) classSet.delete(c);
                    else classSet.add(c);
                } else if (force) {
                    classSet.add(c);
                } else {
                    classSet.delete(c);
                }
            },
            contains: (c) => classSet.has(c)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) || null,
        addEventListener: () => {}
    };

    const { bulkManager } = loadFreshServices({
        document: {
            readyState: 'complete',
            getElementById: (id) => (id === 'btnFilterSinAsignarMap' ? mockBtn : null),
            addEventListener: () => {}
        },
        mapCtrlEstado: {
            getOptions: () => ['PENDIENTE', 'ASIGNADO', 'EN EJECUCION'],
            setSelected: (vals, trigger) => calls.estadoSet.push({ vals, trigger }),
            reset: () => { calls.estadoReset++; }
        },
        mapCtrlEstadoContratista: {
            getOptions: () => ['SIN ESTADO', 'PENDIENTE', 'EN CAMINO'],
            setSelected: (vals, trigger) => calls.contrSet.push({ vals, trigger }),
            reset: () => { calls.contrReset++; }
        },
        applyMapFilters: () => { calls.applyMapFilters++; }
    });

    assert.equal(typeof bulkManager.toggleSinAsignarFilter, 'function');
    assert.equal(typeof bulkManager.syncSinAsignarButtonState, 'function');

    // Activar
    const activeAfterOn = bulkManager.toggleSinAsignarFilter();
    assert.equal(activeAfterOn, true);
    assert.deepEqual(calls.estadoSet, [{ vals: ['PENDIENTE'], trigger: false }]);
    assert.deepEqual(calls.contrSet, [{ vals: ['SIN ESTADO'], trigger: false }]);
    assert.equal(calls.applyMapFilters, 1);
    assert.equal(classSet.has('active'), true);
    assert.equal(attrs.get('aria-pressed'), 'true');

    // Desactivar
    const activeAfterOff = bulkManager.toggleSinAsignarFilter();
    assert.equal(activeAfterOff, false);
    assert.equal(calls.estadoReset, 1);
    assert.equal(calls.contrReset, 1);
    assert.equal(calls.applyMapFilters, 2);
    assert.equal(classSet.has('active'), false);
    assert.equal(attrs.get('aria-pressed'), 'false');
});

test('showReassignConflictModal renderiza badges de origen FSM y Sistema y 20-map-leaflet.css incluye estilos', () => {
    const elements = {
        contractorBulkConflictOverlay: { style: { display: 'none' }, onclick: null },
        contractorBulkConflictSummary: { textContent: '' },
        contractorBulkConflictList: { innerHTML: '' },
        btnConflictSkipAssigned: { onclick: null },
        btnConflictReassignAll: { onclick: null },
        btnConflictCancel: { onclick: null }
    };

    const { bulkManager } = loadFreshServices({
        document: {
            readyState: 'complete',
            getElementById: (id) => elements[id] || null,
            addEventListener: () => {}
        }
    });

    bulkManager.showReassignConflictModal({
        conflicts: [
            { ticket: 'TK-1', key: 'tk-1', currentTecnico: 'JUAN PEREZ', currentEstado: 'Asignado', source: 'fsm' },
            { ticket: 'TK-2', key: 'tk-2', currentTecnico: 'CARLOS RUIZ', currentEstado: 'EN CAMINO', source: 'sistema' }
        ],
        targetTecnico: 'OTRO JC'
    });

    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('contractor-conflict-origin--fsm'));
    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('FSM (SAP)'));
    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('contractor-conflict-origin--sys'));
    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('Sistema'));

    const css = fs.readFileSync(mapLeafletCssPath, 'utf8');
    assert.match(css, /\.btn-contractor-sin-asignar\.active\b/);
    assert.match(css, /\.oms-popup__fsm-mismatch\b/);
    assert.match(css, /\.contractor-conflict-origin--fsm\b/);
    assert.match(css, /\.contractor-conflict-origin--sys\b/);
});
