'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MODULE_PATH = path.join(__dirname, '..', 'assets', 'js', '23-creacion-ordenes.js');

const {
    computeOrderCreationStats,
    matchDelayBucket,
    parseOrdenesJson,
    normalizeOrderRow
} = require(MODULE_PATH);

test('normalizeOrderRow normaliza columnas CSV de SEGUIMIENTO_CREACION_ODM', () => {
    const raw = {
        Ticket: '2600259791',
        Grupo_OMS: 'Ejecutado',
        Estado_OMS: 'Cerrado',
        Tipo_Falla_Reportada: 'SUMINISTRO',
        Prioridad: 'Riesgo de Vida',
        Alimentador: 'CH-21',
        Distrito: 'LOS OLIVOS',
        OMS_Inicio: '2026-11-27 14:25:00',
        Cant_ODMs: '2',
        Contrata_1ra_ODM: 'LARI',
        '1ra_ODM': '600371630',
        Min_1ra_ODM: '4.5',
        '2da_ODM': '600371631',
        Min_2da_ODM: '45.0',
        Ultima_ODM: '600371631',
        Min_Ultima_ODM: '45.0',
        Cambio_Contrata: 'SI',
        ordenes_json: JSON.stringify([
            { n: 1, o: '600371630', c: 'LARI', ea: 'CLOSED', eo: 'Reasignado', tp: 'Fallas', hr: 'ATE. MASIVO', tc: 'JUAN', cr: '2026-11-27 14:29:30', ma: 4.5, ms: null },
            { n: 2, o: '600371631', c: 'COBRA', ea: 'OPEN', eo: 'Asignado', tp: 'Renov.', hr: 'REP. RED', tc: 'nan', cr: '2026-11-27 15:10:00', ma: 45.0, ms: 40.5 }
        ]),
        FECHA_ACTUALIZACION_SISTEMA: '2026-11-27 16:00:00'
    };

    const row = normalizeOrderRow(raw);
    assert.equal(row.ticket, '2600259791');
    assert.equal(row.grupo, 'Ejecutado');
    assert.equal(row.estado, 'Cerrado');
    assert.equal(row.falla, 'SUMINISTRO');
    assert.equal(row.fecha, '2026-11-27');
    assert.equal(row.hora, 14);
    assert.equal(row.cantOdms, 2);
    assert.equal(row.contrata, 'LARI');
    assert.equal(row.min1, 4.5);
    assert.equal(row.min2, 45.0);
    assert.equal(row.minUlt, 45.0);
    assert.equal(row.cambioContrata, true);
    assert.equal(row.odms.length, 2);
    assert.equal(row.odms[1].tc, '');
    assert.equal(row.fechaActualizacion, '2026-11-27 16:00:00');

    // Python order_creation_service.py emite "SÍ" con tilde
    const rowAccented = normalizeOrderRow({ Ticket: '2600259792', Cambio_Contrata: 'SÍ' });
    assert.equal(rowAccented.cambioContrata, true);
    const rowNo = normalizeOrderRow({ Ticket: '2600259793', Cambio_Contrata: 'NO' });
    assert.equal(rowNo.cambioContrata, false);
});

test('parseOrdenesJson parsea JSON válido y retorna [] ante entrada vacía o malformada', () => {
    const valid = parseOrdenesJson('[{"n":1,"o":"6001","c":"COBRA","ea":"OPEN","eo":"Asignado","tp":"BT","hr":"ATE","tc":"PEPE","cr":"2026-11-27 08:05:00","ma":3.2,"ms":null}]');
    assert.equal(valid.length, 1);
    assert.equal(valid[0].o, '6001');
    assert.equal(valid[0].ma, 3.2);
    assert.equal(valid[0].ms, null);

    assert.deepEqual(parseOrdenesJson(''), []);
    assert.deepEqual(parseOrdenesJson(null), []);
    assert.deepEqual(parseOrdenesJson(undefined), []);
    assert.deepEqual(parseOrdenesJson('{malformed json'), []);
    assert.deepEqual(parseOrdenesJson('{"not":"an array"}'), []);
});

test('computeOrderCreationStats calcula mediana, promedio, P90, % <= 5m, > 30m, % Multi-ODM y mediana última ODM', () => {
    const rows = [
        normalizeOrderRow({ Ticket: 'T1', Cant_ODMs: 1, Min_1ra_ODM: 2, Min_Ultima_ODM: 2 }),
        normalizeOrderRow({ Ticket: 'T2', Cant_ODMs: 1, Min_1ra_ODM: 4, Min_Ultima_ODM: 4 }),
        normalizeOrderRow({ Ticket: 'T3', Cant_ODMs: 2, Min_1ra_ODM: 5, Min_Ultima_ODM: 40 }),
        normalizeOrderRow({ Ticket: 'T4', Cant_ODMs: 2, Min_1ra_ODM: 15, Min_Ultima_ODM: 100 }),
        normalizeOrderRow({ Ticket: 'T5', Cant_ODMs: 3, Min_1ra_ODM: 60, Min_Ultima_ODM: 200 }),
        normalizeOrderRow({ Ticket: 'T6', Cant_ODMs: 0, Min_1ra_ODM: '', Min_Ultima_ODM: '' })
    ];

    const stats = computeOrderCreationStats(rows);
    assert.equal(stats.total, 6);
    assert.equal(stats.withOdmCount, 5);
    assert.equal(stats.sinOdm, 1);
    // m1Values sorted: [2, 4, 5, 15, 60]
    assert.equal(stats.medianFirst, 5);
    assert.ok(Math.abs(stats.meanFirst - 17.2) < 1e-9);
    // P90 index = floor(0.9 * 4) = 3 -> 15
    assert.equal(stats.p90First, 15);
    // <= 5m: 2, 4, 5 -> 3 of 5 = 60%
    assert.equal(stats.enPlazoCount, 3);
    assert.ok(Math.abs(stats.enPlazoPct - 60) < 1e-9);
    // > 30m: 60 -> 1
    assert.equal(stats.over30Count, 1);
    // Multi-ODM: T3, T4, T5 -> 3 of 5 = 60%
    assert.equal(stats.multiCount, 3);
    assert.ok(Math.abs(stats.multiPct - 60) < 1e-9);
    // mUltValues for multi: [40, 100, 200] -> median = 100
    assert.equal(stats.medianLast, 100);
});

test('computeOrderCreationStats maneja conjunto vacío sin NaN', () => {
    const stats = computeOrderCreationStats([]);
    assert.equal(stats.total, 0);
    assert.equal(stats.withOdmCount, 0);
    assert.equal(stats.sinOdm, 0);
    assert.equal(stats.medianFirst, null);
    assert.equal(stats.meanFirst, null);
    assert.equal(stats.p90First, null);
    assert.equal(stats.enPlazoPct, 0);
    assert.equal(stats.over30Count, 0);
    assert.equal(stats.multiPct, 0);
    assert.equal(stats.medianLast, null);
});

test('matchDelayBucket evalúa rangos en modo 1RA', () => {
    const r2 = normalizeOrderRow({ Ticket: 'A', Cant_ODMs: 1, Min_1ra_ODM: 2.0 });
    const r5 = normalizeOrderRow({ Ticket: 'B', Cant_ODMs: 1, Min_1ra_ODM: 5.0 });
    const r15 = normalizeOrderRow({ Ticket: 'C', Cant_ODMs: 1, Min_1ra_ODM: 12.5 });
    const r30 = normalizeOrderRow({ Ticket: 'D', Cant_ODMs: 1, Min_1ra_ODM: 30.0 });
    const rOver = normalizeOrderRow({ Ticket: 'E', Cant_ODMs: 1, Min_1ra_ODM: 31.1 });
    const rSin = normalizeOrderRow({ Ticket: 'F', Cant_ODMs: 0, Min_1ra_ODM: '' });

    assert.equal(matchDelayBucket(r2, 'ALL', '1RA'), true);
    assert.equal(matchDelayBucket(r2, 'B2', '1RA'), true);
    assert.equal(matchDelayBucket(r2, 'B5', '1RA'), false);
    assert.equal(matchDelayBucket(r5, 'B5', '1RA'), true);
    assert.equal(matchDelayBucket(r15, 'B15', '1RA'), true);
    assert.equal(matchDelayBucket(r30, 'B30', '1RA'), true);
    assert.equal(matchDelayBucket(rOver, 'B30P', '1RA'), true);
    assert.equal(matchDelayBucket(rSin, 'SIN', '1RA'), true);
    assert.equal(matchDelayBucket(rSin, 'B2', '1RA'), false);
    assert.equal(matchDelayBucket(r2, 'SIN', '1RA'), false);
});

test('matchDelayBucket evalúa rangos en modo ULT (solo Multi-ODM)', () => {
    const single = normalizeOrderRow({ Ticket: 'S', Cant_ODMs: 1, Min_1ra_ODM: 10, Min_Ultima_ODM: 10 });
    const u30 = normalizeOrderRow({ Ticket: 'U1', Cant_ODMs: 2, Min_1ra_ODM: 2, Min_Ultima_ODM: 25 });
    const u60 = normalizeOrderRow({ Ticket: 'U2', Cant_ODMs: 2, Min_1ra_ODM: 2, Min_Ultima_ODM: 60 });
    const u180 = normalizeOrderRow({ Ticket: 'U3', Cant_ODMs: 2, Min_1ra_ODM: 2, Min_Ultima_ODM: 150 });
    const u360 = normalizeOrderRow({ Ticket: 'U4', Cant_ODMs: 3, Min_1ra_ODM: 2, Min_Ultima_ODM: 360 });
    const u360p = normalizeOrderRow({ Ticket: 'U5', Cant_ODMs: 2, Min_1ra_ODM: 2, Min_Ultima_ODM: 400 });

    assert.equal(matchDelayBucket(single, 'U30', 'ULT'), false);
    assert.equal(matchDelayBucket(u30, 'U30', 'ULT'), true);
    assert.equal(matchDelayBucket(u60, 'U60', 'ULT'), true);
    assert.equal(matchDelayBucket(u180, 'U180', 'ULT'), true);
    assert.equal(matchDelayBucket(u360, 'U360', 'ULT'), true);
    assert.equal(matchDelayBucket(u360p, 'U360P', 'ULT'), true);
    assert.equal(matchDelayBucket(u360p, 'U360', 'ULT'), false);
});

test('23-creacion-ordenes.js no contiene la palabra prohibida en código, etiquetas o comentarios', () => {
    const src = fs.readFileSync(MODULE_PATH, 'utf8');
    const forbidden = new RegExp('\\b' + 'S' + 'LA\\b', 'i');
    assert.equal(forbidden.test(src), false, 'Se encontró terminología prohibida en 23-creacion-ordenes.js');
});
