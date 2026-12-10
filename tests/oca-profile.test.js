const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function createMockRes() {
    let statusCode = 200;
    let body = null;
    const headers = {};
    return {
        res: {
            setHeader(k, v) { headers[k] = v; },
            writeHead(code) { statusCode = code; },
            end(data) { body = data ? JSON.parse(data) : null; },
            status(code) {
                statusCode = code;
                return {
                    send(data) { body = typeof data === 'string' ? JSON.parse(data) : data; },
                    end(data) { body = data ? JSON.parse(data) : null; }
                };
            }
        },
        getStatus: () => statusCode,
        getBody: () => body,
        getHeaders: () => headers
    };
}

function createSessionStorageMock(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        getItem(k) { return store.has(k) ? store.get(k) : null; },
        setItem(k, v) { store.set(k, String(v)); },
        removeItem(k) { store.delete(k); },
        clear() { store.clear(); }
    };
}

test('1. Backend auth & users: update-users, login y get-users-admin soportan role="oca" y contractor="*"', async () => {
    const updateUsersHandler = require('../api/update-users');
    const loginHandler = require('../api/login');
    const getUsersAdminHandler = require('../api/get-users-admin');

    const configPath = path.join(root, 'config.json');
    const hadConfig = fs.existsSync(configPath);
    const originalConfig = hadConfig ? fs.readFileSync(configPath, 'utf8') : null;
    const originalFetch = global.fetch;

    let capturedWebhookBody = null;
    global.fetch = async (_url, opts) => {
        capturedWebhookBody = JSON.parse(opts.body);
        return {
            ok: true,
            status: 200,
            async text() { return JSON.stringify({ success: true }); }
        };
    };

    try {
        const masterPin = process.env.CONFIG_MASTER_PASSWORD || process.env.PLUZ_CONFIG_PIN || 'PLUZ_2026_PLUZ';
        const updMock = createMockRes();
        await updateUsersHandler({
            method: 'POST',
            body: {
                pin: masterPin,
                scriptUrl: '',
                users: [
                    { user: 'pluz', password: 'secret-pluz', role: 'admin', contractor: '*' },
                    { user: 'oca_norte', password: 'secret-oca', role: 'oca', contractor: '' }
                ]
            },
            headers: {}
        }, updMock.res);

        assert.equal(updMock.getStatus(), 200);
        assert.equal(updMock.getBody().success, true);

        const ocaSaved = capturedWebhookBody.users.find(u => u.user === 'OCA_NORTE');
        assert.ok(ocaSaved, 'Debe incluir OCA_NORTE');
        assert.equal(ocaSaved.role, 'oca');
        assert.equal(ocaSaved.contractor, '*');

        // Si existe config.json local y no hay SHEETS_URL_USERS, login y get-users-admin leen config.json
        if (hadConfig && !process.env.SHEETS_URL_USERS && !process.env.SHEETS_URL_ACCESOS) {
            const loginMock = createMockRes();
            await loginHandler({
                method: 'POST',
                body: { user: 'OCA_NORTE', password: 'secret-oca' },
                headers: {}
            }, loginMock.res);
            assert.equal(loginMock.getStatus(), 200);
            assert.equal(loginMock.getBody().role, 'oca');
            assert.equal(loginMock.getBody().contractor, '*');

            const pubMock = createMockRes();
            await getUsersAdminHandler({
                method: 'GET',
                url: '/api/get-users-admin?public=1',
                query: { public: '1' },
                headers: {}
            }, pubMock.res);
            assert.equal(pubMock.getStatus(), 200);
            const ocaProfile = pubMock.getBody().profiles.find(p => p.user === 'OCA_NORTE');
            assert.ok(ocaProfile, `Debe existir OCA_NORTE en profiles: ${JSON.stringify(pubMock.getBody().profiles)}`);
            assert.equal(ocaProfile.role, 'oca');
            assert.equal(ocaProfile.contractor, '*');
        }
    } finally {
        global.fetch = originalFetch;
        if (hadConfig) {
            fs.writeFileSync(configPath, originalConfig, 'utf8');
        } else if (fs.existsSync(configPath)) {
            fs.unlinkSync(configPath);
        }
    }
});

test('2. config-builder: entrega sheets_url_supervisor a oca pero oculta URLs exclusivas de admin/ejecutados/técnicos', () => {
    const { buildUserConfigResult } = require('../api/_lib/config-builder');
    const cfgObj = buildUserConfigResult({ role: 'oca', contractor: '*' }).obj;

    assert.notEqual(cfgObj.sheets_url_supervisor, '', 'OCA debe recibir sheets_url_supervisor en solo lectura');
    assert.equal(cfgObj.sheets_url_llamadas, '', 'OCA no debe recibir sheets_url_llamadas');
    assert.equal(cfgObj.sheets_url_sed_criticas, '', 'OCA no debe recibir sheets_url_sed_criticas');
    assert.equal(cfgObj.sheets_url_suministros_importantes, '', 'OCA no debe recibir sheets_url_suministros_importantes');
    assert.equal(cfgObj.sheets_url_ejecutados, '', 'OCA no debe recibir sheets_url_ejecutados');
    assert.equal(cfgObj.sheets_url_tecnicos, '', 'OCA no debe recibir sheets_url_tecnicos');
    assert.equal(cfgObj.sheets_url_bitacora_sed, '', 'OCA no debe recibir sheets_url_bitacora_sed');
    assert.equal(cfgObj.sheets_url_creacion_odm, '', 'OCA no debe recibir sheets_url_creacion_odm');
    assert.equal(cfgObj.operalog_gas_url, '', 'OCA no debe recibir operalog_gas_url');
    assert.equal(cfgObj.contractor_supervision_active, false, 'OCA no debe tener contractor_supervision_active');
});

test('3. 00-core.js: isCurrentUserOca e isRecordInExecution aceptan SOLO En ejecución (OMS o Estado PLUZ)', () => {
    const coreJs = fs.readFileSync(path.join(root, 'assets', 'js', '00-core.js'), 'utf8');
    const sessionStorage = createSessionStorageMock({
        oms_user_role: 'oca',
        oms_assigned_contractor: '*'
    });
    const ctx = {
        console,
        Date,
        Map,
        Set,
        setTimeout,
        clearTimeout,
        sessionStorage,
        window: {},
        document: { addEventListener() {}, getElementById() { return null; } }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(coreJs, ctx);

    assert.equal(ctx.isCurrentUserOca(), true);
    assert.equal(ctx.isCurrentUserAdmin(), false);

    assert.equal(ctx.isRecordInExecution({ estado: 'En ejecución', estado_pluz: 'SIN REGISTRO' }), true);
    assert.equal(ctx.isRecordInExecution({ estado: 'PENDIENTE', estado_pluz: 'EN EJECUCION' }), true);
    assert.equal(ctx.isRecordInExecution({ estado: 'Asignado', estado_pluz: 'En ejecución' }), true);

    assert.equal(ctx.isRecordInExecution({ estado: 'Pendiente', estado_pluz: 'SIN REGISTRO' }), false);
    assert.equal(ctx.isRecordInExecution({ estado: 'Asignado', estado_pluz: 'EN CAMINO' }), false);
    assert.equal(ctx.isRecordInExecution({ estado: 'Ejecutado', estado_pluz: 'NORMALIZADO' }), false);
    assert.equal(ctx.isRecordInExecution({ estado: 'Asignado por fuera', estado_pluz: 'PENDIENTE' }), false);
});

test('4. 10-map.js: processRawData para OCA filtra únicamente casos En ejecución (estado OMS o estado_pluz) de todas las contratas', () => {
    const coreJs = fs.readFileSync(path.join(root, 'assets', 'js', '00-core.js'), 'utf8');
    const mapJs = fs.readFileSync(path.join(root, 'assets', 'js', '10-map.js'), 'utf8');
    const sessionStorage = createSessionStorageMock({
        oms_user_role: 'oca',
        oms_assigned_contractor: '*'
    });

    const ctx = {
        console,
        Date,
        Map,
        Set,
        setTimeout,
        clearTimeout,
        sessionStorage,
        window: {},
        addEventListener() {},
        markersGroup: { clearLayers() {}, addLayer() {}, addLayers() {} },
        markerMap: new Map(),
        topCriticalSedsSet: new Set(),
        isTopCriticalSed: () => false,
        refreshDashboard: () => {},
        L: {
            divIcon: () => ({}),
            point: (x, y) => ({ x, y }),
            marker: () => ({ bindPopup() { return this; }, on() { return this; }, setZIndexOffset() {} })
        },
        document: {
            addEventListener() {},
            getElementById() { return { value: '', checked: false, innerText: '', style: {}, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, querySelectorAll: () => [] }; },
            querySelectorAll() { return []; }
        },
        isSedCritica: () => false,
        getEmoji: () => '⚡',
        calculateTicketSla: () => ({ statusClass: 'sla-ok', label: 'En plazo' }),
        initMultiSelect: () => ({
            setBaseOptions() {},
            setOptions() {},
            getSelected() { return []; },
            isAllSelected() { return true; }
        }),
        applyMapFilters: () => {},
        applyDashboardFilters: () => {}
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(coreJs, ctx);
    ctx.markersGroup = { clearLayers() {}, addLayer() {}, addLayers() {} };
    ctx.leafletMap = { fitBounds() {}, invalidateSize() {} };
    ctx.visibleLocations = [];
    vm.runInContext(mapJs, ctx);
    ctx.initMultiSelect = () => ({
        setBaseOptions() {},
        setOptions() {},
        getSelected() { return []; },
        isAllSelected() { return true; }
    });

    ctx.supervisorRecordsMap.set('tk-2', {
        latest: { ticket: 'TK-2', estadoOperativo: 'EN EJECUCION', estado: 'EN EJECUCION' },
        history: []
    });
    ctx.supervisorRecordsMap.set('tk-3', {
        latest: { ticket: 'TK-3', estadoOperativo: 'EN CAMINO', estado: 'EN CAMINO' },
        history: []
    });

    ctx.processRawData([
        { Ticket: 'TK-1', Estados: 'En ejecución', Contratista: 'COBRA', Latitud: '-12.05', Longitud: '-77.04' },
        { Ticket: 'TK-2', Estados: 'Asignado', Contratista: 'INMEL', Latitud: '-12.06', Longitud: '-77.05' },
        { Ticket: 'TK-3', Estados: 'Pendiente', Contratista: 'LARI', Latitud: '-12.07', Longitud: '-77.06' },
        { Ticket: 'TK-4', Estados: 'Ejecutado', Contratista: 'DOMINION', Latitud: '-12.08', Longitud: '-77.07' }
    ]);

    assert.deepEqual(Array.from(ctx.tdOmsRecords.map(r => r.ticket)), ['TK-1', 'TK-2']);
    assert.deepEqual(Array.from(ctx.mapLocations.map(r => r.ticket)), ['TK-1', 'TK-2']);
});

test('5. 60-auth.js y 50-navigation.js: OCA solo accede a Mapa y Plazos, ocultando acciones y bloqueando otras vistas', () => {
    const authJs = fs.readFileSync(path.join(root, 'assets', 'js', '60-auth.js'), 'utf8');
    const navJs = fs.readFileSync(path.join(root, 'assets', 'js', '50-navigation.js'), 'utf8');

    const elements = new Map();
    const makeEl = (id) => {
        if (!elements.has(id)) {
            elements.set(id, {
                id,
                style: { display: '' },
                innerText: '',
                hidden: false,
                classList: { toggle() {} },
                setAttribute() {},
                toggleAttribute() {},
                addEventListener() {}
            });
        }
        return elements.get(id);
    };

    const actionsContainer = { style: { display: '' } };
    const sessionStorage = createSessionStorageMock({
        oms_user_id: 'OCA_NORTE',
        oms_user_role: 'oca',
        oms_assigned_contractor: '*'
    });

    const ctx = {
        console,
        Date,
        Map,
        Set,
        setTimeout,
        clearTimeout,
        sessionStorage,
        localStorage: createSessionStorageMock(),
        debounceUi: (fn) => fn,
        closeCallDetail: () => {},
        closeTechDetailModal: () => {},
        renderTechDetailTable: () => {},
        renderTecnicos: () => {},
        renderTechGlobalSearchResults: () => {},
        toggleTechChartMode: () => {},
        loadLlamadas: () => {},
        refreshDashboard: () => {},
        techFilterControls: {},
        window: {},
        location: { reload() {} },
        document: {
            readyState: 'loading',
            body: { dataset: {} },
            addEventListener() {},
            getElementById: (id) => makeEl(id),
            querySelector: (sel) => sel === '.nav-kpi-item--actions' ? actionsContainer : null
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(authJs, ctx);
    ctx.updateUserBadge();

    assert.equal(elements.get('tabTdOms').style.display, 'none');
    assert.equal(elements.get('tabTecnicos').style.display, 'none');
    assert.equal(elements.get('tabSeguimientoDia').style.display, 'none');
    assert.equal(elements.get('tabLlamadas').style.display, 'none');
    assert.equal(elements.get('tabHistorialPluz').style.display, 'none');
    assert.equal(elements.get('tabCreacionOrdenes').style.display, 'none');
    assert.equal(elements.get('tabContratista').style.display, 'none');
    assert.equal(elements.get('linkOperaLog').style.display, 'none');
    assert.equal(elements.get('btnOpenConfig').style.display, 'none');
    assert.equal(elements.get('btn-download-base').style.display, 'none');
    assert.equal(elements.get('btn-download-ejecutados').style.display, 'none');
    assert.equal(actionsContainer.style.display, 'none');
    assert.equal(elements.get('mapMultiEstadoPluz').style.display, '');
    assert.equal(elements.get('tdFilterGroupEstadoPluz').style.display, '');

    // Verificar guards en 50-navigation.js
    let tracked = false;
    let productivity = false;
    let dashboardRefreshed = false;
    ctx.loadTecnicos = () => { tracked = true; };
    ctx.renderSeguimientoDia = () => { productivity = true; };
    ctx.refreshDashboard = () => { dashboardRefreshed = true; };
    vm.runInContext(navJs, ctx);

    vm.runInContext('showDashboardView();', ctx);
    assert.equal(dashboardRefreshed, false, 'OCA no debe poder abrir Métricas & Control / Plazos');
    assert.equal(ctx.document.body.dataset.primaryView, 'map');

    ctx.window.showSeguimientoDiaView();
    assert.equal(productivity, false, 'OCA no debe poder abrir Balance Diario');
    assert.equal(ctx.document.body.dataset.primaryView, 'map');

    elements.get('tabTecnicos').click = () => {};
    // showTecnicosView no se expuso globalmente, la invocamos directo en el contexto VM
    vm.runInContext('showTecnicosView(); showContratistaView();', ctx);
    assert.equal(tracked, false, 'OCA no debe poder abrir Cuadrillas & Campo');
    assert.equal(ctx.document.body.dataset.primaryView, 'map');
});

test('6. 20-dashboard.js y mapPopups.js: OCA visualiza Estado (PLUZ) en modo solo lectura sin botones de edición', () => {
    const coreJs = fs.readFileSync(path.join(root, 'assets', 'js', '00-core.js'), 'utf8');
    const dashJs = fs.readFileSync(path.join(root, 'assets', 'js', '20-dashboard.js'), 'utf8');
    const popupJs = fs.readFileSync(path.join(root, 'assets', 'js', 'templates', 'mapPopups.js'), 'utf8');

    const tbody = { innerHTML: '' };
    const thSupOp = { hidden: true };
    const thSupCrit = { hidden: false };
    const elements = new Map([
        ['tdOmsTableBody', tbody],
        ['thSupervisorOperativoCol', thSupOp],
        ['thSupervisorCriticoCol', thSupCrit]
    ]);

    const sessionStorage = createSessionStorageMock({
        oms_user_role: 'oca',
        oms_assigned_contractor: '*'
    });

    const stubEl = {
        value: '',
        style: { display: '' },
        classList: { add() {}, remove() {}, toggle() {} },
        addEventListener() {},
        setAttribute() {},
        querySelectorAll: () => []
    };
    const ctx = {
        console,
        Date,
        Map,
        Set,
        setTimeout,
        clearTimeout,
        sessionStorage,
        debounceUi: (fn) => fn,
        window: {},
        document: {
            addEventListener() {},
            getElementById: (id) => elements.get(id) || stubEl,
            querySelectorAll: () => []
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(coreJs, ctx);
    vm.runInContext(dashJs, ctx);
    vm.runInContext(popupJs, ctx);

    ctx.supervisorRecordsMap.set('tk-10', {
        latest: {
            ticket: 'TK-10',
            estadoOperativo: 'EN EJECUCION',
            estado: 'EN EJECUCION',
            jefeCuadrilla: 'JUAN PEREZ',
            estadoCritico: 'QUANTICO',
            detalleCritico: 'Confidencial'
        },
        history: []
    });

    ctx.renderTdOmsTable([
        {
            ticket: 'TK-10',
            odm: '12345',
            hora_inicio: '2026-12-10 09:00',
            sed: 'S001',
            falla: 'BT',
            llamadas: '2',
            estado: 'En ejecución',
            estado_pluz: 'EN EJECUCION',
            empresa: 'COBRA',
            intervalo: '0-2h',
            alimentador: 'AL-01',
            afectacion: '10'
        }
    ]);

    assert.equal(thSupOp.hidden, false, 'OCA debe ver columna Estado (PLUZ)');
    assert.equal(thSupCrit.hidden, true, 'OCA no debe ver columna Criticidad');
    assert.match(tbody.innerHTML, /EN EJECUCION/);
    assert.doesNotMatch(tbody.innerHTML, /openSupervisorModal/, 'OCA no debe tener botones de edición en tabla');
    assert.doesNotMatch(tbody.innerHTML, /➕ Registrar/, 'OCA no debe ver botón Registrar');

    const popupHtml = ctx.window.MapPopups.renderIncidentPopup({
        ticket: 'TK-10',
        estado: 'En ejecución',
        estado_pluz: 'EN EJECUCION',
        empresa: 'COBRA',
        falla: 'BT',
        sed: 'S001',
        sla: { statusClass: 'sla-ok', label: 'En plazo' }
    });
    assert.match(popupHtml, /Estado PLUZ/);
    assert.match(popupHtml, /EN EJECUCION/);
    assert.doesNotMatch(popupHtml, /openSupervisorModal/, 'Popup OCA no debe tener botón de edición');
    assert.doesNotMatch(popupHtml, /QUANTICO/, 'Popup OCA no debe exponer criticidad');
});

test('7. 70-admin.js: incluye opción de rol OCA en la tabla de usuarios', () => {
    const adminJs = fs.readFileSync(path.join(root, 'assets', 'js', '70-admin.js'), 'utf8');
    assert.match(adminJs, /value="oca"/, '70-admin.js debe incluir opción de rol oca');
});
