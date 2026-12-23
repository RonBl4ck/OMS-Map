const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createCoreContext() {
    const context = {
        console,
        setTimeout,
        clearTimeout,
        Map,
        Set,
        Date,
        Math,
        JSON,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        parseInt,
        parseFloat,
        isNaN,
        Number,
        sessionStorage: {
            _data: { oms_user_role: 'admin' },
            getItem(k) { return this._data[k] || null; },
            setItem(k, v) { this._data[k] = String(v); }
        },
        window: {}
    };
    context.globalThis = context;
    context.window = context;

    const storeCode = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'state', 'store.js'), 'utf8');
    const coreCode = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', '00-core.js'), 'utf8');
    vm.createContext(context);
    vm.runInContext(storeCode, context);
    vm.runInContext(coreCode, context);
    return context;
}

test('getTicketPluzStatus returns SIN REGISTRO when ticket has no supervisor log and uppercase status when logged', () => {
    const ctx = createCoreContext();
    assert.equal(ctx.getTicketPluzStatus('9001001'), 'SIN REGISTRO');

    ctx.addSupervisorLogOptimistic({
        ticket: '9001001',
        sed: '03033A',
        estadoOperativo: 'en ejecucion',
        jefeCuadrilla: 'JUAN PEREZ'
    });
    assert.equal(ctx.getTicketPluzStatus('9001001'), 'EN EJECUCION');

    // Ticket with only criticidad QUANTICO and no operative status should still be SIN REGISTRO for Estado (PLUZ)
    ctx.addSupervisorLogOptimistic({
        ticket: '9001002',
        sed: '04512B',
        estadoOperativo: '',
        estadoCritico: 'QUANTICO'
    });
    assert.equal(ctx.getTicketPluzStatus('9001002'), 'SIN REGISTRO');
});

test('syncRecordsPluzStatus updates tdOmsRecords and mapLocations optimistically', () => {
    const ctx = createCoreContext();
    const rec1 = { ticket: '11111', sed: '03033A', estado_pluz: 'SIN REGISTRO' };
    const rec2 = { ticket: '22222', sed: '04512B', estado_pluz: 'SIN REGISTRO' };
    ctx.tdOmsRecords.push(rec1, rec2);
    ctx.mapLocations.push(rec1);

    ctx.addSupervisorLogOptimistic({
        ticket: '11111',
        sed: '03033A',
        estadoOperativo: 'C. CAMPO'
    });

    assert.equal(rec1.estado_pluz, 'C. CAMPO');
    assert.equal(rec2.estado_pluz, 'SIN REGISTRO');
});

test('getTicketPluzTechnician resolves latest JC, falls back to history or detalleOperativo, and defaults to SIN TÉCNICO', () => {
    const ctx = createCoreContext();
    assert.equal(ctx.getTicketPluzTechnician('9002001'), 'SIN TÉCNICO');

    // 1. Directo en latest (trim + espacios colapsados + mayúsculas)
    ctx.addSupervisorLogOptimistic({
        ticket: '9002001',
        sed: '03033A',
        estadoOperativo: 'EN EJECUCION',
        jefeCuadrilla: '  carlos   mendoza  '
    });
    assert.equal(ctx.getTicketPluzTechnician('9002001'), 'CARLOS MENDOZA');

    // 2. Nuevo evento sin JC hereda del historial previo
    ctx.addSupervisorLogOptimistic({
        ticket: '9002001',
        sed: '03033A',
        estadoOperativo: 'EN SITIO',
        jefeCuadrilla: ''
    });
    assert.equal(ctx.getTicketPluzTechnician('9002001'), 'CARLOS MENDOZA');

    // 3. Fallback desde detalleOperativo ("JC: ...")
    ctx.addSupervisorLogOptimistic({
        ticket: '9002002',
        sed: '04512B',
        estadoOperativo: 'EN CAMINO',
        detalleOperativo: 'Unidad asignada | JC: Luis   Torres'
    });
    assert.equal(ctx.getTicketPluzTechnician('9002002'), 'LUIS TORRES');

    // 4. Fallback desde detalleOperativo ("Jefe de Cuadrilla: ...")
    ctx.addSupervisorLogOptimistic({
        ticket: '9002003',
        sed: '04512C',
        estadoOperativo: 'EN CAMINO',
        detalleOperativo: 'Jefe de Cuadrilla: Ana Gómez\nObs: sin novedad'
    });
    assert.equal(ctx.getTicketPluzTechnician('9002003'), 'ANA GÓMEZ');
});

test('syncRecordsPluzStatus actualiza tecnico_pluz en tdOmsRecords y mapLocations y refresca mapCtrlTecnicoPluz', () => {
    const ctx = createCoreContext();
    const rec1 = { ticket: '33333', sed: '03033A', estado_pluz: 'SIN REGISTRO', tecnico_pluz: 'SIN TÉCNICO' };
    const rec2 = { ticket: '44444', sed: '04512B', estado_pluz: 'SIN REGISTRO', tecnico_pluz: 'SIN TÉCNICO' };
    ctx.tdOmsRecords.push(rec1, rec2);
    ctx.mapLocations.push(rec1);
    const updatedBase = [];
    const updatedOpts = [];
    ctx.window.mapCtrlTecnicoPluz = {
        setBaseOptions(opts) { updatedBase.push(opts); },
        setOptions(opts) { updatedOpts.push(opts); }
    };

    ctx.addSupervisorLogOptimistic({
        ticket: '33333',
        sed: '03033A',
        estadoOperativo: 'EN EJECUCION',
        jefeCuadrilla: 'PEDRO RAMOS'
    });

    assert.equal(rec1.tecnico_pluz, 'PEDRO RAMOS');
    assert.equal(rec2.tecnico_pluz, 'SIN TÉCNICO');
    assert.deepEqual(Array.from(updatedBase.at(-1)), ['PEDRO RAMOS', 'SIN TÉCNICO']);
    assert.deepEqual(Array.from(updatedOpts.at(-1)), ['PEDRO RAMOS', 'SIN TÉCNICO']);
});

test('parseSedListInput and recordMatchesSedLayers filter tickets by named SED layers (e.g. DAN)', () => {
    const ctx = createCoreContext();

    const rawInput = `
        SED
        03033A
        SED 04512B-1, 08190C; 03033A
        00915D
    `;
    const parsed = Array.from(ctx.parseSedListInput(rawInput));
    assert.deepEqual(parsed, ['03033A', '04512B-1', '08190C', '00915D']);

    ctx.setSedLayersList([
        { name: 'dan', seds: parsed, updatedBy: 'PLUZ' },
        { name: 'sur', seds: ['07777X', '08888Y'], updatedBy: 'PLUZ' }
    ]);

    const layers = ctx.getSedLayersList();
    assert.equal(layers.length, 2);
    assert.equal(layers[0].name, 'DAN');

    const t1 = { ticket: '1', sed: '03033A' };
    const t2 = { ticket: '2', sed: 'SED 04512B-2' }; // shares base SED 04512B
    const t3 = { ticket: '3', sed: '915D' };         // matches 00915D without leading zeros
    const t4 = { ticket: '4', sed: '07777X' };       // in SUR layer
    const t5 = { ticket: '5', sed: '99999Z' };       // in no layer

    // When 0 layers are selected, all records match (no filter applied)
    assert.equal(ctx.recordMatchesSedLayers(t1, []), true);
    assert.equal(ctx.recordMatchesSedLayers(t5, []), true);

    // When DAN layer is selected, only t1, t2, t3 match
    assert.equal(ctx.recordMatchesSedLayers(t1, ['DAN']), true);
    assert.equal(ctx.recordMatchesSedLayers(t2, ['DAN']), true);
    assert.equal(ctx.recordMatchesSedLayers(t3, ['DAN']), true);
    assert.equal(ctx.recordMatchesSedLayers(t4, ['DAN']), false);
    assert.equal(ctx.recordMatchesSedLayers(t5, ['DAN']), false);

    // When both DAN and SUR layers are selected, t1..t4 match and t5 does not
    assert.equal(ctx.recordMatchesSedLayers(t4, ['DAN', 'SUR']), true);
    assert.equal(ctx.recordMatchesSedLayers(t5, ['DAN', 'SUR']), false);
});

test('/api/sed-layers endpoint validates admin access and normalizes layers', async () => {
    const handler = require('../api/sed-layers.js');
    const localBackupPath = path.join(__dirname, '..', 'data_sed_layers.json');
    const hadLocalBackup = fs.existsSync(localBackupPath);
    const prevLocalContent = hadLocalBackup ? fs.readFileSync(localBackupPath, 'utf8') : null;
    const originalFetch = global.fetch;
    let fetchCalls = 0;

    global.fetch = async () => {
        fetchCalls += 1;
        return {
            ok: true,
            json: async () => ({ success: true, message: 'Mocked GAS response' })
        };
    };

    const createMockRes = (onResult) => ({
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(obj) { onResult(this.statusCode || 200, obj); return this; },
        send(str) { onResult(this.statusCode || 200, typeof str === 'string' ? JSON.parse(str) : str); return this; },
        end() {}
    });

    try {
        // Non-admin should be rejected with 403
        let statusCode = 200;
        let bodyObj = null;
        await handler(
            { method: 'GET', headers: {}, query: { role: 'contractor' } },
            createMockRes((code, obj) => { statusCode = code; bodyObj = obj; })
        );
        assert.equal(statusCode, 403);
        assert.equal(bodyObj.success, false);

        // Admin POST should normalize and save layers without hitting real Google Apps Script
        statusCode = 200;
        bodyObj = null;
        await handler(
            {
                method: 'POST',
                headers: { 'x-user-role': 'admin' },
                body: {
                    role: 'admin',
                    layers: [
                        { name: 'dan', seds: '03033A, 04512B\n08190C' }
                    ]
                }
            },
            createMockRes((code, obj) => { statusCode = code; bodyObj = obj; })
        );
        assert.equal(statusCode, 200);
        assert.equal(bodyObj.success, true);
        assert.equal(bodyObj.layers.length, 1);
        assert.equal(bodyObj.layers[0].name, 'DAN');
        assert.deepEqual(bodyObj.layers[0].seds, ['03033A', '04512B', '08190C']);
        assert.equal(fetchCalls, 1);
    } finally {
        global.fetch = originalFetch;
        if (hadLocalBackup) {
            fs.writeFileSync(localBackupPath, prevLocalContent, 'utf8');
        } else if (fs.existsSync(localBackupPath)) {
            fs.unlinkSync(localBackupPath);
        }
    }
});

test('initSedLayerMultiSelect binds to the DAM checkbox chip inside Filtros without layer management UI', () => {
    const ctx = createCoreContext();
    let filtrosCounterSyncs = 0;
    ctx.window.updateMapFiltrosDropdownLabel = () => { filtrosCounterSyncs += 1; };

    const checkbox = { checked: false, onchange: null };
    const labelEl = { title: '' };
    const textEl = { textContent: '🗂️ DAM' };

    ctx.document = {
        getElementById(id) {
            if (id === 'chkDamMap') return checkbox;
            if (id === 'lblDamMap') return labelEl;
            if (id === 'lblDamMapText') return textEl;
            return null;
        }
    };

    ctx.setSedLayersList([{ name: 'DAM', seds: ['03033A', '04512B'], updatedBy: 'PLUZ' }]);

    const changes = [];
    const ctrl = ctx.initSedLayerMultiSelect('mapMultiCapaSed', 'DAM', (sel) => changes.push(sel));

    assert.equal(textEl.textContent, '🗂️ DAM (2)');
    assert.equal(ctrl.isAllSelected(), true);
    assert.deepEqual(Array.from(ctrl.getSelected()), []);

    // Toggle ON
    checkbox.checked = true;
    checkbox.onchange();
    assert.equal(ctrl.isAllSelected(), false);
    assert.deepEqual(Array.from(ctrl.getSelected()), ['DAM']);
    assert.deepEqual(Array.from(changes.at(-1)), ['DAM']);
    assert.ok(filtrosCounterSyncs >= 2);

    // Toggle OFF
    checkbox.checked = false;
    checkbox.onchange();
    assert.equal(ctrl.isAllSelected(), true);
    assert.deepEqual(Array.from(ctrl.getSelected()), []);
    assert.deepEqual(Array.from(changes.at(-1)), []);

    // setSelected & reset
    ctrl.setSelected(['DAM'], false);
    assert.equal(checkbox.checked, true);
    assert.equal(ctrl.isAllSelected(), false);
    assert.deepEqual(Array.from(ctrl.getSelected()), ['DAM']);
    ctrl.reset();
    assert.equal(checkbox.checked, false);
    assert.equal(ctrl.isAllSelected(), true);
    assert.deepEqual(Array.from(ctrl.getSelected()), []);
});

test('DashboardManager muestra técnico FSM debajo de ESTADO, permite filtrarlo y lo incluye en Excel solo para PLUZ', async () => {
    const tableBody = { innerHTML: '' };
    const countEl = { innerText: '' };
    const filterInput = { value: '' };
    let exportedRows = null;

    const dmContext = {
        console,
        Map,
        Set,
        Date,
        Math,
        JSON,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        isNaN,
        window: {},
        sessionStorage: {
            getItem(k) { return k === 'oms_assigned_contractor' ? '*' : 'admin'; }
        },
        document: {
            getElementById(id) {
                if (id === 'tdOmsTableBody') return tableBody;
                if (id === 'tableCasesCount') return countEl;
                if (id === 'inputFilterTable') return filterInput;
                return null;
            },
            querySelectorAll() { return []; }
        },
        isCurrentUserAdmin: () => true,
        getFilteredTdOms: () => [
            { ticket: '26001', odm: '6001', estado: 'ASIGNADO', empresa: 'LARI', falla: 'SUMINISTRO', intervalo: '0-4h>', dia: '10/12', sed: '03990A', alimentador: 'Z-20', afectacion: 1, llamadas: 1, hora_inicio: '10/12/2026 08:00', tecnico_fsm: 'PEREZ JUAN' },
            { ticket: '26002', odm: '6002', estado: 'PENDIENTE', empresa: 'ALFACO', falla: 'RED SUBTERRANEA', intervalo: '0-4h>', dia: '10/12', sed: '02379A', alimentador: 'I-11', afectacion: 10, llamadas: 2, hora_inicio: '10/12/2026 08:15', tecnico_fsm: '' }
        ],
        getSupervisorDataForTicket: () => null,
        getSupervisorFinEstimadoInfo: () => null,
        XLSX: {
            utils: {
                json_to_sheet(rows) { exportedRows = rows; return {}; },
                book_new() { return {}; },
                book_append_sheet() {}
            },
            writeFile() {}
        }
    };
    dmContext.globalThis = dmContext;
    dmContext.window = dmContext;

    const dmCode = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'components', 'dashboardManager.js'), 'utf8');
    vm.createContext(dmContext);
    vm.runInContext(dmCode, dmContext);

    // 1. Render PLUZ muestra técnico FSM debajo del badge de estado
    dmContext.DashboardManager.renderTdOmsTable(dmContext.getFilteredTdOms());
    assert.match(tableBody.innerHTML, /class="td-estado-fsm-tech"[^>]*>👷 PEREZ JUAN<\/div>/);
    assert.equal((tableBody.innerHTML.match(/td-estado-fsm-tech/g) || []).length, 1);

    // 2. Filtrar en tabla por nombre de técnico FSM funciona
    filterInput.value = 'perez juan';
    dmContext.DashboardManager.renderTdOmsTable(dmContext.getFilteredTdOms());
    assert.equal(countEl.innerText, 1);
    assert.match(tableBody.innerHTML, /26001/);
    assert.doesNotMatch(tableBody.innerHTML, /26002/);

    // 3. Exportar Excel incluye columna "Técnico FSM"
    dmContext.DashboardManager.exportFilteredTdOmsTable();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(Array.isArray(exportedRows) && exportedRows.length === 1);
    assert.equal(exportedRows[0]['Técnico FSM'], 'PEREZ JUAN');

    // 4. Perfil no-PLUZ no renderiza td-estado-fsm-tech
    filterInput.value = '';
    dmContext.isCurrentUserAdmin = () => false;
    dmContext.DashboardManager.renderTdOmsTable(dmContext.getFilteredTdOms());
    assert.doesNotMatch(tableBody.innerHTML, /td-estado-fsm-tech/);
});
