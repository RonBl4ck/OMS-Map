const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function createClassList(initial = []) {
    const set = new Set(initial);
    return {
        add(...cls) { cls.forEach(c => set.add(c)); },
        remove(...cls) { cls.forEach(c => set.delete(c)); },
        toggle(cls, force) {
            if (force === undefined) {
                if (set.has(cls)) { set.delete(cls); return false; }
                set.add(cls); return true;
            }
            if (force) { set.add(cls); return true; }
            set.delete(cls); return false;
        },
        contains(cls) { return set.has(cls); }
    };
}

function createMockElement(id, opts = {}) {
    const listeners = {};
    const attrs = {};
    let focused = false;
    return {
        id,
        style: { display: opts.display !== undefined ? opts.display : '' },
        textContent: opts.textContent || '',
        innerText: opts.innerText || '',
        value: opts.value || '',
        checked: Boolean(opts.checked),
        classList: createClassList(opts.classes || []),
        _listeners: listeners,
        _attrs: attrs,
        get _focused() { return focused; },
        focus() { focused = true; },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
        addEventListener(type, fn) {
            if (!listeners[type]) listeners[type] = [];
            listeners[type].push(fn);
        },
        dispatchEvent(type, eventObj = {}) {
            const ev = {
                stopPropagation() { this._stopped = true; },
                preventDefault() { this._prevented = true; },
                ...eventObj
            };
            (listeners[type] || []).forEach(fn => fn(ev));
            return ev;
        },
        closest(selector) {
            if (selector === 'label') return opts.parentLabel || null;
            return null;
        },
        querySelectorAll(selector) {
            if (opts.querySelectorAll) return opts.querySelectorAll(selector);
            return [];
        }
    };
}

function createMockControl(initialValues, opts = {}) {
    let selected = [...(opts.selected !== undefined ? opts.selected : initialValues)];
    let allSelected = opts.allSelected !== undefined ? opts.allSelected : true;
    const calls = { setOptions: [], setBaseOptions: [], reset: 0 };
    return {
        _calls: calls,
        getSelected() { return [...selected]; },
        isAllSelected() { return allSelected; },
        setSelected(vals) { selected = [...vals]; allSelected = false; },
        setOptions(vals) { calls.setOptions.push([...vals]); },
        setBaseOptions(vals) { calls.setBaseOptions.push([...vals]); },
        reset() { calls.reset++; selected = [...initialValues]; allSelected = true; }
    };
}

function createMapVmContext(overrides = {}) {
    const initMultiSelectCalls = [];
    const elements = overrides.elements || {};

    const context = {
        console,
        Date, Map, Set, Array, Object, String, Number, Boolean, RegExp, Error, Math, JSON,
        parseInt, parseFloat, isNaN, setTimeout, clearTimeout, require,
        addEventListener() {},
        removeEventListener() {},
        sessionStorage: {
            getItem() { return null; },
            setItem() {},
            removeItem() {}
        },
        document: {
            body: { dataset: {} },
            getElementById(id) { return elements[id] || null; },
            querySelectorAll(sel) {
                if (overrides.querySelectorAll) return overrides.querySelectorAll(sel);
                return [];
            },
            addEventListener() {}
        },
        filterRecordsForAssignedContractor(data) { return data; },
        getProp(item, ...keys) {
            for (const k of keys) {
                if (item && item[k] !== undefined && item[k] !== null && item[k] !== '') {
                    return String(item[k]);
                }
            }
            return 'N/A';
        },
        getEmoji() { return '⚡'; },
        isSedCritica() { return false; },
        calculateTicketSla() { return { statusClass: 'sla-ok', label: 'En plazo', elapsed: '1.0', maxHours: '4.0' }; },
        getTicketPluzStatus() { return 'EN EJECUCION'; },
        getTicketPluzTechnician(ticket) {
            if (ticket === 'T-1') return 'JUAN PEREZ';
            if (ticket === 'T-2') return 'MARIA LOPEZ';
            return 'SIN TÉCNICO';
        },
        matchesMultiSelection(val, selectedList) {
            if (!selectedList || selectedList.length === 0) return true;
            return selectedList.includes(String(val));
        },
        getFacetedFilterValues(records, field) {
            return [...new Set(records.map(r => r[field]))];
        },
        refreshDashboard() {},
        updateAddressSearchUi() {},
        initMultiSelect(containerId, titlePrefix, valuesList, onChangeCallback, labelFormatter, config) {
            initMultiSelectCalls.push({ containerId, titlePrefix, valuesList: [...valuesList], labelFormatter, config });
            return createMockControl(valuesList);
        },
        initSedLayerMultiSelect() {
            return createMockControl(['DAN', 'SUR']);
        },
        MarkersManager: {
            setupMapMarkers() {},
            filterMapMarkers() {}
        },
        omsStore: { setState() {} },
        rawData: [],
        mapLocations: [],
        tdOmsRecords: [],
        ...overrides
    };

    delete context.elements;
    context.globalThis = context;
    context.window = context;

    const mapCode = fs.readFileSync(path.join(rootDir, 'assets', 'js', '10-map.js'), 'utf8');
    vm.createContext(context);
    vm.runInContext(mapCode, context);

    return { context, initMultiSelectCalls };
}

test('processRawData en 10-map.js asigna tecnico_pluz usando getTicketPluzTechnician e inicializa mapMultiTecnicoPluz searchable', () => {
    const { context, initMultiSelectCalls } = createMapVmContext();

    context.processRawData([
        { Ticket: 'T-1', Coordenadas: '-12.05,-77.04', Estados: 'PENDIENTE', Empresa: 'COBRA', Falla: 'FUSIBLE', 'día': '17/11', Intervalo: '08:00-12:00', SED: '03033A' },
        { Ticket: 'T-2', Coordenadas: '-12.06,-77.05', Estados: 'EJECUCION', Empresa: 'LARI', Falla: 'CABLE', 'día': '18/11', Intervalo: '12:00-16:00', SED: '04512B' },
        { Ticket: 'T-3', Coordenadas: '-12.07,-77.06', Estados: 'PENDIENTE', Empresa: 'COBRA', Falla: 'POSTE', 'día': '18/11', Intervalo: '12:00-16:00', SED: '04512C' }
    ]);

    assert.equal(context.mapLocations[0].tecnico_pluz, 'JUAN PEREZ');
    assert.equal(context.mapLocations[1].tecnico_pluz, 'MARIA LOPEZ');
    assert.equal(context.mapLocations[2].tecnico_pluz, 'SIN TÉCNICO');

    const tecCall = initMultiSelectCalls.find(c => c.containerId === 'mapMultiTecnicoPluz');
    assert.ok(tecCall, 'Debe inicializar mapMultiTecnicoPluz');
    assert.equal(tecCall.titlePrefix, 'Técnico');
    assert.deepEqual(tecCall.valuesList, ['JUAN PEREZ', 'MARIA LOPEZ', 'SIN TÉCNICO']);
    assert.equal(tecCall.config && tecCall.config.searchable, true, 'mapMultiTecnicoPluz debe tener searchable: true');
    assert.ok(typeof tecCall.config.searchPlaceholder === 'string' && tecCall.config.searchPlaceholder.length > 0);
    assert.ok(context.window.mapCtrlTecnicoPluz, 'Debe exponer window.mapCtrlTecnicoPluz');
});

test('MarkersManager.filterMapMarkers filtra por mapCtrlTecnicoPluz solo para isAdmin y lo ignora para contratistas', () => {
    const markersAdded = [];
    const markerA = { id: 'T-1' };
    const markerB = { id: 'T-2' };
    const markerMap = new Map([
        ['t-1', { marker: markerA }],
        ['t-2', { marker: markerB }]
    ]);

    const locs = [
        { ticket: 'T-1', lat: -12.05, lon: -77.04, dia: '17/11', estado: 'PENDIENTE', empresa: 'COBRA', falla: 'FUSIBLE', estado_pluz: 'EN EJECUCION', tecnico_pluz: 'JUAN PEREZ' },
        { ticket: 'T-2', lat: -12.06, lon: -77.05, dia: '17/11', estado: 'PENDIENTE', empresa: 'COBRA', falla: 'FUSIBLE', estado_pluz: 'EN EJECUCION', tecnico_pluz: 'MARIA LOPEZ' }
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
        mapCtrlEstadoPluz: createMockControl(['EN EJECUCION']),
        mapCtrlTecnicoPluz: createMockControl(['JUAN PEREZ', 'MARIA LOPEZ'], { selected: ['JUAN PEREZ'], allSelected: false }),
        mapCtrlCapaSed: null
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;

    const mmCode = fs.readFileSync(path.join(rootDir, 'assets', 'js', 'components', 'markersManager.js'), 'utf8');
    vm.createContext(ctx);
    vm.runInContext(mmCode, ctx);

    // Admin: debe filtrar solo JUAN PEREZ (T-1)
    currentIsAdmin = true;
    ctx.window.MarkersManager.filterMapMarkers();
    assert.deepEqual(markersAdded, [markerA], 'Admin debe ver solo el marcador del técnico seleccionado');

    // Contratista: debe ignorar mapCtrlTecnicoPluz y mostrar ambos (T-1 y T-2)
    currentIsAdmin = false;
    ctx.window.MarkersManager.filterMapMarkers();
    assert.deepEqual(markersAdded, [markerA, markerB], 'Contratista debe ignorar mapCtrlTecnicoPluz');
});

test('updateMapFiltrosDropdownLabel actualiza texto y clase activa ignorando checkboxes con label oculto', () => {
    const lblVisible1 = createMockElement('lbl1', { display: '' });
    const lblVisible2 = createMockElement('lbl2', { display: 'inline-flex' });
    const lblHidden = createMockElement('lblImpSuminMap', { display: 'none' });

    const chk1 = createMockElement('chk7LlamadasMap', { checked: false, parentLabel: lblVisible1 });
    const chk2 = createMockElement('chkReincSedMap', { checked: false, parentLabel: lblVisible2 });
    const chkHidden = createMockElement('chkImpSuminMap', { checked: true, parentLabel: lblHidden });

    const btnMapFiltros = createMockElement('btnMapFiltros', { textContent: 'Filtros' });
    const menu = createMockElement('mapMultiFiltrosMenu', {
        querySelectorAll(sel) {
            if (sel.includes('checkbox')) return [chk1, chk2, chkHidden];
            return [];
        }
    });
    const btnLimpiar = createMockElement('btnLimpiar');

    const { context } = createMapVmContext({
        elements: {
            btnMapFiltros,
            mapMultiFiltrosMenu: menu,
            chk7LlamadasMap: chk1,
            chkReincSedMap: chk2,
            chkImpSuminMap: chkHidden,
            btnLimpiar
        }
    });

    assert.equal(typeof context.window.updateMapFiltrosDropdownLabel, 'function', 'Debe exponer window.updateMapFiltrosDropdownLabel');

    // 0 visibles marcados (el oculto está checked pero debe ignorarse)
    context.window.updateMapFiltrosDropdownLabel();
    assert.equal(btnMapFiltros.textContent, 'Filtros');
    assert.equal(btnMapFiltros.classList.contains('multiselect-btn--active'), false);

    // 2 visibles marcados (+ 1 oculto marcado que se ignora)
    chk1.checked = true;
    chk2.checked = true;
    context.window.updateMapFiltrosDropdownLabel();
    assert.equal(btnMapFiltros.textContent, 'Filtros (2)');
    assert.equal(btnMapFiltros.classList.contains('multiselect-btn--active'), true);

    // Toggle click en #btnMapFiltros abre/cierra menú y actualiza aria-expanded
    btnMapFiltros.dispatchEvent('click');
    assert.equal(menu.classList.contains('show'), true);
    assert.equal(btnMapFiltros.getAttribute('aria-expanded'), 'true');

    // Escape cierra menú y devuelve foco al botón
    menu.dispatchEvent('keydown', { key: 'Escape' });
    assert.equal(menu.classList.contains('show'), false);
    assert.equal(btnMapFiltros.getAttribute('aria-expanded'), 'false');
    assert.equal(btnMapFiltros._focused, true);

    // btnLimpiar limpia checkboxes y actualiza label a "Filtros"
    btnLimpiar.dispatchEvent('click');
    assert.equal(btnMapFiltros.textContent, 'Filtros');
    assert.equal(btnMapFiltros.classList.contains('multiselect-btn--active'), false);
});

test('60-auth.js updateUserBadge muestra #mapMultiTecnicoPluz solo para isAdmin y actualiza label de Filtros', () => {
    const mapMultiTecnicoPluz = createMockElement('mapMultiTecnicoPluz', { display: 'none' });
    const mapMultiEstadoPluz = createMockElement('mapMultiEstadoPluz', { display: 'none' });
    const lblImpSuminMap = createMockElement('lblImpSuminMap', { display: 'none' });
    const lblCriticaMap = createMockElement('lblCriticaMap', { display: 'none' });
    let labelRefreshCalls = 0;

    const storage = new Map();
    const elements = {
        mapMultiTecnicoPluz,
        mapMultiEstadoPluz,
        lblImpSuminMap,
        lblCriticaMap
    };

    const ctx = {
        console, Map, Set, Array, Object, String, Number, Boolean, Date, JSON, Promise,
        setTimeout, clearTimeout,
        sessionStorage: {
            getItem(k) { return storage.has(k) ? storage.get(k) : null; },
            setItem(k, v) { storage.set(k, String(v)); },
            removeItem(k) { storage.delete(k); },
            clear() { storage.clear(); }
        },
        document: {
            getElementById(id) { return elements[id] || null; },
            addEventListener() {}
        },
        location: { reload() {} },
        updateMapFiltrosDropdownLabel() { labelRefreshCalls++; }
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;

    const authCode = fs.readFileSync(path.join(rootDir, 'assets', 'js', '60-auth.js'), 'utf8');
    vm.createContext(ctx);
    vm.runInContext(authCode, ctx);

    // Admin
    storage.set('oms_user_role', 'admin');
    storage.set('oms_user_id', 'ADMIN1');
    storage.set('oms_assigned_contractor', '*');
    ctx.updateUserBadge();
    assert.equal(mapMultiTecnicoPluz.style.display, '', 'Admin debe ver #mapMultiTecnicoPluz');
    assert.equal(labelRefreshCalls, 1, 'Debe refrescar label del dropdown Filtros tras aplicar visibilidad por rol');

    // Contratista
    storage.set('oms_user_role', 'contractor');
    storage.set('oms_assigned_contractor', 'COBRA');
    ctx.updateUserBadge();
    assert.equal(mapMultiTecnicoPluz.style.display, 'none', 'Contratista NO debe ver #mapMultiTecnicoPluz');
    assert.equal(labelRefreshCalls, 2);
});
