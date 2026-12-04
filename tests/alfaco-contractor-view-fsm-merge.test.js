const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const viewMod = require(path.join(ROOT, 'assets', 'js', '46-contratista-view.js'));
const svcMod = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));

function buildRecordsMapForMerge() {
    const map = new Map();
    map.set('tk-5001', {
        latest: {
            fecha: '2026-12-04 09:00:00',
            ticket: 'TK-5001',
            odm: 'ODM-501',
            empresa: 'ALFACO',
            estado: 'EN CAMINO',
            tecnico: 'JUAN PEREZ LOPEZ',
            tecnicoTelefono: '999111222',
            tecnicoInfo: 'BT · EMERGENCIA',
            sed: 'S001',
            suministro: '100001',
            intervalo: '01:00',
            usuario: 'ALFACO_SUP'
        },
        history: []
    });
    map.set('tk-5002', {
        latest: {
            fecha: '2026-12-04 09:30:00',
            ticket: 'TK-5002',
            odm: 'ODM-502',
            empresa: 'ALFACO',
            estado: 'PENDIENTE',
            tecnico: 'JUAN PEREZ LOPEZ',
            tecnicoTelefono: '999111222',
            tecnicoInfo: 'BT · EMERGENCIA',
            sed: 'S002',
            suministro: '100002',
            intervalo: '01:20',
            usuario: 'ALFACO_SUP'
        },
        history: []
    });
    map.set('tk-5003', {
        latest: {
            fecha: '2026-12-04 08:45:00',
            ticket: 'TK-5003',
            odm: 'ODM-503',
            empresa: 'COBRA',
            estado: 'EN SITIO',
            tecnico: 'MARIO DIAZ',
            sed: 'S003',
            suministro: '100003',
            intervalo: '02:00',
            usuario: 'COBRA_SUP'
        },
        history: []
    });
    return map;
}

const OPERALOG_CANDIDATES = [
    {
        nombres: 'JUAN PEREZ LOPEZ',
        celular: '999111222',
        frente: 'BT',
        skill: 'EMERGENCIA'
    },
    {
        nombres: 'CARLOS GOMEZ RUIZ',
        celular: '988333444',
        frente: 'MT',
        skill: 'GUARDIA'
    }
];

test('1. buildUnifiedContractorEntries includes FSM Asignado / En Ejecución tickets without duplicating recordsMap and enforces company isolation', () => {
    const recordsMap = buildRecordsMapForMerge();
    const omsRecords = [
        // Ya existe en recordsMap -> NO debe duplicarse
        {
            ticket: 'TK-5001',
            odm: 'ODM-501',
            empresa: 'ALFACO',
            estado: 'En Ejecución',
            tecnico_fsm: 'PEREZ LOPEZ JUAN',
            sed: 'S001',
            suministro: '100001',
            intervalo: '01:00',
            fecha_inicio: '2026-12-04 08:50:00'
        },
        // Nuevo en FSM (Asignado) de ALFACO -> SÍ debe incluirse
        {
            ticket: 'TK-5010',
            odm: 'ODM-510',
            empresa: 'ALFACO',
            estado: 'Asignado',
            tecnico_fsm: 'PEREZ LOPEZ JUAN',
            sed: 'S010',
            suministro: '100010',
            intervalo: '00:45',
            fecha_inicio: '2026-12-04 10:00:00'
        },
        // Nuevo en FSM (En Ejecución) de ALFACO -> SÍ debe incluirse
        {
            ticket: 'TK-5011',
            odm: 'ODM-511',
            empresa: 'ALFACO',
            estado: 'En Ejecución',
            tecnico_fsm: 'PEREZ LOPEZ JUAN',
            sed: 'S011',
            suministro: '100011',
            intervalo: '00:30',
            fecha_inicio: '2026-12-04 10:15:00'
        },
        // Pendiente en OMS -> NO debe incluirse como FSM virtual
        {
            ticket: 'TK-5012',
            odm: 'ODM-512',
            empresa: 'ALFACO',
            estado: 'Pendiente',
            tecnico_fsm: '',
            fecha_inicio: '2026-12-04 10:20:00'
        },
        // Asignado en otra empresa (COBRA) -> NO debe aparecer para ALFACO
        {
            ticket: 'TK-5013',
            odm: 'ODM-513',
            empresa: 'COBRA',
            estado: 'Asignado',
            tecnico_fsm: 'MARIO DIAZ',
            fecha_inicio: '2026-12-04 10:25:00'
        }
    ];

    const unified = viewMod.buildUnifiedContractorEntries(recordsMap, omsRecords, {
        role: 'contractor',
        assignedContractor: 'ALFACO',
        operaLogCandidates: OPERALOG_CANDIDATES,
        service: svcMod
    });

    const tickets = unified.map(r => r.ticket);
    assert.equal(unified.length, 4, 'Should have 2 recordsMap ALFACO + 2 virtual FSM ALFACO');
    assert.equal(tickets.filter(t => t === 'TK-5001').length, 1, 'TK-5001 must not be duplicated');
    assert.ok(tickets.includes('TK-5002'));
    assert.ok(tickets.includes('TK-5010'));
    assert.ok(tickets.includes('TK-5011'));
    assert.ok(!tickets.includes('TK-5012'), 'Pendiente OMS ticket must not be merged as FSM');
    assert.ok(!tickets.includes('TK-5013'), 'COBRA FSM ticket must be isolated from ALFACO');

    const row5010 = unified.find(r => r.ticket === 'TK-5010');
    assert.equal(row5010.source, 'fsm');
    assert.equal(row5010.estado, 'ASIGNADO (FSM)');
    assert.equal(row5010.fsmMismatch, false);

    const row5011 = unified.find(r => r.ticket === 'TK-5011');
    assert.equal(row5011.source, 'fsm');
    assert.equal(row5011.estado, 'EN EJECUCION (FSM)');
    assert.equal(row5011.fsmMismatch, false);
});

test('2. buildUnifiedContractorEntries resolves canonical OperaLog name so computeContractorTechWorkload merges SAP + system into 1 card', () => {
    const recordsMap = buildRecordsMapForMerge();
    const omsRecords = [
        {
            ticket: 'TK-5010',
            odm: 'ODM-510',
            empresa: 'ALFACO',
            estado: 'Asignado',
            tecnico_fsm: 'PEREZ LOPEZ JUAN',
            fecha_inicio: '2026-12-04 10:00:00'
        },
        {
            ticket: 'TK-5011',
            odm: 'ODM-511',
            empresa: 'ALFACO',
            estado: 'En Ejecución',
            tecnico_fsm: 'PEREZ LOPEZ JUAN',
            fecha_inicio: '2026-12-04 10:15:00'
        }
    ];

    const unified = viewMod.buildUnifiedContractorEntries(recordsMap, omsRecords, {
        role: 'contractor',
        assignedContractor: 'ALFACO',
        operaLogCandidates: OPERALOG_CANDIDATES,
        service: svcMod
    });

    const row5010 = unified.find(r => r.ticket === 'TK-5010');
    assert.equal(row5010.tecnico, 'JUAN PEREZ LOPEZ');
    assert.equal(row5010.tecnicoTelefono, '999111222');
    assert.equal(row5010.tecnicoInfo, 'BT · EMERGENCIA');

    const workload = viewMod.computeContractorTechWorkload(unified);
    assert.equal(workload.length, 1, 'SAP and OperaLog tickets for the same technician must merge into 1 card');
    assert.equal(workload[0].key, 'JUAN PEREZ LOPEZ');
    assert.equal(workload[0].total, 4);
    assert.equal(workload[0].pendiente, 2, 'PENDIENTE (sistema) + ASIGNADO (FSM)');
    assert.equal(workload[0].enCurso, 2, 'EN CAMINO (sistema) + EN EJECUCION (FSM)');
    assert.equal(workload[0].telefono, '999111222');
    assert.equal(workload[0].info, 'BT · EMERGENCIA');
});

test('3. buildUnifiedContractorEntries flags fsmMismatch when system technician differs from FSM technician and clears it when they match', () => {
    const recordsMap = buildRecordsMapForMerge();
    const omsRecords = [
        // Coincide (orden invertido SAP vs OperaLog) -> fsmMismatch: false
        {
            ticket: 'TK-5001',
            empresa: 'ALFACO',
            estado: 'En Ejecución',
            tecnico_fsm: 'PEREZ LOPEZ JUAN'
        },
        // Distinto técnico -> fsmMismatch: true
        {
            ticket: 'TK-5002',
            empresa: 'ALFACO',
            estado: 'Asignado',
            tecnico_fsm: 'CARLOS GOMEZ'
        }
    ];

    const unified = viewMod.buildUnifiedContractorEntries(recordsMap, omsRecords, {
        role: 'contractor',
        assignedContractor: 'ALFACO',
        operaLogCandidates: OPERALOG_CANDIDATES,
        service: svcMod
    });

    const row5001 = unified.find(r => r.ticket === 'TK-5001');
    assert.equal(row5001.source, 'sistema');
    assert.equal(row5001.fsmMismatch, false);

    const row5002 = unified.find(r => r.ticket === 'TK-5002');
    assert.equal(row5002.source, 'sistema');
    assert.equal(row5002.fsmMismatch, true);
    assert.equal(row5002.fsmTecnico, 'CARLOS GOMEZ');
});

test('4. renderContratistaView renders yellow mismatch row, mismatch note, and FSM origin badge', () => {
    const recordsMap = buildRecordsMapForMerge();
    const omsRecords = [
        {
            ticket: 'TK-5002',
            empresa: 'ALFACO',
            estado: 'Asignado',
            tecnico_fsm: 'CARLOS GOMEZ'
        },
        {
            ticket: 'TK-5010',
            odm: 'ODM-510',
            empresa: 'ALFACO',
            estado: 'Asignado',
            tecnico_fsm: 'PEREZ LOPEZ JUAN',
            sed: 'S010',
            suministro: '100010',
            fecha_inicio: '2026-12-04 10:00:00'
        }
    ];

    const makeEl = () => ({
        style: {},
        innerHTML: '',
        textContent: '',
        value: '',
        dataset: {},
        options: [],
        addEventListener: () => {}
    });

    const elements = {
        contratistaOverlay: makeEl(),
        inputContratistaSearch: makeEl(),
        selectContratistaEstado: makeEl(),
        selectContratistaTecnico: makeEl(),
        selectContratistaEmpresa: makeEl(),
        contratistaEmpresaFilterWrap: makeEl(),
        contratistaWorkloadGrid: makeEl(),
        contratistaWorkloadSection: makeEl(),
        contratistaActiveChartFilterBar: makeEl(),
        contratistaChartsGrid: makeEl(),
        contrKpiTotal: makeEl(),
        contrKpiEnCurso: makeEl(),
        contrKpiEjecutados: makeEl(),
        contrKpiConDescargo: makeEl(),
        contratistaFilteredCount: makeEl(),
        contratistaTableBody: makeEl()
    };

    const prevWindow = global.window;
    const prevDocument = global.document;
    const prevSessionStorage = global.sessionStorage;

    global.sessionStorage = {
        getItem: (k) => (k === 'oms_user_role' ? 'contractor' : (k === 'oms_assigned_contractor' ? 'ALFACO' : null))
    };
    global.document = {
        getElementById: (id) => elements[id] || null
    };
    global.window = {
        contractorRecordsMap: recordsMap,
        tdOmsRecords: omsRecords,
        ContractorSupervisionService: {
            canEditContractorSupervision: () => true,
            isTicketClosedForContractor: () => false,
            evaluateFsmTechnicianDiscrepancy: svcMod.evaluateFsmTechnicianDiscrepancy,
            resolveCanonicalOperaLogName: (sapName) => svcMod.resolveCanonicalOperaLogName(sapName, OPERALOG_CANDIDATES)
        }
    };

    try {
        viewMod.renderContratistaView();
        const html = elements.contratistaTableBody.innerHTML;
        assert.ok(html.includes('class="contr-row-fsm-mismatch"'), 'Mismatch row must have .contr-row-fsm-mismatch class');
        assert.ok(html.includes('<div class="contr-fsm-mismatch-note">⚠️ Distinto en FSM: CARLOS GOMEZ</div>'), 'Mismatch note must render with FSM technician');
        assert.ok(html.includes('<span class="contr-fsm-origin-badge" title="Asignado en SAP/FSM">FSM</span>'), 'Virtual FSM row must render .contr-fsm-origin-badge');
    } finally {
        if (prevWindow === undefined) delete global.window; else global.window = prevWindow;
        if (prevDocument === undefined) delete global.document; else global.document = prevDocument;
        if (prevSessionStorage === undefined) delete global.sessionStorage; else global.sessionStorage = prevSessionStorage;
    }
});

test('5. assets/css/20-dashboard.css defines .contr-row-fsm-mismatch (#fef9c3 + #d97706) and .contr-fsm-origin-badge', () => {
    const css = fs.readFileSync(path.join(ROOT, 'assets', 'css', '20-dashboard.css'), 'utf8');
    assert.ok(css.includes('.contr-row-fsm-mismatch'), 'CSS must define .contr-row-fsm-mismatch');
    assert.ok(css.toLowerCase().includes('#fef9c3'), 'CSS must use yellow shading #fef9c3');
    assert.ok(css.toLowerCase().includes('#d97706'), 'CSS must use amber border #d97706');
    assert.ok(css.includes('.contr-fsm-mismatch-note'), 'CSS must define .contr-fsm-mismatch-note');
    assert.ok(css.includes('.contr-fsm-origin-badge'), 'CSS must define .contr-fsm-origin-badge');
});

test('6. sortContractorEntries sorts by ticket, tecnico, ordenRuta, intervalo and fecha, and index.html wires sortable headers', () => {
    const sample = [
        { ticket: 'TK-10', tecnico: 'CARLOS', ordenRuta: 3, intervalo: '>24h', fecha: '2026-12-04 08:00:00' },
        { ticket: 'TK-2', tecnico: 'ANA', ordenRuta: null, intervalo: '0-4h', fecha: '2026-12-04 10:30:00' },
        { ticket: 'TK-1', tecnico: 'BRUNO', ordenRuta: 1, intervalo: '4-8h', fecha: '2026-12-04 09:15:00' }
    ];

    assert.deepEqual(
        viewMod.sortContractorEntries(sample, 'ticket', 'asc').map(r => r.ticket),
        ['TK-1', 'TK-2', 'TK-10']
    );
    assert.deepEqual(
        viewMod.sortContractorEntries(sample, 'tecnico', 'desc').map(r => r.tecnico),
        ['CARLOS', 'BRUNO', 'ANA']
    );
    assert.deepEqual(
        viewMod.sortContractorEntries(sample, 'ordenRuta', 'asc').map(r => r.ticket),
        ['TK-1', 'TK-10', 'TK-2']
    );
    assert.deepEqual(
        viewMod.sortContractorEntries(sample, 'intervalo', 'asc').map(r => r.intervalo),
        ['0-4h', '4-8h', '>24h']
    );
    assert.deepEqual(
        viewMod.sortContractorEntries(sample, 'fecha', 'desc').map(r => r.ticket),
        ['TK-2', 'TK-1', 'TK-10']
    );

    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /onclick="sortContratistaTable\('ticket'\)"/);
    assert.match(html, /onclick="sortContratistaTable\('tecnico'\)"/);
    assert.match(html, /onclick="sortContratistaTable\('ordenRuta'\)"/);
    assert.match(html, /onclick="sortContratistaTable\('fecha'\)"/);
});
