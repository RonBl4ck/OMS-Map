import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(here, '..', 'assets', 'js', '40-tecnicos.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const context = { console };
vm.createContext(context);
vm.runInContext(`
${source}
globalThis.__techSecondsSinceLast = techSecondsSinceLast;
globalThis.__buildUnassignedTechRows = typeof buildUnassignedTechRows === 'function' ? buildUnassignedTechRows : undefined;
globalThis.__parseTechTickets = parseTechTickets;
`, context);

test('usa los segundos publicados por el backend como fuente de verdad', () => {
  const row = {
    'día': '2026-09-14',
    'Último trabajo': '2026-09-14T23:58:51',
    'Segundos desde último trabajo': '59469',
  };

  assert.equal(context.__techSecondsSinceLast(row), 59469);
});

test('buildUnassignedTechRows reconcilia 1:1 sin duplicar tickets ya asignados (incluyendo Cierre Forzoso con técnico)', () => {
  assert.equal(typeof context.__buildUnassignedTechRows, 'function', 'buildUnassignedTechRows debe existir');

  const baseTechRecords = [
    {
      'día': '2026-11-02',
      'Tecnico visible': 'Juan Pérez',
      Skill: 'Emergencia BT',
      Empresa: 'LARI',
      'Zona / SET': 'NORTE',
      'Estado de orden': 'Cerrado',
      'Primer trabajo': '2026-11-02T08:30:00',
      'Último trabajo': '2026-11-02T10:15:00',
      'Cantidad de trabajos': 2,
      'Segundos desde último trabajo': 1800,
      'Tickets_Detalle': JSON.stringify([
        { ticket: 'INC-1001', odm: 'ODM-1', estado: 'Cerrado' },
        { ticket: 'INC-1002', odm: 'ODM-2', estado: 'Cierre Forzoso' },
      ]),
    },
  ];

  const ejecutados = [
    // Ya presente en técnico real (Cerrado) -> NO debe duplicarse
    {
      Ticket: 'INC-1001',
      ODM: 'ODM-1',
      Empresa: 'LARI',
      Estado: 'Cerrado',
      'Hora de inicio': '02/11/2026 07:30:00',
      'Hora de restauración': '02/11/2026 08:30:00',
      Zona: 'NORTE',
      SED: 'S1001',
      Distrito: 'COMAS',
      'Tipo de falla': 'Acometida',
      Nota: 'Atendido por Juan',
    },
    // Ya presente en técnico real (Cierre Forzoso CON técnico) -> NO debe duplicarse
    {
      Ticket: 'INC-1002',
      ODM: 'ODM-2',
      Empresa: 'LARI',
      Estado: 'Cierre Forzoso',
      'Hora de inicio': '02/11/2026 09:00:00',
      'Hora de restauración': '02/11/2026 10:15:00',
      Zona: 'NORTE',
      SED: 'S1002',
      Distrito: 'COMAS',
      'Tipo de falla': 'Medidor',
      Nota: 'Cierre forzoso con técnico',
    },
    // Sin asignar - LARI día 2026-11-02 (Cierre Forzoso, más tarde)
    {
      Ticket: 'INC-2001',
      ODM: 'ODM-21',
      Empresa: 'LARI',
      Estado: 'Cierre Forzoso',
      'Hora de inicio': '02/11/2026 12:00:00',
      'Hora de restauración': '02/11/2026 14:30:00',
      Zona: 'SUR',
      SED: 'S2001',
      Distrito: 'LOS OLIVOS',
      'Tipo de falla': 'Falta de luz',
      Nota: 'Cierre forzoso sin técnico',
    },
    // Sin asignar - LARI día 2026-11-02 (Cerrado, más temprano) -> mismo (día, Empresa), debe consolidarse en UNA sola fila
    {
      Ticket: 'INC-2002',
      ODM: 'ODM-22',
      Empresa: 'LARI',
      Estado: 'Cerrado',
      'Hora de inicio': '02/11/2026 08:00:00',
      'Hora de restauración': '02/11/2026 09:15:00',
      Zona: 'SUR',
      SED: 'S2002',
      Distrito: 'INDEPENDENCIA',
      'Tipo de falla': 'Acometida',
      Nota: 'Cerrado en OMS',
    },
    // Sin asignar - DELCROSA día 2026-11-02 (solo Cierre Forzoso -> estado exacto, no Mixto)
    {
      Ticket: 'INC-3001',
      ODM: 'ODM-31',
      Contratista: 'DELCROSA',
      Estado: 'Cierre Forzoso',
      'Hora de inicio': '02/11/2026 15:00:00',
      'Hora de restauración': '02/11/2026 16:00:00',
      SET: 'SET-ESTE',
      SED: 'S3001',
      Distrito: 'SJL',
      'Tipo de falla': 'Poste',
      Nota: 'Sin técnico FSM',
    },
  ];

  const syntheticRows = context.__buildUnassignedTechRows(baseTechRecords, ejecutados);

  // Deben generarse exactamente 2 filas sintéticas: (2026-11-02, LARI) y (2026-11-02, DELCROSA)
  assert.equal(syntheticRows.length, 2);

  const lariRow = syntheticRows.find(r => r.Empresa === 'LARI');
  const delcrosaRow = syntheticRows.find(r => r.Empresa === 'DELCROSA');
  assert.ok(lariRow, 'Debe existir fila sintética para LARI');
  assert.ok(delcrosaRow, 'Debe existir fila sintética para DELCROSA');

  // Metadatos comunes de fila sintética
  assert.equal(lariRow['día'], '2026-11-02');
  assert.equal(lariRow['Tecnico visible'], 'Sin asignar');
  assert.equal(lariRow.Skill, 'Sin técnico FSM');
  assert.equal(lariRow.__isSynthetic, true);
  assert.equal(lariRow['Cantidad de trabajos'], 2);
  assert.equal(lariRow['Segundos desde último trabajo'], 0);
  assert.equal(lariRow['Zona / SET'], 'SUR');

  // Estado mixto cuando hay Cierre Forzoso + Cerrado en el mismo grupo
  assert.equal(lariRow['Estado de orden'], 'Mixto (OMS)');

  // Estado exacto cuando todos los tickets del grupo comparten el mismo estado
  assert.equal(delcrosaRow['Estado de orden'], 'Cierre Forzoso');
  assert.equal(delcrosaRow['Cantidad de trabajos'], 1);
  assert.equal(delcrosaRow['Zona / SET'], 'SET-ESTE');
  assert.equal(delcrosaRow.__isSynthetic, true);

  // Reconciliación 1:1 con ejecutados.length
  const totalReal = baseTechRecords.reduce((sum, r) => sum + Number(r['Cantidad de trabajos']), 0);
  const totalSynth = syntheticRows.reduce((sum, r) => sum + Number(r['Cantidad de trabajos']), 0);
  assert.equal(totalReal + totalSynth, ejecutados.length);

  // Primer trabajo y Último trabajo deben ser cronológicamente min y max
  const firstTime = new Date(lariRow['Primer trabajo']).getTime();
  const lastTime = new Date(lariRow['Último trabajo']).getTime();
  assert.ok(Number.isFinite(firstTime) && Number.isFinite(lastTime));
  assert.ok(firstTime < lastTime, 'Primer trabajo debe ser anterior a Último trabajo');
  assert.equal(new Date(lariRow['Primer trabajo']).getHours(), 9);
  assert.equal(new Date(lariRow['Primer trabajo']).getMinutes(), 15);
  assert.equal(new Date(lariRow['Último trabajo']).getHours(), 14);
  assert.equal(new Date(lariRow['Último trabajo']).getMinutes(), 30);

  // Tickets_Detalle es JSON válido con todos los campos requeridos y preserva estado individual
  const parsedTickets = JSON.parse(lariRow['Tickets_Detalle']);
  assert.equal(parsedTickets.length, 2);
  const t2001 = parsedTickets.find(t => t.ticket === 'INC-2001');
  const t2002 = parsedTickets.find(t => t.ticket === 'INC-2002');
  assert.ok(t2001 && t2002);
  assert.equal(t2001.estado, 'Cierre Forzoso');
  assert.equal(t2002.estado, 'Cerrado');
  for (const field of ['ticket', 'odm', 'tipo', 'sed', 'distrito', 'inicio', 'fin', 'duracion', 'estado', 'nota']) {
    assert.ok(Object.prototype.hasOwnProperty.call(t2001, field), `Debe incluir campo ${field}`);
  }
  assert.equal(t2001.odm, 'ODM-21');
  assert.equal(t2001.tipo, 'Falta de luz');
  assert.equal(t2001.sed, 'S2001');
  assert.equal(t2001.distrito, 'LOS OLIVOS');
  assert.equal(t2001.duracion, '2h 30m');
  assert.equal(t2001.nota, 'Cierre forzoso sin técnico');
});

test('buildUnassignedTechRows deduplica tickets repetidos en ejecutados y omite fechas inválidas', () => {
  const ejecutados = [
    {
      Ticket: 'INC-9001',
      Empresa: 'LARI',
      Estado: 'Restaurado',
      'Hora de restauración': '2026-11-03 10:00:00',
    },
    {
      Ticket: 'inc-9001', // Duplicado con distinta capitalización
      Empresa: 'LARI',
      Estado: 'Restaurado',
      'Hora de restauración': '2026-11-03 10:05:00',
    },
    {
      Ticket: 'INC-9002',
      Empresa: 'LARI',
      Estado: 'Cerrado',
      'Hora de restauración': 'fecha-invalida',
    },
  ];

  const rows = context.__buildUnassignedTechRows([], ejecutados);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]['Cantidad de trabajos'], 1);
  assert.equal(rows[0]['Estado de orden'], 'Restaurado');
});
