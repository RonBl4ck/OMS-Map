const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const bulkManagerPath = path.resolve(__dirname, '../assets/js/components/contractorMapBulkManager.js');
const markersManagerPath = path.resolve(__dirname, '../assets/js/components/markersManager.js');
const mapPopupsPath = path.resolve(__dirname, '../assets/js/templates/mapPopups.js');
const mapManagerPath = path.resolve(__dirname, '../assets/js/components/mapManager.js');

function resetGlobals() {
    delete global.window;
    delete global.document;
    delete global.L;
    delete global.ContractorSupervisionService;
    delete global.ContractorMapBulkManager;
    delete global.MarkersManager;
    delete global.MapPopups;
    delete global.MapManager;
    delete global.visibleMapLocations;
    delete global.OperaLogService;
    delete global.markerMap;
    delete global.markersGroup;
    delete global.tdOmsRecords;
    delete global.leafletMap;
    delete global.refreshContractorMarkers;
    delete global.showAppNotification;
    delete global.mapLocations;
    delete global.mapCtrlEstadoContratista;
    delete global.matchesMultiSelection;
    delete global.isCurrentUserAdmin;
    delete global.renderSedPerimeters;
    delete global.getTicketContractorStatusForMap;
    delete require.cache[bulkManagerPath];
    delete require.cache[markersManagerPath];
    delete require.cache[mapPopupsPath];
    delete require.cache[mapManagerPath];
}

function loadFreshBulkManager(overrides = {}) {
    resetGlobals();
    global.window = global;
    Object.assign(global, overrides);
    return require(bulkManagerPath);
}

test('toggleTicketSelection, isTicketSelected y clearSelection manejan selección case-insensitive y refrescan marcadores', () => {
    const refreshedCalls = [];
    const manager = loadFreshBulkManager({
        ContractorSupervisionService: {
            canEditContractorSupervision: () => true
        },
        MarkersManager: {
            refreshContractorMarkers: (tickets) => refreshedCalls.push(tickets)
        }
    });

    assert.equal(manager.isTicketSelected('TK-1001'), false);

    const added = manager.toggleTicketSelection('  TK-1001  ');
    assert.equal(added, true);
    assert.equal(manager.isTicketSelected('tk-1001'), true);
    assert.equal(manager.isTicketSelected('TK-1001'), true);
    assert.deepEqual(refreshedCalls[0], ['TK-1001']);

    manager.toggleTicketSelection('TK-1002');
    assert.equal(manager.isTicketSelected('tk-1002'), true);

    const removed = manager.toggleTicketSelection('tk-1001');
    assert.equal(removed, false);
    assert.equal(manager.isTicketSelected('TK-1001'), false);
    assert.equal(manager.isTicketSelected('TK-1002'), true);

    const clearedCount = manager.clearSelection();
    assert.equal(clearedCount, 1);
    assert.equal(manager.isTicketSelected('TK-1002'), false);
    assert.deepEqual(refreshedCalls[refreshedCalls.length - 1], ['TK-1002']);
});

test('toggleBulkSelectMode respeta permisos de contratista y limpia selección y boxSelect al desactivar', () => {
    let canEdit = false;
    let draggingEnabled = true;
    const containerClasses = new Set();
    const mapListeners = {};

    const mockMap = {
        dragging: {
            disable: () => { draggingEnabled = false; },
            enable: () => { draggingEnabled = true; }
        },
        getContainer: () => ({
            classList: {
                toggle: (cls, force) => {
                    if (force) containerClasses.add(cls);
                    else containerClasses.delete(cls);
                }
            }
        }),
        on: (ev, cb) => { mapListeners[ev] = cb; },
        removeLayer: () => {}
    };

    const manager = loadFreshBulkManager({
        leafletMap: mockMap,
        ContractorSupervisionService: {
            canEditContractorSupervision: () => canEdit
        }
    });

    assert.equal(manager.toggleBulkSelectMode(true), false);
    assert.equal(manager.isBulkSelectMode(), false);

    canEdit = true;
    assert.equal(manager.toggleBulkSelectMode(true), true);
    assert.equal(manager.isBulkSelectMode(), true);

    assert.equal(manager.toggleBoxSelectMode(true), true);
    assert.equal(manager.isBoxSelectMode(), true);
    assert.equal(draggingEnabled, false);
    assert.equal(containerClasses.has('map-box-select-active'), true);

    manager.toggleTicketSelection('TK-2001');
    assert.equal(manager.isTicketSelected('TK-2001'), true);

    assert.equal(manager.toggleBulkSelectMode(false), false);
    assert.equal(manager.isBulkSelectMode(), false);
    assert.equal(manager.isBoxSelectMode(), false);
    assert.equal(draggingEnabled, true);
    assert.equal(containerClasses.has('map-box-select-active'), false);
    assert.equal(manager.isTicketSelected('TK-2001'), false);
});

test('selectMarkersInBounds selecciona solo marcadores visibles dentro de los límites geográficos', () => {
    const refreshed = [];
    const manager = loadFreshBulkManager({
        MarkersManager: {
            refreshContractorMarkers: (tickets) => refreshed.push(tickets)
        }
    });

    const m1 = { id: 'm1' };
    const m2 = { id: 'm2' };
    const m3 = { id: 'm3' };
    const m4 = { id: 'm4' };

    const mockMarkerMap = new Map([
        ['tk-1', { marker: m1, loc: { ticket: 'TK-1', lat: -12.05, lon: -77.05 } }], // visible & inside
        ['tk-2', { marker: m2, loc: { ticket: 'TK-2', lat: -12.06, lon: -77.04 } }], // hidden & inside
        ['tk-3', { marker: m3, loc: { ticket: 'TK-3', lat: -12.20, lon: -77.05 } }], // visible & outside
        ['tk-4', { marker: m4, loc: { ticket: 'TK-4', lat: -12.04, lon: -77.06 } }]  // visible & inside
    ]);

    const visibleSet = new Set([m1, m3, m4]);
    const mockMarkersGroup = {
        hasLayer: (layer) => visibleSet.has(layer)
    };

    // Plain object bounds
    const countPlain = manager.selectMarkersInBounds(
        { south: -12.10, north: -12.00, west: -77.10, east: -77.00 },
        mockMarkerMap,
        mockMarkersGroup
    );
    assert.equal(countPlain, 2);
    assert.equal(manager.isTicketSelected('TK-1'), true);
    assert.equal(manager.isTicketSelected('TK-2'), false);
    assert.equal(manager.isTicketSelected('TK-3'), false);
    assert.equal(manager.isTicketSelected('TK-4'), true);
    assert.deepEqual(refreshed[0].sort(), ['TK-1', 'TK-4']);

    // Leaflet-like LatLngBounds with contains([lat, lon])
    manager.clearSelection();
    const leafletBounds = {
        contains: ([lat, lon]) => lat <= -12.15 && lon <= -77.00
    };
    const countLeaflet = manager.selectMarkersInBounds(leafletBounds, mockMarkerMap, mockMarkersGroup);
    assert.equal(countLeaflet, 1);
    assert.equal(manager.isTicketSelected('TK-3'), true);
    assert.equal(manager.isTicketSelected('TK-1'), false);
});

test('buildBatchEntriesFromSelection enriquece metadatos OMS y resuelve telefono e info desde OperaLog', () => {
    const manager = loadFreshBulkManager();

    const mockMarkerMap = new Map([
        ['tk-10', {
            marker: {},
            loc: {
                ticket: 'TK-10',
                odm: 'ODM-10',
                sed: '01234A',
                suministro: '9876543',
                intervalo: 'BT-01'
            }
        }],
        ['tk-11', {
            marker: {},
            loc: {
                ticket: 'TK-11',
                odm: 'ODM-11',
                sed: '',
                suministro: '',
                intervalo: ''
            }
        }]
    ]);

    const mockTdRecords = [
        {
            ticket: 'TK-11',
            odm: 'ODM-11-TD',
            sed: '09999B',
            suministro: '1112223',
            intervalo: 'BT-02'
        },
        {
            ticket: 'TK-12',
            odm: 'ODM-12',
            sed: '05555C',
            suministro: '4445556',
            intervalo: 'MT-03'
        }
    ];

    const turns = [
        {
            jc: 'JOSE PEREZ GOMEZ',
            celular: '999888777',
            frente: 'REPARACIONES',
            skill: 'BT'
        },
        {
            nombres: 'MARÍA LÓPEZ',
            celular: '911222333',
            frente: 'RECLAMOS',
            skill: 'TEKO'
        }
    ];

    const entries = manager.buildBatchEntriesFromSelection({
        selectedKeys: ['tk-10', 'TK-11', 'tk-10', 'tk-12'],
        estado: 'pendiente',
        tecnico: 'jose perez gomez',
        markerMapRef: mockMarkerMap,
        tdOmsRecordsRef: mockTdRecords,
        turns
    });

    assert.equal(entries.length, 3);

    assert.deepEqual(entries[0], {
        ticket: 'TK-10',
        odm: 'ODM-10',
        sed: '01234A',
        suministro: '9876543',
        intervalo: 'BT-01',
        estado: 'PENDIENTE',
        tecnico: 'JOSE PEREZ GOMEZ',
        tecnicoTelefono: '999888777',
        tecnicoInfo: 'REPARACIONES · BT'
    });

    // TK-11 toma odm de markerMap y completa sed/suministro/intervalo desde tdOmsRecords
    assert.deepEqual(entries[1], {
        ticket: 'TK-11',
        odm: 'ODM-11',
        sed: '09999B',
        suministro: '1112223',
        intervalo: 'BT-02',
        estado: 'PENDIENTE',
        tecnico: 'JOSE PEREZ GOMEZ',
        tecnicoTelefono: '999888777',
        tecnicoInfo: 'REPARACIONES · BT'
    });

    // TK-12 solo existe en tdOmsRecords
    assert.deepEqual(entries[2], {
        ticket: 'TK-12',
        odm: 'ODM-12',
        sed: '05555C',
        suministro: '4445556',
        intervalo: 'MT-03',
        estado: 'PENDIENTE',
        tecnico: 'JOSE PEREZ GOMEZ',
        tecnicoTelefono: '999888777',
        tecnicoInfo: 'REPARACIONES · BT'
    });

    // Coincidencia accent-insensitive con campo nombres
    const entriesMaria = manager.buildBatchEntriesFromSelection({
        selectedKeys: ['tk-10'],
        estado: 'EN CAMINO',
        tecnico: 'maria lopez',
        markerMapRef: mockMarkerMap,
        tdOmsRecordsRef: mockTdRecords,
        turns
    });
    assert.equal(entriesMaria[0].tecnicoTelefono, '911222333');
    assert.equal(entriesMaria[0].tecnicoInfo, 'RECLAMOS · TEKO');
});

test('refreshContractorLegendCounts cuenta correctamente sinTomar, pendiente, encurso, impedido, derivado y cerrado solo en visibles', () => {
    const statusByTicket = {
        'TK-1': '',
        'TK-2': 'PENDIENTE',
        'TK-3': 'EN CAMINO',
        'TK-4': 'EN EJECUCION',
        'TK-5': 'IMPEDIDO',
        'TK-6': 'EJECUTADO',
        'TK-7': 'PENDIENTE' // oculto
    };

    const mapCategory = (estado) => {
        const s = String(estado || '').toUpperCase();
        if (s === 'PENDIENTE') return 'pendiente';
        if (s === 'EN CAMINO' || s === 'EN EJECUCION') return 'encurso';
        if (s === 'IMPEDIDO') return 'impedido';
        if (s === 'DERIVADO') return 'derivado';
        if (s === 'EJECUTADO' || s === 'C. CAMPO') return 'cerrado';
        return '';
    };

    const manager = loadFreshBulkManager({
        ContractorSupervisionService: {
            getContractorDataForTicket: (ticket) => {
                const est = statusByTicket[ticket];
                return est ? { latest: { estado: est }, history: [] } : null;
            },
            getContractorMapStatusCategory: mapCategory
        }
    });

    const markers = {};
    const mockMarkerMap = new Map();
    Object.keys(statusByTicket).forEach((tk) => {
        markers[tk] = { id: tk };
        mockMarkerMap.set(tk.toLowerCase(), {
            marker: markers[tk],
            loc: { ticket: tk, lat: -12.0, lon: -77.0 }
        });
    });

    const visibleSet = new Set([markers['TK-1'], markers['TK-2'], markers['TK-3'], markers['TK-4'], markers['TK-5'], markers['TK-6']]);
    const mockMarkersGroup = {
        hasLayer: (m) => visibleSet.has(m)
    };

    const counts = manager.refreshContractorLegendCounts(mockMarkerMap, mockMarkersGroup);
    assert.deepEqual(counts, {
        sinTomar: 1,
        pendiente: 1,
        encurso: 2,
        impedido: 1,
        derivado: 0,
        cerrado: 1
    });
});

test('MarkersManager.refreshContractorMarkers actualiza iconos, popups y leyenda', () => {
    resetGlobals();
    global.window = global;
    global.L = {
        divIcon: (opts) => ({ __isDivIcon: true, opts })
    };

    const iconUpdates = [];
    const popupUpdates = [];
    let legendRefreshed = 0;

    global.MapPopups = {
        renderIncidentIcon: (loc) => `<div data-tk="${loc.ticket}">icon</div>`,
        renderIncidentPopup: (loc) => `<div>popup-${loc.ticket}</div>`
    };
    global.ContractorMapBulkManager = {
        refreshContractorLegendCounts: () => { legendRefreshed++; }
    };

    const makeMarker = (tk) => ({
        setIcon: (ic) => iconUpdates.push({ tk, ic }),
        setPopupContent: (html) => popupUpdates.push({ tk, html })
    });

    global.markerMap = new Map([
        ['tk-a', { marker: makeMarker('TK-A'), loc: { ticket: 'TK-A' } }],
        ['tk-b', { marker: makeMarker('TK-B'), loc: { ticket: 'TK-B' } }]
    ]);

    const MarkersManager = require(markersManagerPath);
    assert.equal(typeof MarkersManager.refreshContractorMarkers, 'function');
    assert.equal(typeof global.window.refreshContractorMarkers, 'function');

    const updatedSingle = MarkersManager.refreshContractorMarkers(['TK-A']);
    assert.equal(updatedSingle, 1);
    assert.equal(iconUpdates.length, 1);
    assert.equal(iconUpdates[0].tk, 'TK-A');
    assert.equal(popupUpdates[0].html, '<div>popup-TK-A</div>');
    assert.equal(legendRefreshed, 1);

    const updatedAll = MarkersManager.refreshContractorMarkers();
    assert.equal(updatedAll, 2);
    assert.equal(iconUpdates.length, 3);
    assert.equal(legendRefreshed, 2);
});

test('detectAlreadyAssignedConflicts detecta tickets con distinto JC e ignora sin asignar o mismo JC', () => {
    const manager = loadFreshBulkManager();

    const recordsMap = new Map([
        ['tk-101', { latest: { tecnico: 'CARLOS RUIZ', estado: 'EN CAMINO' } }],
        ['tk-102', { latest: { tecnico: 'MARÍA LÓPEZ', estado: 'PENDIENTE' } }],
        ['tk-103', { latest: { tecnico: '', estado: 'PENDIENTE' } }],
        ['tk-104', { latest: { tecnico: 'N/A', estado: 'PENDIENTE' } }],
        ['tk-105', { latest: { tecnico: 'PEDRO GOMEZ', estado: '' } }]
    ]);

    // Target = MARIA LOPEZ (accent/case-insensitive match with TK-102 -> ignored)
    const conflicts = manager.detectAlreadyAssignedConflicts(
        ['TK-101', 'TK-102', 'TK-103', 'TK-104', 'TK-105', 'TK-106', 'tk-101'],
        'maria lopez',
        recordsMap
    );

    assert.equal(conflicts.length, 2);
    assert.deepEqual(conflicts[0], {
        ticket: 'TK-101',
        key: 'tk-101',
        currentTecnico: 'CARLOS RUIZ',
        currentEstado: 'EN CAMINO'
    });
    assert.deepEqual(conflicts[1], {
        ticket: 'TK-105',
        key: 'tk-105',
        currentTecnico: 'PEDRO GOMEZ',
        currentEstado: 'PENDIENTE'
    });

    // Sin targetTecnico, todos los que tienen JC asignado cuentan como conflicto
    const conflictsNoTarget = manager.detectAlreadyAssignedConflicts(
        ['TK-101', 'TK-102', 'TK-103'],
        '',
        recordsMap
    );
    assert.equal(conflictsNoTarget.length, 2);
    assert.deepEqual(conflictsNoTarget.map((c) => c.key), ['tk-101', 'tk-102']);

    // Fallback a ContractorSupervisionService.getContractorDataForTicket cuando no se pasa Map
    const svcManager = loadFreshBulkManager({
        ContractorSupervisionService: {
            getContractorDataForTicket: (tk) => {
                if (tk === 'TK-200') return { latest: { tecnico: 'JUAN DIAZ', estado: 'EN EJECUCION' } };
                return null;
            }
        }
    });
    const svcConflicts = svcManager.detectAlreadyAssignedConflicts(['TK-200', 'TK-201'], 'OTRO JC');
    assert.equal(svcConflicts.length, 1);
    assert.equal(svcConflicts[0].currentTecnico, 'JUAN DIAZ');
    assert.equal(svcConflicts[0].currentEstado, 'EN EJECUCION');
});

test('DISPATCH_ONLY_STATES incluye solo estados de despacho y excluye C. CAMPO y EJECUTADO', () => {
    const manager = loadFreshBulkManager();
    const states = manager.DISPATCH_ONLY_STATES;

    assert.ok(states instanceof Set);
    assert.equal(states.has('PENDIENTE'), true);
    assert.equal(states.has('EN CAMINO'), true);
    assert.equal(states.has('EN EJECUCION'), true);
    assert.equal(states.has('IMPEDIDO'), true);
    assert.equal(states.has('DERIVADO'), true);
    assert.equal(states.has('C. CAMPO'), false);
    assert.equal(states.has('C.CAMPO'), false);
    assert.equal(states.has('EJECUTADO'), false);
});

test('showReassignConflictModal retorna false sin DOM y cablea las 3 acciones cuando existe el modal', () => {
    const managerNoDom = loadFreshBulkManager();
    assert.equal(managerNoDom.showReassignConflictModal({ conflicts: [] }), false);

    const elements = {
        contractorBulkConflictOverlay: { style: { display: 'none' }, onclick: null },
        contractorBulkConflictSummary: { textContent: '' },
        contractorBulkConflictList: { innerHTML: '' },
        btnConflictSkipAssigned: { onclick: null },
        btnConflictReassignAll: { onclick: null },
        btnConflictCancel: { onclick: null }
    };

    const manager = loadFreshBulkManager({
        document: {
            getElementById: (id) => elements[id] || null,
            addEventListener: () => {}
        }
    });

    const events = [];
    const conflicts = [
        { ticket: 'TK-500', key: 'tk-500', currentTecnico: 'JC UNO', currentEstado: 'EN CAMINO' }
    ];

    const shown = manager.showReassignConflictModal({
        conflicts,
        targetTecnico: 'JC DOS',
        onSkipAssigned: () => events.push('skip'),
        onReassignAll: () => events.push('reassign'),
        onCancel: () => events.push('cancel')
    });

    assert.equal(shown, true);
    assert.equal(elements.contractorBulkConflictOverlay.style.display, 'flex');
    assert.ok(elements.contractorBulkConflictSummary.textContent.includes('1 ticket(s)'));
    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('#TK-500'));
    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('JC UNO'));
    assert.ok(elements.contractorBulkConflictList.innerHTML.includes('EN CAMINO'));

    elements.btnConflictSkipAssigned.onclick();
    assert.equal(elements.contractorBulkConflictOverlay.style.display, 'none');
    assert.deepEqual(events, ['skip']);

    manager.showReassignConflictModal({
        conflicts,
        targetTecnico: 'JC DOS',
        onReassignAll: () => events.push('reassign')
    });
    elements.btnConflictReassignAll.onclick();
    assert.deepEqual(events, ['skip', 'reassign']);
});

test('MarkersManager.filterMapMarkers filtra por estado_contratista (SIN ESTADO, PENDIENTE, EJECUTADO) y actualiza opciones en refresh', () => {
    resetGlobals();
    global.window = global;

    const statusByTicket = {
        'TK-1': 'SIN ESTADO',
        'TK-2': 'PENDIENTE',
        'TK-3': 'EJECUTADO'
    };

    let selectedContractorStatuses = ['SIN ESTADO', 'PENDIENTE'];
    let canEditContractor = true;
    const addedLayers = [];
    const optionsUpdates = [];

    const m1 = { id: 'm1', setIcon: () => {}, setPopupContent: () => {} };
    const m2 = { id: 'm2', setIcon: () => {}, setPopupContent: () => {} };
    const m3 = { id: 'm3', setIcon: () => {}, setPopupContent: () => {} };

    const locs = [
        { ticket: 'TK-1', lat: -12.01, lon: -77.01, dia: 'LUN', estado: 'ASIGNADO', empresa: 'EMP', falla: 'BT', estado_contratista: 'SIN ESTADO' },
        { ticket: 'TK-2', lat: -12.02, lon: -77.02, dia: 'LUN', estado: 'ASIGNADO', empresa: 'EMP', falla: 'BT', estado_contratista: 'PENDIENTE' },
        { ticket: 'TK-3', lat: -12.03, lon: -77.03, dia: 'LUN', estado: 'ASIGNADO', empresa: 'EMP', falla: 'BT', estado_contratista: 'EJECUTADO' }
    ];

    global.document = {
        getElementById: () => null
    };
    global.mapLocations = locs;
    global.tdOmsRecords = locs;
    global.markerMap = new Map([
        ['tk-1', { marker: m1, loc: locs[0] }],
        ['tk-2', { marker: m2, loc: locs[1] }],
        ['tk-3', { marker: m3, loc: locs[2] }]
    ]);
    global.markersGroup = {
        clearLayers: () => { addedLayers.length = 0; },
        addLayers: (layers) => { addedLayers.push(...layers); }
    };
    global.matchesMultiSelection = (val, selected) => {
        if (!Array.isArray(selected) || selected.length === 0) return true;
        return selected.includes(val);
    };
    global.isCurrentUserAdmin = () => false;
    global.renderSedPerimeters = () => {};
    global.ContractorSupervisionService = {
        canEditContractorSupervision: () => canEditContractor,
        getContractorStatusLabelForMap: (ticket) => statusByTicket[ticket] || 'SIN ESTADO'
    };
    global.mapCtrlEstadoContratista = {
        getSelected: () => selectedContractorStatuses,
        setBaseOptions: (vals) => optionsUpdates.push({ type: 'base', vals }),
        setOptions: (vals) => optionsUpdates.push({ type: 'opts', vals })
    };

    const MarkersManager = require(markersManagerPath);

    // 1. Filtra SIN ESTADO y PENDIENTE (excluye EJECUTADO)
    MarkersManager.filterMapMarkers();
    assert.deepEqual(addedLayers.map((m) => m.id), ['m1', 'm2']);

    // 2. Filtra solo EJECUTADO
    selectedContractorStatuses = ['EJECUTADO'];
    MarkersManager.filterMapMarkers();
    assert.deepEqual(addedLayers.map((m) => m.id), ['m3']);

    // 3. Si el usuario no tiene permiso contratista, no restringe por estado_contratista
    canEditContractor = false;
    MarkersManager.filterMapMarkers();
    assert.deepEqual(addedLayers.map((m) => m.id), ['m1', 'm2', 'm3']);

    // 4. refreshContractorMarkers actualiza loc.estado_contratista y refresca opciones del control
    statusByTicket['TK-1'] = 'PENDIENTE';
    MarkersManager.refreshContractorMarkers(['TK-1']);
    assert.equal(locs[0].estado_contratista, 'PENDIENTE');
    assert.ok(optionsUpdates.some((u) => u.type === 'opts' && u.vals.includes('PENDIENTE') && u.vals.includes('EJECUTADO')));
});

test('setupMapMarkers desactiva autoPan/click nativo del popup en multi-select y usa keyboard: false', () => {
    resetGlobals();
    global.window = global;

    let bulkMode = true;
    const toggledTickets = [];
    const markerOptionsPassed = [];
    const createdMarkers = [];

    global.L = {
        divIcon: (opts) => ({ opts }),
        point: (x, y) => ({ x, y }),
        marker: (latlng, opts) => {
            markerOptionsPassed.push(opts);
            let popupOpen = false;
            let openPopupCount = 0;
            let closePopupCount = 0;
            const listeners = new Map();
            const m = {
                latlng,
                _openPopup: function defaultOpenPopup() {
                    openPopupCount++;
                    popupOpen = true;
                },
                bindPopup() {
                    listeners.set('click', [this._openPopup]);
                    return this;
                },
                on(ev, fn) {
                    const list = listeners.get(ev) || [];
                    list.push(fn);
                    listeners.set(ev, list);
                    return this;
                },
                off(ev, fn) {
                    const list = listeners.get(ev) || [];
                    listeners.set(ev, list.filter((cb) => cb !== fn));
                    return this;
                },
                openPopup() {
                    openPopupCount++;
                    popupOpen = true;
                },
                closePopup() {
                    closePopupCount++;
                    popupOpen = false;
                },
                isPopupOpen() {
                    return popupOpen;
                },
                fireClick() {
                    const list = (listeners.get('click') || []).slice();
                    list.forEach((cb) => cb.call(this, {}));
                },
                getStats() {
                    return { openPopupCount, closePopupCount, popupOpen };
                }
            };
            createdMarkers.push(m);
            return m;
        }
    };

    global.ContractorMapBulkManager = {
        isBulkSelectMode: () => bulkMode,
        toggleTicketSelection: (tk) => toggledTickets.push(tk),
        syncContractorMapToolbarVisibility: () => {},
        refreshContractorLegendCounts: () => {}
    };
    global.markersGroup = { clearLayers: () => {} };
    global.markerMap = new Map();
    global.tdOmsRecords = [];
    global.mapLocations = [
        { ticket: 'TK-900', falla: 'BT', lat: -12.01, lon: -77.01, sla: { statusClass: '', label: 'OK' } }
    ];

    const MarkersManager = require(markersManagerPath);
    MarkersManager.setupMapMarkers();

    assert.equal(markerOptionsPassed.length, 1);
    assert.equal(markerOptionsPassed[0].keyboard, false);

    const marker = createdMarkers[0];
    // En modo multi-select: NUNCA abre popup (evitando autoPan) y alterna selección
    marker.fireClick();
    assert.deepEqual(toggledTickets, ['TK-900']);
    assert.equal(marker.getStats().openPopupCount, 0);
    assert.equal(marker.getStats().closePopupCount, 0);

    // Fuera de multi-select: sí abre popup normalmente
    bulkMode = false;
    marker.fireClick();
    assert.deepEqual(toggledTickets, ['TK-900']);
    assert.equal(marker.getStats().openPopupCount, 1);
    assert.equal(marker.getStats().popupOpen, true);

    // Si vuelve a multi-select con popup abierto, lo cierra sin volver a abrirlo
    bulkMode = true;
    marker.fireClick();
    assert.deepEqual(toggledTickets, ['TK-900', 'TK-900']);
    assert.equal(marker.getStats().openPopupCount, 1);
    assert.equal(marker.getStats().closePopupCount, 1);
    assert.equal(marker.getStats().popupOpen, false);
});

test('setupMapMarkers soporta marcadores mock simples sin _openPopup en ambos modos', () => {
    resetGlobals();
    global.window = global;

    let bulkMode = true;
    let openCalls = 0;
    let closeCalls = 0;
    let clickHandler = null;
    const toggled = [];

    global.L = {
        divIcon: (opts) => ({ opts }),
        point: (x, y) => ({ x, y }),
        marker: () => ({
            bindPopup() { return this; },
            on(ev, fn) { if (ev === 'click') clickHandler = fn; return this; },
            openPopup() { openCalls++; },
            closePopup() { closeCalls++; }
        })
    };
    global.ContractorMapBulkManager = {
        isBulkSelectMode: () => bulkMode,
        toggleTicketSelection: (tk) => toggled.push(tk)
    };
    global.markersGroup = { clearLayers: () => {} };
    global.markerMap = new Map();
    global.tdOmsRecords = [];
    global.mapLocations = [{ ticket: 'TK-SIMPLE', falla: 'BT', lat: -12.0, lon: -77.0 }];

    const MarkersManager = require(markersManagerPath);
    MarkersManager.setupMapMarkers();

    clickHandler({});
    assert.deepEqual(toggled, ['TK-SIMPLE']);
    assert.equal(openCalls, 0);
    assert.equal(closeCalls, 1);

    bulkMode = false;
    clickHandler({});
    assert.equal(openCalls, 1);
});

test('getTicketSelectionOrder, moveSelectedTicket, sortSelectedTicketsByProximity y renumeración al deseleccionar', () => {
    const refreshedCalls = [];
    const mockMarkerMap = new Map([
        ['tk-a', { marker: {}, loc: { ticket: 'TK-A', lat: -12.0000, lon: -77.0000 } }],
        ['tk-b', { marker: {}, loc: { ticket: 'TK-B', lat: -12.2000, lon: -77.2000 } }], // lejos
        ['tk-c', { marker: {}, loc: { ticket: 'TK-C', lat: -12.0050, lon: -77.0050 } }], // cerca de A
        ['tk-nocoord', { marker: {}, loc: { ticket: 'TK-NOCOORD', lat: '', lon: '' } }]
    ]);

    const manager = loadFreshBulkManager({
        markerMap: mockMarkerMap,
        ContractorSupervisionService: {
            canEditContractorSupervision: () => true
        },
        MarkersManager: {
            refreshContractorMarkers: (tickets) => refreshedCalls.push(tickets)
        }
    });

    assert.equal(manager.getTicketSelectionOrder('TK-A'), 0);

    manager.toggleTicketSelection('TK-A');
    manager.toggleTicketSelection('TK-B');
    manager.toggleTicketSelection('TK-C');

    assert.equal(manager.getTicketSelectionOrder('tk-a'), 1);
    assert.equal(manager.getTicketSelectionOrder('TK-B'), 2);
    assert.equal(manager.getTicketSelectionOrder('TK-C'), 3);

    // Al quitar TK-A (#1), TK-B pasa a #1 y TK-C pasa a #2, refrescando todos los restantes también
    refreshedCalls.length = 0;
    manager.toggleTicketSelection('TK-A');
    assert.equal(manager.getTicketSelectionOrder('TK-A'), 0);
    assert.equal(manager.getTicketSelectionOrder('TK-B'), 1);
    assert.equal(manager.getTicketSelectionOrder('TK-C'), 2);
    const lastRefreshOnRemove = refreshedCalls[refreshedCalls.length - 1];
    assert.ok(lastRefreshOnRemove.includes('TK-B'));
    assert.ok(lastRefreshOnRemove.includes('TK-C'));

    // Re-agregamos TK-A al final -> [TK-B, TK-C, TK-A] y movemos TK-A hacia arriba (-1)
    manager.toggleTicketSelection('TK-A');
    assert.deepEqual(manager.getSelectedTickets(), ['TK-B', 'TK-C', 'TK-A']);
    const afterMoveUp = manager.moveSelectedTicket('TK-A', -1);
    assert.deepEqual(afterMoveUp, ['TK-B', 'TK-A', 'TK-C']);
    assert.equal(manager.getTicketSelectionOrder('TK-A'), 2);
    assert.equal(manager.getTicketSelectionOrder('TK-C'), 3);

    // Mover primero hacia -1 no rompe límites
    assert.deepEqual(manager.moveSelectedTicket('TK-B', -1), ['TK-B', 'TK-A', 'TK-C']);

    // Orden por proximidad Haversine empezando desde el #1 con coords válidas:
    // Selección: [TK-A (-12.000,-77.000), TK-B (-12.200,-77.200), TK-NOCOORD, TK-C (-12.005,-77.005)]
    manager.clearSelection();
    manager.toggleTicketSelection('TK-A');
    manager.toggleTicketSelection('TK-B');
    manager.toggleTicketSelection('TK-NOCOORD');
    manager.toggleTicketSelection('TK-C');

    const sorted = manager.sortSelectedTicketsByProximity(mockMarkerMap);
    assert.deepEqual(sorted, ['TK-A', 'TK-C', 'TK-B', 'TK-NOCOORD']);
    assert.equal(manager.getTicketSelectionOrder('TK-A'), 1);
    assert.equal(manager.getTicketSelectionOrder('TK-C'), 2);
    assert.equal(manager.getTicketSelectionOrder('TK-B'), 3);
    assert.equal(manager.getTicketSelectionOrder('TK-NOCOORD'), 4);
});

test('buildBatchEntriesFromSelection soporta assignRouteOrder y coincidencia parcial inteligente de JC', () => {
    const manager = loadFreshBulkManager();

    const turns = [
        {
            nombres: 'ACHO MANUYAMA CARLOS',
            celular: '999111222',
            frente: 'REPARACIONES',
            skill: 'BT'
        }
    ];

    const entriesWithRoute = manager.buildBatchEntriesFromSelection({
        selectedKeys: ['TK-1', 'TK-2'],
        estado: 'EN CAMINO',
        tecnico: 'acho manuyama',
        turns,
        assignRouteOrder: true
    });

    assert.equal(entriesWithRoute.length, 2);
    assert.equal(entriesWithRoute[0].tecnico, 'ACHO MANUYAMA CARLOS');
    assert.equal(entriesWithRoute[0].tecnicoTelefono, '999111222');
    assert.equal(entriesWithRoute[0].tecnicoInfo, 'REPARACIONES · BT');
    assert.equal(entriesWithRoute[0].ordenRuta, 1);
    assert.equal(entriesWithRoute[1].ordenRuta, 2);
});

test('openBulkAssignModal renderiza chips con orden/flechas y muestra estado cargando de OperaLog en dropdown', async () => {
    let operaLoading = true;
    let candidates = [];
    let resolveLoadTurns;

    const elements = {
        contractorMapBulkModalOverlay: { style: { display: 'none' }, addEventListener: () => {} },
        contractorBulkModalCount: { textContent: '' },
        contractorBulkTicketChips: { innerHTML: '', addEventListener: () => {} },
        contractorBulkInputEstado: { value: '', addEventListener: () => {} },
        contractorBulkInputTecnico: { value: '', addEventListener: () => {}, contains: () => false },
        contractorBulkFeedback: { textContent: '', style: { display: 'none' } },
        contractorBulkJcDropdown: { innerHTML: '', hidden: true, style: { display: 'none' }, addEventListener: () => {}, contains: () => false },
        chkContractorBulkAssignRoute: { checked: false }
    };

    const manager = loadFreshBulkManager({
        document: {
            readyState: 'complete',
            activeElement: elements.contractorBulkInputTecnico,
            getElementById: (id) => elements[id] || null,
            addEventListener: () => {}
        },
        ContractorSupervisionService: {
            canEditContractorSupervision: () => true,
            isOperaLogLoading: () => operaLoading,
            getJcCandidates: () => candidates,
            loadContractorOperaLogTurns: () => new Promise((resolve) => {
                resolveLoadTurns = resolve;
            })
        }
    });

    manager.toggleTicketSelection('TK-10');
    manager.toggleTicketSelection('TK-20');

    const opened = manager.openBulkAssignModal();
    assert.equal(opened, true);
    assert.equal(elements.chkContractorBulkAssignRoute.checked, true);
    assert.ok(elements.contractorBulkTicketChips.innerHTML.includes('contractor-bulk-chip__order'));
    assert.ok(elements.contractorBulkTicketChips.innerHTML.includes('#1'));
    assert.ok(elements.contractorBulkTicketChips.innerHTML.includes('#2'));
    assert.ok(elements.contractorBulkTicketChips.innerHTML.includes('data-move-ticket="TK-10"'));

    // Mostrar dropdown mientras OperaLog sigue cargando
    manager.renderBulkJcDropdown('');
    assert.ok(elements.contractorBulkJcDropdown.innerHTML.includes('⏳ Cargando cuadrillas en turno de OperaLog...'));
    assert.ok(!elements.contractorBulkJcDropdown.innerHTML.includes('Sin coincidencias en OperaLog'));

    // Cuando termina la carga de OperaLog, re-renderiza automáticamente con los candidatos
    operaLoading = false;
    candidates = [{ nombres: 'JUAN PEREZ', frente: 'BT', skill: 'REDES', celular: '999000111' }];
    resolveLoadTurns({ ok: true, rows: candidates });
    await new Promise((r) => setTimeout(r, 10));

    assert.ok(elements.contractorBulkJcDropdown.innerHTML.includes('JUAN PEREZ'));
});

test('MapPopups.renderIncidentIcon muestra badge numérico .marker-bulk-order-badge, soporta fallback isTicketSelected y Ruta #N en title', () => {
    resetGlobals();
    global.window = global;
    global.isCurrentUserAdmin = () => false;

    let selectionOrder = 2;
    global.ContractorSupervisionService = {
        canEditContractorSupervision: () => true,
        isContractorMapColorModeEnabled: () => true,
        getContractorMapStatusCategory: () => 'encurso',
        getContractorDataForTicket: () => ({
            latest: {
                estado: 'EN CAMINO',
                tecnico: 'CARLOS RUIZ',
                ordenRuta: 3
            },
            history: []
        })
    };
    global.ContractorMapBulkManager = {
        getTicketSelectionOrder: () => selectionOrder
    };

    const MapPopups = require(mapPopupsPath);
    const htmlWithOrder = MapPopups.renderIncidentIcon({
        ticket: 'TK-55',
        estado: 'ASIGNADO',
        falla: 'BT',
        sla: { statusClass: 'sla-ok', label: 'En plazo' }
    });

    assert.ok(htmlWithOrder.includes('is-bulk-selected'));
    assert.ok(htmlWithOrder.includes('<span class="marker-bulk-order-badge" aria-label="Orden de ruta 2">2</span>'));
    assert.ok(htmlWithOrder.includes(' · Ruta #3'));

    // Fallback cuando ContractorMapBulkManager solo implementa isTicketSelected (sin getTicketSelectionOrder)
    global.ContractorMapBulkManager = {
        isTicketSelected: (tk) => tk === 'TK-55'
    };
    const htmlFallback = MapPopups.renderIncidentIcon({
        ticket: 'TK-55',
        estado: 'ASIGNADO',
        falla: 'BT',
        sla: { statusClass: 'sla-ok', label: 'En plazo' }
    });
    assert.ok(htmlFallback.includes('is-bulk-selected'));
    assert.ok(!htmlFallback.includes('marker-bulk-order-badge'));
});

test('MapManager.resolveCurrentViewportDistrict y updateCurrentDistrictHud resuelven viewport, nearest, catalog y none', () => {
    resetGlobals();
    global.window = global;

    const hudEl = {
        hidden: true,
        innerHTML: ''
    };
    global.document = {
        getElementById: (id) => (id === 'mapCurrentDistrictHud' ? hudEl : null)
    };

    const MapManager = require(mapManagerPath);
    assert.equal(typeof MapManager.resolveCurrentViewportDistrict, 'function');
    assert.equal(typeof MapManager.updateCurrentDistrictHud, 'function');

    // 1. Viewport con cruce de borde: el distrito en el centro de pantalla gana por peso inverso a distancia
    const viewportLocs = [
        { ticket: 'T1', lat: -11.9330, lon: -77.0470, distrito: 'COMAS' }, // prácticamente en el centro
        { ticket: 'T2', lat: -11.9750, lon: -77.0720, distrito: 'LOS OLIVOS' }, // más lejos (borde)
        { ticket: 'T3', lat: -11.9760, lon: -77.0730, distrito: 'LOS OLIVOS' }, // más lejos (borde)
        { ticket: 'T4', lat: -11.9340, lon: -77.0480, distrito: 'N/A' } // distrito inválido ignorado en score pero visible en vista
    ];
    const resViewport = MapManager.resolveCurrentViewportDistrict({
        center: { lat: -11.9329, lng: -77.0469 },
        bounds: { south: -11.99, north: -11.90, west: -77.09, east: -77.01 },
        locations: viewportLocs
    });
    assert.equal(resViewport.source, 'viewport');
    assert.equal(resViewport.district, 'COMAS');
    assert.equal(resViewport.districtCount, 1);
    assert.equal(resViewport.visibleCount, 4);

    // 2. Sin tickets en bounds, pero hay ticket cercano (< 6000 m) -> nearest
    const resNearest = MapManager.resolveCurrentViewportDistrict({
        center: { lat: -11.9350, lng: -77.0490 },
        bounds: { south: -11.9360, north: -11.9345, west: -77.0500, east: -77.0485 },
        locations: [{ ticket: 'T1', lat: -11.9329, lon: -77.0469, distrito: 'COMAS' }]
    });
    assert.equal(resNearest.source, 'nearest');
    assert.equal(resNearest.district, 'COMAS');
    assert.equal(resNearest.visibleCount, 0);

    // 3. Sin tickets cercanos, cae al catálogo estático de concesión Pluz (< 25000 m) -> catalog
    const resCatalog = MapManager.resolveCurrentViewportDistrict({
        center: { lat: -11.1065, lng: -77.6048 }, // Huacho
        bounds: { south: -11.12, north: -11.09, west: -77.62, east: -77.59 },
        locations: []
    });
    assert.equal(resCatalog.source, 'catalog');
    assert.equal(resCatalog.district, 'HUACHO');
    assert.equal(resCatalog.visibleCount, 0);

    // 4. Fuera de área de concesión (> 25000 m) -> none
    const resNone = MapManager.resolveCurrentViewportDistrict({
        center: { lat: -13.5320, lng: -71.9675 }, // Cusco
        bounds: { south: -13.60, north: -13.50, west: -72.05, east: -71.90 },
        locations: []
    });
    assert.equal(resNone.source, 'none');
    assert.equal(resNone.district, '');

    // 5. updateCurrentDistrictHud renderiza HTML esperado en #mapCurrentDistrictHud
    global.leafletMap = {
        getCenter: () => ({ lat: -11.9329, lng: -77.0469 }),
        getBounds: () => ({ south: -11.99, north: -11.90, west: -77.09, east: -77.01 })
    };
    MapManager.updateCurrentDistrictHud(viewportLocs);
    assert.equal(hudEl.hidden, false);
    assert.ok(hudEl.innerHTML.includes('📍 <strong>COMAS</strong>'));
    assert.ok(hudEl.innerHTML.includes('<span class="map-district-hud__meta">· 1 en distrito (4 en vista)</span>'));
});
