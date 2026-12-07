const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const indexHtmlPath = path.join(rootDir, 'index.html');
const contractorSvcPath = path.join(rootDir, 'assets', 'js', 'services', 'contractorSupervisionService.js');
const markersManagerPath = path.join(rootDir, 'assets', 'js', 'components', 'markersManager.js');
const bulkManagerPath = path.join(rootDir, 'assets', 'js', 'components', 'contractorMapBulkManager.js');

function resetGlobals() {
    delete global.window;
    delete global.document;
    delete global.sessionStorage;
    delete global.ContractorSupervisionService;
    delete global.ContractorMapBulkManager;
    delete global.MarkersManager;
    delete global.JcAreasManager;
    delete global.isCurrentUserAdmin;
    delete global.mapCtrlDia;
    delete global.mapCtrlEstado;
    delete global.mapCtrlEmpresa;
    delete global.mapCtrlFalla;
    delete global.mapCtrlEstadoPluz;
    delete global.mapCtrlTecnicoPluz;
    delete global.mapCtrlEstadoContratista;
    delete global.mapCtrlJcContratista;
    delete global.mapCtrlCapaSed;
    delete global.matchesMultiSelection;
    delete global.syncMultiSelectControl;
    delete global.applyMapFilters;
    delete global.mapLocations;
    delete global.tdOmsRecords;
    delete global.markerMap;
    delete global.markersGroup;
    delete global.visibleMapLocations;
    delete global.CONTRACTOR_SUPERVISION_ACTIVE;
    delete global.CONTRACTOR_SUPERVISION_ENABLED;
    delete require.cache[contractorSvcPath];
    delete require.cache[markersManagerPath];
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

function loadFreshModules(overrides = {}) {
    resetGlobals();
    global.window = global;
    Object.assign(global, overrides);
    const contractorSvc = require(contractorSvcPath);
    global.ContractorSupervisionService = contractorSvc;
    const markersManager = require(markersManagerPath);
    global.MarkersManager = markersManager;
    const bulkManager = require(bulkManagerPath);
    global.ContractorMapBulkManager = bulkManager;
    return { contractorSvc, markersManager, bulkManager };
}

function makeFakeElement(initialDisplay = 'none') {
    return {
        style: { display: initialDisplay },
        checked: false,
        value: '',
        innerText: '',
        title: '',
        classList: {
            add() {},
            remove() {},
            toggle() {}
        },
        setAttribute() {},
        addEventListener() {}
    };
}

test('getContractorJcLabelForMap prioriza JC contratista > técnico FSM > SIN JC', () => {
    const { contractorSvc } = loadFreshModules({
        tdOmsRecords: [
            { ticket: 'TK-1', tecnico_fsm: 'Perez Lopez Juan' },
            { ticket: 'TK-2', tecnico_fsm: '  gomez torres luis  ' },
            { ticket: 'TK-3', tecnico_fsm: '' }
        ]
    });

    contractorSvc.buildContractorMapFromRows([
        {
            Ticket: 'TK-1',
            Estado: 'EN CAMINO',
            Tecnico: '  carlos ruiz diaz  ',
            Empresa: 'ALFACO',
            Fecha_Actualizacion: '2026-12-07 09:00:00'
        },
        {
            Ticket: 'TK-2',
            Estado: 'PENDIENTE',
            Tecnico: '',
            Empresa: 'ALFACO',
            Fecha_Actualizacion: '2026-12-07 09:00:00'
        }
    ]);

    assert.equal(typeof contractorSvc.getContractorJcLabelForMap, 'function');
    // Prioridad 1: JC del seguimiento contratista
    assert.equal(contractorSvc.getContractorJcLabelForMap('TK-1'), 'CARLOS RUIZ DIAZ');
    // Prioridad 2: Técnico FSM desde tdOmsRecords cuando contratista no tiene JC
    assert.equal(contractorSvc.getContractorJcLabelForMap('TK-2'), 'GOMEZ TORRES LUIS');
    // Prioridad 2 con omsRecordOverride explícito
    assert.equal(
        contractorSvc.getContractorJcLabelForMap('TK-OVERRIDE', { Tecnico: 'maria soto vega' }),
        'MARIA SOTO VEGA'
    );
    // Fallback: SIN JC
    assert.equal(contractorSvc.getContractorJcLabelForMap('TK-3'), 'SIN JC');
    assert.equal(contractorSvc.getContractorJcLabelForMap('TK-UNKNOWN'), 'SIN JC');
});

test('index.html incluye #mapMultiJcContratista y #btnToggleJcAreasMap ocultos por defecto en sus posiciones', () => {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');

    const idxEstadoContr = html.indexOf('id="mapMultiEstadoContratista"');
    const idxJcContr = html.indexOf('id="mapMultiJcContratista"');
    const idxBulkToggle = html.indexOf('id="btnToggleContractorBulkMap"');
    const idxJcAreasBtn = html.indexOf('id="btnToggleJcAreasMap"');

    assert.ok(idxEstadoContr > -1, 'Debe existir #mapMultiEstadoContratista');
    assert.ok(idxJcContr > -1, 'Debe existir #mapMultiJcContratista');
    assert.ok(idxJcContr > idxEstadoContr, '#mapMultiJcContratista debe ir después de #mapMultiEstadoContratista');

    const jcDivMatch = html.match(/<div[^>]*id="mapMultiJcContratista"[^>]*>[\s\S]*?<\/div>/);
    assert.ok(jcDivMatch, 'Debe existir el div #mapMultiJcContratista');
    assert.match(jcDivMatch[0], /style="[^"]*display:\s*none/i);
    assert.match(jcDivMatch[0], /JC:\s*—/);

    assert.ok(idxBulkToggle > -1, 'Debe existir #btnToggleContractorBulkMap');
    assert.ok(idxJcAreasBtn > -1, 'Debe existir #btnToggleJcAreasMap');
    assert.ok(idxJcAreasBtn > idxBulkToggle, '#btnToggleJcAreasMap debe ir después de #btnToggleContractorBulkMap');

    const jcBtnMatch = html.match(/<button[^>]*id="btnToggleJcAreasMap"[^>]*>[\s\S]*?<\/button>/);
    assert.ok(jcBtnMatch, 'Debe existir el botón #btnToggleJcAreasMap');
    assert.match(jcBtnMatch[0], /style="[^"]*display:\s*none/i);
    assert.match(jcBtnMatch[0], /data-requires-primary-data/);
    assert.match(jcBtnMatch[0], /aria-pressed="false"/i);
});

test('MarkersManager.filterMapMarkers filtra por JC solo cuando canEditContractorSupervision() es true y lo ignora en PLUZ', () => {
    const addedMarkers = [];
    const elements = {
        searchTypeMap: { value: 'ticket' },
        inputTicket: { value: '' },
        topNavCount: makeFakeElement('')
    };

    const locs = [
        { ticket: 'TK-A', dia: '07/12', estado: 'Asignado', empresa: 'ALFACO', falla: 'BT', lat: -12.01, lon: -77.01, tecnico_fsm: 'JUAN PEREZ' },
        { ticket: 'TK-B', dia: '07/12', estado: 'Pendiente', empresa: 'ALFACO', falla: 'BT', lat: -12.02, lon: -77.02, tecnico_fsm: '' },
        { ticket: 'TK-C', dia: '07/12', estado: 'Asignado', empresa: 'ALFACO', falla: 'BT', lat: -12.03, lon: -77.03, tecnico_fsm: 'LUIS GOMEZ' }
    ];

    const markerMap = new Map(locs.map((loc) => [
        loc.ticket.toLowerCase(),
        { marker: { id: loc.ticket, setIcon() {}, setPopupContent() {} }, loc }
    ]));

    const { contractorSvc, markersManager } = loadFreshModules({
        document: {
            readyState: 'complete',
            getElementById: (id) => elements[id] || null,
            addEventListener() {}
        },
        isCurrentUserAdmin: () => false,
        CONTRACTOR_SUPERVISION_ACTIVE: true,
        CONTRACTOR_SUPERVISION_ENABLED: ['ALFACO'],
        sessionStorage: createMemoryStorage({
            oms_user_role: 'contractor',
            oms_assigned_contractor: 'ALFACO'
        }),
        mapLocations: locs,
        tdOmsRecords: locs,
        markerMap,
        markersGroup: {
            clearLayers() { addedMarkers.length = 0; },
            addLayers(list) { addedMarkers.push(...list); }
        },
        matchesMultiSelection: (val, sel) => !sel || sel.length === 0 || sel.includes(val),
        mapCtrlJcContratista: {
            getSelected: () => ['CARLOS RUIZ']
        }
    });

    contractorSvc.buildContractorMapFromRows([
        { Ticket: 'TK-A', Estado: 'EN CAMINO', Tecnico: 'CARLOS RUIZ', Empresa: 'ALFACO', Fecha_Actualizacion: '2026-12-07 09:00:00' }
    ]);

    // 1) ALFACO habilitado -> solo debe quedar TK-A
    markersManager.filterMapMarkers();
    assert.deepEqual(addedMarkers.map((m) => m.id), ['TK-A']);

    // 2) Perfil PLUZ (canEditContractorSupervision() === false) -> debe ignorar el filtro JC y mostrar los 3
    global.isCurrentUserAdmin = () => true;
    global.sessionStorage = createMemoryStorage({ oms_user_role: 'admin' });
    markersManager.filterMapMarkers();
    assert.deepEqual(addedMarkers.map((m) => m.id), ['TK-A', 'TK-B', 'TK-C']);
});

test('MarkersManager.refreshContractorMarkers actualiza loc.jc_contratista y sincroniza mapCtrlJcContratista', () => {
    const syncCalls = [];
    const locs = [
        { ticket: 'TK-10', tecnico_fsm: 'FSM TECH', lat: -12.01, lon: -77.01 },
        { ticket: 'TK-20', tecnico_fsm: '', lat: -12.02, lon: -77.02 }
    ];
    const markerMap = new Map(locs.map((loc) => [
        loc.ticket.toLowerCase(),
        { marker: { setIcon() {}, setPopupContent() {} }, loc }
    ]));

    const { contractorSvc, markersManager } = loadFreshModules({
        markerMap,
        mapCtrlJcContratista: { getSelected: () => [] },
        syncMultiSelectControl: (ctrl, containerId, title, values, cb, config) => {
            syncCalls.push({ containerId, title, values, config });
            return ctrl;
        }
    });

    contractorSvc.buildContractorMapFromRows([
        { Ticket: 'TK-10', Estado: 'EN EJECUCION', Tecnico: 'PEDRO RAMOS', Empresa: 'ALFACO', Fecha_Actualizacion: '2026-12-07 10:00:00' }
    ]);

    markersManager.refreshContractorMarkers(['TK-10']);
    assert.equal(locs[0].jc_contratista, 'PEDRO RAMOS');
    assert.equal(locs[1].jc_contratista, 'SIN JC');

    const jcSync = syncCalls.find((c) => c.containerId === 'mapMultiJcContratista');
    assert.ok(jcSync, 'Debe sincronizar mapMultiJcContratista en refreshContractorMarkers');
    assert.equal(jcSync.title, 'JC');
    assert.deepEqual(jcSync.values, ['PEDRO RAMOS', 'SIN JC']);
    assert.equal(jcSync.config?.searchable, true);
    assert.equal(jcSync.config?.searchPlaceholder, 'Buscar JC...');
});

test('ContractorMapBulkManager.syncContractorMapToolbarVisibility muestra #mapMultiJcContratista y #btnToggleJcAreasMap en ALFACO y los oculta en PLUZ', () => {
    const dom = {
        btnFilterSinAsignarMap: makeFakeElement('none'),
        btnToggleContractorBulkMap: makeFakeElement('none'),
        contractorMapLegendSection: makeFakeElement('none'),
        mapMultiEstadoContratista: makeFakeElement('none'),
        mapMultiJcContratista: makeFakeElement('none'),
        btnToggleJcAreasMap: makeFakeElement('none')
    };

    let jcAreasVisible = true;
    let toggleJcAreasCalls = [];

    const { bulkManager } = loadFreshModules({
        document: {
            readyState: 'complete',
            getElementById: (id) => dom[id] || null,
            addEventListener() {}
        },
        isCurrentUserAdmin: () => false,
        CONTRACTOR_SUPERVISION_ACTIVE: true,
        CONTRACTOR_SUPERVISION_ENABLED: ['ALFACO'],
        sessionStorage: createMemoryStorage({
            oms_user_role: 'contractor',
            oms_assigned_contractor: 'ALFACO'
        }),
        JcAreasManager: {
            isJcAreasVisible: () => jcAreasVisible,
            toggleJcAreas: (val) => {
                toggleJcAreasCalls.push(val);
                jcAreasVisible = Boolean(val);
            }
        }
    });

    // ALFACO habilitado -> visible
    assert.equal(bulkManager.syncContractorMapToolbarVisibility(), true);
    assert.equal(dom.mapMultiJcContratista.style.display, '');
    assert.equal(dom.btnToggleJcAreasMap.style.display, '');
    assert.equal(toggleJcAreasCalls.length, 0);

    // PLUZ (admin) -> oculto y apaga áreas JC si estaban activas
    global.isCurrentUserAdmin = () => true;
    global.sessionStorage = createMemoryStorage({ oms_user_role: 'admin' });
    assert.equal(bulkManager.syncContractorMapToolbarVisibility(), false);
    assert.equal(dom.mapMultiJcContratista.style.display, 'none');
    assert.equal(dom.btnToggleJcAreasMap.style.display, 'none');
    assert.deepEqual(toggleJcAreasCalls, [false]);
});

test('DomUtils.initMultiSelect Opción A: fija SIN JC arriba, nunca lo oculta al buscar y lo mantiene independiente de (Seleccionar todos los JC)', () => {
    function createMiniNode(tag) {
        const listeners = {};
        const node = {
            tagName: String(tag || 'DIV').toUpperCase(),
            className: '',
            id: '',
            type: '',
            value: '',
            checked: false,
            innerText: '',
            textContent: '',
            style: {},
            children: [],
            attributes: {},
            classList: {
                _set: new Set(),
                toggle(c) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); },
                contains(c) { return this._set.has(c); },
                remove(c) { this._set.delete(c); },
                add(c) { this._set.add(c); }
            },
            set innerHTML(v) { if (v === '') this.children = []; },
            get innerHTML() { return ''; },
            setAttribute(k, v) { this.attributes[k] = String(v); },
            appendChild(child) { this.children.push(child); return child; },
            addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
            dispatch(ev, payload = {}) {
                (listeners[ev] || []).forEach((fn) => fn(Object.assign({ stopPropagation() {} }, payload)));
            },
            focus() {}
        };
        return node;
    }

    const container = createMiniNode('div');
    const mockDoc = {
        readyState: 'complete',
        getElementById: (id) => (id === 'mapMultiJcContratista' ? container : null),
        createElement: (tag) => createMiniNode(tag),
        createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
        querySelectorAll: () => [],
        addEventListener() {}
    };

    loadFreshModules({ document: mockDoc });
    const domUtilsPath = path.resolve(__dirname, '..', 'assets', 'js', 'utils', 'domUtils.js');
    delete require.cache[domUtilsPath];
    const domUtils = require(domUtilsPath);
    const changes = [];
    const ctrl = domUtils.initMultiSelect(
        'mapMultiJcContratista',
        'JC',
        ['SOTO DAVID', 'CALERO', 'SIN JC', 'JUAN FUERTES'],
        (sel) => changes.push(sel),
        undefined,
        {
            searchable: true,
            searchPlaceholder: 'Buscar JC...',
            pinnedTopValues: ['SIN JC'],
            pinnedIndependentFromAll: true,
            selectAllLabel: '(Seleccionar todos los JC)',
            optionLabels: { 'SIN JC': '📭 Sin asignar (SIN JC)' }
        }
    );

    // menu = container.children[1]
    // children order: [0]=searchBox, [1]=pinnedOptionList, [2]=pinnedDivider, [3]=allItem, [4]=divider, [5]=optionList
    const menu = container.children[1];
    const searchInput = menu.children[0].children[0];
    const pinnedList = menu.children[1];
    const allItem = menu.children[3];
    const allCb = allItem.children[0];
    const regularList = menu.children[5];

    assert.equal(pinnedList.className, 'multiselect-pinned-list');
    assert.equal(pinnedList.children.length, 1);
    assert.equal(pinnedList.children[0].children[0].value, 'SIN JC');
    assert.equal(pinnedList.children[0].children[1].textContent, '📭 Sin asignar (SIN JC)');
    assert.equal(allItem.children[1].textContent, '(Seleccionar todos los JC)');
    assert.deepEqual(regularList.children.map((l) => l.children[0].value), ['CALERO', 'JUAN FUERTES', 'SOTO DAVID']);

    // 1) Desmarcar "(Seleccionar todos los JC)" -> desmarca solo JCs, SIN JC sigue marcado!
    allCb.checked = false;
    allCb.dispatch('change');
    assert.deepEqual(ctrl.getSelected(), ['SIN JC']);
    assert.equal(pinnedList.children[0].children[0].checked, true);

    // 2) Escribir "CALERO" en el buscador -> oculta otros JCs pero SIN JC sigue visible arriba!
    searchInput.value = 'CALERO';
    searchInput.dispatch('input');
    assert.equal(pinnedList.children[0].style.display, '');
    assert.equal(regularList.children[0].style.display, ''); // CALERO
    assert.equal(regularList.children[1].style.display, 'none'); // JUAN FUERTES
    assert.equal(regularList.children[2].style.display, 'none'); // SOTO DAVID

    // 3) Marcar CALERO -> quedan seleccionados SIN JC + CALERO
    const caleroCb = regularList.children[0].children[0];
    caleroCb.checked = true;
    caleroCb.dispatch('change');
    assert.deepEqual(ctrl.getSelected().sort(), ['CALERO', 'SIN JC']);
});
