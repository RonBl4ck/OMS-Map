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
    assert.ok(!navJs.includes('btnCloseContratista'), '50-navigation.js must not reference removed btnCloseContratista');
});

test('5. computeContractorTechWorkload groups by technician, counts statuses, and places __SIN_TECNICO__ last', () => {
    const entries = [
        { ticket: 'TK-1', tecnico: 'Carlos Perez', tecnicoTelefono: '999111222', tecnicoInfo: 'Móvil 01', estado: 'PENDIENTE' },
        { ticket: 'TK-2', tecnico: 'CARLOS PEREZ', tecnicoTelefono: '', tecnicoInfo: '', estado: 'EN CAMINO' },
        { ticket: 'TK-3', tecnico: 'carlos perez', estado: 'EJECUTADO' },
        { ticket: 'TK-4', tecnico: 'ANA TORRES', tecnicoTelefono: '988777666', estado: 'EN EJECUCION' },
        { ticket: 'TK-5', tecnico: 'ANA TORRES', estado: 'IMPEDIDO' },
        { ticket: 'TK-6', tecnico: 'ANA TORRES', estado: 'C.CAMPO' },
        { ticket: 'TK-7', tecnico: 'LUIS RAMOS', estado: 'DERIVADO' },
        { ticket: 'TK-8', tecnico: '', estado: 'PENDIENTE' },
        { ticket: 'TK-9', tecnico: '--', estado: 'PENDIENTE' },
        { ticket: 'TK-10', tecnico: 'N/A', estado: 'C. CAMPO' },
        { ticket: 'TK-11', tecnico: '', estado: 'PENDIENTE' }
    ];

    const workload = viewMod.computeContractorTechWorkload(entries);
    assert.equal(workload.length, 4);

    // ANA TORRES y CARLOS PEREZ empatan con 3 -> orden alfabético (ANA antes que CARLOS)
    assert.equal(workload[0].key, 'ANA TORRES');
    assert.equal(workload[0].total, 3);
    assert.equal(workload[0].pendiente, 0);
    assert.equal(workload[0].enCurso, 1);
    assert.equal(workload[0].impedido, 1);
    assert.equal(workload[0].derivado, 0);
    assert.equal(workload[0].cerrado, 1);
    assert.equal(workload[0].telefono, '988777666');

    assert.equal(workload[1].key, 'CARLOS PEREZ');
    assert.equal(workload[1].total, 3);
    assert.equal(workload[1].pendiente, 1);
    assert.equal(workload[1].enCurso, 1);
    assert.equal(workload[1].impedido, 0);
    assert.equal(workload[1].derivado, 0);
    assert.equal(workload[1].cerrado, 1);
    assert.equal(workload[1].telefono, '999111222');
    assert.equal(workload[1].info, 'Móvil 01');

    assert.equal(workload[2].key, 'LUIS RAMOS');
    assert.equal(workload[2].total, 1);
    assert.equal(workload[2].derivado, 1);

    // Aunque __SIN_TECNICO__ tiene 4 tickets (más que todos), debe ir al final
    assert.equal(workload[3].key, '__SIN_TECNICO__');
    assert.equal(workload[3].tecnico, 'Sin técnico asignado');
    assert.equal(workload[3].total, 4);
    assert.equal(workload[3].pendiente, 3);
    assert.equal(workload[3].cerrado, 1);
});

test('6. getVisibleContractorEntries supports tecnicoFilter combined with estadoFilter and __SIN_TECNICO__', () => {
    const recordsMap = buildSampleRecordsMap();
    recordsMap.set('tk-1006', {
        latest: {
            fecha: '2026-12-02 13:00:00',
            ticket: 'TK-1006',
            odm: 'ODM-666',
            empresa: 'ALFACO',
            estado: 'PENDIENTE',
            tecnico: 'CARLOS PÉREZ',
            sed: '01234A',
            suministro: '5550006'
        },
        history: []
    });
    recordsMap.set('tk-1007', {
        latest: {
            fecha: '2026-12-02 13:30:00',
            ticket: 'TK-1007',
            odm: 'ODM-777',
            empresa: 'ALFACO',
            estado: 'PENDIENTE',
            tecnico: '--',
            sed: '01234A',
            suministro: '5550007'
        },
        history: []
    });

    // Sin filtro o 'ALL' mantiene compatibilidad
    const allAlfaco = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        tecnicoFilter: 'ALL'
    });
    assert.equal(allAlfaco.length, 5);

    // Filtro combinado tecnicoFilter + estadoFilter: 'PENDIENTE' (insensible a tildes)
    const carlosPendiente = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        tecnicoFilter: 'CARLOS PEREZ',
        estadoFilter: 'PENDIENTE'
    });
    assert.equal(carlosPendiente.length, 1);
    assert.equal(carlosPendiente[0].ticket, 'TK-1006');

    // Filtro por __SIN_TECNICO__
    const sinTecnico = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        tecnicoFilter: '__SIN_TECNICO__'
    });
    assert.equal(sinTecnico.length, 1);
    assert.equal(sinTecnico[0].ticket, 'TK-1007');
});

test('7. resolveOmsGeoForTicket enriches address, distrito deduplication, falla, and Google Maps URL', () => {
    const mapLocations = [
        {
            ticket: 'TK-1001',
            direccion: 'Av. Arequipa 1234',
            distrito: 'Lince',
            falla: 'Cable cortado BT',
            lat: -12.0834567,
            lon: -77.0356789
        },
        {
            ticket: 'TK-1002',
            direccion: 'Jr. Union 450, Cercado de Lima',
            distrito: 'Cercado de Lima',
            lat: -12.046374,
            lon: -77.042793
        }
    ];
    const tdOmsRecords = [
        {
            ticket: 'TK-1003',
            direccion: 'Calle Los Olivos 88',
            distrito: 'San Isidro',
            falla: 'Fusible quemado',
            latitud: '-12.097123',
            longitud: '-77.036543'
        }
    ];

    const geo1 = viewMod.resolveOmsGeoForTicket(' tk-1001 ', mapLocations, tdOmsRecords);
    assert.equal(geo1.direccion, 'Av. Arequipa 1234');
    assert.equal(geo1.distrito, 'Lince');
    assert.equal(geo1.direccionCompleta, 'Av. Arequipa 1234, Lince');
    assert.equal(geo1.falla, 'Cable cortado BT');
    assert.equal(geo1.mapsUrl, 'https://www.google.com/maps?q=-12.083457,-77.035679');

    // No debe duplicar distrito si ya está en direccion
    const geo2 = viewMod.resolveOmsGeoForTicket('TK-1002', mapLocations, tdOmsRecords);
    assert.equal(geo2.direccionCompleta, 'Jr. Union 450, Cercado de Lima');
    assert.equal(geo2.mapsUrl, 'https://www.google.com/maps?q=-12.046374,-77.042793');

    // Fallback a tdOmsRecords con latitud/longitud string
    const geo3 = viewMod.resolveOmsGeoForTicket('TK-1003', mapLocations, tdOmsRecords);
    assert.equal(geo3.direccionCompleta, 'Calle Los Olivos 88, San Isidro');
    assert.equal(geo3.falla, 'Fusible quemado');
    assert.equal(geo3.mapsUrl, 'https://www.google.com/maps?q=-12.097123,-77.036543');

    // Ticket inexistente devuelve campos vacíos
    const geoMissing = viewMod.resolveOmsGeoForTicket('TK-9999', mapLocations, tdOmsRecords);
    assert.equal(geoMissing.direccionCompleta, '');
    assert.equal(geoMissing.mapsUrl, '');
    assert.equal(geoMissing.lat, null);
    assert.equal(geoMissing.lon, null);
});

test('8. buildContratistaWhatsappDispatch formats header, numbered blocks, address, and Google Maps link', () => {
    const mapLocations = [
        {
            ticket: 'TK-1001',
            direccion: 'Av. Javier Prado 500',
            distrito: 'San Isidro',
            falla: 'Sin fluido',
            lat: -12.0901,
            lon: -77.0202
        }
    ];

    assert.equal(viewMod.buildContratistaWhatsappDispatch([]), '');

    const entries = [
        {
            ticket: 'TK-1001',
            odm: 'ODM-111',
            estado: 'PENDIENTE',
            tecnico: 'CARLOS PEREZ',
            suministro: '5550001',
            sed: '01234A'
        },
        {
            ticket: 'TK-1002',
            odm: '',
            estado: 'PENDIENTE',
            tecnico: 'CARLOS PEREZ',
            suministro: '5550002',
            sed: '04567B'
        }
    ];

    const msg = viewMod.buildContratistaWhatsappDispatch(entries, {
        tecnicoFilter: 'CARLOS PEREZ',
        estadoFilter: 'PENDIENTE',
        mapLocations
    });

    assert.ok(msg.includes('📋 *CARGA ASIGNADA — CARLOS PEREZ*'));
    assert.ok(msg.includes('Estado: *PENDIENTE* | Total: *2 tickets*'));
    assert.ok(msg.includes('────────────────────'));
    assert.ok(msg.includes('*1. OMS TK-1001* | ODM: ODM-111'));
    assert.ok(msg.includes('• Sum: 5550001 | SED: 01234A | Falla: Sin fluido'));
    assert.ok(msg.includes('• Dir: Av. Javier Prado 500, San Isidro'));
    assert.ok(msg.includes('🗺️ https://www.google.com/maps?q=-12.090100,-77.020200'));
    assert.ok(msg.includes('*2. OMS TK-1002*'));
    assert.ok(msg.includes('• Dir: Sin dirección'));

    // Con múltiples técnicos debe mostrar EQUIPO CONTRATISTA e incluir línea de Técnico/Estado
    const multiMsg = viewMod.buildContratistaWhatsappDispatch([
        { ticket: 'TK-1001', estado: 'EN CAMINO', tecnico: 'CARLOS PEREZ', suministro: '5550001', sed: '01234A' },
        { ticket: 'TK-1003', estado: 'PENDIENTE', tecnico: '', suministro: '5550003', sed: '09999C' }
    ], { mapLocations });

    assert.ok(multiMsg.includes('📋 *CARGA ASIGNADA — EQUIPO CONTRATISTA*'));
    assert.ok(multiMsg.includes('Estado: *TODOS* | Total: *2 tickets*'));
    assert.ok(multiMsg.includes('• Técnico: CARLOS PEREZ | Estado: EN CAMINO'));
    assert.ok(multiMsg.includes('• Técnico: Sin asignar | Estado: PENDIENTE'));
});

test('9. buildContratistaTsvTable outputs headers, sanitized tab-separated cells, and Google Maps URL', () => {
    const mapLocations = [
        {
            ticket: 'TK-1001',
            direccion: 'Av. Principal\t123\nPiso 2',
            distrito: 'Miraflores',
            falla: 'Corte\tde\nfase',
            lat: -12.121212,
            lon: -77.030303
        }
    ];
    const entries = [
        {
            ticket: 'TK-1001',
            odm: 'ODM-111',
            estado: 'EN CAMINO',
            tecnico: 'CARLOS PEREZ',
            suministro: '5550001',
            sed: '01234A'
        }
    ];

    const tsv = viewMod.buildContratistaTsvTable(entries, { mapLocations });
    const lines = tsv.split('\n');
    assert.equal(lines.length, 2);

    const headers = lines[0].split('\t');
    assert.deepEqual(headers, [
        'Ticket',
        'ODM',
        'Estado',
        'Técnico (JC)',
        'Suministro',
        'SED',
        'Falla',
        'Dirección',
        'Google Maps'
    ]);

    const cols = lines[1].split('\t');
    assert.equal(cols.length, 9);
    assert.deepEqual(cols, [
        'TK-1001',
        'ODM-111',
        'EN CAMINO',
        'CARLOS PEREZ',
        '5550001',
        '01234A',
        'Corte de fase',
        'Av. Principal 123 Piso 2, Miraflores',
        'https://www.google.com/maps?q=-12.121212,-77.030303'
    ]);
});

test('10. resolveDeadlineBucketForTicket maps SLA pct to overdue (>=100), warning (75..99), within (<75), or empty', () => {
    const tdOmsRecords = [
        { ticket: 'TK-1001', sla: { pct: 100 } },
        { ticket: 'TK-1002', sla: { pct: 142.5 } },
        { ticket: 'TK-1003', sla: { pct: 99.9 } },
        { ticket: 'TK-1004', sla: { pct: 75 } },
        { ticket: 'TK-1005', sla: { pct: 74.9 } },
        { ticket: 'TK-1006', sla: { pct: 0 } },
        { ticket: 'TK-1007', sla: { pct: null } },
        { ticket: 'TK-1008', sla: {} }
    ];
    const mapLocations = [
        { ticket: 'TK-1008', sla: { pct: 88 } },
        { ticket: 'TK-1009', sla: { pct: 110 } }
    ];

    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1001', tdOmsRecords, mapLocations), 'overdue');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('tk-1002', tdOmsRecords, mapLocations), 'overdue');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1003', tdOmsRecords, mapLocations), 'warning');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1004', tdOmsRecords, mapLocations), 'warning');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1005', tdOmsRecords, mapLocations), 'within');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1006', tdOmsRecords, mapLocations), 'within');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1007', tdOmsRecords, mapLocations), '');
    // Fallback a mapLocations cuando tdOmsRecords no tiene pct válido o no contiene el ticket
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1008', tdOmsRecords, mapLocations), 'warning');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-1009', tdOmsRecords, mapLocations), 'overdue');
    assert.equal(viewMod.resolveDeadlineBucketForTicket('TK-9999', tdOmsRecords, mapLocations), '');
});

test('11. getVisibleContractorEntries filters strictly by plazoFilter while preserving backward compatibility', () => {
    const recordsMap = buildSampleRecordsMap();
    const tdOmsRecords = [
        { ticket: 'TK-1001', empresa: 'ALFACO', sla: { pct: 115 } }, // overdue
        { ticket: 'TK-1002', empresa: 'ALFACO', sla: { pct: 82 } },  // warning
        { ticket: 'TK-1003', empresa: 'COBRA', sla: { pct: 130 } },  // overdue
        { ticket: 'TK-1004', empresa: 'ALFACO', sla: { pct: 40 } },  // within
        { ticket: 'TK-1005', empresa: 'COBRA', sla: { pct: 10 } }    // within
    ];

    // Solo overdue para admin
    const overdueAdmin = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        plazoFilter: 'overdue',
        tdOmsRecordsRef: tdOmsRecords
    });
    assert.deepEqual(overdueAdmin.map(e => e.ticket), ['TK-1003', 'TK-1001']);

    // Solo overdue para contratista ALFACO (respeta aislamiento)
    const overdueAlfaco = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        plazoFilter: 'overdue',
        tdOmsRecordsRef: tdOmsRecords
    });
    assert.deepEqual(overdueAlfaco.map(e => e.ticket), ['TK-1001']);

    // warning y within
    const warningAlfaco = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        plazoFilter: 'warning',
        tdOmsRecordsRef: tdOmsRecords
    });
    assert.deepEqual(warningAlfaco.map(e => e.ticket), ['TK-1002']);

    const withinAdmin = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        plazoFilter: 'within',
        tdOmsRecordsRef: tdOmsRecords
    });
    assert.deepEqual(withinAdmin.map(e => e.ticket), ['TK-1004', 'TK-1005']);

    // getActivePlazoFilter / setActivePlazoFilter
    assert.equal(viewMod.setActivePlazoFilter('overdue'), 'overdue');
    assert.equal(viewMod.getActivePlazoFilter(), 'overdue');
    assert.equal(viewMod.setActivePlazoFilter('invalid_val'), '');
    assert.equal(viewMod.getActivePlazoFilter(), '');
});

test('12. getScopedCompanyOmsRecords enforces strict contractor isolation and admin empresaFilter', () => {
    const tdOmsRecords = [
        { ticket: 'TK-1', empresa: 'ALFACO', sla: { pct: 120 } },
        { ticket: 'TK-2', empresa: 'alfaco', sla: { pct: 50 } },
        { ticket: 'TK-3', empresa: 'COBRA', sla: { pct: 90 } },
        { ticket: 'TK-4', empresa: 'DELCROSA', sla: { pct: 30 } }
    ];

    // ALFACO solo ve registros ALFACO e ignora empresaFilter
    const alfaco = viewMod.getScopedCompanyOmsRecords({
        tdOmsRecordsRef: tdOmsRecords,
        role: 'contractor',
        assignedContractor: 'ALFACO',
        empresaFilter: 'COBRA'
    });
    assert.deepEqual(alfaco.map(r => r.ticket), ['TK-1', 'TK-2']);

    // Contratista sin empresa o con "*" no ve nada
    assert.deepEqual(
        viewMod.getScopedCompanyOmsRecords({
            tdOmsRecordsRef: tdOmsRecords,
            role: 'contractor',
            assignedContractor: '*'
        }),
        []
    );
    assert.deepEqual(
        viewMod.getScopedCompanyOmsRecords({
            tdOmsRecordsRef: tdOmsRecords,
            role: 'contractor',
            assignedContractor: ''
        }),
        []
    );

    // Admin ve todos o filtra por empresaFilter
    const adminAll = viewMod.getScopedCompanyOmsRecords({
        tdOmsRecordsRef: tdOmsRecords,
        role: 'admin',
        assignedContractor: '*'
    });
    assert.equal(adminAll.length, 4);

    const adminAllExplicit = viewMod.getScopedCompanyOmsRecords({
        tdOmsRecordsRef: tdOmsRecords,
        role: 'admin',
        empresaFilter: 'ALL'
    });
    assert.equal(adminAllExplicit.length, 4);

    const adminCobra = viewMod.getScopedCompanyOmsRecords({
        tdOmsRecordsRef: tdOmsRecords,
        role: 'admin',
        empresaFilter: 'COBRA'
    });
    assert.deepEqual(adminCobra.map(r => r.ticket), ['TK-3']);
});

function createMockSelect() {
    let html = '';
    let currentValue = '';
    let options = [];
    const listeners = {};
    return {
        style: {},
        get options() {
            return options;
        },
        get innerHTML() {
            return html;
        },
        set innerHTML(val) {
            html = String(val || '');
            options = [];
            const re = /<option\s+value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;
            let m;
            while ((m = re.exec(html)) !== null) {
                options.push({ value: m[1], textContent: m[2] });
            }
            if (!options.some(o => o.value === currentValue)) {
                currentValue = options.length > 0 ? options[0].value : '';
            }
        },
        get value() {
            return currentValue;
        },
        set value(val) {
            const str = String(val === null || val === undefined ? '' : val);
            if (options.length === 0 || options.some(o => o.value === str)) {
                currentValue = str;
            } else {
                currentValue = '';
            }
        },
        addEventListener(type, fn) {
            if (!listeners[type]) listeners[type] = [];
            listeners[type].push(fn);
        },
        dispatch(type, ev = {}) {
            (listeners[type] || []).forEach(fn => fn(ev));
        }
    };
}

function createMockElement() {
    const listeners = {};
    return {
        style: {},
        innerHTML: '',
        textContent: '',
        value: '',
        dataset: {},
        addEventListener(type, fn) {
            if (!listeners[type]) listeners[type] = [];
            listeners[type].push(fn);
        },
        dispatch(type, ev = {}) {
            (listeners[type] || []).forEach(fn => fn(ev));
        }
    };
}

function setupMockContratistaDom({ role = 'contractor', assignedContractor = 'ALFACO', recordsMap = new Map(), canEdit = true, closedTickets = new Set(), chartsMgr = null } = {}) {
    const elements = {
        contratistaOverlay: createMockElement(),
        inputContratistaSearch: createMockElement(),
        selectContratistaEstado: createMockSelect(),
        selectContratistaTecnico: createMockSelect(),
        selectContratistaEmpresa: createMockSelect(),
        contratistaEmpresaFilterWrap: createMockElement(),
        contratistaWorkloadGrid: createMockElement(),
        contratistaWorkloadSection: createMockElement(),
        contratistaActiveChartFilterBar: createMockElement(),
        contratistaChartsGrid: createMockElement(),
        contrKpiTotal: createMockElement(),
        contrKpiEnCurso: createMockElement(),
        contrKpiEjecutados: createMockElement(),
        contrKpiConDescargo: createMockElement(),
        contratistaFilteredCount: createMockElement(),
        contratistaTableBody: createMockElement(),
        btnExportContratistaCsv: createMockElement(),
        btnCopyContratistaWhatsapp: createMockElement(),
        btnCopyContratistaTable: createMockElement()
    };

    const calls = {
        saveRoute: [],
        deleteLog: [],
        showMapView: 0,
        navigateTicket: []
    };

    const svc = {
        canEditContractorSupervision: () => canEdit,
        isTicketClosedForContractor: (tk) => closedTickets.has(String(tk || '').toUpperCase()),
        saveContractorRouteOrder: (updates) => {
            calls.saveRoute.push(updates);
            return Promise.resolve(true);
        },
        deleteContractorLog: (tk) => {
            calls.deleteLog.push(tk);
            return Promise.resolve(true);
        }
    };

    const prevWindow = global.window;
    const prevDocument = global.document;
    const prevSessionStorage = global.sessionStorage;
    const prevConfirm = global.confirm;

    const storageData = {
        oms_user_role: role,
        oms_assigned_contractor: assignedContractor
    };

    global.sessionStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null)
    };
    global.document = {
        getElementById: (id) => elements[id] || null
    };
    global.window = {
        contractorRecordsMap: recordsMap,
        ContractorSupervisionService: svc,
        ContractorChartsManager: chartsMgr,
        showMapView: () => { calls.showMapView++; },
        navigateToTicketOnMap: (tk) => { calls.navigateTicket.push(tk); }
    };

    const restore = () => {
        if (prevWindow === undefined) delete global.window; else global.window = prevWindow;
        if (prevDocument === undefined) delete global.document; else global.document = prevDocument;
        if (prevSessionStorage === undefined) delete global.sessionStorage; else global.sessionStorage = prevSessionStorage;
        if (prevConfirm === undefined) delete global.confirm; else global.confirm = prevConfirm;
    };

    return { elements, calls, svc, restore };
}

test('13. Category cross-filtering (CAT_EN_CURSO, IMPEDIDO, DERIVADO, CAT_CERRADO) and syncEstadoSelectOptions grouped options', () => {
    assert.equal(viewMod.CAT_EN_CURSO, '__CAT_EN_CURSO__');
    assert.equal(viewMod.CAT_PENDIENTE_OMS, '__CAT_PENDIENTE_OMS__');
    assert.equal(viewMod.CAT_CERRADO, '__CAT_CERRADO__');

    const recordsMap = buildSampleRecordsMap();
    recordsMap.set('tk-1006', {
        latest: {
            fecha: '2026-12-02 12:30:00',
            ticket: 'TK-1006',
            empresa: 'COBRA',
            estado: 'EN SITIO',
            tecnico: 'MARIO DIAZ'
        },
        history: []
    });
    recordsMap.set('tk-1007', {
        latest: {
            fecha: '2026-12-02 12:40:00',
            ticket: 'TK-1007',
            empresa: 'ALFACO',
            estado: 'DERIVADO',
            tecnico: 'LUIS RAMOS'
        },
        history: []
    });
    recordsMap.set('tk-1008', {
        latest: {
            fecha: '2026-12-02 12:50:00',
            ticket: 'TK-1008',
            empresa: 'ALFACO',
            estado: 'C.CAMPO',
            tecnico: 'ANA TORRES'
        },
        history: []
    });

    // CAT_EN_CURSO y 'EN_CURSO' coinciden con EN CAMINO, EN EJECUCION, EN SITIO
    const enCursoByCat = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: viewMod.CAT_EN_CURSO
    });
    assert.deepEqual(enCursoByCat.map(r => r.ticket), ['TK-1006', 'TK-1003', 'TK-1001']);

    const enCursoByChartKey = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: 'EN_CURSO'
    });
    assert.deepEqual(enCursoByChartKey.map(r => r.ticket), ['TK-1006', 'TK-1003', 'TK-1001']);

    // IMPEDIDO y DERIVADO se filtran naturalmente por separado (sin categoría Alerta)
    const impedidoOnly = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: 'IMPEDIDO'
    });
    assert.deepEqual(impedidoOnly.map(r => r.ticket), ['TK-1005']);

    const derivadoOnly = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: 'DERIVADO'
    });
    assert.deepEqual(derivadoOnly.map(r => r.ticket), ['TK-1007']);

    // CAT_CERRADO y 'CERRADO' coinciden con EJECUTADO, C. CAMPO, C.CAMPO
    const cerradoByCat = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: viewMod.CAT_CERRADO
    });
    assert.deepEqual(cerradoByCat.map(r => r.ticket), ['TK-1008', 'TK-1004', 'TK-1002']);

    const cerradoByKey = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'admin',
        estadoFilter: 'CERRADO'
    });
    assert.deepEqual(cerradoByKey.map(r => r.ticket), ['TK-1008', 'TK-1004', 'TK-1002']);

    // syncEstadoSelectOptions solo incluye las categorías presentes
    const sel = createMockSelect();
    viewMod.syncEstadoSelectOptions(sel, ['EN CAMINO', 'PENDIENTE']);
    assert.ok(sel.innerHTML.includes('<option value="">Todos los estados</option>'));
    assert.ok(sel.innerHTML.includes('<option value="__CAT_EN_CURSO__">⚡ En curso (Camino / Ejecución)</option>'));
    assert.ok(!sel.innerHTML.includes('__CAT_ALERTA__'));
    assert.ok(!sel.innerHTML.includes('__CAT_CERRADO__'));

    sel.value = '__CAT_EN_CURSO__';
    viewMod.syncEstadoSelectOptions(sel, ['EN SITIO', 'IMPEDIDO', 'C. CAMPO']);
    assert.equal(sel.value, '__CAT_EN_CURSO__');
    assert.ok(!sel.innerHTML.includes('__CAT_ALERTA__'));
    assert.ok(!sel.innerHTML.includes('__CAT_CERRADO__'));
    assert.ok(sel.innerHTML.includes('<option value="IMPEDIDO">IMPEDIDO</option>'));
    assert.ok(sel.innerHTML.includes('<option value="C. CAMPO">C. CAMPO</option>'));
});

test('14. handleChartFilterSelect maps chart categories to selectContratistaEstado and syncs activeFilters.estado back to chart keys', () => {
    const recordsMap = buildSampleRecordsMap();
    let lastChartArgs = null;
    const chartsMgr = {
        initChartsCollapseToggle: () => {},
        renderContractorCharts: (args) => { lastChartArgs = args; }
    };

    const env = setupMockContratistaDom({
        role: 'admin',
        assignedContractor: '*',
        recordsMap,
        chartsMgr
    });

    try {
        viewMod.renderContratistaView();
        assert.equal(env.elements.selectContratistaEstado.value, '');
        assert.equal(lastChartArgs.activeFilters.estado, '');

        // Toggle EN_CURSO ON -> select toma __CAT_EN_CURSO__ y el gráfico recibe 'EN_CURSO'
        viewMod.handleChartFilterSelect({ type: 'estado', value: 'EN_CURSO' });
        assert.equal(env.elements.selectContratistaEstado.value, viewMod.CAT_EN_CURSO);
        assert.equal(lastChartArgs.activeFilters.estado, 'EN_CURSO');

        // Toggle EN_CURSO OFF -> limpia el select
        viewMod.handleChartFilterSelect({ type: 'estado', value: 'EN_CURSO' });
        assert.equal(env.elements.selectContratistaEstado.value, '');
        assert.equal(lastChartArgs.activeFilters.estado, '');

        // Toggle IMPEDIDO y luego CERRADO
        viewMod.handleChartFilterSelect({ type: 'estado', value: 'IMPEDIDO' });
        assert.equal(env.elements.selectContratistaEstado.value, 'IMPEDIDO');
        assert.equal(lastChartArgs.activeFilters.estado, 'IMPEDIDO');

        viewMod.handleChartFilterSelect({ type: 'estado', value: 'CERRADO' });
        assert.ok(['EJECUTADO', 'C. CAMPO', 'C.CAMPO'].includes(env.elements.selectContratistaEstado.value));
        assert.equal(lastChartArgs.activeFilters.estado, 'CERRADO');

        // SIN_TOMAR limpia el filtro de estado
        viewMod.handleChartFilterSelect({ type: 'estado', value: 'SIN_TOMAR' });
        assert.equal(env.elements.selectContratistaEstado.value, '');

        // tecnico_estado con categoría EN_CURSO activa ambos y al repetir los limpia
        viewMod.handleChartFilterSelect({ type: 'tecnico_estado', value: 'MARIO DIAZ', estado: 'EN_CURSO' });
        assert.equal(env.elements.selectContratistaTecnico.value, 'MARIO DIAZ');
        assert.equal(env.elements.selectContratistaEstado.value, viewMod.CAT_EN_CURSO);
        assert.equal(lastChartArgs.activeFilters.estado, 'EN_CURSO');

        viewMod.handleChartFilterSelect({ type: 'tecnico_estado', value: 'MARIO DIAZ', estado: 'EN_CURSO' });
        assert.equal(env.elements.selectContratistaTecnico.value, '');
        assert.equal(env.elements.selectContratistaEstado.value, '');
    } finally {
        env.restore();
    }
});

test('15. parseOrdenRuta, route order sorting in getVisibleContractorEntries, and reorderContractorRouteEntries', () => {
    assert.equal(viewMod.parseOrdenRuta(1), 1);
    assert.equal(viewMod.parseOrdenRuta('3'), 3);
    assert.equal(viewMod.parseOrdenRuta(0), null);
    assert.equal(viewMod.parseOrdenRuta(-2), null);
    assert.equal(viewMod.parseOrdenRuta(''), null);
    assert.equal(viewMod.parseOrdenRuta(null), null);
    assert.equal(viewMod.parseOrdenRuta('abc'), null);

    const recordsMap = buildSampleRecordsMap();
    // Asignar ruta 2 a TK-1001 (09:15) y ruta 1 a TK-1002 (11:45); TK-1004 (12:10) queda sin ruta
    recordsMap.get('tk-1001').latest.ordenRuta = 2;
    recordsMap.get('tk-1002').latest.ordenRuta = 1;

    const sortedAlfaco = viewMod.getVisibleContractorEntries({
        recordsMap,
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.deepEqual(
        sortedAlfaco.map(r => r.ticket),
        ['TK-1002', 'TK-1001', 'TK-1004'],
        'Routed tickets should appear first in ascending ordenRuta, followed by unrouted by fecha desc'
    );

    // Reordenamiento puro acotado al mismo técnico y renumeración secuencial 1..K
    const mixedEntries = [
        { ticket: 'TK-A1', tecnico: 'VILLEJAS', ordenRuta: 1 },
        { ticket: 'TK-B1', tecnico: 'OTRO TEC', ordenRuta: 1 },
        { ticket: 'TK-A2', tecnico: 'VILLEJAS', ordenRuta: 2 },
        { ticket: 'TK-A3', tecnico: 'VILLEJAS', ordenRuta: null }
    ];

    const moveUp = viewMod.reorderContractorRouteEntries(mixedEntries, 'TK-A3', -1);
    assert.deepEqual(moveUp, [
        { ticket: 'TK-A1', ordenRuta: 1 },
        { ticket: 'TK-A3', ordenRuta: 2 },
        { ticket: 'TK-A2', ordenRuta: 3 }
    ]);

    const moveDown = viewMod.reorderContractorRouteEntries(mixedEntries, 'TK-A1', 1);
    assert.deepEqual(moveDown, [
        { ticket: 'TK-A2', ordenRuta: 1 },
        { ticket: 'TK-A1', ordenRuta: 2 },
        { ticket: 'TK-A3', ordenRuta: 3 }
    ]);

    // En los bordes no debe generar cambios
    assert.deepEqual(viewMod.reorderContractorRouteEntries(mixedEntries, 'TK-A1', -1), []);
    assert.deepEqual(viewMod.reorderContractorRouteEntries(mixedEntries, 'TK-A3', 1), []);
});

test('16. renderContratistaView renders 14 columns, inline route controls, map focus link, delete button, and delegated events', () => {
    const recordsMap = new Map();
    recordsMap.set('tk-2001', {
        latest: {
            fecha: '2026-12-02 10:00:00',
            ticket: 'TK-2001',
            odm: 'ODM-1',
            empresa: 'ALFACO',
            estado: 'PENDIENTE',
            tecnico: 'CARLOS PEREZ',
            ordenRuta: 1,
            sed: 'S1',
            suministro: '111'
        },
        history: []
    });
    recordsMap.set('tk-2002', {
        latest: {
            fecha: '2026-12-02 11:00:00',
            ticket: 'TK-2002',
            odm: 'ODM-2',
            empresa: 'ALFACO',
            estado: 'EN CAMINO',
            tecnico: 'CARLOS PEREZ',
            ordenRuta: 2,
            sed: 'S2',
            suministro: '222'
        },
        history: []
    });
    recordsMap.set('tk-2003', {
        latest: {
            fecha: '2026-12-02 12:00:00',
            ticket: 'TK-2003',
            odm: 'ODM-3',
            empresa: 'ALFACO',
            estado: 'EJECUTADO',
            tecnico: 'CARLOS PEREZ',
            ordenRuta: 3,
            codigo: 'C1',
            descargo: 'Cerrado ok',
            sed: 'S3',
            suministro: '333'
        },
        history: []
    });

    const env = setupMockContratistaDom({
        role: 'contractor',
        assignedContractor: 'ALFACO',
        recordsMap,
        canEdit: true,
        closedTickets: new Set(['TK-2003'])
    });

    try {
        // Estado vacío usa colspan="14"
        env.elements.inputContratistaSearch.value = 'NO_MATCH_XYZ';
        viewMod.renderContratistaView();
        assert.ok(env.elements.contratistaTableBody.innerHTML.includes('colspan="14"'));

        // Render normal con 3 filas y 14 celdas por fila
        env.elements.inputContratistaSearch.value = '';
        viewMod.renderContratistaView();
        const html = env.elements.contratistaTableBody.innerHTML;
        const tdCount = (html.match(/<td\b/g) || []).length;
        assert.equal(tdCount, 14 * 3, 'Each of the 3 rows must render exactly 14 <td> cells');

        // Botón de enfoque en mapa en celda Ticket
        assert.ok(html.includes('class="td-ticket-link contr-ticket-map-btn" data-focus-ticket="TK-2001"'));

        // Controles inline de ruta para filas editables abiertas, y badge solo lectura para fila cerrada
        assert.ok(html.includes('class="contr-route-input" data-route-ticket="TK-2001" value="1"'));
        assert.ok(html.includes('data-route-move="-1" data-route-ticket="TK-2001"'));
        assert.ok(html.includes('data-route-move="1" data-route-ticket="TK-2001"'));
        assert.ok(!html.includes('class="contr-route-input" data-route-ticket="TK-2003"'));
        assert.ok(html.includes('<span class="contr-route-badge">#3</span>'));

        // Botón eliminar visible en abiertas para contratista, pero NO en cerradas
        assert.ok(html.includes('data-delete-contractor-ticket="TK-2001"'));
        assert.ok(!html.includes('data-delete-contractor-ticket="TK-2003"'));

        // Evento delegado 1: change en input[data-route-ticket]
        const routeInputEl = {
            value: '5',
            getAttribute: (k) => (k === 'data-route-ticket' ? 'TK-2001' : null),
            closest: (sel) => (sel === 'input[data-route-ticket]' ? routeInputEl : null)
        };
        env.elements.contratistaTableBody.dispatch('change', { target: routeInputEl });
        assert.deepEqual(env.calls.saveRoute[0], [{ ticket: 'TK-2001', ordenRuta: 5 }]);

        // Evento delegado 2: click en button[data-route-move]
        const moveBtnEl = {
            getAttribute: (k) => (k === 'data-route-ticket' ? 'TK-2002' : (k === 'data-route-move' ? '-1' : null)),
            closest: (sel) => (sel === 'button[data-route-move]' ? moveBtnEl : null)
        };
        env.elements.contratistaTableBody.dispatch('click', { target: moveBtnEl });
        assert.deepEqual(env.calls.saveRoute[1], [
            { ticket: 'TK-2002', ordenRuta: 1 },
            { ticket: 'TK-2001', ordenRuta: 2 },
            { ticket: 'TK-2003', ordenRuta: 3 }
        ]);

        // Evento delegado 3: click en button[data-delete-contractor-ticket] con confirm
        let confirmMsg = '';
        global.confirm = (msg) => { confirmMsg = msg; return true; };
        const delBtnEl = {
            getAttribute: (k) => (k === 'data-delete-contractor-ticket' ? 'TK-2001' : null),
            closest: (sel) => (sel === 'button[data-delete-contractor-ticket]' ? delBtnEl : null)
        };
        env.elements.contratistaTableBody.dispatch('click', { target: delBtnEl });
        assert.ok(confirmMsg.includes('#TK-2001'));
        assert.deepEqual(env.calls.deleteLog, ['TK-2001']);

        // Evento delegado 4: click en button[data-focus-ticket]
        const focusBtnEl = {
            getAttribute: (k) => (k === 'data-focus-ticket' ? 'TK-2002' : null),
            closest: (sel) => (sel === 'button[data-focus-ticket]' ? focusBtnEl : null)
        };
        env.elements.contratistaTableBody.dispatch('click', { target: focusBtnEl });
        assert.equal(env.calls.showMapView, 1);
        assert.deepEqual(env.calls.navigateTicket, ['TK-2002']);
    } finally {
        env.restore();
    }

    // Admin puede eliminar incluso registros cerrados
    const adminEnv = setupMockContratistaDom({
        role: 'admin',
        assignedContractor: '*',
        recordsMap,
        canEdit: false,
        closedTickets: new Set(['TK-2003'])
    });
    try {
        viewMod.renderContratistaView();
        assert.ok(adminEnv.elements.contratistaTableBody.innerHTML.includes('data-delete-contractor-ticket="TK-2003"'));
    } finally {
        adminEnv.restore();
    }
});

test('17. buildContratistaMultiStopMapsUrl and routed WhatsApp dispatch with multi-stop footer', () => {
    const mapLocations = [
        { ticket: 'TK-1', direccion: 'Av. Uno 100', distrito: 'Lince', lat: -12.080001, lon: -77.030001 },
        { ticket: 'TK-2', direccion: 'Av. Dos 200', distrito: 'Lince', lat: -12.080001, lon: -77.030001 }, // duplicada consecutiva con TK-1
        { ticket: 'TK-3', direccion: 'Av. Tres 300', distrito: 'San Isidro', lat: -12.0955, lon: -77.0211 },
        { ticket: 'TK-4', direccion: 'Av. Cuatro 400', distrito: 'Miraflores', lat: -12.1212, lon: -77.0303 }
    ];

    // Menos de 2 paradas únicas devuelve vacío
    assert.equal(
        viewMod.buildContratistaMultiStopMapsUrl([{ ticket: 'TK-1' }, { ticket: 'TK-2' }], { mapLocations }),
        ''
    );

    // 2..10 paradas deduplicando consecutivas idénticas
    const multiUrl = viewMod.buildContratistaMultiStopMapsUrl(
        [{ ticket: 'TK-1' }, { ticket: 'TK-2' }, { ticket: 'TK-3' }, { ticket: 'TK-4' }],
        { mapLocations }
    );
    assert.equal(
        multiUrl,
        'https://www.google.com/maps/dir/-12.080001,-77.030001/-12.095500,-77.021100/-12.121200,-77.030300'
    );

    // Más de 10 paradas devuelve vacío
    const elevenLocs = Array.from({ length: 11 }, (_, i) => ({
        ticket: `TK-M${i + 1}`,
        lat: -12.01 - i * 0.01,
        lon: -77.01 - i * 0.01
    }));
    assert.equal(
        viewMod.buildContratistaMultiStopMapsUrl(
            elevenLocs.map(l => ({ ticket: l.ticket })),
            { mapLocations: elevenLocs }
        ),
        ''
    );

    // WhatsApp ordena por ordenRuta ascendente, conserva orden relativo del resto e incluye pie multi-parada
    const dispatchEntries = [
        { ticket: 'TK-4', odm: 'ODM-4', estado: 'PENDIENTE', tecnico: 'VILLEJAS', suministro: 'S4', sed: 'D4' },
        { ticket: 'TK-3', odm: 'ODM-3', estado: 'PENDIENTE', tecnico: 'VILLEJAS', suministro: 'S3', sed: 'D3', ordenRuta: 2 },
        { ticket: 'TK-1', odm: 'ODM-1', estado: 'PENDIENTE', tecnico: 'VILLEJAS', suministro: 'S1', sed: 'D1', ordenRuta: 1 }
    ];

    const msg = viewMod.buildContratistaWhatsappDispatch(dispatchEntries, {
        tecnicoFilter: 'VILLEJAS',
        estadoFilter: 'PENDIENTE',
        mapLocations
    });

    const idxTk1 = msg.indexOf('OMS TK-1');
    const idxTk3 = msg.indexOf('OMS TK-3');
    const idxTk4 = msg.indexOf('OMS TK-4');
    assert.ok(idxTk1 > -1 && idxTk3 > idxTk1 && idxTk4 > idxTk3, 'Blocks must be ordered TK-1 (Ruta #1), TK-3 (Ruta #2), then unrouted TK-4');
    assert.ok(msg.includes('*1. OMS TK-1* | ODM: ODM-1 *(Ruta #1)*'));
    assert.ok(msg.includes('*2. OMS TK-3* | ODM: ODM-3 *(Ruta #2)*'));
    assert.ok(msg.includes('*3. OMS TK-4* | ODM: ODM-4'));
    assert.ok(msg.includes('🧭 *Ruta completa (3 paradas):*\nhttps://www.google.com/maps/dir/-12.080001,-77.030001/-12.095500,-77.021100/-12.121200,-77.030300'));
});

test('18. Closed outside daily export: HTML button, enriched outsideTicketsList, Excel/CSV builders, and XLSX write', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sectionStart = html.indexOf('id="contratistaClosedOutsideSection"');
    assert.ok(sectionStart > -1, 'contratistaClosedOutsideSection must exist in index.html');
    const sectionEnd = html.indexOf('</section>', sectionStart);
    const sectionHtml = html.slice(sectionStart, sectionEnd);
    assert.ok(sectionHtml.includes('id="btnExportClosedOutsideXlsx"'), 'Export Excel button must be inside contratistaClosedOutsideSection');

    const chartsMgr = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));
    const closureData = chartsMgr.buildFsmVsOutsideClosureData({
        targetDate: '2026-12-09',
        role: 'contractor',
        assignedContractor: 'ALFACO',
        ejecutadosRecords: [
            { Ticket: '2600276334', Empresa: 'ALFACO', 'Hora de restauración': '2026-12-09 23:50:00' }
        ],
        cierreOmsRows: [
            {
                Fecha_Registro: '2026-12-09 23:51:11',
                Ticket: '2600276334',
                ODM: '600398730',
                Empresa: 'ALFACO',
                Estado: 'EJECUTADO',
                Tecnico: 'HIDALGO IZQUIERDO',
                Codigo: 'RED03',
                Hora_Inicio: '08/12/2026 12:13:14',
                Hora_Restauracion: '2026-12-09 23:50',
                Descargo: 'SE REPARÓ CABLE SECCIONADO',
                SED: '13403a',
                Suministro: '2622185',
                Intervalo: '24-36h>',
                Usuario: 'ALFACO'
            }
        ]
    });

    assert.equal(closureData.outsideTicketsList.length, 1);
    const item = closureData.outsideTicketsList[0];
    assert.equal(item.horaInicio, '08/12/2026 12:13:14');
    assert.equal(item.sed, '13403A');
    assert.equal(item.suministro, '2622185');
    assert.equal(item.intervalo, '24-36h>');
    assert.equal(item.usuario, 'ALFACO');

    const excelRows = viewMod.buildClosedOutsideExcelRows(closureData.outsideTicketsList);
    assert.equal(excelRows.length, 1);
    const expectedCols = [
        'Fecha Registro', 'Ticket', 'ODM', 'Empresa', 'Estado', 'Estado OMS',
        'Técnico (JC)', 'Código', 'Hora Inicio', 'Hora Restauración',
        'Descargo', 'SED', 'Suministro', 'Intervalo', 'Usuario'
    ];
    assert.deepEqual(Object.keys(excelRows[0]), expectedCols);
    assert.equal(excelRows[0]['Estado OMS'], 'Confirmado OMS');
    assert.equal(excelRows[0]['SED'], '13403A');

    const csv = viewMod.buildClosedOutsideCsvContent(closureData.outsideTicketsList);
    assert.ok(csv.startsWith('\uFEFFFecha Registro,Ticket,ODM,Empresa,Estado,Estado OMS'));
    assert.ok(csv.includes('2600276334'));
    assert.ok(csv.includes('13403A'));

    assert.equal(await viewMod.exportClosedOutsideXlsx([], '2026-12-09'), false);

    const prevXlsx = globalThis.XLSX;
    const prevAlert = globalThis.alert;
    let writtenFilename = '';
    let appendedSheetName = '';
    let sheetCols = null;
    try {
        globalThis.alert = () => {};
        globalThis.XLSX = {
            utils: {
                json_to_sheet: (rows) => ({ _rows: rows }),
                book_new: () => ({}),
                book_append_sheet: (_wb, ws, name) => {
                    appendedSheetName = name;
                    sheetCols = ws['!cols'];
                }
            },
            writeFile: (_wb, filename) => {
                writtenFilename = filename;
            }
        };

        const ok = await viewMod.exportClosedOutsideXlsx(closureData.outsideTicketsList, '2026-12-09');
        assert.equal(ok, true);
        assert.equal(writtenFilename, 'cierres_contratista_2026-12-09.xlsx');
        assert.equal(appendedSheetName, 'Cerrados_2026-12-09');
        assert.equal(Array.isArray(sheetCols) && sheetCols.length, 15);
    } finally {
        if (prevXlsx === undefined) delete globalThis.XLSX;
        else globalThis.XLSX = prevXlsx;
        if (prevAlert === undefined) delete globalThis.alert;
        else globalThis.alert = prevAlert;
    }
});

test('19. buildFsmVsOutsideClosureData prioritizes valid Hora_Restauracion over Fecha_Registro and falls back on future typo years', () => {
    const chartsMgr = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));
    const cierreOmsRows = [
        {
            Ticket: 'TK-REST-09',
            Empresa: 'ALFACO',
            Estado: 'EJECUTADO',
            Tecnico: 'MANZANEDA',
            Hora_Restauracion: '2026-12-09 23:30',
            Fecha_Registro: '2026-12-10 01:33:20'
        },
        {
            Ticket: 'TK-TYPO-04',
            Empresa: 'ALFACO',
            Estado: 'EJECUTADO',
            Tecnico: 'VEGA',
            Hora_Restauracion: '2027-12-04 14:21',
            Fecha_Registro: '2026-12-04 15:14:58'
        }
    ];

    const res09 = chartsMgr.buildFsmVsOutsideClosureData({
        targetDate: '2026-12-09',
        role: 'contractor',
        assignedContractor: 'ALFACO',
        cierreOmsRows
    });
    assert.deepEqual(res09.outsideTicketsList.map(r => r.ticket), ['TK-REST-09']);

    const res10 = chartsMgr.buildFsmVsOutsideClosureData({
        targetDate: '2026-12-10',
        role: 'contractor',
        assignedContractor: 'ALFACO',
        cierreOmsRows
    });
    assert.deepEqual(res10.outsideTicketsList, []);

    const res04 = chartsMgr.buildFsmVsOutsideClosureData({
        targetDate: '2026-12-04',
        role: 'contractor',
        assignedContractor: 'ALFACO',
        cierreOmsRows
    });
    assert.deepEqual(res04.outsideTicketsList.map(r => r.ticket), ['TK-TYPO-04']);
});



