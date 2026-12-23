'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const GAS_SCRIPT_PATH = path.resolve(__dirname, '..', 'scripts', 'google-apps-script-accesos.gs');
const GAS_SOURCE = fs.readFileSync(GAS_SCRIPT_PATH, 'utf8');

function createMockSheet(name, initialRows = []) {
  const grid = initialRows.map((row) => row.slice());
  let frozenRows = 0;

  function ensureSize(maxRow, maxCol) {
    while (grid.length < maxRow) grid.push([]);
    for (let r = 0; r < grid.length; r++) {
      while (grid[r].length < maxCol) grid[r].push('');
    }
  }

  function getLastRow() {
    for (let r = grid.length - 1; r >= 0; r--) {
      if (grid[r].some((cell) => cell !== '' && cell !== null && cell !== undefined)) {
        return r + 1;
      }
    }
    return 0;
  }

  function getLastColumn() {
    let maxCol = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = grid[r].length - 1; c >= 0; c--) {
        if (grid[r][c] !== '' && grid[r][c] !== null && grid[r][c] !== undefined) {
          if (c + 1 > maxCol) maxCol = c + 1;
          break;
        }
      }
    }
    return maxCol;
  }

  function getRange(row, col, numRows = 1, numCols = 1) {
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const rowArr = [];
          const srcRow = grid[row - 1 + r] || [];
          for (let c = 0; c < numCols; c++) {
            const val = srcRow[col - 1 + c];
            rowArr.push(val === undefined ? '' : val);
          }
          out.push(rowArr);
        }
        return out;
      },
      setValues(values) {
        ensureSize(row - 1 + numRows, col - 1 + numCols);
        for (let r = 0; r < numRows; r++) {
          for (let c = 0; c < numCols; c++) {
            grid[row - 1 + r][col - 1 + c] = values[r][c];
          }
        }
      },
      clearContent() {
        for (let r = 0; r < numRows; r++) {
          if (!grid[row - 1 + r]) continue;
          for (let c = 0; c < numCols; c++) {
            if (col - 1 + c < grid[row - 1 + r].length) {
              grid[row - 1 + r][col - 1 + c] = '';
            }
          }
        }
      }
    };
  }

  return {
    getName: () => name,
    getLastRow,
    getLastColumn,
    getFrozenRows: () => frozenRows,
    setFrozenRows(n) {
      frozenRows = n;
    },
    getRange,
    getDataRange() {
      const lr = Math.max(getLastRow(), 1);
      const lc = Math.max(getLastColumn(), 1);
      return getRange(1, 1, lr, lc);
    },
    clearContents() {
      grid.length = 0;
    },
    appendRow(rowArr) {
      grid.push(rowArr.slice());
    },
    _dump() {
      const lr = getLastRow();
      const lc = getLastColumn();
      if (lr === 0 || lc === 0) return [];
      return getRange(1, 1, lr, lc).getValues();
    }
  };
}

function createMockSpreadsheet(id) {
  const sheets = new Map();
  return {
    id,
    getSheetByName(name) {
      return sheets.get(name) || null;
    },
    insertSheet(name) {
      const s = createMockSheet(name);
      sheets.set(name, s);
      return s;
    },
    _addSheet(name, rows) {
      const s = createMockSheet(name, rows);
      sheets.set(name, s);
      return s;
    }
  };
}

function createGasContext(options = {}) {
  const activeSs = createMockSpreadsheet('ACTIVE_SS_ID');
  const externalSpreadsheets = new Map();
  if (options.externalIds) {
    for (const id of options.externalIds) {
      externalSpreadsheets.set(id, createMockSpreadsheet(id));
    }
  }

  const openByIdCalls = [];
  const logs = [];
  const scriptProps = Object.assign({}, options.scriptProperties || {});

  let lockHeld = false;
  const lockMock = {
    tryLock() {
      lockHeld = true;
      return true;
    },
    hasLock() {
      return lockHeld;
    },
    releaseLock() {
      lockHeld = false;
    }
  };

  const sandbox = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => activeSs,
      openById(id) {
        openByIdCalls.push(id);
        if (!externalSpreadsheets.has(id)) {
          externalSpreadsheets.set(id, createMockSpreadsheet(id));
        }
        return externalSpreadsheets.get(id);
      }
    },
    LockService: {
      getScriptLock: () => lockMock
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty(key) {
          return Object.prototype.hasOwnProperty.call(scriptProps, key) ? scriptProps[key] : null;
        }
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          _text: text,
          _mime: null,
          setMimeType(m) {
            this._mime = m;
            return this;
          },
          getContent() {
            return this._text;
          }
        };
      }
    },
    Utilities: {
      formatDate(date) {
        const d = new Date(date.getTime() - 5 * 60 * 60 * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
      }
    },
    Logger: {
      log(msg) {
        logs.push(String(msg));
      }
    },
    Date,
    JSON,
    Math,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    parseInt,
    isNaN
  };

  vm.createContext(sandbox);
  vm.runInContext(GAS_SOURCE, sandbox, { filename: 'google-apps-script-accesos.gs' });

  return {
    ctx: sandbox,
    activeSs,
    externalSpreadsheets,
    openByIdCalls,
    logs
  };
}

function postJson(ctx, payload) {
  const res = ctx.doPost({
    postData: { contents: JSON.stringify(payload) }
  });
  return JSON.parse(res.getContent());
}

test('upsert_contractor_status inserts ticket with SED/Suministro/Intervalo, updates to EJECUTADO preserving metadata, maintains 1 row, appends Historial_JSON, and deduplicates', () => {
  const { ctx, activeSs } = createGasContext();

  // 1. Initial insert
  const insertRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      fechaActualizacion: '2026-12-02 10:00:00',
      ticket: 'INC-2026-001',
      odm: 'ODM-9001',
      empresa: 'alfaco',
      estado: 'EN EJECUCION',
      tecnico: 'Carlos Ruiz',
      sed: 's0412',
      suministro: '1234567',
      intervalo: '09:30 - 11:30',
      usuario: 'ALFACO_SUP'
    }
  });

  assert.equal(insertRes.success, true);
  assert.equal(insertRes.inserted, 1);
  assert.equal(insertRes.updated, 0);
  assert.equal(insertRes.skipped, 0);

  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  assert.ok(sheet, 'SEGUIMIENTO_CONTRATISTA sheet should be created');
  assert.equal(sheet.getFrozenRows(), 1, 'Row 1 should be frozen');

  let rows = sheet._dump();
  assert.equal(rows.length, 2, 'Header + 1 data row');
  assert.deepEqual(rows[0], [
    'Fecha_Actualizacion',
    'Ticket',
    'ODM',
    'Empresa',
    'Estado',
    'Tecnico',
    'Codigo',
    'Hora_Restauracion',
    'Descargo',
    'SED',
    'Suministro',
    'Intervalo',
    'Usuario',
    'Historial_JSON',
    'Telefono_Tecnico',
    'Info_Tecnico',
    'Orden_Ruta',
    'Cerrado_OMS'
  ]);
  assert.equal(rows[1][1], 'INC-2026-001');
  assert.equal(rows[1][9], 'S0412');
  assert.equal(rows[1][10], '1234567');
  assert.equal(rows[1][11], '09:30 - 11:30');

  // 2. Update same ticket (case-insensitive trimmed key) to EJECUTADO without resending SED/Suministro/Intervalo
  const updateRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      fechaActualizacion: '2026-12-02 11:15:00',
      ticket: '  inc-2026-001 ',
      estado: 'EJECUTADO',
      codigo: 'C-104',
      horaRestauracion: '2026-12-02 11:10:00',
      descargo: 'Se repuso fusible NH y normalizo servicio.',
      usuario: 'ALFACO_OP'
    }
  });

  assert.equal(updateRes.success, true);
  assert.equal(updateRes.inserted, 0);
  assert.equal(updateRes.updated, 1);
  assert.equal(updateRes.skipped, 0);

  rows = sheet._dump();
  assert.equal(rows.length, 2, 'Should still maintain exactly 1 row per ticket');
  assert.equal(rows[1][2], 'ODM-9001', 'Existing ODM preserved');
  assert.equal(rows[1][3], 'ALFACO', 'Existing Empresa preserved');
  assert.equal(rows[1][4], 'EJECUTADO', 'Estado updated');
  assert.equal(rows[1][5], 'Carlos Ruiz', 'Existing Tecnico preserved');
  assert.equal(rows[1][6], 'C-104', 'Codigo updated');
  assert.equal(rows[1][7], '2026-12-02 11:10:00', 'Hora_Restauracion updated');
  assert.equal(rows[1][8], 'Se repuso fusible NH y normalizo servicio.', 'Descargo updated');
  assert.equal(rows[1][9], 'S0412', 'Existing SED preserved');
  assert.equal(rows[1][10], '1234567', 'Existing Suministro preserved');
  assert.equal(rows[1][11], '09:30 - 11:30', 'Existing Intervalo preserved');

  const hist = JSON.parse(rows[1][13]);
  assert.equal(hist.length, 2, 'Historial_JSON should contain initial and updated events');
  assert.equal(hist[0].est, 'EN EJECUCION');
  assert.equal(hist[0].tec, 'Carlos Ruiz');
  assert.equal(hist[1].est, 'EJECUTADO');
  assert.equal(hist[1].cod, 'C-104');
  assert.equal(hist[1].hr, '2026-12-02 11:10:00');
  assert.equal(hist[1].d, 'Se repuso fusible NH y normalizo servicio.');
  assert.equal(hist[1].u, 'ALFACO_OP');

  // 3. Duplicate submission with identical effective state should be skipped
  const dupRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      fechaActualizacion: '2026-12-02 11:20:00',
      ticket: 'INC-2026-001',
      estado: 'EJECUTADO',
      codigo: 'C-104',
      horaRestauracion: '2026-12-02 11:10:00',
      descargo: 'Se repuso fusible NH y normalizo servicio.',
      usuario: 'ALFACO_OP'
    }
  });

  assert.equal(dupRes.success, true);
  assert.equal(dupRes.skipped, 1);
  assert.equal(dupRes.updated, 0);
  const histAfterDup = JSON.parse(sheet._dump()[1][13]);
  assert.equal(histAfterDup.length, 2, 'Duplicate event must not be appended');
});

test('upsert_contractor_batch processes multiple entries in one request', () => {
  const { ctx, activeSs } = createGasContext();

  const res = postJson(ctx, {
    action: 'upsert_contractor_batch',
    entries: [
      { ticket: 'T-100', empresa: 'ALFACO', estado: 'EN EJECUCION', sed: 'S100', suministro: '111' },
      { ticket: 'T-200', empresa: 'ALFACO', estado: 'C. CAMPO', codigo: 'CC-01', descargo: 'Sin acceso' }
    ]
  });

  assert.equal(res.success, true);
  assert.equal(res.inserted, 2);
  const rows = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA')._dump();
  assert.equal(rows.length, 3);
});

test('migrarSeguimientoContratistaCerrados moves closed tickets (C. CAMPO and EN EJECUCION) to separate Spreadsheet via openById while keeping active tickets', () => {
  const externalId = 'EXTERNAL_CLOSED_SS_ID_123';
  const { ctx, activeSs, externalSpreadsheets, openByIdCalls } = createGasContext({
    externalIds: [externalId],
    scriptProperties: {
      CLOSED_CONTRACTOR_SPREADSHEET_ID: externalId
    }
  });

  // Seed BASE_PENDIENTES with 1 active ticket (using INCIDENCIA column name)
  activeSs._addSheet('BASE_PENDIENTES', [
    ['Zona', 'INCIDENCIA', 'Estado'],
    ['NORTE', 'T-ACTIVE-1', 'PENDIENTE']
  ]);

  // Seed 3 tickets via upsert_contractor_batch
  postJson(ctx, {
    action: 'upsert_contractor_batch',
    entries: [
      {
        fechaActualizacion: '2026-12-02 09:00:00',
        ticket: 'T-ACTIVE-1',
        odm: 'ODM-1',
        empresa: 'ALFACO',
        estado: 'EN EJECUCION',
        tecnico: 'Luis',
        sed: 'S001',
        suministro: '555001',
        intervalo: '08:00 - 10:00',
        usuario: 'ALFACO_1'
      },
      {
        fechaActualizacion: '2026-12-02 09:30:00',
        ticket: 'T-CLOSED-CC',
        odm: 'ODM-2',
        empresa: 'ALFACO',
        estado: 'C. CAMPO',
        tecnico: 'Pedro',
        codigo: 'CC-09',
        horaRestauracion: '2026-12-02 09:25:00',
        descargo: 'Cliente ausente en predio',
        sed: 'S002',
        suministro: '555002',
        intervalo: '09:00 - 11:00',
        usuario: 'ALFACO_2'
      },
      {
        fechaActualizacion: '2026-12-02 09:45:00',
        ticket: 'T-CLOSED-EJ',
        odm: 'ODM-3',
        empresa: 'ALFACO',
        estado: 'EN EJECUCION',
        tecnico: 'Mario',
        codigo: 'E-22',
        horaRestauracion: '2026-12-02 09:40:00',
        descargo: 'Trabajo concluido antes de cierre OMS',
        sed: 'S003',
        suministro: '555003',
        intervalo: '09:15 - 11:15',
        usuario: 'ALFACO_3'
      }
    ]
  });

  const result = ctx.migrarSeguimientoContratistaCerrados();

  assert.equal(result.migrated, 2);
  assert.equal(result.kept, 1);
  assert.equal(result.targetSpreadsheetId, externalId);
  assert.deepEqual(openByIdCalls, [externalId]);

  // Active sheet keeps only T-ACTIVE-1
  const activeRows = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA')._dump();
  assert.equal(activeRows.length, 2, 'Header + 1 active row remaining');
  assert.equal(activeRows[1][1], 'T-ACTIVE-1');

  // External spreadsheet has SEGUIMIENTO_CONTRATISTA_CERRADOS with 2 migrated rows + Fecha_Migracion
  const extSs = externalSpreadsheets.get(externalId);
  const closedSheet = extSs.getSheetByName('SEGUIMIENTO_CONTRATISTA_CERRADOS');
  assert.ok(closedSheet, 'Closed sheet must exist in external spreadsheet');

  const closedRows = closedSheet._dump();
  assert.equal(closedRows.length, 3, 'Header + 2 migrated rows');
  assert.equal(closedRows[0][16], 'Orden_Ruta');
  assert.equal(closedRows[0][17], 'Cerrado_OMS');
  assert.equal(closedRows[0][18], 'Fecha_Migracion');

  const ccRow = closedRows.find((r) => r[1] === 'T-CLOSED-CC');
  assert.ok(ccRow, 'C. CAMPO closed ticket migrated');
  assert.equal(ccRow[4], 'C. CAMPO');
  assert.equal(ccRow[6], 'CC-09');
  assert.equal(ccRow[7], '2026-12-02 09:25:00');
  assert.equal(ccRow[8], 'Cliente ausente en predio');
  assert.equal(ccRow[9], 'S002');
  assert.equal(ccRow[10], '555002');
  assert.equal(ccRow[11], '09:00 - 11:00');
  assert.match(ccRow[18], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, 'Fecha_Migracion populated');

  const ejRow = closedRows.find((r) => r[1] === 'T-CLOSED-EJ');
  assert.ok(ejRow, 'EN EJECUCION closed ticket migrated');
  assert.equal(ejRow[4], 'EN EJECUCION');
  assert.equal(ejRow[6], 'E-22');
  assert.equal(ejRow[7], '2026-12-02 09:40:00');
  assert.equal(ejRow[8], 'Trabajo concluido antes de cierre OMS');
  assert.equal(ejRow[9], 'S003');
  assert.equal(ejRow[10], '555003');
  assert.equal(ejRow[11], '09:15 - 11:15');
  assert.match(ejRow[18], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, 'Fecha_Migracion populated');
});

test('migrarSeguimientoContratistaCerrados safety guard aborts when BASE_PENDIENTES is empty or missing', () => {
  const externalId = 'EXTERNAL_CLOSED_SS_ID_456';
  const { ctx, activeSs, externalSpreadsheets, openByIdCalls, logs } = createGasContext({
    externalIds: [externalId],
    scriptProperties: {
      CLOSED_CONTRACTOR_SPREADSHEET_ID: externalId
    }
  });

  // Empty BASE_PENDIENTES (header only, 0 active tickets)
  activeSs._addSheet('BASE_PENDIENTES', [['Ticket', 'Estado']]);

  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-KEEP-SAFE',
      empresa: 'ALFACO',
      estado: 'EN EJECUCION',
      sed: 'S999'
    }
  });

  const result = ctx.migrarSeguimientoContratistaCerrados();

  assert.equal(result.migrated, 0);
  assert.equal(result.kept, 1);
  assert.equal(openByIdCalls.length, 0, 'Should not open external spreadsheet when aborted');
  assert.equal(activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA')._dump().length, 2, 'Row must remain untouched');
  assert.equal(externalSpreadsheets.get(externalId).getSheetByName('SEGUIMIENTO_CONTRATISTA_CERRADOS'), null);
  assert.ok(logs.some((l) => l.includes('BASE_PENDIENTES')), 'Should log a safety warning');
});

test('migrarSeguimientoContratistaCerrados falls back safely to active spreadsheet when CLOSED_CONTRACTOR_SPREADSHEET_ID is not configured', () => {
  const { ctx, activeSs, openByIdCalls, logs } = createGasContext();
  ctx.CLOSED_CONTRACTOR_SPREADSHEET_ID = '';

  activeSs._addSheet('BASE_PENDIENTES', [
    ['Nro_Ticket'],
    ['T-ALIVE']
  ]);

  postJson(ctx, {
    action: 'upsert_contractor_batch',
    entries: [
      { ticket: 'T-ALIVE', empresa: 'ALFACO', estado: 'EN EJECUCION' },
      { ticket: 'T-DONE', empresa: 'ALFACO', estado: 'EJECUTADO', descargo: 'Normalizado' }
    ]
  });

  const result = ctx.migrarSeguimientoContratistaCerrados();

  assert.equal(result.migrated, 1);
  assert.equal(result.kept, 1);
  assert.equal(result.targetSpreadsheetId, 'active');
  assert.equal(openByIdCalls.length, 0);
  assert.equal(activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA')._dump().length, 2);
  assert.equal(activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA_CERRADOS')._dump().length, 2);
  assert.ok(logs.some((l) => l.includes('fallback seguro')));
});

test('close_oms_contractor syncs SEGUIMIENTO_CONTRATISTA, opens target spreadsheet 1hR3RHiGCnW9sstyz0VFRK41Nez2BIvqxxWwTyYQJjtU, creates CIERRE_OMS with 14 headers including Hora_Inicio, and deduplicates by Ticket', () => {
  const TARGET_ID = '1hR3RHiGCnW9sstyz0VFRK41Nez2BIvqxxWwTyYQJjtU';
  const { ctx, activeSs, externalSpreadsheets, openByIdCalls } = createGasContext();

  const firstRes = postJson(ctx, {
    action: 'close_oms_contractor',
    entry: {
      fecha: '2026-12-03 14:30:00',
      ticket: 'INC-2026-777',
      odm: 'ODM-7770',
      empresa: 'alfaco',
      estado: 'EJECUTADO',
      tecnico: 'JUAN PEREZ',
      codigo: 'C-205',
      horaInicio: '2026-12-03 12:00:00',
      horaRestauracion: '2026-12-03 14:20:00',
      descargo: 'Se normalizo suministro en BT.',
      sed: 's0777',
      suministro: '7771234',
      intervalo: '12:00 - 14:00',
      usuario: 'ALFACO_SUP'
    }
  });

  assert.equal(firstRes.success, true);
  assert.equal(firstRes.closedOms, true);
  assert.equal(firstRes.targetSpreadsheetId, TARGET_ID);
  assert.equal(firstRes.sheetName, 'CIERRE_OMS');
  assert.equal(firstRes.action, 'inserted');
  assert.equal(firstRes.ticket, 'INC-2026-777');
  assert.deepEqual(openByIdCalls, [TARGET_ID]);

  // 1. SEGUIMIENTO_CONTRATISTA was updated in active spreadsheet
  const segSheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  assert.ok(segSheet, 'SEGUIMIENTO_CONTRATISTA must be updated');
  const segRows = segSheet._dump();
  assert.equal(segRows.length, 2);
  assert.equal(segRows[1][1], 'INC-2026-777');
  assert.equal(segRows[1][4], 'EJECUTADO');
  assert.equal(segRows[1][17], 'SI', 'Cerrado_OMS must be SI in SEGUIMIENTO_CONTRATISTA');

  // 2. External spreadsheet has CIERRE_OMS with 14 headers including Hora_Inicio
  const targetSs = externalSpreadsheets.get(TARGET_ID);
  assert.ok(targetSs, 'Target spreadsheet must be opened');
  const cierreSheet = targetSs.getSheetByName('CIERRE_OMS');
  assert.ok(cierreSheet, 'CIERRE_OMS sheet must be created');
  assert.equal(cierreSheet.getFrozenRows(), 1);

  let cierreRows = cierreSheet._dump();
  assert.equal(cierreRows.length, 2, 'Header + 1 data row');
  assert.deepEqual(cierreRows[0], [
    'Fecha_Registro',
    'Ticket',
    'ODM',
    'Empresa',
    'Estado',
    'Tecnico',
    'Codigo',
    'Hora_Inicio',
    'Hora_Restauracion',
    'Descargo',
    'SED',
    'Suministro',
    'Intervalo',
    'Usuario'
  ]);
  assert.equal(cierreRows[0].length, 14);
  assert.equal(cierreRows[1][0], '2026-12-03 14:30:00');
  assert.equal(cierreRows[1][1], 'INC-2026-777');
  assert.equal(cierreRows[1][2], 'ODM-7770');
  assert.equal(cierreRows[1][3], 'ALFACO');
  assert.equal(cierreRows[1][4], 'EJECUTADO');
  assert.equal(cierreRows[1][5], 'JUAN PEREZ');
  assert.equal(cierreRows[1][6], 'C-205');
  assert.equal(cierreRows[1][7], '2026-12-03 12:00:00');
  assert.equal(cierreRows[1][8], '2026-12-03 14:20:00');
  assert.equal(cierreRows[1][9], 'Se normalizo suministro en BT.');
  assert.equal(cierreRows[1][10], 'S0777');
  assert.equal(cierreRows[1][11], '7771234');
  assert.equal(cierreRows[1][12], '12:00 - 14:00');
  assert.equal(cierreRows[1][13], 'ALFACO_SUP');

  // 3. Second call for the same ticket (different case/spaces) updates in place without duplicating
  const secondRes = postJson(ctx, {
    action: 'close_oms_contractor',
    entry: {
      fecha: '2026-12-03 14:45:00',
      ticket: '  inc-2026-777 ',
      empresa: 'ALFACO',
      estado: 'C. CAMPO',
      tecnico: 'JUAN PEREZ',
      codigo: 'C-209',
      horaInicio: '2026-12-03 12:00:00',
      horaRestauracion: '2026-12-03 14:40:00',
      descargo: 'Descargo corregido con medicion final.',
      usuario: 'ALFACO_SUP2'
    }
  });

  assert.equal(secondRes.success, true);
  assert.equal(secondRes.closedOms, true);
  assert.equal(secondRes.action, 'updated');

  cierreRows = cierreSheet._dump();
  assert.equal(cierreRows.length, 2, 'Should deduplicate and keep exactly 1 row per Ticket');
  assert.equal(cierreRows[1][0], '2026-12-03 14:45:00');
  assert.equal(cierreRows[1][2], 'ODM-7770', 'Existing ODM preserved');
  assert.equal(cierreRows[1][4], 'C. CAMPO');
  assert.equal(cierreRows[1][6], 'C-209');
  assert.equal(cierreRows[1][7], '2026-12-03 12:00:00');
  assert.equal(cierreRows[1][8], '2026-12-03 14:40:00');
  assert.equal(cierreRows[1][9], 'Descargo corregido con medicion final.');
  assert.equal(cierreRows[1][10], 'S0777', 'Existing SED preserved');
  assert.equal(cierreRows[1][13], 'ALFACO_SUP2');
});

test('upsert_contractor_status clears Telefono_Tecnico and Info_Tecnico when Tecnico is reassigned to a manual JC, while preserving them for same/omitted Tecnico', () => {
  const { ctx, activeSs } = createGasContext();

  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-TECH-1',
      empresa: 'ALFACO',
      estado: 'EN CAMINO',
      tecnico: 'VILLEJAS JOSE',
      tecnicoTelefono: '999888777',
      tecnicoInfo: 'BT SUR - MOVIL 12'
    }
  });

  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  let row = sheet._dump()[1];
  assert.equal(row[5], 'VILLEJAS JOSE');
  assert.equal(row[14], '999888777');
  assert.equal(row[15], 'BT SUR - MOVIL 12');

  // Same technician (case-insensitive) without resending phone/info preserves them
  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-TECH-1',
      empresa: 'ALFACO',
      estado: 'EN EJECUCION',
      tecnico: 'villejas jose',
      tecnicoTelefono: '',
      tecnicoInfo: ''
    }
  });
  row = sheet._dump()[1];
  assert.equal(row[14], '999888777', 'Same technician keeps existing phone');
  assert.equal(row[15], 'BT SUR - MOVIL 12', 'Same technician keeps existing info');

  // Omitted technician property also preserves phone/info
  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-TECH-1',
      empresa: 'ALFACO',
      estado: 'IMPEDIDO',
      descargo: 'Bloqueo vehicular'
    }
  });
  row = sheet._dump()[1];
  assert.equal(row[5], 'villejas jose');
  assert.equal(row[14], '999888777', 'Omitted technician keeps existing phone');
  assert.equal(row[15], 'BT SUR - MOVIL 12', 'Omitted technician keeps existing info');

  // Reassigning to manual JC FEDERICO with empty phone/info clears old phone/info!
  const reassignRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-TECH-1',
      empresa: 'ALFACO',
      estado: 'EN CAMINO',
      tecnico: 'FEDERICO',
      tecnicoTelefono: '',
      tecnicoInfo: ''
    }
  });
  assert.equal(reassignRes.updated, 1);
  row = sheet._dump()[1];
  assert.equal(row[5], 'FEDERICO');
  assert.equal(row[14], '', 'Reassigned manual technician must clear old phone');
  assert.equal(row[15], '', 'Reassigned manual technician must clear old info');
});

test('upsert_contractor_status persists Orden_Ruta, preserves on undefined, clears on 0/empty/null, and includes Orden_Ruta & Cerrado_OMS in state signature', () => {
  const { ctx, activeSs } = createGasContext();

  // 1. Insert with ordenRuta = 3
  const ins = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-ROUTE-1',
      empresa: 'ALFACO',
      estado: 'EN CAMINO',
      tecnico: 'JC RUTA',
      ordenRuta: 3
    }
  });
  assert.equal(ins.inserted, 1);
  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  assert.equal(sheet._dump()[1][16], '3');
  assert.equal(sheet._dump()[1][17], '');

  // 2. Update without ordenRuta property preserves '3'
  const updNoOrden = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-ROUTE-1',
      empresa: 'ALFACO',
      estado: 'EN EJECUCION',
      tecnico: 'JC RUTA'
    }
  });
  assert.equal(updNoOrden.updated, 1);
  assert.equal(sheet._dump()[1][16], '3', 'Undefined ordenRuta preserves existing value');

  // 3. Updating ONLY ordenRuta is NOT skipped as duplicate
  const updOrdenOnly = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-ROUTE-1',
      empresa: 'ALFACO',
      estado: 'EN EJECUCION',
      tecnico: 'JC RUTA',
      ordenRuta: 1.9
    }
  });
  assert.equal(updOrdenOnly.updated, 1);
  assert.equal(updOrdenOnly.skipped, 0);
  assert.equal(sheet._dump()[1][16], '1');

  // 4. Duplicate with same ordenRuta is skipped
  const dupOrden = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-ROUTE-1',
      empresa: 'ALFACO',
      estado: 'EN EJECUCION',
      tecnico: 'JC RUTA',
      ordenRuta: 1
    }
  });
  assert.equal(dupOrden.skipped, 1);

  // 5. Explicit clear with 0, "0", "", null
  for (const clearVal of [0, '0', '', null]) {
    postJson(ctx, {
      action: 'upsert_contractor_status',
      entry: { ticket: 'T-ROUTE-1', empresa: 'ALFACO', estado: 'EN EJECUCION', tecnico: 'JC RUTA', ordenRuta: 5 }
    });
    assert.equal(sheet._dump()[1][16], '5');

    const clrRes = postJson(ctx, {
      action: 'upsert_contractor_status',
      entry: { ticket: 'T-ROUTE-1', empresa: 'ALFACO', estado: 'EN EJECUCION', tecnico: 'JC RUTA', ordenRuta: clearVal }
    });
    assert.equal(clrRes.updated, 1, `Should update when clearing with ${JSON.stringify(clearVal)}`);
    assert.equal(sheet._dump()[1][16], '', `Should clear Orden_Ruta for ${JSON.stringify(clearVal)}`);
  }

  // 6. Sticky Cerrado_OMS (Option 4A) even when closing an already-saved EJECUTADO ticket with identical fields
  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-STICKY-CLOSE',
      empresa: 'ALFACO',
      estado: 'EJECUTADO',
      tecnico: 'ANA',
      codigo: 'C-10',
      horaRestauracion: '2026-12-04 10:00:00',
      descargo: 'Normalizado'
    }
  });
  let stickyRow = sheet._dump().find((r) => r[1] === 'T-STICKY-CLOSE');
  assert.equal(stickyRow[17], '');

  const closeSameFields = postJson(ctx, {
    action: 'close_oms_contractor',
    entry: {
      ticket: 'T-STICKY-CLOSE',
      empresa: 'ALFACO',
      estado: 'EJECUTADO',
      tecnico: 'ANA',
      codigo: 'C-10',
      horaInicio: '2026-12-04 09:00:00',
      horaRestauracion: '2026-12-04 10:00:00',
      descargo: 'Normalizado'
    }
  });
  assert.equal(closeSameFields.success, true);
  stickyRow = sheet._dump().find((r) => r[1] === 'T-STICKY-CLOSE');
  assert.equal(stickyRow[17], 'SI', 'close_oms_contractor must not skip setting Cerrado_OMS=SI');

  // Subsequent normal update preserves sticky Cerrado_OMS = 'SI'
  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-STICKY-CLOSE',
      empresa: 'ALFACO',
      estado: 'EJECUTADO',
      tecnico: 'ANA',
      codigo: 'C-10',
      horaRestauracion: '2026-12-04 10:00:00',
      descargo: 'Normalizado con acta'
    }
  });
  stickyRow = sheet._dump().find((r) => r[1] === 'T-STICKY-CLOSE');
  assert.equal(stickyRow[17], 'SI', 'Cerrado_OMS remains SI after subsequent normal update');
});

test('get_contractor_logs (doGet & doPost) returns live rows with all 18 headers and formats Date cells', () => {
  const { ctx, activeSs } = createGasContext();

  // Empty/non-existent sheet returns empty array
  const emptyGet = JSON.parse(ctx.doGet({ parameter: { action: 'get_contractor_logs' } }).getContent());
  assert.deepEqual(emptyGet, { success: true, rows: [] });

  postJson(ctx, {
    action: 'upsert_contractor_batch',
    entries: [
      {
        fechaActualizacion: '2026-12-04 08:30:00',
        ticket: 'INC-LIVE-1',
        odm: 'ODM-L1',
        empresa: 'alfaco',
        estado: 'EN CAMINO',
        tecnico: 'LUIS TORRES',
        tecnicoTelefono: '911222333',
        tecnicoInfo: 'BT NORTE',
        sed: 'S101',
        suministro: '888111',
        intervalo: '08:00 - 10:00',
        usuario: 'SUP_1',
        ordenRuta: 2
      },
      {
        fechaActualizacion: '2026-12-04 09:15:00',
        ticket: 'INC-LIVE-2',
        odm: 'ODM-L2',
        empresa: 'COBRA',
        estado: 'EJECUTADO',
        tecnico: 'PEDRO DIAZ',
        codigo: 'C-99',
        horaRestauracion: '2026-12-04 09:10:00',
        descargo: 'Reparado',
        usuario: 'SUP_2',
        closeOms: true
      }
    ]
  });

  // Simulate Google Sheets converting a date cell to a native Date instance (UTC 13:30 -> GMT-5 08:30)
  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  sheet.getRange(2, 1, 1, 1).setValues([[new Date('2026-12-04T13:30:00Z')]]);

  const getRes = JSON.parse(ctx.doGet({ parameter: { action: 'get_contractor_logs' } }).getContent());
  const postRes = postJson(ctx, { action: 'get_contractor_logs' });

  for (const res of [getRes, postRes]) {
    assert.equal(res.success, true);
    assert.equal(res.rows.length, 2);
    assert.deepEqual(Object.keys(res.rows[0]), [
      'Fecha_Actualizacion',
      'Ticket',
      'ODM',
      'Empresa',
      'Estado',
      'Tecnico',
      'Codigo',
      'Hora_Restauracion',
      'Descargo',
      'SED',
      'Suministro',
      'Intervalo',
      'Usuario',
      'Historial_JSON',
      'Telefono_Tecnico',
      'Info_Tecnico',
      'Orden_Ruta',
      'Cerrado_OMS'
    ]);
    assert.equal(res.rows[0].Fecha_Actualizacion, '2026-12-04 08:30:00');
    assert.equal(res.rows[0].Ticket, 'INC-LIVE-1');
    assert.equal(res.rows[0].Empresa, 'ALFACO');
    assert.equal(res.rows[0].Telefono_Tecnico, '911222333');
    assert.equal(res.rows[0].Info_Tecnico, 'BT NORTE');
    assert.equal(res.rows[0].Orden_Ruta, '2');
    assert.equal(res.rows[0].Cerrado_OMS, '');

    assert.equal(res.rows[1].Ticket, 'INC-LIVE-2');
    assert.equal(res.rows[1].Empresa, 'COBRA');
    assert.equal(res.rows[1].Cerrado_OMS, 'SI');
  }
});

test('delete_contractor_status removes matching tickets case-insensitively, enforces optional empresa filter, and preserves sheet gid', () => {
  const { ctx, activeSs } = createGasContext();

  postJson(ctx, {
    action: 'upsert_contractor_batch',
    entries: [
      { ticket: 'T-DEL-1', empresa: 'ALFACO', estado: 'EN CAMINO', ordenRuta: 1 },
      { ticket: 'T-DEL-2', empresa: 'COBRA', estado: 'EN CAMINO', ordenRuta: 2 },
      { ticket: 'T-KEEP-3', empresa: 'ALFACO', estado: 'PENDIENTE' }
    ]
  });

  // Contractor-scoped delete: tries to delete T-DEL-1 (ALFACO) and T-DEL-2 (COBRA), only ALFACO row is deleted
  const delScoped = postJson(ctx, {
    action: 'delete_contractor_status',
    tickets: ['  t-del-1 ', 'T-DEL-2'],
    empresa: 'alfaco'
  });

  assert.equal(delScoped.success, true);
  assert.equal(delScoped.deleted, 1);
  assert.deepEqual(delScoped.tickets, ['T-DEL-1']);

  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  let rows = sheet._dump();
  assert.equal(rows.length, 3, 'Header + 2 remaining rows (trailing row cleared)');
  assert.deepEqual(rows.slice(1).map((r) => r[1]), ['T-DEL-2', 'T-KEEP-3']);

  // Admin delete (single ticket, no empresa restriction)
  const delAdmin = postJson(ctx, {
    action: 'delete_contractor_status',
    ticket: 't-del-2'
  });
  assert.equal(delAdmin.success, true);
  assert.equal(delAdmin.deleted, 1);
  assert.deepEqual(delAdmin.tickets, ['T-DEL-2']);

  rows = sheet._dump();
  assert.equal(rows.length, 2, 'Header + 1 remaining row');
  assert.equal(rows[1][1], 'T-KEEP-3');
});

test('upsert_contractor_status and close_oms_contractor block cross-tenant overwrites across different empresas', () => {
  const { ctx, activeSs } = createGasContext();

  // COBRA creates T-SEC-1
  const cobraRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-SEC-1',
      empresa: 'COBRA',
      estado: 'EN EJECUCION',
      tecnico: 'TECNICO COBRA'
    }
  });
  assert.equal(cobraRes.success, true);

  // ALFACO attempts to overwrite T-SEC-1 -> must be rejected
  const hijackRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-SEC-1',
      empresa: 'ALFACO',
      estado: 'PENDIENTE',
      tecnico: 'ATACANTE ALFACO'
    }
  });
  assert.equal(hijackRes.success, false);
  assert.equal(hijackRes.forbidden, 1);

  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  const row = sheet._dump().find((r) => r[1] === 'T-SEC-1');
  assert.equal(row[3], 'COBRA', 'Original empresa must not be hijacked');
  assert.equal(row[5], 'TECNICO COBRA', 'Original tecnico must remain intact');

  // ALFACO attempts close_oms_contractor on COBRA ticket -> must also be rejected
  const closeHijack = postJson(ctx, {
    action: 'close_oms_contractor',
    entry: {
      ticket: 'T-SEC-1',
      empresa: 'ALFACO',
      estado: 'EJECUTADO',
      tecnico: 'ATACANTE',
      codigo: 'C-1',
      horaRestauracion: '2026-12-04 12:00:00',
      descargo: 'Intento cruce'
    }
  });
  assert.equal(closeHijack.success, false);
});

test('upsert_contractor_status blocks normal updates on tickets with Cerrado_OMS=SI', () => {
  const { ctx, activeSs } = createGasContext();

  const closeRes = postJson(ctx, {
    action: 'close_oms_contractor',
    entry: {
      ticket: '2600296368',
      empresa: 'ALFACO',
      estado: 'EJECUTADO',
      tecnico: 'CENTENO',
      codigo: 'IMP04',
      horaInicio: '2026-12-22 14:48:47',
      horaRestauracion: '2026-12-22 23:30:00',
      descargo: 'TOMA CON SERVICIO NORMAL'
    }
  });
  assert.equal(closeRes.success, true);

  const overwriteRes = postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: '2600296368',
      empresa: 'ALFACO',
      estado: 'PENDIENTE',
      tecnico: 'BAQUERIZO',
      ordenRuta: 1
    }
  });
  assert.equal(overwriteRes.success, false);
  assert.equal(overwriteRes.locked, 1);
  assert.deepEqual(overwriteRes.lockedTickets, ['2600296368']);

  const sheet = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA');
  const row = sheet._dump().find((r) => r[1] === '2600296368');
  assert.equal(row[4], 'EJECUTADO', 'Estado must remain EJECUTADO');
  assert.equal(row[5], 'CENTENO', 'Tecnico must remain CENTENO');
  assert.equal(row[8], 'TOMA CON SERVICIO NORMAL', 'Descargo must remain intact');
  assert.equal(row[16], '', 'Orden_Ruta must not be modified');
  assert.equal(row[17], 'SI', 'Cerrado_OMS must remain SI');
});

test('upsert_contractor_batch updates open tickets and skips tickets locked with Cerrado_OMS=SI', () => {
  const { ctx, activeSs } = createGasContext();

  postJson(ctx, {
    action: 'close_oms_contractor',
    entry: {
      ticket: 'T-LOCKED-1',
      empresa: 'ALFACO',
      estado: 'EJECUTADO',
      tecnico: 'CENTENO',
      codigo: 'IMP04',
      horaInicio: '2026-12-22 14:00:00',
      horaRestauracion: '2026-12-22 16:00:00',
      descargo: 'Normalizado'
    }
  });

  postJson(ctx, {
    action: 'upsert_contractor_status',
    entry: {
      ticket: 'T-OPEN-1',
      empresa: 'ALFACO',
      estado: 'PENDIENTE',
      tecnico: 'CENTENO'
    }
  });

  const batchRes = postJson(ctx, {
    action: 'upsert_contractor_batch',
    entries: [
      { ticket: 'T-LOCKED-1', empresa: 'ALFACO', estado: 'PENDIENTE', tecnico: 'BAQUERIZO', ordenRuta: 1 },
      { ticket: 'T-OPEN-1', empresa: 'ALFACO', estado: 'EN CAMINO', tecnico: 'BAQUERIZO', ordenRuta: 2 }
    ]
  });

  assert.equal(batchRes.success, true);
  assert.equal(batchRes.updated, 1);
  assert.equal(batchRes.locked, 1);
  assert.deepEqual(batchRes.lockedTickets, ['T-LOCKED-1']);

  const rows = activeSs.getSheetByName('SEGUIMIENTO_CONTRATISTA')._dump();
  const lockedRow = rows.find((r) => r[1] === 'T-LOCKED-1');
  const openRow = rows.find((r) => r[1] === 'T-OPEN-1');
  assert.equal(lockedRow[4], 'EJECUTADO');
  assert.equal(lockedRow[5], 'CENTENO');
  assert.equal(lockedRow[16], '');
  assert.equal(lockedRow[17], 'SI');
  assert.equal(openRow[4], 'EN CAMINO');
  assert.equal(openRow[5], 'BAQUERIZO');
  assert.equal(openRow[16], '2');
});
