const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DomUtils = require(path.join(ROOT, 'assets', 'js', 'utils', 'domUtils.js'));
const ChartsManager = require(path.join(ROOT, 'assets', 'js', 'components', 'chartsManager.js'));
const DashboardManager = require(path.join(ROOT, 'assets', 'js', 'components', 'dashboardManager.js'));
const ContractorSupervisionService = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));

function withMockEnv({ canEdit, contractorMapEntries = [], isAdmin = false, extraGlobals = {} }, fn) {
    const prevDocument = global.document;
    const prevWindow = global.window;
    const prevContrSvc = global.ContractorSupervisionService;
    const prevIsAdmin = global.isCurrentUserAdmin;
    const prevExtras = {};

    const chartsContainer = { innerHTML: '' };
    const tableBody = { innerHTML: '' };
    const countEl = { innerText: '' };
    const thSupOp = { style: {} };
    const thSupCrit = { style: {} };
    const thContractorSup = { style: {} };
    const lblFilterQC = { style: {} };
    const lblFilterOverdue = { style: {} };

    const elements = {
        tdOmsCharts: chartsContainer,
        tdOmsTableBody: tableBody,
        tableCasesCount: countEl,
        thSupervisorOperativoCol: thSupOp,
        thSupervisorCriticoCol: thSupCrit,
        thContractorSupCol: thContractorSup,
        lblFilterQuanticoCritico: lblFilterQC,
        lblFilterOverdue: lblFilterOverdue
    };

    const recordsMap = new Map(contractorMapEntries);

    const mockContrSvc = {
        canEditContractorSupervision: () => Boolean(canEdit),
        getContractorDataForTicket: (ticket) => {
            const key = String(ticket || '').trim().toLowerCase();
            return recordsMap.get(key) || null;
        },
        evaluateFsmTechnicianDiscrepancy: (ticket, contractorTecnico, omsRecordOverride) =>
            ContractorSupervisionService.evaluateFsmTechnicianDiscrepancy(ticket, contractorTecnico, omsRecordOverride),
        renderContractorTableCellHtml: (record) => {
            const data = recordsMap.get(String(record.ticket || '').trim().toLowerCase());
            const latest = data && data.latest ? data.latest : null;
            if (!latest) {
                return `<td data-label="Sup. Contratista" class="td-cell-contractor-sup"><button type="button" class="btn-sup-new">Registrar</button></td>`;
            }
            return `
                <td data-label="Sup. Contratista" class="td-cell-contractor-sup">
                    <div class="sup-cell-top"><span class="sup-status-badge">${latest.estado}</span></div>
                    ${latest.tecnico ? `<div class="sup-cell-jc">JC: ${latest.tecnico}</div>` : ''}
                </td>
            `;
        }
    };

    global.document = {
        getElementById(id) {
            return Object.prototype.hasOwnProperty.call(elements, id) ? elements[id] : null;
        },
        querySelectorAll() {
            return [];
        }
    };

    global.window = {
        ContractorSupervisionService: mockContrSvc
    };
    global.ContractorSupervisionService = mockContrSvc;
    global.isCurrentUserAdmin = () => Boolean(isAdmin);

    for (const [k, v] of Object.entries(extraGlobals)) {
        prevExtras[k] = global[k];
        global[k] = v;
    }

    try {
        return fn({ chartsContainer, tableBody, mockContrSvc });
    } finally {
        if (prevDocument === undefined) delete global.document;
        else global.document = prevDocument;

        if (prevWindow === undefined) delete global.window;
        else global.window = prevWindow;

        if (prevContrSvc === undefined) delete global.ContractorSupervisionService;
        else global.ContractorSupervisionService = prevContrSvc;

        if (prevIsAdmin === undefined) delete global.isCurrentUserAdmin;
        else global.isCurrentUserAdmin = prevIsAdmin;

        for (const k of Object.keys(extraGlobals)) {
            if (prevExtras[k] === undefined) delete global[k];
            else global[k] = prevExtras[k];
        }
    }
}

test('renderModernCharts splits Pendiente with contractor PENDIENTE into Asignado por fuera (#FBC140) and preserves legend order', () => {
    assert.equal(DomUtils.OMS_STATUS_COLORS.asignado_fuera, '#FBC140');

    const records = [
        { ticket: 'T-100', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'En Ejecución' },
        { ticket: 'T-101', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Asignado' },
        { ticket: 'T-102', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' },
        { ticket: 'T-103', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' },
        { ticket: 'T-104', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' },
        { ticket: 'T-105', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' }
    ];

    const contractorEntries = [
        ['t-102', { latest: { ticket: 'T-102', estado: 'PENDIENTE', tecnico: 'JUAN PEREZ' }, history: [] }],
        ['t-104', { latest: { ticket: 'T-104', estado: 'DERIVADO', tecnico: 'CARLOS GOMEZ' }, history: [] }],
        ['t-105', { latest: { ticket: 'T-105', estado: 'EN CAMINO', tecnico: 'LUIS DIAZ' }, history: [] }]
    ];

    const html = withMockEnv({ canEdit: true, contractorMapEntries: contractorEntries }, ({ chartsContainer }) => {
        ChartsManager.renderModernCharts(records);
        return chartsContainer.innerHTML;
    });

    const rects = html.match(/<rect\b[^>]*>/g) || [];
    const hasRect = (state, fill) => rects.some(
        (tag) => tag.includes(`data-state="${state}"`) && tag.includes(`fill="${fill}"`)
    );

    assert.ok(
        hasRect('Asignado por fuera', '#FBC140'),
        'Expected rect with data-state="Asignado por fuera" and fill="#FBC140"'
    );
    assert.ok(
        hasRect('Pendiente', '#E63946'),
        'Expected rect with data-state="Pendiente" and fill="#E63946"'
    );

    const firstLegendMatch = html.match(/<div class="chart-legend">[\s\S]*?<\/div>\s*<\/section>/);
    assert.ok(firstLegendMatch, 'Expected chart legend markup');
    const legendLabels = [...firstLegendMatch[0].matchAll(/<span class="legend-color"[^>]*><\/span>\s*<span>([^<]+)<\/span>/g)]
        .map((m) => m[1]);
    assert.deepEqual(legendLabels, ['Pendiente', 'Asignado por fuera', 'Asignado', 'En Ejecución']);
});

test('renderModernCharts does NOT emit Asignado por fuera when canEditContractorSupervision() is false', () => {
    const records = [
        { ticket: 'T-102', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' },
        { ticket: 'T-103', empresa: 'ALFACO', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' }
    ];

    const contractorEntries = [
        ['t-102', { latest: { ticket: 'T-102', estado: 'PENDIENTE', tecnico: 'JUAN PEREZ' }, history: [] }]
    ];

    const html = withMockEnv({ canEdit: false, contractorMapEntries: contractorEntries }, ({ chartsContainer }) => {
        ChartsManager.renderModernCharts(records);
        return chartsContainer.innerHTML;
    });

    assert.ok(!html.includes('Asignado por fuera'), 'Did not expect "Asignado por fuera" when canEditContractorSupervision() is false and isAdmin is false');

    const htmlPluz = withMockEnv({ canEdit: false, isAdmin: true, contractorMapEntries: contractorEntries }, ({ chartsContainer }) => {
        ChartsManager.renderModernCharts(records);
        return chartsContainer.innerHTML;
    });

    assert.ok(htmlPluz.includes('data-state="Asignado por fuera"'), 'Expected "Asignado por fuera" visible for PLUZ admin profile');
    assert.ok(htmlPluz.includes('fill="#FBC140"'), 'Expected PLUZ yellow #FBC140 bar for PLUZ admin profile');
    assert.ok(html.includes('data-state="Pendiente"'), 'Expected Pendiente series to remain present');
});

test('renderTdOmsTable flags row-fsm-tech-mismatch and warning note when FSM technician differs from contractor JC', () => {
    const records = [
        {
            ticket: 'T-200',
            odm: 'ODM-1',
            hora_inicio: '01/12/2026 08:00',
            sed: 'S123',
            falla: 'BT',
            llamadas: 2,
            estado: 'Asignado',
            empresa: 'ALFACO',
            intervalo: '0-2h',
            alimentador: 'AL-1',
            afectacion: 10,
            tecnico_fsm: 'CARLOS GOMEZ'
        },
        {
            ticket: 'T-201',
            odm: 'ODM-2',
            hora_inicio: '01/12/2026 08:15',
            sed: 'S124',
            falla: 'BT',
            llamadas: 1,
            estado: 'Asignado',
            empresa: 'ALFACO',
            intervalo: '0-2h',
            alimentador: 'AL-1',
            afectacion: 5,
            tecnico_fsm: 'JUAN PEREZ'
        }
    ];

    const contractorEntries = [
        ['t-200', { latest: { ticket: 'T-200', estado: 'EN SITIO', tecnico: 'JUAN PEREZ' }, history: [] }],
        ['t-201', { latest: { ticket: 'T-201', estado: 'EN SITIO', tecnico: 'JUAN PEREZ' }, history: [] }]
    ];

    const html = withMockEnv({ canEdit: true, contractorMapEntries: contractorEntries }, ({ tableBody }) => {
        DashboardManager.renderTdOmsTable(records);
        return tableBody.innerHTML;
    });

    const rows = html.match(/<tr\b[\s\S]*?<\/tr>/g) || [];
    assert.equal(rows.length, 2, 'Expected 2 table rows');

    const mismatchRow = rows.find((row) => row.includes('T-200'));
    const matchingRow = rows.find((row) => row.includes('T-201'));

    assert.ok(mismatchRow, 'Expected row for T-200');
    assert.ok(mismatchRow.includes('row-fsm-tech-mismatch'), 'Expected T-200 row to have class row-fsm-tech-mismatch');
    assert.ok(mismatchRow.includes('⚠️ FSM: CARLOS GOMEZ'), 'Expected T-200 row to display ⚠️ FSM: CARLOS GOMEZ');

    assert.ok(matchingRow, 'Expected row for T-201');
    assert.ok(!matchingRow.includes('row-fsm-tech-mismatch'), 'Did not expect T-201 row to have class row-fsm-tech-mismatch');
    assert.ok(!matchingRow.includes('td-fsm-mismatch-note'), 'Did not expect T-201 row to have mismatch note');
});

test('handleChartBarClick activates and toggles off tdFilterAsignadoPorFuera with Pendiente state', () => {
    const makeCtrl = () => {
        let selected = [];
        return {
            getSelected: () => selected,
            setSelected: (vals) => { selected = [...vals]; },
            reset: () => { selected = []; }
        };
    };

    const tdCtrlEmpresa = makeCtrl();
    const tdCtrlEstado = makeCtrl();
    let applied = 0;

    withMockEnv({
        canEdit: true,
        extraGlobals: {
            tdCtrlEmpresa,
            tdCtrlEstado,
            tdCtrlFalla: makeCtrl(),
            tdCtrlIntervalo: makeCtrl(),
            tdCtrlDia: makeCtrl(),
            applyDashboardFilters: () => { applied += 1; },
            tdFilterAsignadoPorFuera: false
        }
    }, () => {
        // Click on Asignado por fuera -> activates flag and selects Pendiente
        ChartsManager.handleChartBarClick('empresa', 'ALFACO', 'Asignado por fuera');
        assert.equal(global.window.tdFilterAsignadoPorFuera, true);
        assert.deepEqual(tdCtrlEstado.getSelected(), ['Pendiente']);
        assert.deepEqual(tdCtrlEmpresa.getSelected(), ['ALFACO']);
        assert.equal(applied, 1);

        // Clicking same bar again -> toggles off
        ChartsManager.handleChartBarClick('empresa', 'ALFACO', 'Asignado por fuera');
        assert.equal(global.window.tdFilterAsignadoPorFuera, false);
        assert.deepEqual(tdCtrlEstado.getSelected(), []);
        assert.deepEqual(tdCtrlEmpresa.getSelected(), []);
        assert.equal(applied, 2);

        // Activate again, then click Pendiente -> disables Asignado por fuera flag
        ChartsManager.handleChartBarClick('empresa', 'ALFACO', 'Asignado por fuera');
        assert.equal(global.window.tdFilterAsignadoPorFuera, true);
        ChartsManager.handleChartBarClick('empresa', 'ALFACO', 'Pendiente');
        assert.equal(global.window.tdFilterAsignadoPorFuera, false);
        assert.deepEqual(tdCtrlEstado.getSelected(), ['Pendiente']);
    });
});
