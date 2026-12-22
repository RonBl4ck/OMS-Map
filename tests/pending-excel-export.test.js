const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const DashboardManager = require(path.join(root, 'assets', 'js', 'components', 'dashboardManager.js'));

const EXPECTED_HEADERS = [
    'Ticket',
    'ODM',
    'Prioridad',
    'Estado',
    'Empresa',
    'Falla',
    'Técnico',
    'Hora de inicio',
    'Duración (h)',
    'Intervalo',
    'SLA Máx (h)',
    'Fecha Límite SLA',
    'ETR',
    'Tensión',
    'Zona',
    'SET',
    'Alimentador',
    'SED',
    'Alimentador BT',
    'Suministro',
    'Dirección',
    'Distrito',
    'Afectación',
    'Llamadas',
    'Origen de interrupción',
    'Fallas SED 7D',
    'Fallas Suministro 7D',
    'Latitud',
    'Longitud'
];

const FORBIDDEN_REDUNDANT_HEADERS = [
    'Tipo de Equipo probable de falla',
    'Objeto Técnico',
    'Falla ODM2',
    'Persona',
    'sed 2',
    'sed 3',
    'SED_CANONICA',
    'Coordenadas',
    'Fecha Iniciio',
    'día',
    'Hora Transcurrida',
    'HISTORIAL_SUMINISTRO_JSON',
    'FECHA_ACTUALIZACION_SISTEMA',
    'FECHA_ACTUALIZACION_ANTERIOR',
    'ES_NUEVO_CORTE',
    'Cadena'
];

test('buildCleanPendingExportRows: cura ticket 2600293773 a 29 columnas sin redundancias', () => {
    const raw = [{
        Ticket: '2600293773',
        ODM: '600428475',
        Prioridad: 'NORMAL',
        Estado: 'Escalado Activo',
        Estados: 'Pendiente',
        Empresa: 'LARI',
        'Tipo de Equipo probable de falla': 'SUMINISTRO',
        'Objeto Técnico': 'RED SUBTERRÁNEA',
        'Falla ODM2': 'red subterranea',
        Persona: 'JUAN PEREZ',
        Tecnico: 'ENRIQUE MELO',
        'Hora de inicio': '22/12/2026 09:59:19',
        'Fecha Iniciio': '2026-12-22 09:59:19',
        'día': '22-Dec',
        'Duración': '1.25',
        'Hora Transcurrida': '1',
        Intervalo: '0-4h>',
        SLA_MAX_HORAS: '4',
        FECHA_LIMITE_SLA: '22/12/2026 13:59:19',
        'Tiempo estimado de reposición (ETR)': '22/12 17:59',
        'Tensión': 'BT',
        Zona: 'Panamericana',
        SET: 'UNI',
        Alimentador: 'U-07',
        SED: '12274A',
        'sed 2': '99999Z',
        'sed 3': '88888Y',
        SED_CANONICA: '12274A',
        'Alimentador BT': 'FU_[12274A / 21]',
        Suministro: '2858721',
        'Dirección': 'JR. CASTILLA 718',
        Distrito: 'OTRO DISTRITO',
        Distrito2: 'SAN MARTIN DE PORRES',
        'Afectación': '1',
        Llamadas: '2',
        'Origen de interrupción': 'Avisos de Salesforce',
        Conteo_Fallas_SED_7D: '3',
        Conteo_Fallas_Suministro_7D: '1',
        Latitud: '-12.02363000',
        Longitud: '-77.05579400',
        Coordenadas: '-12.02363000,-77.05579400',
        Cadena: 'BT: 2600293773-REP. RED',
        HISTORIAL_SUMINISTRO_JSON: '{"dias":7,"items":[]}',
        FECHA_ACTUALIZACION_SISTEMA: '22/12/2026 10:35:22',
        FECHA_ACTUALIZACION_ANTERIOR: '22/12/2026 10:05:40',
        ES_NUEVO_CORTE: 'SI'
    }];

    const rows = DashboardManager.buildCleanPendingExportRows(raw);
    assert.equal(rows.length, 1);

    const row = rows[0];
    assert.deepEqual(Object.keys(row), EXPECTED_HEADERS);

    for (const forbidden of FORBIDDEN_REDUNDANT_HEADERS) {
        assert.equal(Object.prototype.hasOwnProperty.call(row, forbidden), false, `No debe incluir ${forbidden}`);
    }

    assert.equal(row['Falla'], 'RED SUBTERRANEA');
    assert.equal(row['Estado'], 'Pendiente');
    assert.equal(row['Distrito'], 'SAN MARTIN DE PORRES');
    assert.equal(row['Técnico'], 'ENRIQUE MELO');
    assert.equal(row['SED'], '12274A');
    assert.equal(row['Empresa'], 'LARI');
    assert.equal(row['Latitud'], '-12.02363000');
    assert.equal(row['Longitud'], '-77.05579400');
});

test('buildCleanPendingExportRows: usa fallbacks cuando faltan campos principales', () => {
    const raw = [{
        Ticket: '2600999999',
        'Falla ODM2': 'N/A',
        'Tipo de Equipo probable de falla': 'suministro',
        Estado: 'Creado',
        Estados: '',
        Persona: 'CARLOS RUIZ',
        Tecnico: '-',
        'sed 3': '54321B',
        'sed 2': '11111A',
        SED: 'N/A',
        Distrito: 'LIMA',
        Distrito2: 'nan',
        Latitud: '',
        Longitud: 'N/A',
        Coordenadas: '-12.0500, -77.0800'
    }];

    const [row] = DashboardManager.buildCleanPendingExportRows(raw);
    assert.equal(row['Falla'], 'SUMINISTRO');
    assert.equal(row['Estado'], 'Creado');
    assert.equal(row['Técnico'], 'CARLOS RUIZ');
    assert.equal(row['SED'], '54321B');
    assert.equal(row['Distrito'], 'LIMA');
    assert.equal(row['Latitud'], '-12.0500');
    assert.equal(row['Longitud'], '-77.0800');
});

test('buildCleanPendingExportRows: maneja entradas no-array y vacías', () => {
    assert.deepEqual(DashboardManager.buildCleanPendingExportRows(null), []);
    assert.deepEqual(DashboardManager.buildCleanPendingExportRows(undefined), []);
    assert.deepEqual(DashboardManager.buildCleanPendingExportRows([]), []);
});

test('20-dashboard.js: downloadPendingBase usa buildCleanPendingExportRows', () => {
    const code = fs.readFileSync(path.join(root, 'assets', 'js', '20-dashboard.js'), 'utf8');
    assert.match(code, /const\s+downloadPendingBase\s*=\s*\(\)\s*=>\s*\{[\s\S]*?buildCleanPendingExportRows\s*\(\s*rawData\s*\)/);
});
