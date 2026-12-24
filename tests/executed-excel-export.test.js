const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const DashboardManager = require(path.join(root, 'assets', 'js', 'components', 'dashboardManager.js'));

test('buildEnrichedExecutedExportRows: enriquece ALFACO sin tecnico usando CIERRE_OMS sin normalizar e inserta Fuente_Tecnico despues de Tecnico', () => {
    const rows = [
        {
            Ticket: '2600286350',
            ODM: 'SIN ODM',
            Estado: 'Cierre Forzoso',
            Tecnico: 'Sin asignar',
            Empresa: 'ALFACO',
            Skill: 'Camión'
        }
    ];
    const cierreOms = [
        {
            Ticket: '2600286350',
            Empresa: 'ALFACO',
            Tecnico: '  PUYO SAMNY  '
        }
    ];

    const result = DashboardManager.buildEnrichedExecutedExportRows(rows, cierreOms);
    assert.equal(result.length, 1);
    assert.equal(result[0].Tecnico, 'PUYO SAMNY');
    assert.equal(result[0].Fuente_Tecnico, 'CIERRE_OMS');
    assert.equal(result[0].Empresa, 'ALFACO');
    assert.deepEqual(Object.keys(result[0]), ['Ticket', 'ODM', 'Estado', 'Tecnico', 'Fuente_Tecnico', 'Empresa', 'Skill']);
});

test('buildEnrichedExecutedExportRows: conserva tecnico FSM existente aunque exista en CIERRE_OMS', () => {
    const rows = [
        {
            Ticket: '2600294974',
            Estado: 'Cerrado',
            Tecnico: 'SAMMY PUYO',
            Empresa: 'ALFACO'
        }
    ];
    const cierreOms = [
        {
            Ticket: '2600294974',
            Empresa: 'ALFACO',
            Tecnico: 'PUYO SAMNY'
        }
    ];

    const result = DashboardManager.buildEnrichedExecutedExportRows(rows, cierreOms);
    assert.equal(result[0].Tecnico, 'SAMMY PUYO');
    assert.equal(result[0].Fuente_Tecnico, 'FSM');
});

test('buildEnrichedExecutedExportRows: NO enriquece filas que no son ALFACO (ej. COBRA)', () => {
    const rows = [
        {
            Ticket: '2600286350',
            Estado: 'Cierre Forzoso',
            Tecnico: 'Sin asignar',
            Empresa: 'COBRA'
        }
    ];
    const cierreOms = [
        {
            Ticket: '2600286350',
            Empresa: 'ALFACO',
            Tecnico: 'PUYO SAMNY'
        }
    ];

    const result = DashboardManager.buildEnrichedExecutedExportRows(rows, cierreOms);
    assert.equal(result[0].Tecnico, 'Sin asignar');
    assert.equal(result[0].Fuente_Tecnico, 'Sin asignar');
});

test('buildEnrichedExecutedExportRows: mantiene Sin asignar cuando ALFACO no tiene match en CIERRE_OMS', () => {
    const rows = [
        {
            Ticket: '2600999999',
            Estado: 'Cierre Forzoso',
            Tecnico: 'Sin asignar',
            Empresa: 'ALFACO'
        }
    ];

    const result = DashboardManager.buildEnrichedExecutedExportRows(rows, []);
    assert.equal(result[0].Tecnico, 'Sin asignar');
    assert.equal(result[0].Fuente_Tecnico, 'Sin asignar');
});

test('buildEnrichedExecutedExportRows: ignora registros de CIERRE_OMS de otra empresa o con tecnico vacio', () => {
    const rows = [
        { Ticket: '2600100001', Tecnico: 'Sin asignar', Empresa: 'ALFACO' },
        { Ticket: '2600100002', Tecnico: '', Empresa: 'ALFACO' }
    ];
    const cierreOms = [
        { Ticket: '2600100001', Empresa: 'COBRA', Tecnico: 'OTRO TEC' },
        { Ticket: '2600100002', Empresa: 'ALFACO', Tecnico: '   ' },
        { Ticket: '2600100002', Empresa: 'ALFACO', Tecnico: 'Sin asignar' }
    ];

    const result = DashboardManager.buildEnrichedExecutedExportRows(rows, cierreOms);
    assert.equal(result[0].Tecnico, 'Sin asignar');
    assert.equal(result[0].Fuente_Tecnico, 'Sin asignar');
    assert.equal(result[1].Tecnico, '');
    assert.equal(result[1].Fuente_Tecnico, 'Sin asignar');
});

test('buildEnrichedExecutedExportRows: NO muta el arreglo ni los objetos originales', () => {
    const originalRow = {
        Ticket: '2600286350',
        Tecnico: 'Sin asignar',
        Empresa: 'ALFACO'
    };
    const rows = [originalRow];
    const snapshot = JSON.stringify(rows);

    const result = DashboardManager.buildEnrichedExecutedExportRows(rows, [
        { Ticket: '2600286350', Empresa: 'ALFACO', Tecnico: 'PUYO SAMNY' }
    ]);

    assert.equal(JSON.stringify(rows), snapshot);
    assert.notEqual(result, rows);
    assert.notEqual(result[0], originalRow);
    assert.equal(Object.prototype.hasOwnProperty.call(originalRow, 'Fuente_Tecnico'), false);
    assert.equal(result[0].Tecnico, 'PUYO SAMNY');
    assert.equal(result[0].Fuente_Tecnico, 'CIERRE_OMS');
});
