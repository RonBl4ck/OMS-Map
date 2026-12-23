const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const viewMod = require(path.join(ROOT, 'assets', 'js', '46-contratista-view.js'));
const chartsMod = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));
const svcMod = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));

function createMockEl(id) {
    const attrs = new Map();
    const listeners = new Map();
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
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        querySelector() { return null; }
    };
}

test('1. Technician with 0 active tickets + 4 CIERRE_OMS today appears with cerradosOmsHoy: 4 and channel: outside', () => {
    const cierreOmsRows = [
        { Ticket: 'TK-101', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'LUIS MENDOZA', Hora_Restauracion: '2026-12-05 08:15:00' },
        { Ticket: 'TK-102', Empresa: 'ALFACO', Estado: 'EJECUTADO', Tecnico: 'LUIS MENDOZA', Hora_Restauracion: '2026-12-05 09:20:00' },
        { Ticket: 'TK-103', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'LUIS MENDOZA', Fecha_Registro: '2026-12-05 10:30:00' },
        { Ticket: 'TK-104', Empresa: 'ALFACO', Estado: 'EJECUTADO', Tecnico: 'LUIS MENDOZA', Fecha_Registro: '2026-12-05 11:45:00' }
    ];

    const workload = viewMod.computeContractorTechWorkload([], {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    assert.equal(workload.length, 1);
    assert.equal(workload[0].key, 'LUIS MENDOZA');
    assert.equal(workload[0].channel, 'outside');
    assert.equal(workload[0].activeTotal, 0);
    assert.equal(workload[0].cerradosOmsHoy, 4);
    assert.equal(workload[0].cerradosFsmHoy, 0);
    assert.equal(workload[0].totalCerradosHoy, 4);
    assert.equal(workload[0].total, 4);
});

test('2. Ticket in BOTH active SEGUIMIENTO_CONTRATISTA (closedOms: true) and CIERRE_OMS today is deduplicated (counts once, not twice)', () => {
    const activeEntries = [
        {
            ticket: 'TK-201',
            empresa: 'ALFACO',
            estado: 'C. CAMPO',
            tecnico: 'CARLOS VERA',
            closedOms: true,
            source: 'sistema'
        },
        {
            ticket: 'TK-202',
            empresa: 'ALFACO',
            estado: 'EN CAMINO',
            tecnico: 'CARLOS VERA',
            closedOms: false,
            source: 'sistema'
        }
    ];
    const cierreOmsRows = [
        { Ticket: 'TK-201', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'CARLOS VERA', Fecha_Registro: '2026-12-05 09:00:00' },
        { Ticket: 'tk-201', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'CARLOS VERA', Fecha_Registro: '2026-12-05 09:05:00' }, // duplicate row
        { Ticket: 'TK-203', Empresa: 'ALFACO', Estado: 'EJECUTADO', Tecnico: 'CARLOS VERA', Fecha_Registro: '2026-12-05 10:00:00' }
    ];

    const workload = viewMod.computeContractorTechWorkload(activeEntries, {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    assert.equal(workload.length, 1);
    const carlos = workload[0];
    assert.equal(carlos.activeTotal, 2);
    assert.equal(carlos.enCurso, 1);
    assert.equal(carlos.cerrado, 1);
    assert.equal(carlos.cerradosOmsHoy, 2, 'TK-201 (deduplicated) + TK-203 = 2');
    assert.equal(carlos.total, 3, 'TK-201 (counted once) + TK-202 + TK-203 = 3, NOT 4');

    // Verify ContractorChartsManager.buildTechWorkloadChartData applies the same deduplication
    const chartWorkload = chartsMod.buildTechWorkloadChartData(activeEntries, {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.equal(chartWorkload.rows.length, 1);
    assert.equal(chartWorkload.rows[0].cerradosOmsHoy, 2);
    assert.equal(chartWorkload.rows[0].total, 3);
});

test('3. Technician with FSM ticket (Romario R.) + manual CIERRE_OMS (ROMARIO RAMIREZ) consolidates into 1 card under channel: fsm without using usuario_ssam', () => {
    const activeEntries = [
        {
            ticket: 'TK-301',
            empresa: 'ALFACO',
            estado: 'EN EJECUCION (FSM)',
            tecnico: 'Romario R.',
            fsmTecnico: 'Romario R.',
            source: 'fsm'
        }
    ];
    const cierreOmsRows = [
        {
            Ticket: 'TK-302',
            Empresa: 'ALFACO',
            Estado: 'C. CAMPO',
            Tecnico: 'ROMARIO RAMIREZ',
            Fecha_Registro: '2026-12-05 11:00:00'
        }
    ];
    // Even if OperaLog candidate has usuario_ssam empty, channel MUST be 'fsm' based on FSM ticket activity
    const operaLogCandidates = [
        {
            nombres: 'ROMARIO RAMIREZ',
            celular: '999888777',
            frente: 'BT',
            skill: 'EMERGENCIA',
            usuario_ssam: '' // intentionally empty to prove usuario_ssam is never used
        }
    ];

    const workload = viewMod.computeContractorTechWorkload(activeEntries, {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO',
        operaLogCandidates,
        service: svcMod
    });

    assert.equal(workload.length, 1, 'Romario R. and ROMARIO RAMIREZ must merge into 1 card');
    assert.equal(workload[0].key, 'ROMARIO RAMIREZ');
    assert.equal(workload[0].channel, 'fsm');
    assert.equal(workload[0].activeTotal, 1);
    assert.equal(workload[0].enCurso, 1);
    assert.equal(workload[0].cerradosOmsHoy, 1);
    assert.equal(workload[0].total, 2);

    // Also test WITHOUT operaLogCandidates (pure matchTechnicianNamesFallback initial matching)
    const workloadNoCandidates = viewMod.computeContractorTechWorkload(activeEntries, {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.equal(workloadNoCandidates.length, 1);
    assert.equal(workloadNoCandidates[0].key, 'ROMARIO RAMIREZ');
    assert.equal(workloadNoCandidates[0].channel, 'fsm');
    assert.equal(workloadNoCandidates[0].total, 2);

    const tecnicosRecords3 = [
        {
            'día': '2026-12-05',
            Empresa: 'ALFACO',
            'Tecnico visible': 'Romario Ram.',
            'Cantidad de trabajos': 1,
            Tickets_Detalle: JSON.stringify([{ ticket: 'TK-301' }])
        }
    ];
    const cierreOmsRows3 = [
        { Ticket: 'TK-302', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'ROMARIO RAMIREZ', Fecha_Registro: '2026-12-05 11:00:00' }
    ];
    const workload3 = viewMod.computeContractorTechWorkload([], {
        cierreOmsRows: cierreOmsRows3,
        tecnicosRecords: tecnicosRecords3,
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.equal(workload3.length, 1);
    assert.equal(workload3[0].key, 'ROMARIO RAMIREZ');
    assert.equal(workload3[0].channel, 'fsm');
    assert.equal(workload3[0].total, 2);
});

test('4. Company isolation: CIERRE_OMS and tecnicosRecords from another company are excluded for role: contractor', () => {
    const cierreOmsRows = [
        { Ticket: 'TK-401', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'ALFACO TECH', Fecha_Registro: '2026-12-05 09:00:00' },
        { Ticket: 'TK-402', Empresa: 'COBRA', Estado: 'C. CAMPO', Tecnico: 'COBRA TECH', Fecha_Registro: '2026-12-05 09:10:00' },
        { Ticket: 'TK-403', Empresa: 'DELCROSA', Estado: 'EJECUTADO', Tecnico: 'DELCROSA TECH', Fecha_Registro: '2026-12-05 09:20:00' }
    ];
    const tecnicosRecords = [
        {
            'día': '2026-12-05',
            Empresa: 'ALFACO',
            'Tecnico visible': 'ALFACO FSM',
            'Cantidad de trabajos': 2,
            Tickets_Detalle: JSON.stringify([{ ticket: 'TK-410' }, { ticket: 'TK-411' }])
        },
        {
            'día': '2026-12-05',
            Empresa: 'CAM',
            'Tecnico visible': 'CAM FSM',
            'Cantidad de trabajos': 5,
            Tickets_Detalle: JSON.stringify([{ ticket: 'TK-420' }])
        }
    ];

    const workload = viewMod.computeContractorTechWorkload([], {
        cierreOmsRows,
        tecnicosRecords,
        targetDate: '2026-12-05',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    const names = workload.map(w => w.key);
    assert.deepEqual(names.sort(), ['ALFACO FSM', 'ALFACO TECH']);
    const fsmTech = workload.find(w => w.key === 'ALFACO FSM');
    assert.equal(fsmTech.channel, 'fsm');
    assert.equal(fsmTech.cerradosFsmHoy, 2);
    const outTech = workload.find(w => w.key === 'ALFACO TECH');
    assert.equal(outTech.channel, 'outside');
    assert.equal(outTech.cerradosOmsHoy, 1);
});

test('5. buildTechWorkloadChartData channelFilter and renderContratistaView channel pill bar + card badges', () => {
    const activeEntries = [
        { ticket: 'TK-501', empresa: 'ALFACO', estado: 'ASIGNADO (FSM)', tecnico: 'FSM TECH', source: 'fsm' },
        { ticket: 'TK-502', empresa: 'ALFACO', estado: 'EN CAMINO', tecnico: 'OUTSIDE TECH', source: 'sistema' }
    ];
    const cierreOmsRows = [
        { Ticket: 'TK-503', Empresa: 'ALFACO', Estado: 'C. CAMPO', Tecnico: 'OUTSIDE TECH', Fecha_Registro: '2026-12-05 10:00:00' }
    ];

    const onlyFsm = chartsMod.buildTechWorkloadChartData(activeEntries, {
        cierreOmsRows,
        targetDate: '2026-12-05',
        channelFilter: 'fsm'
    });
    assert.equal(onlyFsm.rows.length, 1);
    assert.equal(onlyFsm.rows[0].key, 'FSM TECH');
    assert.equal(onlyFsm.channelCounts.all, 2);
    assert.equal(onlyFsm.channelCounts.fsm, 1);
    assert.equal(onlyFsm.channelCounts.outside, 1);

    const onlyOutside = chartsMod.buildTechWorkloadChartData(activeEntries, {
        cierreOmsRows,
        targetDate: '2026-12-05',
        channelFilter: 'outside'
    });
    assert.equal(onlyOutside.rows.length, 1);
    assert.equal(onlyOutside.rows[0].key, 'OUTSIDE TECH');
    assert.equal(onlyOutside.rows[0].cerradosOmsHoy, 1);

    // Verify DOM rendering of channel bar and badges
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevStorage = global.sessionStorage;

    const elements = new Map();
    [
        'contratistaOverlay', 'inputContratistaSearch', 'selectContratistaEstado',
        'selectContratistaTecnico', 'selectContratistaEmpresa', 'contratistaEmpresaFilterWrap',
        'contratistaWorkloadGrid', 'contratistaWorkloadSection', 'contratistaWorkloadChannelBar',
        'contratistaActiveChartFilterBar', 'contratistaPendingOmsAlert', 'contratistaChartsGrid',
        'contrKpiTotal', 'contrKpiEnCurso', 'contrKpiEjecutados', 'contrKpiConDescargo',
        'contratistaFilteredCount', 'contratistaTableBody'
    ].forEach(id => elements.set(id, createMockEl(id)));

    global.sessionStorage = {
        getItem: (k) => (k === 'oms_user_role' ? 'contractor' : (k === 'oms_assigned_contractor' ? 'ALFACO' : null))
    };
    global.document = {
        getElementById: (id) => elements.get(id) || null,
        querySelectorAll: () => []
    };
    global.window = {
        contractorRecordsMap: new Map([
            ['tk-502', { latest: activeEntries[1] }]
        ]),
        tdOmsRecords: [
            { ticket: 'TK-501', empresa: 'ALFACO', estado: 'Asignado', tecnico_fsm: 'FSM TECH' }
        ],
        contractorCierreOmsRecords: cierreOmsRows,
        tecnicosRecords: [],
        ContractorSupervisionService: svcMod,
        ContractorChartsManager: chartsMod
    };

    try {
        viewMod.renderContratistaView();
        const barHtml = elements.get('contratistaWorkloadChannelBar').innerHTML;
        assert.ok(barHtml.includes('Todos (2)'));
        assert.ok(barHtml.includes('🔵 FSM (1)'));
        assert.ok(barHtml.includes('🟠 Fuera de Campo (1)'));

        const gridHtml = elements.get('contratistaWorkloadGrid').innerHTML;
        assert.ok(gridHtml.includes('contr-channel-badge--fsm'));
        assert.ok(gridHtml.includes('contr-channel-badge--outside'));
        assert.ok(gridHtml.includes('✅ Cerr. OMS: 1'));

        const chartsHtml = elements.get('contratistaChartsGrid').innerHTML;
        assert.ok(chartsHtml.includes('data-action="set-workload-channel"'));
        assert.ok(chartsHtml.includes('contr-seg--cerradosOmsHoy') || chartsHtml.includes('#10b981'));
    } finally {
        global.document = prevDoc;
        global.window = prevWin;
        global.sessionStorage = prevStorage;
    }
});
