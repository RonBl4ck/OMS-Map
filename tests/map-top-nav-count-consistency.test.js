const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function createMockControl(values, allSelected = true) {
    let selected = [...values];
    let isAll = allSelected;
    return {
        getSelected() { return [...selected]; },
        isAllSelected() { return isAll; },
        setSelected(nextVals) {
            selected = [...nextVals];
            isAll = false;
        },
        setOptions() {},
        setBaseOptions() {},
        reset() {
            selected = [...values];
            isAll = true;
        }
    };
}

function loadMarkersManager(contextOverrides = {}) {
    const code = fs.readFileSync(path.join(rootDir, 'assets/js/components/markersManager.js'), 'utf8');
    const topNavEl = { id: 'topNavCount', innerText: '', title: '' };
    const elements = {
        topNavCount: topNavEl,
        searchTypeMap: { value: 'ticket' },
        inputTicket: { value: '' },
        ...(contextOverrides.elements || {})
    };
    const mockDocument = {
        getElementById(id) { return elements[id] || null; }
    };
    const addedLayers = [];
    const mockMarkersGroup = {
        clearLayers() { addedLayers.length = 0; },
        addLayers(layers) { addedLayers.push(...layers); },
        addLayer(layer) { addedLayers.push(layer); }
    };
    const mockWindow = {
        ...(contextOverrides.window || {})
    };
    const sandbox = {
        console,
        Date, Map, Set, Array, Object, String, Number, Boolean, RegExp, Error, Math, JSON,
        parseInt, parseFloat, isNaN,
        document: mockDocument,
        window: mockWindow,
        sessionStorage: {
            getItem(key) {
                if (key === 'oms_user_role') return 'admin';
                return null;
            }
        },
        markersGroup: mockMarkersGroup,
        leafletMap: null,
        matchesMultiSelection(value, selectedValues) {
            const selected = Array.isArray(selectedValues) ? selectedValues : [];
            return selected.length === 0 || selected.includes(String(value || ''));
        },
        isCurrentUserAdmin: () => true,
        isCurrentUserOca: () => false,
        getTicketPluzStatus: () => 'SIN REGISTRO',
        getTicketPluzTechnician: () => 'SIN TÉCNICO',
        recordMatchesSedLayers: () => true,
        isTopCriticalSed: () => false,
        isSuministroImportante: () => false,
        ...contextOverrides
    };
    sandbox.document = mockDocument;
    sandbox.window = mockWindow;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox, { filename: 'markersManager.js' });
    return {
        MarkersManager: sandbox.window.MarkersManager || sandbox.MarkersManager,
        topNavEl,
        addedLayers
    };
}

test('filterMapMarkers counts full tdOmsRecords (including non-GPS and empty fields) when filters are in Todos', () => {
    const recGps1 = {
        ticket: 'T-1', lat: -12.01, lon: -77.01,
        dia: 'Lunes', estado: 'PENDIENTE', empresa: 'PLUZ', falla: 'BT',
        distrito: 'COMAS', estado_pluz: 'ASIGNADO', tecnico_pluz: 'TEC_1',
        llamadas: 2, sed: 'S1', suministro: '100'
    };
    const recGps2 = {
        ticket: 'T-2', lat: -12.02, lon: -77.02,
        dia: 'Martes', estado: 'EN PROCESO', empresa: 'CONTRA', falla: 'AP',
        distrito: 'LOS OLIVOS', estado_pluz: 'EN EJECUCIÓN', tecnico_pluz: 'TEC_2',
        llamadas: 1, sed: 'S2', suministro: '200'
    };
    const recNoGpsExclusiveVal = {
        ticket: 'T-3', lat: NaN, lon: NaN,
        dia: 'Miércoles', estado: 'SIN GPS ESTADO', empresa: 'OTRA', falla: 'SUMINISTRO',
        distrito: 'CARABAYLLO', estado_pluz: 'SIN REGISTRO', tecnico_pluz: 'TEC_SOLO_SIN_GPS',
        llamadas: 0, sed: 'S3', suministro: '300'
    };
    const recNoGpsEmptyFields = {
        ticket: 'T-4', lat: NaN, lon: NaN,
        dia: '', estado: '', empresa: '', falla: '',
        distrito: '', estado_pluz: '', tecnico_pluz: '',
        llamadas: 0, sed: '', suministro: ''
    };

    const mapLocations = [recGps1, recGps2];
    const tdOmsRecords = [recGps1, recGps2, recNoGpsExclusiveVal, recNoGpsEmptyFields];
    const markerMap = new Map([
        ['t-1', { marker: { id: 'm1' }, loc: recGps1 }],
        ['t-2', { marker: { id: 'm2' }, loc: recGps2 }]
    ]);

    // Simulate controls whose options only came from mapLocations, all in "Todos"
    const controls = {
        mapCtrlDia: createMockControl(['Lunes', 'Martes'], true),
        mapCtrlEstado: createMockControl(['PENDIENTE', 'EN PROCESO'], true),
        mapCtrlEmpresa: createMockControl(['PLUZ', 'CONTRA'], true),
        mapCtrlFalla: createMockControl(['BT', 'AP'], true),
        mapCtrlDistrito: createMockControl(['COMAS', 'LOS OLIVOS'], true),
        mapCtrlEstadoPluz: createMockControl(['ASIGNADO', 'EN EJECUCIÓN'], true),
        mapCtrlTecnicoPluz: createMockControl(['TEC_1', 'TEC_2'], true),
        mapCtrlEstadoContratista: createMockControl(['SIN ESTADO'], true),
        mapCtrlJcContratista: createMockControl(['SIN JC'], true),
        mapCtrlCapaSed: createMockControl([], false)
    };
    // Opt-in SED layer control starts empty
    controls.mapCtrlCapaSed.getSelected = () => [];
    controls.mapCtrlCapaSed.isAllSelected = () => false;

    const { MarkersManager, topNavEl, addedLayers } = loadMarkersManager({
        mapLocations,
        tdOmsRecords,
        markerMap,
        ...controls
    });

    MarkersManager.filterMapMarkers();

    assert.equal(topNavEl.innerText, '🚨 4');
    assert.match(topNavEl.title, /Total: 4 incidencias \(2 en mapa, 2 sin coordenadas GPS\)/);
    assert.equal(addedLayers.length, 2);
});

test('filterMapMarkers strictly filters by partial selection when isAllSelected() is false', () => {
    const rec1 = {
        ticket: 'T-1', lat: -12.01, lon: -77.01,
        dia: 'Lunes', estado: 'PENDIENTE', empresa: 'PLUZ', falla: 'BT',
        distrito: 'COMAS', estado_pluz: 'ASIGNADO', tecnico_pluz: 'TEC_1',
        llamadas: 2, sed: 'S1', suministro: '100'
    };
    const rec2 = {
        ticket: 'T-2', lat: -12.02, lon: -77.02,
        dia: 'Martes', estado: 'PENDIENTE', empresa: 'PLUZ', falla: 'BT',
        distrito: 'LOS OLIVOS', estado_pluz: 'ASIGNADO', tecnico_pluz: 'TEC_2',
        llamadas: 1, sed: 'S2', suministro: '200'
    };
    const rec3 = {
        ticket: 'T-3', lat: NaN, lon: NaN,
        dia: 'Lunes', estado: 'PENDIENTE', empresa: 'PLUZ', falla: 'BT',
        distrito: 'COMAS', estado_pluz: 'ASIGNADO', tecnico_pluz: 'TEC_1',
        llamadas: 0, sed: 'S3', suministro: '300'
    };

    const mapLocations = [rec1, rec2];
    const tdOmsRecords = [rec1, rec2, rec3];
    const markerMap = new Map([
        ['t-1', { marker: { id: 'm1' }, loc: rec1 }],
        ['t-2', { marker: { id: 'm2' }, loc: rec2 }]
    ]);

    const mapCtrlDistrito = createMockControl(['COMAS', 'LOS OLIVOS'], true);
    mapCtrlDistrito.setSelected(['COMAS']);

    const { MarkersManager, topNavEl, addedLayers } = loadMarkersManager({
        mapLocations,
        tdOmsRecords,
        markerMap,
        mapCtrlDia: createMockControl(['Lunes', 'Martes'], true),
        mapCtrlEstado: createMockControl(['PENDIENTE'], true),
        mapCtrlEmpresa: createMockControl(['PLUZ'], true),
        mapCtrlFalla: createMockControl(['BT'], true),
        mapCtrlDistrito,
        mapCtrlEstadoPluz: createMockControl(['ASIGNADO'], true),
        mapCtrlTecnicoPluz: createMockControl(['TEC_1', 'TEC_2'], true),
        mapCtrlEstadoContratista: createMockControl(['SIN ESTADO'], true),
        mapCtrlJcContratista: createMockControl(['SIN JC'], true),
        mapCtrlCapaSed: { getSelected: () => [], isAllSelected: () => false }
    });

    MarkersManager.filterMapMarkers();

    assert.equal(topNavEl.innerText, '🚨 2');
    assert.match(topNavEl.title, /Total: 2 incidencias \(1 en mapa, 1 sin coordenadas GPS\)/);
    assert.equal(addedLayers.length, 1);
});

test('10-map.js and 00-core.js build and refresh map filters from tdOmsRecords with fallback to mapLocations', () => {
    const mapSrc = fs.readFileSync(path.join(rootDir, 'assets/js/10-map.js'), 'utf8');
    const coreSrc = fs.readFileSync(path.join(rootDir, 'assets/js/00-core.js'), 'utf8');

    assert.match(
        mapSrc,
        /function applyMapFilters\(\)\s*\{[\s\S]*?const mapFilterSource = \(tdOmsRecords && tdOmsRecords\.length > 0\) \? tdOmsRecords : mapLocations;\s*refreshFacetedControls\(mapFilterSource, MAP_FILTER_FIELDS, controls\);/,
        'applyMapFilters should refresh faceted controls from tdOmsRecords with fallback to mapLocations'
    );

    const mapCtrlUsages = [
        'mapCtrlDia',
        'mapCtrlEstado',
        'mapCtrlEmpresa',
        'mapCtrlFalla',
        'mapCtrlDistrito',
        'mapCtrlEstadoPluz',
        'mapCtrlTecnicoPluz',
        'mapCtrlEstadoContratista',
        'mapCtrlJcContratista'
    ];
    for (const ctrlName of mapCtrlUsages) {
        const re = new RegExp(`${ctrlName}\\s*=\\s*syncMultiSelectControl\\([\\s\\S]{0,220}mapFilterSource\\.map\\(`);
        assert.match(mapSrc, re, `${ctrlName} should be built from mapFilterSource (tdOmsRecords)`);
    }

    assert.match(
        coreSrc,
        /const mapSource = \(Array\.isArray\(tdOmsRecords\) && tdOmsRecords\.length > 0\) \? tdOmsRecords : mapLocations;/,
        '00-core.js should refresh mapCtrlEstadoPluz and mapCtrlTecnicoPluz from tdOmsRecords with fallback to mapLocations'
    );
});
