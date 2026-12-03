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
    assert.equal(workload[0].alerta, 1);
    assert.equal(workload[0].cerrado, 1);
    assert.equal(workload[0].telefono, '988777666');

    assert.equal(workload[1].key, 'CARLOS PEREZ');
    assert.equal(workload[1].total, 3);
    assert.equal(workload[1].pendiente, 1);
    assert.equal(workload[1].enCurso, 1);
    assert.equal(workload[1].alerta, 0);
    assert.equal(workload[1].cerrado, 1);
    assert.equal(workload[1].telefono, '999111222');
    assert.equal(workload[1].info, 'Móvil 01');

    assert.equal(workload[2].key, 'LUIS RAMOS');
    assert.equal(workload[2].total, 1);
    assert.equal(workload[2].alerta, 1);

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
