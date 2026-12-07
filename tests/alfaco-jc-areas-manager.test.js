const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const organicAreaUtilsPath = path.join(rootDir, 'assets', 'js', 'utils', 'organicAreaUtils.js');
const jcAreasManagerPath = path.join(rootDir, 'assets', 'js', 'components', 'jcAreasManager.js');

function resetGlobals() {
    delete global.window;
    delete global.document;
    delete global.L;
    delete global.leafletMap;
    delete global.jcAreasGroup;
    delete global.OrganicAreaUtils;
    delete global.ContractorSupervisionService;
    delete global.JcAreasManager;
    delete global.MarkersManager;
    delete global.visibleMapLocations;
    delete global.mapCtrlJcContratista;
    delete global.applyMapFilters;
    delete global.filterMapMarkers;
    delete require.cache[organicAreaUtilsPath];
    delete require.cache[jcAreasManagerPath];
}

function createFakeClassList(initial = []) {
    const set = new Set(initial);
    return {
        add: (...cls) => cls.forEach(c => set.add(c)),
        remove: (...cls) => cls.forEach(c => set.delete(c)),
        toggle: (cls, force) => {
            if (typeof force === 'boolean') {
                if (force) set.add(cls);
                else set.delete(cls);
                return force;
            }
            if (set.has(cls)) {
                set.delete(cls);
                return false;
            }
            set.add(cls);
            return true;
        },
        contains: (cls) => set.has(cls),
        values: () => Array.from(set),
    };
}

function createMockLeafletAndMap(initialZoom = 12) {
    const panes = new Map();
    const addedLayers = [];
    const createdPolygons = [];
    const createdPolylines = [];
    let currentZoom = initialZoom;
    let closePopupCalls = 0;

    const map = {
        getPane: (name) => panes.get(name) || null,
        createPane: (name) => {
            const pane = {
                name,
                style: {},
                classList: createFakeClassList(),
            };
            panes.set(name, pane);
            return pane;
        },
        getZoom: () => currentZoom,
        setZoom: (z) => { currentZoom = z; },
        closePopup: () => { closePopupCalls++; },
        getClosePopupCalls: () => closePopupCalls,
    };

    const layerGroupInstance = {
        _layers: [],
        addTo: () => layerGroupInstance,
        clearLayers: () => { layerGroupInstance._layers.length = 0; },
        addLayer: (layer) => {
            layerGroupInstance._layers.push(layer);
            addedLayers.push(layer);
        },
        getLayers: () => layerGroupInstance._layers.slice(),
    };

    function makeInteractiveLayer(type, coords, options) {
        const handlers = new Map();
        let tooltipContent = null;
        let tooltipOptions = null;
        let popupContent = null;
        let popupOptions = null;
        let tooltipOpen = false;
        const styles = [];
        const layer = {
            _type: type,
            _coords: coords,
            _options: { ...options },
            bindTooltip: (content, opts) => {
                tooltipContent = content;
                tooltipOptions = opts;
                return layer;
            },
            bindPopup: (content, opts) => {
                popupContent = content;
                popupOptions = opts;
                return layer;
            },
            openTooltip: () => { tooltipOpen = true; return layer; },
            closeTooltip: () => { tooltipOpen = false; return layer; },
            isTooltipOpen: () => tooltipOpen,
            getTooltipContent: () => tooltipContent,
            getTooltipOptions: () => tooltipOptions,
            getPopupContent: () => popupContent,
            getPopupOptions: () => popupOptions,
            setStyle: (style) => { styles.push(style); return layer; },
            getStyles: () => styles,
            on: (event, fn) => {
                if (!handlers.has(event)) handlers.set(event, []);
                handlers.get(event).push(fn);
                return layer;
            },
            fire: (event, payload) => {
                const list = handlers.get(event) || [];
                list.forEach(fn => fn.call(layer, payload));
            },
        };
        return layer;
    }

    const L = {
        point: (x, y) => ({ x, y }),
        layerGroup: () => layerGroupInstance,
        polygon: (rings, options) => {
            const poly = makeInteractiveLayer('polygon', rings, options);
            createdPolygons.push(poly);
            return poly;
        },
        polyline: (latlngs, options) => {
            const line = makeInteractiveLayer('polyline', latlngs, options);
            createdPolylines.push(line);
            return line;
        },
    };

    return {
        L,
        map,
        panes,
        layerGroupInstance,
        addedLayers,
        createdPolygons,
        createdPolylines,
    };
}

function createFakeButton(id = 'btnToggleJcAreasMap') {
    const attrs = new Map([['aria-pressed', 'false']]);
    const listeners = new Map();
    return {
        id,
        textContent: '👷 Áreas JC',
        style: { display: '' },
        classList: createFakeClassList(['btn-action-sm', 'btn-contractor-jc-areas']),
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k),
        addEventListener: (ev, fn) => {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(fn);
        },
        click: () => {
            (listeners.get('click') || []).forEach(fn => fn({ target: null }));
        },
    };
}

function setupEnv({ canEdit = true, jcResolver = null, statusResolver = null, initialZoom = 12 } = {}) {
    resetGlobals();
    const mock = createMockLeafletAndMap(initialZoom);
    const btn = createFakeButton();
    const bodyClassList = createFakeClassList();

    global.window = global;
    global.L = mock.L;
    global.leafletMap = mock.map;
    global.document = {
        readyState: 'complete',
        body: { classList: bodyClassList },
        getElementById: (id) => (id === 'btnToggleJcAreasMap' ? btn : null),
        addEventListener: () => {},
    };

    const OrganicAreaUtils = require(organicAreaUtilsPath);
    global.OrganicAreaUtils = OrganicAreaUtils;

    global.ContractorSupervisionService = {
        canEditContractorSupervision: () => canEdit,
        getContractorJcLabelForMap: (ticket, loc) => {
            if (typeof jcResolver === 'function') return jcResolver(ticket, loc);
            return (loc && loc.jc) || 'SIN JC';
        },
        getContractorStatusLabelForMap: (ticket) => {
            if (typeof statusResolver === 'function') return statusResolver(ticket);
            return 'PENDIENTE';
        },
    };

    const JcAreasManager = require(jcAreasManagerPath);
    return { JcAreasManager, OrganicAreaUtils, mock, btn, bodyClassList };
}

test('PLUZ / non-enabled profile: renderJcAreas draws 0 layers and toggleJcAreas(true) stays false', () => {
    const { JcAreasManager, mock, btn } = setupEnv({ canEdit: false });

    const toggled = JcAreasManager.toggleJcAreas(true);
    assert.equal(toggled, false);
    assert.equal(JcAreasManager.isJcAreasVisible(), false);
    assert.equal(btn.getAttribute('aria-pressed'), 'false');

    JcAreasManager.renderJcAreas([
        { ticket: 'T1', lat: -12.05, lon: -77.04, jc: 'JUAN PEREZ' },
        { ticket: 'T2', lat: -12.051, lon: -77.041, jc: 'JUAN PEREZ' },
    ]);

    assert.equal(mock.createdPolygons.length, 0);
    assert.equal(mock.createdPolylines.length, 0);
    assert.equal(mock.layerGroupInstance.getLayers().length, 0);
});

test('ALFACO: SIN JC tickets generate NO own polygon and ARE passed in foreignPoints', () => {
    const { JcAreasManager, OrganicAreaUtils, mock } = setupEnv({ canEdit: true });

    const buildCalls = [];
    const origBuild = OrganicAreaUtils.buildOrganicJcArea;
    OrganicAreaUtils.buildOrganicJcArea = (ownPoints, foreignPoints, options) => {
        buildCalls.push({ ownPoints, foreignPoints, options });
        return origBuild(ownPoints, foreignPoints, options);
    };

    const locations = [
        { ticket: 'T-JP-1', lat: -12.0500, lon: -77.0400, jc: 'JUAN PEREZ' },
        { ticket: 'T-JP-2', lat: -12.0510, lon: -77.0410, jc: 'JUAN PEREZ' },
        { ticket: 'T-SIN-1', lat: -12.0505, lon: -77.0405, jc: 'SIN JC' },
        { ticket: 'T-SIN-2', lat: -12.0520, lon: -77.0420, jc: 'SIN JC' },
    ];

    global.visibleMapLocations = locations;
    assert.equal(JcAreasManager.toggleJcAreas(true), true);

    // Only JUAN PEREZ should have buildOrganicJcArea called (NOT SIN JC)
    assert.equal(buildCalls.length, 1);
    assert.equal(buildCalls[0].ownPoints.length, 2);
    assert.equal(buildCalls[0].foreignPoints.length, 2);
    assert.deepEqual(
        buildCalls[0].foreignPoints.map(p => p.jc),
        ['SIN JC', 'SIN JC']
    );

    // Pane created with zIndex 380
    const pane = mock.panes.get('jcAreasPane');
    assert.ok(pane);
    assert.equal(pane.style.zIndex, '380');

    // Polygons rendered for JUAN PEREZ only with dashed border distinct from solid SED perimeters
    assert.ok(mock.createdPolygons.length >= 1);
    assert.equal(mock.createdPolygons[0]._options.dashArray, '8, 6');
    assert.match(mock.createdPolygons[0].getTooltipContent(), /JC JUAN PEREZ/);
    assert.match(mock.createdPolygons[0].getPopupContent(), /Filtrar solo este JC/);
});

test('ALFACO: JC with 2 distant droplets draws L.polygon components AND L.polyline connector with dashArray', () => {
    const { JcAreasManager, mock } = setupEnv({ canEdit: true });

    // ~3.5 km apart (> 1500m maxLinkMeters)
    const locations = [
        { ticket: 'T1', lat: -12.0500, lon: -77.0400, jc: 'CARLOS RUIZ' },
        { ticket: 'T2', lat: -12.0510, lon: -77.0405, jc: 'CARLOS RUIZ' },
        { ticket: 'T3', lat: -12.0850, lon: -77.0400, jc: 'CARLOS RUIZ' },
        { ticket: 'T4', lat: -12.0860, lon: -77.0405, jc: 'CARLOS RUIZ' },
    ];

    global.visibleMapLocations = locations;
    JcAreasManager.toggleJcAreas(true);

    assert.equal(mock.createdPolygons.length, 2);
    assert.equal(mock.createdPolylines.length, 1);
    assert.equal(mock.createdPolylines[0]._options.dashArray, '6, 8');
    assert.equal(mock.createdPolylines[0]._options.pane, 'jcAreasPane');
    assert.equal(mock.createdPolylines[0]._options.interactive, false);
});

test('syncBulkModeInteractivity(true) renders polygons with interactive: false and toggles jc-areas-pane--passthrough', () => {
    const { JcAreasManager, mock } = setupEnv({ canEdit: true });

    const locations = [
        { ticket: 'T1', lat: -12.0500, lon: -77.0400, jc: 'JUAN PEREZ' },
        { ticket: 'T2', lat: -12.0510, lon: -77.0410, jc: 'JUAN PEREZ' },
    ];
    global.visibleMapLocations = locations;
    JcAreasManager.toggleJcAreas(true);

    assert.equal(mock.createdPolygons[0]._options.interactive, true);
    const pane = mock.panes.get('jcAreasPane');
    assert.equal(pane.classList.contains('jc-areas-pane--passthrough'), false);

    mock.createdPolygons.length = 0;
    JcAreasManager.syncBulkModeInteractivity(true);

    assert.equal(pane.classList.contains('jc-areas-pane--passthrough'), true);
    assert.ok(mock.createdPolygons.length >= 1);
    assert.equal(mock.createdPolygons[0]._options.interactive, false);

    // Turning bulk mode back off restores interactivity
    mock.createdPolygons.length = 0;
    JcAreasManager.syncBulkModeInteractivity(false);
    assert.equal(pane.classList.contains('jc-areas-pane--passthrough'), false);
    assert.equal(mock.createdPolygons[0]._options.interactive, true);
});

test('filterMapBySingleJc selects single JC on mapCtrlJcContratista and triggers applyMapFilters()', () => {
    const { JcAreasManager, mock } = setupEnv({ canEdit: true });

    let selectedArg = null;
    let applyCalls = 0;
    global.mapCtrlJcContratista = {
        setSelected: (vals) => { selectedArg = vals; },
    };
    global.applyMapFilters = () => { applyCalls++; };

    const ok = JcAreasManager.filterMapBySingleJc('JUAN PEREZ');
    assert.equal(ok, true);
    assert.deepEqual(selectedArg, ['JUAN PEREZ']);
    assert.equal(applyCalls, 1);
    assert.equal(mock.map.getClosePopupCalls(), 1);
});

test('syncJcAreaLabelVisibility persists tooltips at zoom >= 14 and closes them at zoom < 14', () => {
    const { JcAreasManager, mock } = setupEnv({ canEdit: true, initialZoom: 12 });

    global.visibleMapLocations = [
        { ticket: 'T1', lat: -12.0500, lon: -77.0400, jc: 'JUAN PEREZ' },
    ];
    JcAreasManager.toggleJcAreas(true);

    assert.equal(mock.createdPolygons[0].isTooltipOpen(), false);

    mock.map.setZoom(14);
    JcAreasManager.syncJcAreaLabelVisibility();
    assert.equal(mock.createdPolygons[0].isTooltipOpen(), true);

    mock.map.setZoom(13);
    JcAreasManager.syncJcAreaLabelVisibility();
    assert.equal(mock.createdPolygons[0].isTooltipOpen(), false);
});
