const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const svcMod = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));
const chartsMod = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));
const bulkMod = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorMapBulkManager.js'));
const viewMod = require(path.join(ROOT, 'assets', 'js', '46-contratista-view.js'));

function createMockElement(id, tagName = 'DIV') {
    const listeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    return {
        id,
        tagName,
        value: '',
        textContent: '',
        innerHTML: '',
        style: { display: '' },
        disabled: false,
        dataset: {},
        classList: {
            add: (...cls) => cls.forEach(c => classes.add(c)),
            remove: (...cls) => cls.forEach(c => classes.delete(c)),
            contains: (c) => classes.has(c),
            toggle: (c, force) => {
                if (force === undefined) {
                    if (classes.has(c)) { classes.delete(c); return false; }
                    classes.add(c); return true;
                }
                if (force) classes.add(c); else classes.delete(c);
                return Boolean(force);
            }
        },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        removeAttribute(k) { attrs.delete(k); },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
            const list = listeners.get(evt.type) || [];
            list.forEach(fn => fn(evt));
        }
    };
}

test('1. getContractorMapStatusCategory maps IMPEDIDO and DERIVADO separately (no alerta)', () => {
    assert.equal(svcMod.getContractorMapStatusCategory('PENDIENTE'), 'pendiente');
    assert.equal(svcMod.getContractorMapStatusCategory('EN CAMINO'), 'encurso');
    assert.equal(svcMod.getContractorMapStatusCategory('EN EJECUCION'), 'encurso');
    assert.equal(svcMod.getContractorMapStatusCategory('EN SITIO'), 'encurso');
    assert.equal(svcMod.getContractorMapStatusCategory('IMPEDIDO'), 'impedido');
    assert.equal(svcMod.getContractorMapStatusCategory('DERIVADO'), 'derivado');
    assert.equal(svcMod.getContractorMapStatusCategory('C. CAMPO'), 'cerrado');
    assert.equal(svcMod.getContractorMapStatusCategory('C.CAMPO'), 'cerrado');
    assert.equal(svcMod.getContractorMapStatusCategory('EJECUTADO'), 'cerrado');
    assert.equal(svcMod.getContractorMapStatusCategory(''), '');
});

test('2. isClosedPendingOms identifies closure states without closedOms: true', () => {
    assert.equal(typeof svcMod.isClosedPendingOms, 'function');
    assert.equal(svcMod.isClosedPendingOms({ estado: 'C. CAMPO', closedOms: false }), true);
    assert.equal(svcMod.isClosedPendingOms({ estado: 'EJECUTADO' }), true);
    assert.equal(svcMod.isClosedPendingOms({ estado: 'C. CAMPO', closedOms: true }), false);
    assert.equal(svcMod.isClosedPendingOms({ estado: 'EJECUTADO', closedOms: true }), false);
    assert.equal(svcMod.isClosedPendingOms({ estado: 'PENDIENTE', closedOms: false }), false);
    assert.equal(svcMod.isClosedPendingOms({ estado: 'IMPEDIDO', closedOms: false }), false);
    assert.equal(svcMod.isClosedPendingOms(null), false);
});

test('3. ContractorChartsManager exposes impedido and derivado separately in coverage, urgency matrix, and workload', () => {
    const recordsMap = new Map([
        ['tk-1', { latest: { ticket: 'TK-1', estado: 'IMPEDIDO', tecnico: 'JUAN PEREZ' } }],
        ['tk-2', { latest: { ticket: 'TK-2', estado: 'DERIVADO', tecnico: 'JUAN PEREZ' } }],
        ['tk-3', { latest: { ticket: 'TK-3', estado: 'PENDIENTE', tecnico: 'JUAN PEREZ' } }],
        ['tk-4', { latest: { ticket: 'TK-4', estado: 'C. CAMPO', tecnico: 'ANA TORRES' } }]
    ]);
    const omsRecords = [
        { ticket: 'TK-1', sla: { pct: 110 } },
        { ticket: 'TK-2', sla: { pct: 80 } },
        { ticket: 'TK-3', sla: { pct: 40 } },
        { ticket: 'TK-4', sla: { pct: 20 } },
        { ticket: 'TK-5', sla: { pct: 120 } }
    ];

    const coverage = chartsMod.buildCoverageDonutData(omsRecords, recordsMap);
    const segKeys = coverage.segments.map(s => s.key);
    assert.ok(!segKeys.includes('alerta'), 'Coverage donut must not contain alerta segment');
    assert.ok(segKeys.includes('impedido'), 'Coverage donut must contain impedido segment');
    assert.ok(segKeys.includes('derivado'), 'Coverage donut must contain derivado segment');

    const byKey = Object.fromEntries(coverage.segments.map(s => [s.key, s]));
    assert.equal(byKey.impedido.count, 1);
    assert.equal(byKey.impedido.color, '#9333ea');
    assert.equal(byKey.impedido.filterEstado, 'IMPEDIDO');
    assert.equal(byKey.derivado.count, 1);
    assert.equal(byKey.derivado.color, '#d97706');
    assert.equal(byKey.derivado.filterEstado, 'DERIVADO');

    const matrix = chartsMod.buildDeadlineUrgencyMatrix(omsRecords, recordsMap);
    const overdue = matrix.rows.find(r => r.key === 'overdue');
    const warning = matrix.rows.find(r => r.key === 'warning');
    assert.equal(overdue.impedido, 1);
    assert.equal(overdue.derivado, 0);
    assert.equal(overdue.alerta, undefined);
    assert.equal(warning.derivado, 1);
    assert.equal(warning.impedido, 0);

    const workload = chartsMod.buildTechWorkloadChartData([
        { ticket: 'TK-1', estado: 'IMPEDIDO', tecnico: 'JUAN PEREZ' },
        { ticket: 'TK-2', estado: 'DERIVADO', tecnico: 'JUAN PEREZ' }
    ]);
    assert.equal(workload.rows[0].impedido, 1);
    assert.equal(workload.rows[0].derivado, 1);
    assert.equal(workload.rows[0].alerta, undefined);
});

test('4. ContratistaView.syncEstadoSelectOptions removes Alerta grouping and includes IMPEDIDO, DERIVADO, and CAT_PENDIENTE_OMS', () => {
    assert.equal(viewMod.CAT_PENDIENTE_OMS, '__CAT_PENDIENTE_OMS__');
    assert.equal(viewMod.CAT_ALERTA, undefined);

    const selectEl = createMockElement('selectContratistaEstado', 'SELECT');
    viewMod.syncEstadoSelectOptions(
        selectEl,
        ['PENDIENTE', 'IMPEDIDO', 'DERIVADO', 'C. CAMPO'],
        'Todos los estados',
        { hasPendingOms: true }
    );

    assert.ok(!selectEl.innerHTML.includes('Alerta (Impedido / Derivado)'), 'Must not include grouped Alerta option');
    assert.ok(selectEl.innerHTML.includes('value="IMPEDIDO"'), 'Must include natural IMPEDIDO option');
    assert.ok(selectEl.innerHTML.includes('value="DERIVADO"'), 'Must include natural DERIVADO option');
    assert.ok(selectEl.innerHTML.includes(`value="${viewMod.CAT_PENDIENTE_OMS}"`), 'Must include CAT_PENDIENTE_OMS option');
    assert.ok(selectEl.innerHTML.includes('⏳ Cerrado sin enviar a OMS'), 'Must show friendly label for pending OMS');

    // Also works when passing entry objects directly without 4th options arg
    const selectEl2 = createMockElement('selectContratistaEstado', 'SELECT');
    viewMod.syncEstadoSelectOptions(selectEl2, [
        { estado: 'IMPEDIDO', closedOms: false },
        { estado: 'C. CAMPO', closedOms: true }
    ]);
    assert.ok(!selectEl2.innerHTML.includes(`value="${viewMod.CAT_PENDIENTE_OMS}"`), 'Should omit CAT_PENDIENTE_OMS when all closed entries have closedOms: true');
});

test('5. ContratistaView.getVisibleContractorEntries filters IMPEDIDO, DERIVADO, and CAT_PENDIENTE_OMS naturally', () => {
    const recordsMap = new Map([
        ['tk-1', { latest: { ticket: 'TK-1', empresa: 'ALFACO', estado: 'IMPEDIDO', tecnico: 'JC 1', closedOms: false } }],
        ['tk-2', { latest: { ticket: 'TK-2', empresa: 'ALFACO', estado: 'DERIVADO', tecnico: 'JC 1', closedOms: false } }],
        ['tk-3', { latest: { ticket: 'TK-3', empresa: 'ALFACO', estado: 'C. CAMPO', tecnico: 'JC 2', closedOms: false } }],
        ['tk-4', { latest: { ticket: 'TK-4', empresa: 'ALFACO', estado: 'EJECUTADO', tecnico: 'JC 2', closedOms: true } }]
    ]);

    const imp = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        estadoFilter: 'IMPEDIDO',
        tdOmsRecords: []
    });
    assert.deepEqual(imp.map(r => r.ticket), ['TK-1']);

    const der = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        estadoFilter: 'DERIVADO',
        tdOmsRecords: []
    });
    assert.deepEqual(der.map(r => r.ticket), ['TK-2']);

    const pendingOms = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        estadoFilter: viewMod.CAT_PENDIENTE_OMS,
        tdOmsRecords: []
    });
    assert.deepEqual(pendingOms.map(r => r.ticket), ['TK-3']);

    const workload = viewMod.computeContractorTechWorkload(Array.from(recordsMap.values()).map(v => v.latest));
    const jc1 = workload.find(w => w.tecnico === 'JC 1');
    assert.equal(jc1.impedido, 1);
    assert.equal(jc1.derivado, 1);
    assert.equal(jc1.alerta, undefined);
});

test('6. ContratistaView.renderContratistaView shows #contratistaPendingOmsAlert and renders pending-OMS badge on closedOms: false rows', () => {
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevStorage = global.sessionStorage;

    const elements = new Map();
    const ids = [
        'contratistaOverlay',
        'inputContratistaSearch',
        'selectContratistaEstado',
        'selectContratistaTecnico',
        'selectContratistaEmpresa',
        'contratistaEmpresaFilterWrap',
        'contratistaWorkloadGrid',
        'contratistaWorkloadSection',
        'contratistaActiveChartFilterBar',
        'contratistaPendingOmsAlert',
        'contrKpiTotal',
        'contrKpiEnCurso',
        'contrKpiEjecutados',
        'contrKpiConDescargo',
        'contratistaFilteredCount',
        'contratistaTableBody'
    ];
    ids.forEach(id => elements.set(id, createMockElement(id)));

    const recordsMap = new Map([
        ['tk-10', {
            latest: {
                ticket: 'TK-10',
                odm: 'ODM-10',
                empresa: 'ALFACO',
                estado: 'C. CAMPO',
                tecnico: 'JUAN PEREZ',
                closedOms: false,
                fecha: '2026-12-05 10:00:00'
            }
        }],
        ['tk-11', {
            latest: {
                ticket: 'TK-11',
                odm: 'ODM-11',
                empresa: 'ALFACO',
                estado: 'EJECUTADO',
                tecnico: 'JUAN PEREZ',
                closedOms: true,
                fecha: '2026-12-05 09:00:00'
            }
        }],
        ['tk-12', {
            latest: {
                ticket: 'TK-12',
                odm: 'ODM-12',
                empresa: 'ALFACO',
                estado: 'IMPEDIDO',
                tecnico: 'JUAN PEREZ',
                closedOms: false,
                fecha: '2026-12-05 08:30:00'
            }
        }],
        ['tk-13', {
            latest: {
                ticket: 'TK-13',
                odm: 'ODM-13',
                empresa: 'ALFACO',
                estado: 'DERIVADO',
                tecnico: 'JUAN PEREZ',
                closedOms: false,
                fecha: '2026-12-05 08:00:00'
            }
        }]
    ]);

    const storeMap = new Map([
        ['oms_user_role', 'contractor'],
        ['oms_assigned_contractor', 'ALFACO']
    ]);
    global.sessionStorage = {
        getItem: (k) => storeMap.has(k) ? storeMap.get(k) : null,
        setItem: (k, v) => storeMap.set(k, String(v)),
        removeItem: (k) => storeMap.delete(k)
    };
    global.document = {
        getElementById: (id) => elements.get(id) || null,
        querySelectorAll: () => []
    };
    global.window = {
        contractorRecordsMap: recordsMap,
        tdOmsRecords: [],
        mapLocations: [],
        CONTRACTOR_SUPERVISION_ACTIVE: true,
        CONTRACTOR_SUPERVISION_ENABLED: ['ALFACO'],
        ContractorSupervisionService: svcMod
    };

    try {
        viewMod.renderContratistaView();

        const alertEl = elements.get('contratistaPendingOmsAlert');
        assert.equal(alertEl.style.display, 'flex');
        assert.ok(alertEl.innerHTML.includes('1 ticket(s) cerrados en campo guardados pero pendientes de enviar a Cerrar OMS'));
        assert.ok(alertEl.innerHTML.includes('data-action="filter-pending-oms"'));

        const tbodyEl = elements.get('contratistaTableBody');
        assert.ok(tbodyEl.innerHTML.includes('contr-row-pending-oms'), 'Pending OMS row must have contr-row-pending-oms class');
        assert.ok(tbodyEl.innerHTML.includes('⏳ Falta Cerrar OMS'), 'Pending OMS row must render ⏳ Falta Cerrar OMS badge');

        // Ensure workload pills show Imp: 1 and Der: 1 separately
        const wlGrid = elements.get('contratistaWorkloadGrid');
        assert.ok(wlGrid.innerHTML.includes('Imp: 1'));
        assert.ok(wlGrid.innerHTML.includes('Der: 1'));
        assert.ok(!wlGrid.innerHTML.includes('Alerta:'));
    } finally {
        global.document = prevDoc;
        global.window = prevWin;
        global.sessionStorage = prevStorage;
    }
});

test('7. ContractorMapBulkManager.refreshContractorLegendCounts counts impedido and derivado separately', () => {
    const prevDoc = global.document;
    const prevWin = global.window;

    const elements = new Map();
    [
        'contrLegendSinTomar',
        'contrLegendPendiente',
        'contrLegendEnCurso',
        'contrLegendImpedido',
        'contrLegendDerivado',
        'contrLegendCerrado'
    ].forEach(id => elements.set(id, createMockElement(id, 'STRONG')));

    global.document = {
        getElementById: (id) => elements.get(id) || null
    };

    const records = new Map([
        ['tk-1', { latest: { estado: 'IMPEDIDO' } }],
        ['tk-2', { latest: { estado: 'DERIVADO' } }],
        ['tk-3', { latest: { estado: 'PENDIENTE' } }]
    ]);

    global.window = {
        ContractorSupervisionService: {
            getContractorDataForTicket: (t) => records.get(String(t).toLowerCase()) || null,
            getContractorMapStatusCategory: svcMod.getContractorMapStatusCategory
        }
    };

    const markerMap = new Map([
        ['tk-1', { marker: {}, loc: { ticket: 'TK-1' } }],
        ['tk-2', { marker: {}, loc: { ticket: 'TK-2' } }],
        ['tk-3', { marker: {}, loc: { ticket: 'TK-3' } }],
        ['tk-4', { marker: {}, loc: { ticket: 'TK-4' } }]
    ]);

    try {
        const counts = bulkMod.refreshContractorLegendCounts(markerMap, null);
        assert.equal(counts.impedido, 1);
        assert.equal(counts.derivado, 1);
        assert.equal(counts.pendiente, 1);
        assert.equal(counts.sinTomar, 1);
        assert.equal(counts.alerta, undefined);
        assert.equal(elements.get('contrLegendImpedido').textContent, '1');
        assert.equal(elements.get('contrLegendDerivado').textContent, '1');
    } finally {
        global.document = prevDoc;
        global.window = prevWin;
    }
});

test('8. closeOmsContractorLog optimistically upserts record into contractorCierreOmsRecords and omsStore', async () => {
    const prevWin = global.window;
    const prevStorage = global.sessionStorage;
    const prevFetch = global.fetch;

    const storeMap = new Map([
        ['oms_user_role', 'contractor'],
        ['oms_assigned_contractor', 'ALFACO'],
        ['oms_user_id', 'SUP_ALFACO'],
        ['oms_auth_token', 'tok-123']
    ]);
    let storeUpdates = {};

    global.sessionStorage = {
        getItem: (k) => storeMap.has(k) ? storeMap.get(k) : null,
        setItem: (k, v) => storeMap.set(k, String(v)),
        removeItem: (k) => storeMap.delete(k)
    };
    global.window = {
        CONTRACTOR_SUPERVISION_ACTIVE: true,
        CONTRACTOR_SUPERVISION_ENABLED: ['ALFACO'],
        contractorRecordsMap: new Map(),
        contractorCierreOmsRecords: [],
        omsStore: {
            setState: (patch) => { storeUpdates = Object.assign(storeUpdates, patch); }
        }
    };
    global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
            success: true,
            entry: { ticket: 'TK-900', estado: 'C. CAMPO', closedOms: true }
        })
    });

    try {
        await svcMod.closeOmsContractorLog({
            ticket: 'TK-900',
            odm: 'ODM-900',
            estado: 'C. CAMPO',
            tecnico: 'JUAN PEREZ',
            codigo: 'C123',
            horaRestauracion: '2026-12-05 11:30',
            descargo: 'Normalizado',
            sed: 'S100',
            suministro: '555666',
            intervalo: '01:00'
        });

        assert.equal(global.window.contractorCierreOmsRecords.length, 1);
        const rec = global.window.contractorCierreOmsRecords[0];
        assert.equal(rec.Ticket, 'TK-900');
        assert.equal(rec.Empresa, 'ALFACO');
        assert.equal(rec.Estado, 'C. CAMPO');
        assert.equal(rec.Tecnico, 'JUAN PEREZ');
        assert.equal(rec.Codigo, 'C123');
        assert.match(rec.Fecha_Registro, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
        assert.equal(storeUpdates.contractorCierreOmsRecords.length, 1);
    } finally {
        global.window = prevWin;
        global.sessionStorage = prevStorage;
        global.fetch = prevFetch;
    }
});

test('9. HTML and CSS contain natural Impedido/Derivado legend items and Pending-OMS alert container', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.ok(!html.includes('id="contrLegendAlerta"'), 'index.html must not contain contrLegendAlerta');
    assert.ok(html.includes('id="contrLegendImpedido"'), 'index.html must contain contrLegendImpedido');
    assert.ok(html.includes('id="contrLegendDerivado"'), 'index.html must contain contrLegendDerivado');
    assert.ok(html.includes('id="contratistaPendingOmsAlert"'), 'index.html must contain contratistaPendingOmsAlert');

    const mapCss = fs.readFileSync(path.join(ROOT, 'assets', 'css', '20-map-leaflet.css'), 'utf8');
    assert.ok(mapCss.includes('.contr-pin-impedido'), '20-map-leaflet.css must style .contr-pin-impedido');
    assert.ok(mapCss.includes('.contr-pin-derivado'), '20-map-leaflet.css must style .contr-pin-derivado');

    const dashCss = fs.readFileSync(path.join(ROOT, 'assets', 'css', '20-dashboard.css'), 'utf8');
    assert.ok(dashCss.includes('.contr-pending-oms-alert'));
    assert.ok(dashCss.includes('.contr-pending-oms-badge'));
    assert.ok(dashCss.includes('.contr-row-pending-oms'));
    assert.ok(dashCss.includes('.contr-wl-impedido'));
    assert.ok(dashCss.includes('.contr-wl-derivado'));
    assert.ok(dashCss.includes('.legend-contr-amber'));
});
