const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const viewMod = require(path.join(ROOT, 'assets', 'js', '46-contratista-view.js'));

function buildSampleRecordsMap() {
    const map = new Map();
    map.set('tk-1001', {
        latest: {
            fecha: '2026-12-02 09:15:00',
            ticket: 'TK-1001',
            odm: 'ODM-111',
            empresa: 'ALFACO',
            estado: 'EN CAMINO',
            tecnico: 'CARLOS PEREZ',
            codigo: '',
            horaRestauracion: '',
            descargo: 'Saliendo a zona norte',
            sed: '01234A',
            suministro: '5550001',
            intervalo: '01:15',
            usuario: 'ALFACO_SUP'
        },
        history: []
    });
    map.set('tk-1002', {
        latest: {
            fecha: '2026-12-02 11:45:00',
            ticket: 'TK-1002',
            odm: 'ODM-222',
            empresa: 'ALFACO',
            estado: 'EJECUTADO',
            tecnico: 'LUIS RAMOS',
            codigo: 'FUS-80',
            horaRestauracion: '11:40',
            descargo: 'Se repuso fusible NH 160A',
            sed: '04567B',
            suministro: '5550002',
            intervalo: '02:30',
            usuario: 'ALFACO_SUP'
        },
        history: []
    });
    map.set('tk-1003', {
        latest: {
            fecha: '2026-12-02 10:30:00',
            ticket: 'TK-1003',
            odm: 'ODM-333',
            empresa: 'COBRA',
            estado: 'EN EJECUCION',
            tecnico: 'MARIO DIAZ',
            codigo: 'RED-12',
            horaRestauracion: '',
            descargo: 'Tendido de cable subterráneo',
            sed: '09999C',
            suministro: '5550003',
            intervalo: '04:00',
            usuario: 'COBRA_SUP'
        },
        history: []
    });
    map.set('tk-1004', {
        latest: {
            fecha: '2026-12-02 12:10:00',
            ticket: 'TK-1004',
            odm: 'ODM-444',
            empresa: 'ALFACO',
            estado: 'C. CAMPO',
            tecnico: 'ANA TORRES',
            codigo: 'SEC-05',
            horaRestauracion: '12:05',
            descargo: 'Normalización confirmada en campo',
            sed: '07777D',
            suministro: '5550004',
            intervalo: '01:50',
            usuario: 'ALFACO_SUP'
        },
        history: []
    });
    map.set('tk-1005', {
        latest: {
            fecha: '2026-12-02 08:00:00',
            ticket: 'TK-1005',
            odm: 'ODM-555',
            empresa: 'COBRA',
            estado: 'IMPEDIDO',
            tecnico: 'JORGE VERA',
            codigo: '',
            horaRestauracion: '',
            descargo: '',
            sed: '08888E',
            suministro: '5550005',
            intervalo: '03:10',
            usuario: 'COBRA_SUP'
        },
        history: []
    });
    return map;
}

test('1. getVisibleContractorEntries enforces strict contractor isolation and sorts by fecha desc', () => {
    const recordsMap = buildSampleRecordsMap();

    // ALFACO solo debe ver filas ALFACO y nunca COBRA
    const alfacoEntries = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        empresaFilter: 'COBRA' // ignorado para no-admin
    });
    assert.equal(alfacoEntries.length, 3);
    assert.ok(alfacoEntries.every(e => e.empresa === 'ALFACO'), 'ALFACO must never see COBRA rows');
    assert.deepEqual(
        alfacoEntries.map(e => e.ticket),
        ['TK-1004', 'TK-1002', 'TK-1001'],
        'Entries should be sorted by fecha descending'
    );

    // No-admin sin contratista asignado o con "*" no debe ver nada
    const wildcardNonAdmin = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: '*'
    });
    assert.equal(wildcardNonAdmin.length, 0);

    // Admin ve todas las empresas y puede filtrar por empresa
    const adminAll = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        assignedContractor: '*'
    });
    assert.equal(adminAll.length, 5);
    assert.equal(adminAll[0].ticket, 'TK-1004');
    assert.equal(adminAll[adminAll.length - 1].ticket, 'TK-1005');

    const adminCobra = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        empresaFilter: 'COBRA'
    });
    assert.equal(adminCobra.length, 2);
    assert.ok(adminCobra.every(e => e.empresa === 'COBRA'));
});

test('2. getVisibleContractorEntries filters by estado and search query across all target fields', () => {
    const recordsMap = buildSampleRecordsMap();

    // Filtro por estado
    const byEstado = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: 'EN EJECUCION'
    });
    assert.equal(byEstado.length, 1);
    assert.equal(byEstado[0].ticket, 'TK-1003');

    // Búsqueda por ticket
    assert.equal(
        viewMod.getVisibleContractorEntries({ recordsMap, role: 'admin', query: 'tk-1002' })[0].ticket,
        'TK-1002'
    );

    // Búsqueda por ODM
    assert.equal(
        viewMod.getVisibleContractorEntries({ recordsMap, role: 'admin', query: 'ODM-333' })[0].ticket,
        'TK-1003'
    );

    // Búsqueda por código
    assert.equal(
        viewMod.getVisibleContractorEntries({ recordsMap, role: 'admin', query: 'fus-80' })[0].ticket,
        'TK-1002'
    );

    // Búsqueda por técnico (JC)
    assert.equal(
        viewMod.getVisibleContractorEntries({ recordsMap, role: 'admin', query: 'ana torres' })[0].ticket,
        'TK-1004'
    );

    // Búsqueda por SED
    assert.equal(
        viewMod.getVisibleContractorEntries({ recordsMap, role: 'admin', query: '01234a' })[0].ticket,
        'TK-1001'
    );

    // Búsqueda por descargo (insensible a tildes)
    assert.equal(
        viewMod.getVisibleContractorEntries({ recordsMap, role: 'admin', query: 'subterraneo' })[0].ticket,
        'TK-1003'
    );
});

test('3. computeContractorKpis returns accurate counts for total, enCurso, ejecutados, and conDescargo', () => {
    const entries = [
        { estado: 'EN CAMINO', codigo: '', descargo: 'En ruta' },
        { estado: 'EN EJECUCION', codigo: 'C-01', descargo: 'Trabajando en red' },
        { estado: 'PENDIENTE', codigo: 'C-02', descargo: '' },
        { estado: 'IMPEDIDO', codigo: '', descargo: '' },
        { estado: 'EJECUTADO', codigo: 'FUS-10', descargo: 'Fusible repuesto' },
        { estado: 'C. CAMPO', codigo: 'SEC-20', descargo: 'Confirmado en campo' },
        { estado: 'DERIVADO', codigo: 'DER-1', descargo: 'Derivado a MT' }
    ];

    const kpis = viewMod.computeContractorKpis(entries);
    assert.deepEqual(kpis, {
        total: 7,
        enCurso: 4,     // EN CAMINO, EN EJECUCION, PENDIENTE, IMPEDIDO
        ejecutados: 2,  // EJECUTADO + C. CAMPO
        conDescargo: 4  // Solo filas con codigo Y descargo no vacíos
    });
});

test('4. Contract checks on index.html and assets/js/50-navigation.js', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const navJs = fs.readFileSync(path.join(ROOT, 'assets', 'js', '50-navigation.js'), 'utf8');

    // index.html contracts
    assert.ok(indexHtml.includes('id="tabContratista"'), 'index.html must include #tabContratista');
    assert.ok(indexHtml.includes('aria-controls="contratistaOverlay"'), '#tabContratista must point to contratistaOverlay');
    assert.ok(indexHtml.includes('id="contratistaOverlay"'), 'index.html must include #contratistaOverlay');
    assert.ok(indexHtml.includes('id="btnExportContratistaCsv"'), 'index.html must include #btnExportContratistaCsv');
    assert.ok(indexHtml.includes('id="btnCloseContratista"'), 'index.html must include #btnCloseContratista');
    assert.ok(indexHtml.includes('id="contrKpiTotal"'), 'index.html must include #contrKpiTotal');
    assert.ok(indexHtml.includes('id="contrKpiEnCurso"'), 'index.html must include #contrKpiEnCurso');
    assert.ok(indexHtml.includes('id="contrKpiEjecutados"'), 'index.html must include #contrKpiEjecutados');
    assert.ok(indexHtml.includes('id="contrKpiConDescargo"'), 'index.html must include #contrKpiConDescargo');
    assert.ok(indexHtml.includes('id="inputContratistaSearch"'), 'index.html must include #inputContratistaSearch');
    assert.ok(indexHtml.includes('id="selectContratistaEstado"'), 'index.html must include #selectContratistaEstado');
    assert.ok(indexHtml.includes('id="selectContratistaEmpresa"'), 'index.html must include #selectContratistaEmpresa');
    assert.ok(indexHtml.includes('id="contratistaTable"'), 'index.html must include #contratistaTable');
    assert.ok(indexHtml.includes('id="contratistaTableBody"'), 'index.html must include #contratistaTableBody');
    assert.match(
        indexHtml,
        /src="assets\/js\/46-contratista-view\.js(\?v=[a-f0-9]+)?"/,
        'index.html must load assets/js/46-contratista-view.js'
    );

    // 50-navigation.js contracts
    assert.ok(navJs.includes("getElementById('tabContratista')"), '50-navigation.js must reference tabContratista');
    assert.ok(navJs.includes("getElementById('contratistaOverlay')"), '50-navigation.js must reference contratistaOverlay');
    assert.ok(navJs.includes("name: 'contratista'"), '50-navigation.js primaryViews must include contratista');
    assert.ok(navJs.includes('function showContratistaView()'), '50-navigation.js must define showContratistaView');
    assert.ok(navJs.includes("selectPrimaryView('contratista')"), 'showContratistaView must call selectPrimaryView("contratista")');
    assert.ok(navJs.includes('window.showContratistaView = showContratistaView'), '50-navigation.js must expose window.showContratistaView');
});
