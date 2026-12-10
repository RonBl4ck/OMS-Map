const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const chartsMod = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));
const viewMod = require(path.join(ROOT, 'assets', 'js', '46-contratista-view.js'));
const svcMod = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));

function createMockEl(id) {
    const attrs = new Map();
    return {
        id,
        value: '',
        innerHTML: '',
        textContent: '',
        style: {},
        hidden: false,
        dataset: {},
        options: [],
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        addEventListener() {},
        querySelector() { return null; }
    };
}

test('1. buildFsmVsOutsideClosureData reconciles 1:1 with BASE_EJECUTADOS across mixed DD/MM/YYYY and YYYY-MM-DD dates and isolates by company', () => {
    const ejecutadosRecords = [
        // 1) FSM via SEGUIMIENTO_TECNICOS (DD/MM/YYYY format)
        { Ticket: 'TK-1001', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 08:20:00', Tecnico: 'Sin asignar' },
        // 2) FSM via BASE_EJECUTADOS.Tecnico AND ALSO in CIERRE_OMS -> counts in fsmCount & fsmAlsoInCierreOms (NOT outside)
        { Ticket: 'TK-1002', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 08:45:00', Tecnico: 'Romario R.' },
        // 3) Outside confirmed in CIERRE_OMS
        { Ticket: 'TK-1003', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 09:15:00', Tecnico: 'Sin asignar' },
        // 4) Outside followed only in SEGUIMIENTO_CONTRATISTA_CERRADOS
        { Ticket: 'TK-1004', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 09:50:00', Tecnico: '--' },
        // 5) Solo OMS (no FSM, no CIERRE_OMS, no SEGUIMIENTO_CONTRATISTA_CERRADOS)
        { Ticket: 'TK-1005', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 10:10:00', Tecnico: '' },
        // Different date -> should be in availableDates but not counted for 2026-12-05
        { Ticket: 'TK-1006', Empresa: 'ALFACO', 'Hora de restauración': '04/12/2026 14:00:00', Tecnico: 'Romario R.' },
        // Different company -> must be excluded for contractor ALFACO
        { Ticket: 'TK-1099', Empresa: 'COBRA', 'Hora de restauración': '05/12/2026 09:00:00', Tecnico: 'COBRA TECH' }
    ];

    const tecnicosRecords = [
        {
            'día': '2026-12-05',
            Empresa: 'ALFACO',
            'Tecnico visible': 'JUAN PEREZ',
            Tickets_Detalle: JSON.stringify([{ ticket: 'TK-1001' }])
        }
    ];

    const cierreOmsRows = [
        // Also FSM (TK-1002)
        { Ticket: 'TK-1002', ODM: 'ODM-02', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'ROMARIO RAMIREZ', Hora_Restauracion: '2026-12-05 08:40:00', Codigo: 'C02', Descargo: 'Normalizado BT' },
        // Outside confirmed in BASE_EJECUTADOS (TK-1003)
        { Ticket: 'TK-1003', ODM: 'ODM-03', Empresa: 'ALFACO', Estado: 'EJECUTADO', Tecnico: 'LUIS DIAZ', Hora_Restauracion: '2026-12-05 09:10:00', Codigo: 'C03', Descargo: 'Cambio fusible' },
        // Outside NOT yet in BASE_EJECUTADOS -> En cola PLUZ
        { Ticket: 'TK-1007', ODM: 'ODM-07', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'ANA TORRES', Hora_Restauracion: '2026-12-05 11:00:00', Codigo: 'C07', Descargo: 'Pendiente cierre PLUZ' },
        // Other company -> excluded
        { Ticket: 'TK-1098', ODM: 'ODM-98', Empresa: 'DELCROSA', Estado: 'C. CAMPO', Tecnico: 'OTRO', Hora_Restauracion: '2026-12-05 11:05:00' }
    ];

    const contractorClosedRows = [
        { Ticket: 'TK-1004', Empresa: 'ALFACO', Fecha_Cierre: '05/12/2026 09:50:00', Tecnico: 'PEDRO VERA' }
    ];

    const activeEntries = [
        { ticket: 'TK-1007', empresa: 'ALFACO', estado: 'C. CAMPO', closedOms: true },
        { ticket: 'TK-1008', empresa: 'ALFACO', estado: 'EJECUTADO', closedOms: true },
        { ticket: 'TK-1009', empresa: 'ALFACO', estado: 'C. CAMPO', closedOms: false },
        { ticket: 'TK-1010', empresa: 'ALFACO', estado: 'EN CAMINO', closedOms: false }
    ];

    const data = chartsMod.buildFsmVsOutsideClosureData({
        ejecutadosRecords,
        tecnicosRecords,
        cierreOmsRows,
        contractorClosedRows,
        activeEntries,
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    assert.equal(data.targetDate, '2026-12-05');
    assert.deepEqual(data.availableDates, ['2026-12-05', '2026-12-04']);
    assert.equal(data.totalEjecutados, 5);
    assert.equal(data.fsmCount, 2, 'TK-1001 + TK-1002');
    assert.equal(data.fsmAlsoInCierreOms, 1, 'TK-1002 is FSM and also in CIERRE_OMS');
    assert.equal(data.outsideConfirmedCount, 1, 'TK-1003 only (TK-1002 NOT double counted)');
    assert.equal(data.outsideFollowedOnlyCount, 1, 'TK-1004');
    assert.equal(data.soloOmsCount, 1, 'TK-1005');

    // Strict 1:1 reconciliation invariant
    assert.equal(
        data.fsmCount + data.outsideConfirmedCount + data.outsideFollowedOnlyCount + data.soloOmsCount,
        data.totalEjecutados
    );

    // Live active queue counters
    assert.equal(data.activeQueuePluzCount, 2, 'TK-1007 + TK-1008 have closedOms: true');
    assert.equal(data.activePendingOmsCount, 1, 'TK-1009 has closure state with closedOms: false');

    // Hourly series checks
    const h08 = data.hourlySeries.find(h => h.hour === 8);
    assert.ok(h08);
    assert.equal(h08.fsm, 2);
    assert.equal(h08.outside, 0);
    assert.equal(h08.total, 2);

    const h09 = data.hourlySeries.find(h => h.hour === 9);
    assert.ok(h09);
    assert.equal(h09.fsm, 0);
    assert.equal(h09.outside, 2);
    assert.equal(h09.total, 2);

    const h10 = data.hourlySeries.find(h => h.hour === 10);
    assert.ok(h10);
    assert.equal(h10.soloOms, 1);
    assert.equal(h10.total, 1);

    // outsideTicketsList OMS status enrichment
    assert.equal(data.outsideTicketsList.length, 3, 'TK-1002, TK-1003, TK-1007 (DELCROSA excluded)');
    const row1003 = data.outsideTicketsList.find(r => r.ticket === 'TK-1003');
    const row1007 = data.outsideTicketsList.find(r => r.ticket === 'TK-1007');
    assert.equal(row1003.omsStatus, 'Confirmado OMS');
    assert.equal(row1007.omsStatus, 'En cola PLUZ');
});

test('2. Rendered HTML includes FSM vs. Fuera de Campo SVG chart card, date selector, KPIs, and collapsible history table', () => {
    const closureData = chartsMod.buildFsmVsOutsideClosureData({
        ejecutadosRecords: [
            { Ticket: 'TK-1', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 08:15:00', Tecnico: 'Romario R.' },
            { Ticket: 'TK-2', Empresa: 'ALFACO', 'Hora de restauración': '05/12/2026 09:30:00', Tecnico: 'Sin asignar' }
        ],
        cierreOmsRows: [
            { Ticket: 'TK-2', ODM: 'ODM-2', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'LUIS DIAZ', Hora_Restauracion: '2026-12-05 09:25:00', Codigo: 'C10', Descargo: 'Fusible cambiado' },
            { Ticket: 'TK-3', ODM: 'ODM-3', Empresa: 'ALFACO', Estado: 'EJECUTADO', Tecnico: 'ANA TORRES', Hora_Restauracion: '2026-12-05 10:00:00', Codigo: 'C11', Descargo: 'En cola' }
        ],
        activeEntries: [
            { ticket: 'TK-3', empresa: 'ALFACO', estado: 'EJECUTADO', closedOms: true },
            { ticket: 'TK-4', empresa: 'ALFACO', estado: 'C. CAMPO', closedOms: false }
        ],
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    const chartsHtml = chartsMod.buildContractorChartsHtml({
        entries: [],
        allCompanyOmsRecords: [],
        recordsMap: new Map(),
        fsmVsOutsideData: closureData
    });

    assert.equal(/\bsla\b/i.test(chartsHtml), false, 'Charts HTML must never contain the word SLA');
    assert.ok(chartsHtml.includes('contr-charts-row--closures'));
    assert.ok(chartsHtml.includes('Cierres del Día: FSM vs. Fuera de Campo'));
    assert.ok(chartsHtml.includes('contr-closed-outside-date-badge'));
    assert.ok(chartsHtml.includes('Fecha: 05/12/2026'));
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(indexHtml.includes('id="selectContratistaFecha"'));
    assert.ok(chartsHtml.includes('contr-closure-hourly-svg'));
    assert.ok(chartsHtml.includes('#3c5a9f'));
    assert.ok(chartsHtml.includes('#6cab5e'));
    assert.ok(chartsHtml.includes('En cola PLUZ'));
    assert.ok(chartsHtml.includes('Sin enviar a OMS'));

    // Verify collapsible history table rendering via renderClosedOutsideHistorySection
    const prevDoc = global.document;
    const elements = new Map();
    [
        'contratistaClosedOutsideSection',
        'contratistaClosedOutsideTitle',
        'contratistaClosedOutsideDateBadge',
        'btnToggleClosedOutside',
        'contratistaClosedOutsideBody',
        'contratistaClosedOutsideTableBody'
    ].forEach(id => elements.set(id, createMockEl(id)));

    global.document = { getElementById: (id) => elements.get(id) || null };
    try {
        viewMod.renderClosedOutsideHistorySection(closureData);
        assert.equal(elements.get('contratistaClosedOutsideSection').style.display, '');
        assert.equal(
            elements.get('contratistaClosedOutsideTitle').textContent,
            '📋 Historial de Cerrados del Día — Fuera de Campo (2)'
        );
        const tbodyHtml = elements.get('contratistaClosedOutsideTableBody').innerHTML;
        assert.ok(tbodyHtml.includes('TK-2'));
        assert.ok(tbodyHtml.includes('Confirmado OMS'));
        assert.ok(tbodyHtml.includes('TK-3'));
        assert.ok(tbodyHtml.includes('En cola PLUZ'));
        assert.ok(tbodyHtml.includes('LUIS DIAZ'));
        assert.ok(tbodyHtml.includes('Fusible cambiado'));
    } finally {
        global.document = prevDoc;
    }

    // Verify index.html & 20-dashboard.css contain the new collapsible section and styles
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.ok(html.includes('id="contratistaWorkloadChannelBar"'));
    assert.ok(html.includes('id="contratistaClosedOutsideSection"'));
    assert.ok(html.includes('id="btnToggleClosedOutside"'));
    assert.ok(html.includes('id="contratistaClosedOutsideTableBody"'));

    const css = fs.readFileSync(path.join(ROOT, 'assets', 'css', '20-dashboard.css'), 'utf8');
    assert.ok(css.includes('.contr-channel-filter-bar'));
    assert.ok(css.includes('.contr-charts-row--closures'));
    assert.ok(css.includes('.contr-closed-outside-section'));
    assert.ok(css.includes('.contr-oms-status-badge--confirmed'));
    assert.ok(css.includes('.contr-oms-status-badge--queue'));
});
