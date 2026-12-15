const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function createMockControl(options = [], overrides = {}) {
    let opts = [...options];
    let selected = overrides.selected ? [...overrides.selected] : [...options];
    let allSelected = overrides.allSelected !== undefined ? overrides.allSelected : true;
    const resetCalls = [];

    return {
        getSelected: () => [...selected],
        isAllSelected: () => allSelected,
        setSelected(vals) {
            selected = [...vals];
            allSelected = false;
        },
        setBaseOptions(next) {
            opts = [...next];
        },
        setOptions(next) {
            opts = [...next];
            if (allSelected) selected = [...opts];
        },
        reset() {
            resetCalls.push(true);
            selected = [...opts];
            allSelected = true;
        },
        _resetCalls: resetCalls
    };
}

test('index.html incluye los contenedores #mapMultiDistrito y #tdMultiDistrito', () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    assert.match(html, /<div id="mapMultiDistrito" class="custom-multiselect">/);
    assert.match(html, /<div id="tdMultiDistrito"><\/div>/);
});

test('processRawData en 10-map.js inicializa mapCtrlDistrito y tdCtrlDistrito como controles searchable y #btnLimpiar los resetea', () => {
    const initMultiSelectCalls = [];
    const btnLimpiarListeners = [];
    const elements = {
        btnLimpiar: {
            addEventListener(type, fn) {
                if (type === 'click') btnLimpiarListeners.push(fn);
            }
        },
        inputTicket: { value: '', addEventListener() {} },
        searchTypeMap: { value: 'ticket', addEventListener() {} }
    };

    const ctx = {
        console, Map, Set, Array, Object, String, Number, Boolean, Math, parseInt, parseFloat, isNaN,
        document: {
            getElementById: (id) => elements[id] || null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        sessionStorage: { getItem: () => 'admin' },
        isCurrentUserAdmin: () => true,
        isCurrentUserOca: () => false,
        isSedCritica: () => false,
        calculateTicketSla: () => ({ statusClass: 'sla-ok', label: 'En plazo', elapsed: '1.0', maxHours: '4.0' }),
        getTicketPluzStatus: () => 'SIN REGISTRO',
        getProp(obj, ...keys) {
            for (const k of keys) {
                if (obj && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
                    return String(obj[k]).trim();
                }
            }
            return 'N/A';
        },
        getEmoji: () => '⚡',
        isZeroZero: () => false,
        matchesMultiSelection(val, selectedList) {
            if (!selectedList || selectedList.length === 0) return true;
            return selectedList.includes(String(val));
        },
        initMultiSelect(containerId, titlePrefix, valuesList, onChange, labelFormatter, config) {
            initMultiSelectCalls.push({ containerId, titlePrefix, valuesList: [...valuesList], config });
            return createMockControl(valuesList);
        },
        initSedLayerMultiSelect: () => createMockControl(['DAN']),
        MarkersManager: {
            setupMapMarkers() {},
            filterMapMarkers() {}
        },
        omsStore: { setState() {} },
        refreshDashboard: () => {},
        updateMapFiltrosDropdownLabel: () => {},
        clearAddressSearchVisuals: () => {},
        debounceUi: (fn) => fn,
        addEventListener: () => {},
        filterRecordsForAssignedContractor: (ds) => ds,
        rawData: [],
        mapLocations: [],
        tdOmsRecords: [],
        mapCtrlDia: null,
        mapCtrlEstado: null,
        mapCtrlEmpresa: null,
        mapCtrlFalla: null,
        mapCtrlDistrito: null,
        mapCtrlEstadoPluz: null,
        mapCtrlTecnicoPluz: null,
        mapCtrlEstadoContratista: null,
        mapCtrlJcContratista: null,
        mapCtrlCapaSed: null,
        tdCtrlDia: null,
        tdCtrlIntervalo: null,
        tdCtrlEmpresa: null,
        tdCtrlFalla: null,
        tdCtrlEstado: null,
        tdCtrlDistrito: null,
        tdCtrlEstadoPluz: null,
        tdCtrlCapaSed: null
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;

    const mapCode = fs.readFileSync(path.join(rootDir, 'assets', 'js', '10-map.js'), 'utf8');
    vm.createContext(ctx);
    vm.runInContext(mapCode, ctx);

    ctx.processRawData([
        {
            Ticket: 'T-10',
            Coordenadas: '-12.05,-77.04',
            Estados: 'PENDIENTE',
            Empresa: 'COBRA',
            Falla: 'FUSIBLE',
            Distrito: 'MIRAFLORES',
            'día': '17/11',
            Intervalo: '08:00-12:00',
            SED: '03033A'
        },
        {
            Ticket: 'T-11',
            Coordenadas: '-12.06,-77.05',
            Estados: 'PENDIENTE',
            Empresa: 'LARI',
            Falla: 'CABLE',
            Distrito2: 'SURCO',
            'día': '17/11',
            Intervalo: '08:00-12:00',
            SED: '04512B'
        }
    ]);

    const mapDistCall = initMultiSelectCalls.find(c => c.containerId === 'mapMultiDistrito');
    const tdDistCall = initMultiSelectCalls.find(c => c.containerId === 'tdMultiDistrito');

    assert.ok(mapDistCall, 'Debe inicializar mapMultiDistrito');
    assert.equal(mapDistCall.titlePrefix, 'Distrito');
    assert.deepEqual(JSON.parse(JSON.stringify(mapDistCall.valuesList)), ['MIRAFLORES', 'SURCO']);
    assert.deepEqual(JSON.parse(JSON.stringify(mapDistCall.config)), { searchable: true, searchPlaceholder: 'Buscar distrito...' });

    assert.ok(tdDistCall, 'Debe inicializar tdMultiDistrito');
    assert.equal(tdDistCall.titlePrefix, 'Distrito');
    assert.deepEqual(JSON.parse(JSON.stringify(tdDistCall.valuesList)), ['MIRAFLORES', 'SURCO']);
    assert.deepEqual(JSON.parse(JSON.stringify(tdDistCall.config)), { searchable: true, searchPlaceholder: 'Buscar distrito...' });

    assert.ok(ctx.window.mapCtrlDistrito, 'Debe exponer window.mapCtrlDistrito');
    assert.ok(ctx.window.tdCtrlDistrito, 'Debe exponer window.tdCtrlDistrito');

    // Simular clic en #btnLimpiar
    assert.ok(btnLimpiarListeners.length > 0, 'Debe registrar listener de click en #btnLimpiar');
    btnLimpiarListeners[0]();
    assert.equal(ctx.mapCtrlDistrito._resetCalls.length, 1, '#btnLimpiar debe resetear mapCtrlDistrito');
});

test('MarkersManager.filterMapMarkers filtra por mapCtrlDistrito para admin y contratista', () => {
    const markerA = { id: 'T-1' };
    const markerB = { id: 'T-2' };
    const markerMap = new Map([
        ['t-1', { marker: markerA }],
        ['t-2', { marker: markerB }]
    ]);
    const markersAdded = [];

    const locs = [
        { ticket: 'T-1', lat: -12.05, lon: -77.04, dia: '17/11', estado: 'PENDIENTE', empresa: 'COBRA', falla: 'FUSIBLE', distrito: 'LIMA' },
        { ticket: 'T-2', lat: -12.06, lon: -77.05, dia: '17/11', estado: 'PENDIENTE', empresa: 'COBRA', falla: 'FUSIBLE', distrito: 'SAN ISIDRO' }
    ];

    let currentIsAdmin = true;
    const elements = {
        searchTypeMap: { value: 'ticket' },
        inputTicket: { value: '' },
        badgeMapCount: { innerText: '' }
    };

    const ctx = {
        console, Map, Set, Array, Object, String, Number, Boolean, parseInt, isNaN,
        document: { getElementById: (id) => elements[id] || null },
        isCurrentUserAdmin: () => currentIsAdmin,
        isCurrentUserOca: () => false,
        matchesMultiSelection(val, selectedList) {
            if (!selectedList || selectedList.length === 0) return true;
            return selectedList.includes(String(val));
        },
        markersGroup: {
            clearLayers() { markersAdded.length = 0; },
            addLayers(arr) { markersAdded.push(...arr); }
        },
        markerMap,
        mapLocations: locs,
        tdOmsRecords: locs,
        leafletMap: { fitBounds() {} },
        mapCtrlDia: createMockControl(['17/11']),
        mapCtrlEstado: createMockControl(['PENDIENTE']),
        mapCtrlEmpresa: createMockControl(['COBRA']),
        mapCtrlFalla: createMockControl(['FUSIBLE']),
        mapCtrlDistrito: createMockControl(['LIMA', 'SAN ISIDRO'], { selected: ['SAN ISIDRO'], allSelected: false })
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;

    const mmCode = fs.readFileSync(path.join(rootDir, 'assets', 'js', 'components', 'markersManager.js'), 'utf8');
    vm.createContext(ctx);
    vm.runInContext(mmCode, ctx);

    currentIsAdmin = true;
    ctx.window.MarkersManager.filterMapMarkers();
    assert.deepEqual(markersAdded, [markerB], 'Admin debe ver solo el marcador del distrito seleccionado');

    currentIsAdmin = false;
    ctx.window.MarkersManager.filterMapMarkers();
    assert.deepEqual(markersAdded, [markerB], 'Contratista también debe filtrar por el distrito seleccionado');
});

test('getFilteredTdOms en 20-dashboard.js filtra por tdCtrlDistrito y #btnResetFilters lo resetea', () => {
    const resetListeners = [];
    const elements = {
        btnResetFilters: {
            addEventListener(type, fn) {
                if (type === 'click') resetListeners.push(fn);
            }
        }
    };

    const records = [
        { ticket: 'T-1', dia: '17/11', intervalo: '08:00-12:00', empresa: 'COBRA', falla: 'FUSIBLE', estado: 'PENDIENTE', distrito: 'LIMA', llamadas: 1 },
        { ticket: 'T-2', dia: '17/11', intervalo: '08:00-12:00', empresa: 'COBRA', falla: 'FUSIBLE', estado: 'PENDIENTE', distrito: 'MIRAFLORES', llamadas: 1 }
    ];

    const tdCtrlDistrito = createMockControl(['LIMA', 'MIRAFLORES'], { selected: ['MIRAFLORES'], allSelected: false });

    const ctx = {
        console, Map, Set, Array, Object, String, Number, Boolean, parseInt, isNaN, Date, Math,
        document: {
            getElementById: (id) => elements[id] || null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        sessionStorage: { getItem: () => 'admin' },
        isCurrentUserAdmin: () => true,
        isCurrentUserOca: () => false,
        matchesMultiSelection(val, selectedList) {
            if (!selectedList || selectedList.length === 0) return true;
            return selectedList.includes(String(val));
        },
        tdOmsRecords: records,
        tdFilterDia: null,
        tdCtrlDia: createMockControl(['17/11']),
        tdCtrlIntervalo: createMockControl(['08:00-12:00']),
        tdCtrlEmpresa: createMockControl(['COBRA']),
        tdCtrlFalla: createMockControl(['FUSIBLE']),
        tdCtrlEstado: createMockControl(['PENDIENTE']),
        tdCtrlDistrito,
        applyDashboardFilters: () => {},
        refreshDashboard: () => {}
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;

    const dashCode = fs.readFileSync(path.join(rootDir, 'assets', 'js', '20-dashboard.js'), 'utf8');
    vm.createContext(ctx);
    vm.runInContext(dashCode, ctx);

    const filtered = ctx.getFilteredTdOms();
    assert.deepEqual(filtered.map(r => r.ticket), ['T-2'], 'getFilteredTdOms debe devolver solo registros del distrito seleccionado');

    assert.ok(resetListeners.length > 0, 'Debe registrar listener de click en #btnResetFilters');
    resetListeners[0]();
    assert.equal(tdCtrlDistrito._resetCalls.length, 1, '#btnResetFilters debe resetear tdCtrlDistrito');
});
