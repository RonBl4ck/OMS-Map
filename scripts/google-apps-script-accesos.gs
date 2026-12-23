/**
 * Google Apps Script Unificado para OMS Map - Pluz Energía (OMSNEITOR)
 * Soporta:
 * 1. Registro de Supervisión PLUZ en "SEGUIMIENTO_SUPERVISOR" (1 fila/ticket + Historial_JSON + dedup + batch upsert)
 * 2. Archivado automático diario (trigger) a "SEGUIMIENTO_SUPERVISOR_ARCHIVO" (retención 7 días, preserva activos y Críticos/Quánticos)
 * 3. Gestión de Capas SED en "CAPAS_SED" (doPost + doGet)
 * 4. Sincronización de Usuarios y Accesos en "ACCESOS"
 */

var SUPERVISOR_HEADERS = [
  "Fecha_Hora",
  "Ticket",
  "SED",
  "Hora_Inicio",
  "Alimentador",
  "Empresa",
  "Estado_Operativo",
  "JC",
  "Fin_Estimado",
  "Detalle_Operativo",
  "Estado_Critico",
  "Detalle_Critico",
  "Usuario",
  "Actualizaciones",
  "Historial_JSON"
];

var MAX_HISTORIAL_JSON_CHARS = 48000;
var DEFAULT_RETENTION_DAYS = 7;

var BITACORA_SED_HEADERS = [
  "Fecha_Hora",
  "SED",
  "Alimentador",
  "Ticket",
  "Llave",
  "Tipo_Falla",
  "Descripcion",
  "Usuario"
];

var CONTRACTOR_SHEET_NAME = "SEGUIMIENTO_CONTRATISTA";
var CONTRACTOR_CLOSED_SHEET_NAME = "SEGUIMIENTO_CONTRATISTA_CERRADOS";
// Configurar ID del segundo Spreadsheet en Propiedades del Script ("CLOSED_CONTRACTOR_SPREADSHEET_ID")
// o directamente aquí como fallback:
var CLOSED_CONTRACTOR_SPREADSHEET_ID = "1aGzQcrE_bRONsWSygQPK_J2wfjoZRz0uZkVIdkupqy0";

var CONTRACTOR_HEADERS = [
  "Fecha_Actualizacion",
  "Ticket",
  "ODM",
  "Empresa",
  "Estado",
  "Tecnico",
  "Codigo",
  "Hora_Restauracion",
  "Descargo",
  "SED",
  "Suministro",
  "Intervalo",
  "Usuario",
  "Historial_JSON",
  "Telefono_Tecnico",
  "Info_Tecnico",
  "Orden_Ruta",
  "Cerrado_OMS"
];

var CONTRACTOR_CLOSED_HEADERS = CONTRACTOR_HEADERS.concat(["Fecha_Migracion"]);

var CERRAR_OMS_SPREADSHEET_ID = "1hR3RHiGCnW9sstyz0VFRK41Nez2BIvqxxWwTyYQJjtU";
var CERRAR_OMS_SHEET_NAME = "CIERRE_OMS";
var CERRAR_OMS_HEADERS = [
  "Fecha_Registro",
  "Ticket",
  "ODM",
  "Empresa",
  "Estado",
  "Tecnico",
  "Codigo",
  "Hora_Inicio",
  "Hora_Restauracion",
  "Descargo",
  "SED",
  "Suministro",
  "Intervalo",
  "Usuario"
];

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = lock.tryLock(15000);
  try {
    if (!locked) {
      return jsonResponse({ success: false, message: "Servidor ocupado, reintenta en unos segundos." });
    }
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ success: false, message: "Sin datos en la petición." });
    }

    var data = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // --------------------------------------------------------------------------
    // 1. REGISTRO DE SUPERVISIÓN PLUZ (BATCH UPSERT + RETROCOMPATIBLE INDIVIDUAL)
    // --------------------------------------------------------------------------
    if (data.action === "upsert_supervisor_batch" && Array.isArray(data.entries)) {
      var batchResult = upsertSupervisorEntries(ss, data.entries);
      return jsonResponse(batchResult);
    }

    if (data.action === "append_supervisor_log") {
      var singleEntries = Array.isArray(data.entries) ? data.entries : [data];
      var singleResult = upsertSupervisorEntries(ss, singleEntries);
      return jsonResponse(singleResult);
    }

    // --------------------------------------------------------------------------
    // 1B. SUPERVISIÓN CONTRATISTA (ALFACO) - UPSERT INDIVIDUAL Y EN LOTE
    // --------------------------------------------------------------------------
    if (data.action === "upsert_contractor_batch" && Array.isArray(data.entries)) {
      var contractorBatchResult = upsertContractorEntries(ss, data.entries);
      return jsonResponse(contractorBatchResult);
    }

    if (data.action === "upsert_contractor_status") {
      var contractorEntries = Array.isArray(data.entries)
        ? data.entries
        : [data.entry || data];
      var contractorSingleResult = upsertContractorEntries(ss, contractorEntries);
      return jsonResponse(contractorSingleResult);
    }

    if (data.action === "close_oms_contractor") {
      var closeEntry = data.entry || data;
      closeEntry.closeOms = true;
      var syncRes = upsertContractorEntries(ss, [closeEntry]);
      if (syncRes && syncRes.success === false) {
        return jsonResponse(syncRes);
      }
      var closeRes = upsertCerrarOmsEntry(closeEntry);
      if (!closeRes || closeRes.success === false) {
        return jsonResponse(closeRes || { success: false, message: "No se pudo registrar el cierre OMS." });
      }
      return jsonResponse({
        success: true,
        closedOms: true,
        targetSpreadsheetId: closeRes.targetSpreadsheetId,
        sheetName: CERRAR_OMS_SHEET_NAME,
        action: closeRes.action,
        ticket: closeRes.ticket,
        message: "Ticket " + closeRes.ticket + " guardado en SEGUIMIENTO_CONTRATISTA y enviado a CIERRE_OMS."
      });
    }

    if (data.action === "get_contractor_logs") {
      return jsonResponse({
        success: true,
        rows: readContractorLogsFromSheet(ss)
      });
    }

    if (data.action === "delete_contractor_status") {
      var rawDelTickets = Array.isArray(data.tickets)
        ? data.tickets
        : (data.ticket !== undefined && data.ticket !== null ? [data.ticket] : []);
      var delEmpresa = data.empresa !== undefined ? data.empresa
        : (data.Empresa !== undefined ? data.Empresa : data.contratista);
      var delResult = deleteContractorEntries(ss, rawDelTickets, delEmpresa);
      return jsonResponse(delResult);
    }

    // --------------------------------------------------------------------------
    // 2. GESTIÓN DE CAPAS DE SEDs (CREAR / ACTUALIZAR / ELIMINAR / LEER CAPAS_SED)
    // --------------------------------------------------------------------------
    if (data.action === "save_sed_layers") {
      var layerSheet = ss.getSheetByName("CAPAS_SED") || ss.getSheetByName("capas_sed");
      if (!layerSheet) {
        layerSheet = ss.insertSheet("CAPAS_SED");
      }

      layerSheet.clearContents();
      var layers = Array.isArray(data.layers) ? data.layers : [];
      var nowStr = Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");
      var userStr = String(data.usuario || "PLUZ").trim();

      var layerRows = [["Nombre_Capa", "SEDs", "Cantidad_SEDs", "Usuario", "Fecha_Actualizacion"]];
      layers.forEach(function(layer) {
        var name = String(layer.name || layer.Nombre_Capa || "").trim().toUpperCase();
        if (!name) return;
        var sedsArr = Array.isArray(layer.seds)
          ? layer.seds
          : String(layer.seds || layer.SEDs || "").split(/[\r\n,;\t\s]+/).filter(Boolean);
        var cleanSeds = sedsArr.map(function(s) { return String(s).trim().toUpperCase(); }).filter(Boolean);
        if (cleanSeds.length === 0) return;

        layerRows.push([
          name,
          cleanSeds.join(","),
          cleanSeds.length,
          String(layer.updatedBy || userStr),
          String(layer.updatedAt || nowStr)
        ]);
      });

      layerSheet.getRange(1, 1, layerRows.length, 5).setValues(layerRows);

      return jsonResponse({
        success: true,
        message: "Capas de SEDs sincronizadas en CAPAS_SED (" + (layerRows.length - 1) + " capas)."
      });
    }

    if (data.action === "get_sed_layers") {
      return jsonResponse({
        success: true,
        layers: readCapasSedFromSheet(ss)
      });
    }

    // --------------------------------------------------------------------------
    // 2A. ALERTAS GLOBALES DE NUEVOS PENDIENTES POR DISTRITO (ALERTAS_DISTRITOS)
    // --------------------------------------------------------------------------
    if (data.action === "save_district_alerts") {
      var alertSheet = ss.getSheetByName("ALERTAS_DISTRITOS") || ss.getSheetByName("alertas_distritos");
      if (!alertSheet) {
        alertSheet = ss.insertSheet("ALERTAS_DISTRITOS");
      }

      alertSheet.clearContents();
      var rawDistricts = Array.isArray(data.districts)
        ? data.districts
        : String(data.districts || "").split(/[\r\n,;]+/);
      var nowAlertStr = Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");
      var alertUserStr = String(data.usuario || "PLUZ").trim() || "PLUZ";

      var seenDistricts = {};
      var cleanDistricts = [];
      var alertRows = [["Distrito", "Activo", "Usuario", "Fecha_Actualizacion"]];

      rawDistricts.forEach(function(item) {
        var d = String(item || "").replace(/\s+/g, " ").trim().toUpperCase();
        if (!d || d === "N/A" || d === "--") return;
        var key = d;
        if (typeof d.normalize === "function") {
          key = d.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        }
        if (seenDistricts[key]) return;
        seenDistricts[key] = true;
        cleanDistricts.push(d);
        alertRows.push([d, "SI", alertUserStr, nowAlertStr]);
      });

      alertSheet.getRange(1, 1, alertRows.length, 4).setValues(alertRows);

      return jsonResponse({
        success: true,
        districts: cleanDistricts,
        message: "Alertas de distritos sincronizadas en ALERTAS_DISTRITOS (" + cleanDistricts.length + " distritos)."
      });
    }

    if (data.action === "get_district_alerts") {
      return jsonResponse({
        success: true,
        districts: readDistrictAlertsFromSheet(ss)
      });
    }

    // --------------------------------------------------------------------------
    // 2B. BITÁCORA PERMANENTE POR SED (APPEND-ONLY EN HOJA BITACORA_SED)
    // --------------------------------------------------------------------------
    if (data.action === "append_sed_bitacora") {
      var bitResult = appendBitacoraSedEntry(ss, data.entry || data);
      return jsonResponse(bitResult);
    }

    if (data.action === "get_sed_bitacora") {
      return jsonResponse({
        success: true,
        entries: readBitacoraSedFromSheet(ss)
      });
    }

    // --------------------------------------------------------------------------
    // 3. SINCRONIZACIÓN DE USUARIOS Y ACCESOS
    // --------------------------------------------------------------------------
    if (data.users && Array.isArray(data.users)) {
      var userSheet = ss.getSheetByName("ACCESOS") || ss.getSheetByName("accesos") || ss.getSheetByName("USUARIOS");
      if (!userSheet) {
        userSheet = ss.insertSheet("ACCESOS");
      }

      userSheet.clearContents();
      var userRows = [["Usuario", "Password", "Contratista", "Rol", "Estado"]];
      data.users.forEach(function(u) {
        userRows.push([
          u.user || "",
          u.password || "",
          u.contractor || u.user || "",
          u.role || "contractor",
          u.estado || "activo"
        ]);
      });
      userSheet.getRange(1, 1, userRows.length, 5).setValues(userRows);

      return jsonResponse({ success: true, message: "Usuarios sincronizados exitosamente." });
    }

    return jsonResponse({ success: false, message: "Acción no reconocida o datos incompletos." });

  } catch (err) {
    return jsonResponse({ success: false, error: err.toString(), message: err.toString() });
  } finally {
    if (locked) {
      lock.releaseLock();
    }
  }
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "get_sed_layers";
    if (action === "get_sed_layers") {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse({
        success: true,
        layers: readCapasSedFromSheet(ss)
      });
    }
    if (action === "get_district_alerts") {
      var ssAlert = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse({
        success: true,
        districts: readDistrictAlertsFromSheet(ssAlert)
      });
    }
    if (action === "get_sed_bitacora") {
      var ssBit = SpreadsheetApp.getActiveSpreadsheet();
      return jsonResponse({
        success: true,
        entries: readBitacoraSedFromSheet(ssBit)
      });
    }
    if (action === "get_contractor_logs") {
      var ssContractor = SpreadsheetApp.getActiveSpreadsheet();
      var empresaParam = (e && e.parameter && e.parameter.empresa)
        ? String(e.parameter.empresa).trim().toUpperCase()
        : "";
      var logsPayload = {
        success: true,
        liveSupported: true,
        rows: readContractorLogsFromSheet(ssContractor, empresaParam)
      };
      if (empresaParam) {
        logsPayload.filteredByEmpresa = empresaParam;
      }
      return jsonResponse(logsPayload);
    }
    if (action === "get_contractor_closures") {
      var empresaClosures = (e && e.parameter && e.parameter.empresa)
        ? String(e.parameter.empresa).trim().toUpperCase()
        : "";
      return jsonResponse(readContractorClosuresFromSheets(empresaClosures));
    }
    return jsonResponse({ success: true, status: "OK" });
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}

// ============================================================================
// SUPERVISIÓN PLUZ: UPSERT EN LOTE (1 FILA POR TICKET + HISTORIAL_JSON)
// ============================================================================

function normalizeSupHeaderKey(h) {
  return String(h || "").trim().toLowerCase().replace(/[\s\-]+/g, "_");
}

function cleanSupField(val) {
  if (val === null || val === undefined) return "";
  var s = String(val).trim();
  if (/^n\/?a$/i.test(s) || s === "--" || s === "null" || s === "undefined") return "";
  return s;
}

function formatCellDateLima(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, "GMT-5", "yyyy-MM-dd HH:mm:ss");
  }
  return cleanSupField(val);
}

function buildStateSignature(op, jc, fe, detOp, crit, detCrit) {
  return [
    String(op || "").trim().toUpperCase(),
    String(jc || "").trim().toUpperCase(),
    String(fe || "").trim(),
    String(detOp || "").trim(),
    String(crit || "").trim().toUpperCase(),
    String(detCrit || "").trim()
  ].join("||");
}

function buildCompactHistoryEvent(fecha, op, jc, fe, detOp, crit, detCrit, usuario) {
  var ev = { f: fecha || "" };
  if (op) ev.op = op;
  if (jc) ev.jc = jc;
  if (fe) ev.fe = fe;
  if (detOp) ev.do = detOp;
  if (crit) ev.cr = crit;
  if (detCrit) ev.dc = detCrit;
  if (usuario && usuario !== "PLUZ") ev.u = usuario;
  return ev;
}

function serializeHistorySafe(histArr) {
  if (!Array.isArray(histArr) || histArr.length === 0) return "";
  var copy = histArr.slice();
  var serialized = JSON.stringify(copy);
  while (serialized.length > MAX_HISTORIAL_JSON_CHARS && copy.length > 1) {
    copy.shift(); // Descartar evento más antiguo para respetar límite 50k de Google Sheets
    serialized = JSON.stringify(copy);
  }
  return serialized;
}

function ensureSupervisorHeaders(supSheet) {
  if (supSheet.getLastRow() === 0) {
    supSheet.getRange(1, 1, 1, SUPERVISOR_HEADERS.length).setValues([SUPERVISOR_HEADERS]);
    return SUPERVISOR_HEADERS.slice();
  }

  var lastCol = Math.max(supSheet.getLastColumn(), 1);
  var headerRow = supSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h) {
    return String(h || "").trim();
  });

  var existingKeys = {};
  for (var i = 0; i < headerRow.length; i++) {
    existingKeys[normalizeSupHeaderKey(headerRow[i])] = i;
  }

  var requiredCols = ["Fin_Estimado", "Actualizaciones", "Historial_JSON"];
  var added = false;
  for (var r = 0; r < requiredCols.length; r++) {
    var colName = requiredCols[r];
    var colKey = normalizeSupHeaderKey(colName);
    if (!existingKeys.hasOwnProperty(colKey)) {
      headerRow.push(colName);
      existingKeys[colKey] = headerRow.length - 1;
      added = true;
    }
  }

  if (added) {
    supSheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]);
  }
  return headerRow;
}

function buildColIndexMap(headerRow) {
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var k = normalizeSupHeaderKey(headerRow[i]);
    if (k && !map.hasOwnProperty(k)) {
      map[k] = i;
    }
  }
  return {
    fecha: map.fecha_hora !== undefined ? map.fecha_hora : (map.fecha !== undefined ? map.fecha : 0),
    ticket: map.ticket !== undefined ? map.ticket : 1,
    sed: map.sed !== undefined ? map.sed : 2,
    horaInicio: map.hora_inicio !== undefined ? map.hora_inicio : (map.horainicio !== undefined ? map.horainicio : 3),
    alimentador: map.alimentador !== undefined ? map.alimentador : 4,
    empresa: map.empresa !== undefined ? map.empresa : 5,
    estadoOp: map.estado_operativo !== undefined ? map.estado_operativo : 6,
    jc: map.jc !== undefined ? map.jc : (map.jefe_cuadrilla !== undefined ? map.jefe_cuadrilla : 7),
    finEstimado: map.fin_estimado !== undefined ? map.fin_estimado : (map.finestimado !== undefined ? map.finestimado : 8),
    detalleOp: map.detalle_operativo !== undefined ? map.detalle_operativo : 9,
    estadoCrit: map.estado_critico !== undefined ? map.estado_critico : 10,
    detalleCrit: map.detalle_critico !== undefined ? map.detalle_critico : 11,
    usuario: map.usuario !== undefined ? map.usuario : 12,
    actualizaciones: map.actualizaciones !== undefined ? map.actualizaciones : -1,
    historialJson: map.historial_json !== undefined ? map.historial_json : -1
  };
}

function upsertSupervisorEntries(ss, rawEntries) {
  var supSheet = ss.getSheetByName("SEGUIMIENTO_SUPERVISOR") || ss.getSheetByName("seguimiento_supervisor");
  if (!supSheet) {
    supSheet = ss.insertSheet("SEGUIMIENTO_SUPERVISOR");
  }

  var headerRow = ensureSupervisorHeaders(supSheet);
  var numCols = headerRow.length;
  var idx = buildColIndexMap(headerRow);

  var lastRow = supSheet.getLastRow();
  var allValues = lastRow > 1
    ? supSheet.getRange(2, 1, lastRow - 1, numCols).getValues()
    : [];

  // Mapa ticketUpper -> último índice en allValues (0-based respecto a fila 2)
  var ticketToIdx = {};
  for (var r = 0; r < allValues.length; r++) {
    var tExisting = cleanSupField(allValues[r][idx.ticket]).toUpperCase();
    if (tExisting) {
      ticketToIdx[tExisting] = r;
    }
  }

  var inserted = 0;
  var updated = 0;
  var skipped = 0;
  var dirtyRows = {}; // rowIndex0Based -> true
  var rowsToAppend = [];

  for (var i = 0; i < rawEntries.length; i++) {
    var entry = rawEntries[i] || {};
    var ticket = cleanSupField(entry.ticket);
    if (!ticket) continue;

    var tKey = ticket.toUpperCase();
    var sed = cleanSupField(entry.sed).toUpperCase();
    var horaInicio = cleanSupField(entry.horaInicio || entry.hora_inicio || entry.fechaInicio || entry.fecha_inicio);
    var alimentador = cleanSupField(entry.alimentador).toUpperCase();
    var empresa = cleanSupField(entry.empresa || entry.contratista).toUpperCase();

    var estadoOp = cleanSupField(entry.estadoOperativo !== undefined ? entry.estadoOperativo : entry.estado).toUpperCase();
    var jc = cleanSupField(entry.jefeCuadrilla !== undefined ? entry.jefeCuadrilla : entry.jc).toUpperCase();
    var finEstimado = cleanSupField(entry.finEstimado || entry.Fin_Estimado || entry.horaFinEstimada || entry.fechaFinEstimada);
    var detalleOp = cleanSupField(entry.detalleOperativo !== undefined ? entry.detalleOperativo : entry.detalle);
    var estadoCrit = cleanSupField(entry.estadoCritico).toUpperCase();
    var detalleCrit = cleanSupField(entry.detalleCritico);

    if (!estadoCrit && (estadoOp === "QUANTICO" || estadoOp === "CRITICO")) {
      estadoCrit = estadoOp;
      detalleCrit = detalleOp;
      estadoOp = "";
      detalleOp = "";
    }

    var fechaHora = cleanSupField(entry.fecha) || Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");
    var usuario = cleanSupField(entry.usuario) || "PLUZ";

    if (ticketToIdx.hasOwnProperty(tKey)) {
      var rowIdx = ticketToIdx[tKey];
      var row = rowIdx < allValues.length ? allValues[rowIdx] : rowsToAppend[rowIdx - allValues.length];

      var curFecha = formatCellDateLima(row[idx.fecha]);
      var curOp = cleanSupField(row[idx.estadoOp]).toUpperCase();
      var curJc = cleanSupField(row[idx.jc]).toUpperCase();
      var curFe = formatCellDateLima(row[idx.finEstimado]);
      var curDetOp = cleanSupField(row[idx.detalleOp]);
      var curCrit = cleanSupField(row[idx.estadoCrit]).toUpperCase();
      var curDetCrit = cleanSupField(row[idx.detalleCrit]);
      var curUser = cleanSupField(row[idx.usuario]) || "PLUZ";

      var curSig = buildStateSignature(curOp, curJc, curFe, curDetOp, curCrit, curDetCrit);
      var newSig = buildStateSignature(estadoOp, jc, finEstimado, detalleOp, estadoCrit, detalleCrit);

      if (curSig === newSig) {
        skipped++;
        continue;
      }

      // Empujar snapshot anterior a Historial_JSON
      var histArr = [];
      if (idx.historialJson >= 0) {
        var rawHist = cleanSupField(row[idx.historialJson]);
        if (rawHist) {
          try {
            var parsed = JSON.parse(rawHist);
            if (Array.isArray(parsed)) histArr = parsed;
          } catch (e) {
            histArr = [];
          }
        }
      }

      histArr.push(buildCompactHistoryEvent(curFecha, curOp, curJc, curFe, curDetOp, curCrit, curDetCrit, curUser));

      var prevCount = idx.actualizaciones >= 0 ? parseInt(row[idx.actualizaciones], 10) : NaN;
      var newCount = (!isNaN(prevCount) && prevCount >= 1) ? (prevCount + 1) : (histArr.length + 1);

      row[idx.fecha] = fechaHora;
      row[idx.ticket] = ticket;
      if (sed) row[idx.sed] = sed;
      if (horaInicio) row[idx.horaInicio] = horaInicio;
      if (alimentador) row[idx.alimentador] = alimentador;
      if (empresa) row[idx.empresa] = empresa;
      row[idx.estadoOp] = estadoOp;
      row[idx.jc] = jc;
      row[idx.finEstimado] = finEstimado;
      row[idx.detalleOp] = detalleOp;
      row[idx.estadoCrit] = estadoCrit;
      row[idx.detalleCrit] = detalleCrit;
      row[idx.usuario] = usuario;
      if (idx.actualizaciones >= 0) row[idx.actualizaciones] = newCount;
      if (idx.historialJson >= 0) row[idx.historialJson] = serializeHistorySafe(histArr);

      if (rowIdx < allValues.length) {
        dirtyRows[rowIdx] = true;
      }
      updated++;
    } else {
      var newRow = [];
      for (var c = 0; c < numCols; c++) newRow.push("");
      newRow[idx.fecha] = fechaHora;
      newRow[idx.ticket] = ticket;
      newRow[idx.sed] = sed;
      newRow[idx.horaInicio] = horaInicio;
      newRow[idx.alimentador] = alimentador;
      newRow[idx.empresa] = empresa;
      newRow[idx.estadoOp] = estadoOp;
      newRow[idx.jc] = jc;
      newRow[idx.finEstimado] = finEstimado;
      newRow[idx.detalleOp] = detalleOp;
      newRow[idx.estadoCrit] = estadoCrit;
      newRow[idx.detalleCrit] = detalleCrit;
      newRow[idx.usuario] = usuario;
      if (idx.actualizaciones >= 0) newRow[idx.actualizaciones] = 1;
      if (idx.historialJson >= 0) newRow[idx.historialJson] = "";

      ticketToIdx[tKey] = allValues.length + rowsToAppend.length;
      rowsToAppend.push(newRow);
      inserted++;
    }
  }

  // Persistir filas existentes modificadas
  var dirtyKeys = Object.keys(dirtyRows);
  for (var d = 0; d < dirtyKeys.length; d++) {
    var rIdx = parseInt(dirtyKeys[d], 10);
    supSheet.getRange(rIdx + 2, 1, 1, numCols).setValues([allValues[rIdx]]);
  }

  // Persistir filas nuevas en bloque
  if (rowsToAppend.length > 0) {
    supSheet.getRange(lastRow + 1, 1, rowsToAppend.length, numCols).setValues(rowsToAppend);
  }

  var msgParts = [];
  if (inserted > 0) msgParts.push(inserted + " nuevos");
  if (updated > 0) msgParts.push(updated + " actualizados");
  if (skipped > 0) msgParts.push(skipped + " sin cambios");
  var summaryMsg = msgParts.length > 0
    ? "SEGUIMIENTO_SUPERVISOR: " + msgParts.join(", ") + "."
    : "Sin cambios para registrar.";

  return {
    success: true,
    inserted: inserted,
    updated: updated,
    skipped: skipped,
    total: inserted + updated + skipped,
    message: summaryMsg
  };
}

// ============================================================================
// ARCHIVADO AUTOMÁTICO DIARIO (TRIGGER 03:00 AM LIMA)
// ============================================================================

function parseDateLimaMs(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.getTime();
  }
  var s = cleanSupField(val);
  if (!s) return 0;
  // Formato YYYY-MM-DD HH:mm:ss
  var iso = s.replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) && iso.indexOf("Z") === -1 && iso.indexOf("-05") === -1) {
    iso += "-05:00";
  }
  var d = new Date(iso);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

function rowHasCriticoOrQuantico(row, idx) {
  var crit = cleanSupField(row[idx.estadoCrit]).toUpperCase();
  var op = cleanSupField(row[idx.estadoOp]).toUpperCase();
  if (crit.indexOf("CRIT") !== -1 || crit.indexOf("QUANT") !== -1) return true;
  if (op.indexOf("CRIT") !== -1 || op.indexOf("QUANT") !== -1) return true;
  if (idx.historialJson >= 0) {
    var histRaw = cleanSupField(row[idx.historialJson]).toUpperCase();
    if (histRaw.indexOf("CRIT") !== -1 || histRaw.indexOf("QUANT") !== -1) return true;
  }
  return false;
}

/**
 * Mueve a SEGUIMIENTO_SUPERVISOR_ARCHIVO los tickets cerrados (no en BASE_PENDIENTES),
 * cuya última actualización tenga más de `diasRetencion` días (por defecto 7),
 * y que nunca hayan sido CRITICO ni QUANTICO.
 * Configurar en Apps Script -> Activadores -> Diario 3:00-4:00 AM.
 */
function archivarSeguimientoAntiguo(diasRetencion) {
  var retentionDays = (typeof diasRetencion === "number" && diasRetencion > 0) ? diasRetencion : DEFAULT_RETENTION_DAYS;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    Logger.log("archivarSeguimientoAntiguo: no se pudo adquirir LockService.");
    return;
  }

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var supSheet = ss.getSheetByName("SEGUIMIENTO_SUPERVISOR") || ss.getSheetByName("seguimiento_supervisor");
    if (!supSheet || supSheet.getLastRow() <= 1) return;

    var headerRow = ensureSupervisorHeaders(supSheet);
    var numCols = headerRow.length;
    var idx = buildColIndexMap(headerRow);

    // 1. Leer tickets activos en BASE_PENDIENTES
    var activeTickets = {};
    var pendSheet = ss.getSheetByName("BASE_PENDIENTES");
    if (pendSheet && pendSheet.getLastRow() > 1) {
      var pendVals = pendSheet.getDataRange().getValues();
      var pendHeaders = pendVals[0];
      var pendTicketCol = 0;
      for (var c = 0; c < pendHeaders.length; c++) {
        var ph = normalizeSupHeaderKey(pendHeaders[c]);
        if (ph.indexOf("ticket") !== -1 || ph.indexOf("aviso") !== -1) {
          pendTicketCol = c;
          break;
        }
      }
      for (var p = 1; p < pendVals.length; p++) {
        var pt = cleanSupField(pendVals[p][pendTicketCol]).toUpperCase();
        if (pt) activeTickets[pt] = true;
      }
    }

    // 2. Separar filas a conservar vs archivar
    var cutoffMs = Date.now() - (retentionDays * 24 * 60 * 60 * 1000);
    var lastRow = supSheet.getLastRow();
    var dataRows = supSheet.getRange(2, 1, lastRow - 1, numCols).getValues();

    var keepRows = [];
    var archiveRows = [];

    for (var r = 0; r < dataRows.length; r++) {
      var row = dataRows[r];
      var tKey = cleanSupField(row[idx.ticket]).toUpperCase();
      if (!tKey) continue;

      var isActive = activeTickets.hasOwnProperty(tKey);
      var isCritical = rowHasCriticoOrQuantico(row, idx);
      var rowMs = parseDateLimaMs(row[idx.fecha]);
      var isOld = rowMs > 0 && rowMs < cutoffMs;

      if (!isActive && !isCritical && isOld) {
        archiveRows.push(row);
      } else {
        keepRows.push(row);
      }
    }

    if (archiveRows.length === 0) {
      Logger.log("archivarSeguimientoAntiguo: 0 filas para archivar.");
      return;
    }

    // 3. Escribir filas archivadas en SEGUIMIENTO_SUPERVISOR_ARCHIVO
    var archSheet = ss.getSheetByName("SEGUIMIENTO_SUPERVISOR_ARCHIVO");
    if (!archSheet) {
      archSheet = ss.insertSheet("SEGUIMIENTO_SUPERVISOR_ARCHIVO");
      archSheet.getRange(1, 1, 1, numCols).setValues([headerRow]);
    } else if (archSheet.getLastRow() === 0) {
      archSheet.getRange(1, 1, 1, numCols).setValues([headerRow]);
    }
    var archLastRow = archSheet.getLastRow();
    archSheet.getRange(archLastRow + 1, 1, archiveRows.length, numCols).setValues(archiveRows);

    // 4. Reescribir SEGUIMIENTO_SUPERVISOR en bloque con keepRows (preserva gid)
    if (keepRows.length > 0) {
      supSheet.getRange(2, 1, keepRows.length, numCols).setValues(keepRows);
    }
    var remainingRows = (lastRow - 1) - keepRows.length;
    if (remainingRows > 0) {
      supSheet.getRange(2 + keepRows.length, 1, remainingRows, numCols).clearContent();
    }

    Logger.log("archivarSeguimientoAntiguo: archivadas " + archiveRows.length + " filas, conservadas " + keepRows.length + " filas.");
  } finally {
    lock.releaseLock();
  }
}

function readCapasSedFromSheet(ss) {
  var layerSheet = ss.getSheetByName("CAPAS_SED") || ss.getSheetByName("capas_sed");
  if (!layerSheet || layerSheet.getLastRow() <= 1) {
    return [];
  }
  var values = layerSheet.getDataRange().getValues();
  var layers = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var name = String(row[0] || "").trim().toUpperCase();
    var sedsRaw = String(row[1] || "").trim();
    if (!name || !sedsRaw) continue;
    var seds = sedsRaw.split(/[\r\n,;\t\s]+/).map(function(s) { return s.trim().toUpperCase(); }).filter(Boolean);
    if (seds.length === 0) continue;
    layers.push({
      name: name,
      seds: seds,
      updatedBy: String(row[3] || "PLUZ").trim(),
      updatedAt: String(row[4] || "").trim()
    });
  }
  return layers;
}

function readDistrictAlertsFromSheet(ss) {
  var alertSheet = ss.getSheetByName("ALERTAS_DISTRITOS") || ss.getSheetByName("alertas_distritos");
  if (!alertSheet || alertSheet.getLastRow() < 2) {
    return [];
  }
  var values = alertSheet.getDataRange().getValues();
  var seen = {};
  var districts = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var dist = String(row[0] || "").replace(/\s+/g, " ").trim().toUpperCase();
    var activo = String(row[1] === undefined || row[1] === null ? "SI" : row[1]).trim().toUpperCase();
    if (!dist || dist === "N/A" || dist === "--") continue;
    if (activo === "NO" || activo === "FALSE" || activo === "0") continue;
    var key = dist;
    if (typeof dist.normalize === "function") {
      key = dist.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    if (seen[key]) continue;
    seen[key] = true;
    districts.push(dist);
  }
  return districts;
}

function ensureBitacoraSedSheet(ss) {
  var sheet = ss.getSheetByName("BITACORA_SED") || ss.getSheetByName("bitacora_sed");
  if (!sheet) {
    sheet = ss.insertSheet("BITACORA_SED");
    sheet.getRange(1, 1, 1, BITACORA_SED_HEADERS.length).setValues([BITACORA_SED_HEADERS]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, BITACORA_SED_HEADERS.length).setValues([BITACORA_SED_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function appendBitacoraSedEntry(ss, raw) {
  var sheet = ensureBitacoraSedSheet(ss);
  var nowStr = Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");
  var fecha = cleanSupField(raw.fecha || raw.Fecha_Hora) || nowStr;
  var sed = cleanSupField(raw.sed || raw.SED).toUpperCase();
  var alimentador = cleanSupField(raw.alimentador || raw.Alimentador).toUpperCase();
  var ticket = cleanSupField(raw.ticket || raw.Ticket);
  var llave = cleanSupField(raw.llave || raw.Llave).toUpperCase();
  var tipoFalla = Array.isArray(raw.tipoFalla)
    ? raw.tipoFalla.map(function(x) { return cleanSupField(x).toUpperCase(); }).filter(Boolean).join(", ")
    : cleanSupField(raw.tipoFalla || raw.Tipo_Falla).toUpperCase();
  var descripcion = cleanSupField(raw.descripcion || raw.Descripcion);
  var usuario = cleanSupField(raw.usuario || raw.Usuario) || "PLUZ";

  if (!sed) {
    return { success: false, message: "El código de SED es obligatorio." };
  }
  if (!llave && !tipoFalla && !descripcion) {
    return { success: false, message: "Debe ingresar llave, tipo de falla o descripción." };
  }

  sheet.appendRow([fecha, sed, alimentador, ticket, llave, tipoFalla, descripcion, usuario]);

  return {
    success: true,
    message: "Registro guardado en BITACORA_SED para SED " + sed + ".",
    entry: {
      fecha: fecha,
      sed: sed,
      alimentador: alimentador,
      ticket: ticket,
      llave: llave,
      tipoFalla: tipoFalla,
      descripcion: descripcion,
      usuario: usuario
    }
  };
}

function readBitacoraSedFromSheet(ss) {
  var sheet = ss.getSheetByName("BITACORA_SED") || ss.getSheetByName("bitacora_sed");
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var sed = cleanSupField(row[1]).toUpperCase();
    if (!sed) continue;
    out.push({
      fecha: formatCellDateLima(row[0]),
      sed: sed,
      alimentador: cleanSupField(row[2]).toUpperCase(),
      ticket: cleanSupField(row[3]),
      llave: cleanSupField(row[4]).toUpperCase(),
      tipoFalla: cleanSupField(row[5]).toUpperCase(),
      descripcion: cleanSupField(row[6]),
      usuario: cleanSupField(row[7]) || "PLUZ"
    });
  }
  return out;
}

// ============================================================================
// SUPERVISIÓN CONTRATISTA (ALFACO): UPSERT 1 FILA/TICKET + MIGRACIÓN CERRADOS
// ============================================================================

function ensureContractorHeaders(sheet, expectedHeaders) {
  var headers = (Array.isArray(expectedHeaders) && expectedHeaders.length > 0)
    ? expectedHeaders
    : CONTRACTOR_HEADERS;

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    if (typeof sheet.setFrozenRows === "function") {
      sheet.setFrozenRows(1);
    }
    return headers.slice();
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h) {
    return String(h || "").trim();
  });

  var existingKeys = {};
  for (var i = 0; i < headerRow.length; i++) {
    existingKeys[normalizeSupHeaderKey(headerRow[i])] = i;
  }

  var added = false;
  for (var r = 0; r < headers.length; r++) {
    var colName = headers[r];
    var colKey = normalizeSupHeaderKey(colName);
    if (!existingKeys.hasOwnProperty(colKey)) {
      headerRow.push(colName);
      existingKeys[colKey] = headerRow.length - 1;
      added = true;
    }
  }

  if (added) {
    sheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]);
  }
  if (typeof sheet.setFrozenRows === "function") {
    sheet.setFrozenRows(1);
  }
  return headerRow;
}

function buildContractorColIndexMap(headerRow) {
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var k = normalizeSupHeaderKey(headerRow[i]);
    if (k && !map.hasOwnProperty(k)) {
      map[k] = i;
    }
  }
  return {
    fecha: map.fecha_actualizacion !== undefined ? map.fecha_actualizacion : 0,
    ticket: map.ticket !== undefined ? map.ticket : 1,
    odm: map.odm !== undefined ? map.odm : 2,
    empresa: map.empresa !== undefined ? map.empresa : 3,
    estado: map.estado !== undefined ? map.estado : 4,
    tecnico: map.tecnico !== undefined ? map.tecnico : 5,
    telefonoTecnico: map.telefono_tecnico !== undefined ? map.telefono_tecnico : -1,
    infoTecnico: map.info_tecnico !== undefined ? map.info_tecnico : -1,
    codigo: map.codigo !== undefined ? map.codigo : 6,
    horaRestauracion: map.hora_restauracion !== undefined ? map.hora_restauracion : 7,
    descargo: map.descargo !== undefined ? map.descargo : 8,
    sed: map.sed !== undefined ? map.sed : 9,
    suministro: map.suministro !== undefined ? map.suministro : 10,
    intervalo: map.intervalo !== undefined ? map.intervalo : 11,
    usuario: map.usuario !== undefined ? map.usuario : 12,
    historialJson: map.historial_json !== undefined ? map.historial_json : 13,
    ordenRuta: map.orden_ruta !== undefined ? map.orden_ruta : -1,
    cerradoOms: map.cerrado_oms !== undefined ? map.cerrado_oms : -1,
    fechaMigracion: map.fecha_migracion !== undefined ? map.fecha_migracion : -1
  };
}

function buildContractorStateSignature(estado, tecnico, telefonoTecnico, infoTecnico, codigo, horaRest, descargo, odm, empresa, sed, suministro, intervalo, ordenRuta, cerradoOms) {
  return [
    String(estado || "").trim().toUpperCase(),
    String(tecnico || "").trim().toUpperCase(),
    String(telefonoTecnico || "").trim(),
    String(infoTecnico || "").trim().toUpperCase(),
    String(codigo || "").trim().toUpperCase(),
    String(horaRest || "").trim(),
    String(descargo || "").trim(),
    String(odm || "").trim().toUpperCase(),
    String(empresa || "").trim().toUpperCase(),
    String(sed || "").trim().toUpperCase(),
    String(suministro || "").trim(),
    String(intervalo || "").trim(),
    String(ordenRuta || "").trim(),
    String(cerradoOms || "").trim().toUpperCase()
  ].join("||");
}

function buildContractorHistoryEvent(fecha, estado, tecnico, codigo, horaRest, descargo, usuario) {
  var ev = { f: fecha || "" };
  if (estado) ev.est = estado;
  if (tecnico) ev.tec = tecnico;
  if (codigo) ev.cod = codigo;
  if (horaRest) ev.hr = horaRest;
  if (descargo) ev.d = descargo;
  if (usuario) ev.u = usuario;
  return ev;
}

function upsertContractorEntries(ss, rawEntries) {
  var lock = LockService.getScriptLock();
  var acquiredHere = false;
  if (typeof lock.hasLock !== "function" || !lock.hasLock()) {
    if (!lock.tryLock(25000)) {
      return {
        success: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        message: "Servidor ocupado, reintenta en unos segundos."
      };
    }
    acquiredHere = true;
  }

  try {
    var targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
    var entries = Array.isArray(rawEntries) ? rawEntries : (rawEntries ? [rawEntries] : []);

    var sheet = targetSs.getSheetByName(CONTRACTOR_SHEET_NAME)
      || targetSs.getSheetByName(CONTRACTOR_SHEET_NAME.toLowerCase());
    if (!sheet) {
      sheet = targetSs.insertSheet(CONTRACTOR_SHEET_NAME);
    }

    var headerRow = ensureContractorHeaders(sheet, CONTRACTOR_HEADERS);
    var numCols = headerRow.length;
    var idx = buildContractorColIndexMap(headerRow);

    var lastRow = sheet.getLastRow();
    var allValues = lastRow > 1
      ? sheet.getRange(2, 1, lastRow - 1, numCols).getValues()
      : [];

    var ticketToIdx = {};
    for (var r = 0; r < allValues.length; r++) {
      var tExisting = cleanSupField(allValues[r][idx.ticket]).toUpperCase();
      if (tExisting) {
        ticketToIdx[tExisting] = r;
      }
    }

    var inserted = 0;
    var updated = 0;
    var skipped = 0;
    var forbidden = 0;
    var locked = 0;
    var lockedTickets = [];
    var dirtyRows = {};
    var rowsToAppend = [];

    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i] || {};
      var ticket = cleanSupField(entry.ticket !== undefined ? entry.ticket : entry.Ticket);
      if (!ticket) continue;

      var tKey = ticket.toUpperCase();
      var odm = cleanSupField(entry.odm !== undefined ? entry.odm : entry.ODM);
      var empresa = cleanSupField(
        entry.empresa !== undefined ? entry.empresa
          : (entry.Empresa !== undefined ? entry.Empresa
            : (entry.contratista !== undefined ? entry.contratista : entry.Contratista))
      ).toUpperCase();
      var estado = cleanSupField(entry.estado !== undefined ? entry.estado : entry.Estado).toUpperCase();
      var tecnico = cleanSupField(entry.tecnico !== undefined ? entry.tecnico : entry.Tecnico);
      var telefonoTecnico = cleanSupField(
        entry.tecnicoTelefono !== undefined ? entry.tecnicoTelefono
          : (entry.telefonoTecnico !== undefined ? entry.telefonoTecnico : entry.Telefono_Tecnico)
      );
      var infoTecnico = cleanSupField(
        entry.tecnicoInfo !== undefined ? entry.tecnicoInfo
          : (entry.infoTecnico !== undefined ? entry.infoTecnico : entry.Info_Tecnico)
      );
      var codigo = cleanSupField(entry.codigo !== undefined ? entry.codigo : entry.Codigo);
      var horaRest = cleanSupField(
        entry.horaRestauracion !== undefined ? entry.horaRestauracion
          : (entry.hora_restauracion !== undefined ? entry.hora_restauracion : entry.Hora_Restauracion)
      );
      var descargo = cleanSupField(entry.descargo !== undefined ? entry.descargo : entry.Descargo);
      var sed = cleanSupField(entry.sed !== undefined ? entry.sed : entry.SED).toUpperCase();
      var suministro = cleanSupField(entry.suministro !== undefined ? entry.suministro : entry.Suministro);
      var intervalo = cleanSupField(entry.intervalo !== undefined ? entry.intervalo : entry.Intervalo);
      var usuario = cleanSupField(entry.usuario !== undefined ? entry.usuario : entry.Usuario) || "CONTRATISTA";
      var fechaAct = cleanSupField(entry.fechaActualizacion || entry.Fecha_Actualizacion || entry.fecha)
        || Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");

      var hasExplicitTecnico = (entry.tecnico !== undefined || entry.Tecnico !== undefined);
      var hasOrdenProp = Object.prototype.hasOwnProperty.call(entry, "ordenRuta")
        || Object.prototype.hasOwnProperty.call(entry, "Orden_Ruta");
      var rawOrden = Object.prototype.hasOwnProperty.call(entry, "ordenRuta")
        ? entry.ordenRuta
        : entry.Orden_Ruta;
      var isClosingNow = Boolean(
        entry.closeOms === true
        || entry.closedOms === true
        || entry.cerradoOms === true
        || String(entry.cerradoOms || entry.Cerrado_OMS || "").trim().toUpperCase() === "SI"
      );

      if (ticketToIdx.hasOwnProperty(tKey)) {
        var rowIdx = ticketToIdx[tKey];
        var row = rowIdx < allValues.length ? allValues[rowIdx] : rowsToAppend[rowIdx - allValues.length];

        var curFecha = formatCellDateLima(row[idx.fecha]);
        var curOdm = cleanSupField(row[idx.odm]);
        var curEmpresa = cleanSupField(row[idx.empresa]).toUpperCase();
        if (curEmpresa && empresa && curEmpresa !== empresa) {
          forbidden++;
          continue;
        }
        var curEstado = cleanSupField(row[idx.estado]).toUpperCase();
        var curTecnico = cleanSupField(row[idx.tecnico]);
        var curTelefonoTecnico = idx.telefonoTecnico >= 0 ? cleanSupField(row[idx.telefonoTecnico]) : "";
        var curInfoTecnico = idx.infoTecnico >= 0 ? cleanSupField(row[idx.infoTecnico]) : "";
        var curCodigo = cleanSupField(row[idx.codigo]);
        var curHoraRest = formatCellDateLima(row[idx.horaRestauracion]);
        var curDescargo = cleanSupField(row[idx.descargo]);
        var curSed = cleanSupField(row[idx.sed]).toUpperCase();
        var curSuministro = cleanSupField(row[idx.suministro]);
        var curIntervalo = cleanSupField(row[idx.intervalo]);
        var curUser = cleanSupField(row[idx.usuario]) || "CONTRATISTA";
        var curOrdenRuta = idx.ordenRuta >= 0 ? cleanSupField(row[idx.ordenRuta]) : "";
        var curCerradoOms = idx.cerradoOms >= 0 ? cleanSupField(row[idx.cerradoOms]).toUpperCase() : "";

        if (curCerradoOms === "SI" && !isClosingNow) {
          locked++;
          lockedTickets.push(ticket);
          continue;
        }

        var tecnicoChanged = hasExplicitTecnico && (cleanSupField(tecnico).toUpperCase() !== curTecnico.toUpperCase());

        var nextOrdenRuta = curOrdenRuta;
        if (hasOrdenProp && rawOrden !== undefined) {
          if (rawOrden === null || cleanSupField(rawOrden) === "" || rawOrden === 0 || String(rawOrden).trim() === "0") {
            nextOrdenRuta = "";
          } else {
            var numOrden = Number(rawOrden);
            if (!isNaN(numOrden) && numOrden !== Infinity && Math.floor(numOrden) >= 1) {
              nextOrdenRuta = String(Math.floor(numOrden));
            }
          }
        }

        var nextCerradoOms = (isClosingNow || String(curCerradoOms).trim().toUpperCase() === "SI") ? "SI" : "";

        var nextOdm = odm || curOdm;
        var nextEmpresa = empresa || curEmpresa;
        var nextEstado = estado || curEstado;
        var nextTecnico = tecnico || curTecnico;
        var nextTelefonoTecnico = tecnicoChanged ? telefonoTecnico : (telefonoTecnico || curTelefonoTecnico);
        var nextInfoTecnico = tecnicoChanged ? infoTecnico : (infoTecnico || curInfoTecnico);
        var nextCodigo = codigo || curCodigo;
        var nextHoraRest = horaRest || curHoraRest;
        var nextDescargo = descargo || curDescargo;
        var nextSed = sed || curSed;
        var nextSuministro = suministro || curSuministro;
        var nextIntervalo = intervalo || curIntervalo;
        var nextUser = usuario || curUser;

        var curSig = buildContractorStateSignature(
          curEstado, curTecnico, curTelefonoTecnico, curInfoTecnico, curCodigo, curHoraRest, curDescargo,
          curOdm, curEmpresa, curSed, curSuministro, curIntervalo, curOrdenRuta, curCerradoOms
        );
        var newSig = buildContractorStateSignature(
          nextEstado, nextTecnico, nextTelefonoTecnico, nextInfoTecnico, nextCodigo, nextHoraRest, nextDescargo,
          nextOdm, nextEmpresa, nextSed, nextSuministro, nextIntervalo, nextOrdenRuta, nextCerradoOms
        );

        if (curSig === newSig) {
          skipped++;
          continue;
        }

        var histArr = [];
        var rawHist = cleanSupField(row[idx.historialJson]);
        if (rawHist) {
          try {
            var parsed = JSON.parse(rawHist);
            if (Array.isArray(parsed)) histArr = parsed;
          } catch (parseErr) {
            histArr = [];
          }
        }
        if (histArr.length === 0 && (curEstado || curTecnico || curCodigo || curHoraRest || curDescargo)) {
          histArr.push(buildContractorHistoryEvent(
            curFecha, curEstado, curTecnico, curCodigo, curHoraRest, curDescargo, curUser
          ));
        }
        histArr.push(buildContractorHistoryEvent(
          fechaAct, nextEstado, nextTecnico, nextCodigo, nextHoraRest, nextDescargo, nextUser
        ));

        row[idx.fecha] = fechaAct;
        row[idx.ticket] = ticket;
        row[idx.odm] = nextOdm;
        row[idx.empresa] = nextEmpresa;
        row[idx.estado] = nextEstado;
        row[idx.tecnico] = nextTecnico;
        if (idx.telefonoTecnico >= 0) row[idx.telefonoTecnico] = nextTelefonoTecnico;
        if (idx.infoTecnico >= 0) row[idx.infoTecnico] = nextInfoTecnico;
        row[idx.codigo] = nextCodigo;
        row[idx.horaRestauracion] = nextHoraRest;
        row[idx.descargo] = nextDescargo;
        row[idx.sed] = nextSed;
        row[idx.suministro] = nextSuministro;
        row[idx.intervalo] = nextIntervalo;
        row[idx.usuario] = nextUser;
        row[idx.historialJson] = serializeHistorySafe(histArr);
        if (idx.ordenRuta >= 0) row[idx.ordenRuta] = nextOrdenRuta;
        if (idx.cerradoOms >= 0) row[idx.cerradoOms] = nextCerradoOms;

        if (rowIdx < allValues.length) {
          dirtyRows[rowIdx] = true;
        }
        updated++;
      } else {
        var newRow = [];
        for (var c = 0; c < numCols; c++) newRow.push("");
        var initHist = [buildContractorHistoryEvent(
          fechaAct, estado, tecnico, codigo, horaRest, descargo, usuario
        )];

        var initOrdenRuta = "";
        if (hasOrdenProp && rawOrden !== undefined && rawOrden !== null && cleanSupField(rawOrden) !== "" && rawOrden !== 0 && String(rawOrden).trim() !== "0") {
          var initNumOrden = Number(rawOrden);
          if (!isNaN(initNumOrden) && initNumOrden !== Infinity && Math.floor(initNumOrden) >= 1) {
            initOrdenRuta = String(Math.floor(initNumOrden));
          }
        }
        var initCerradoOms = isClosingNow ? "SI" : "";

        newRow[idx.fecha] = fechaAct;
        newRow[idx.ticket] = ticket;
        newRow[idx.odm] = odm;
        newRow[idx.empresa] = empresa;
        newRow[idx.estado] = estado;
        newRow[idx.tecnico] = tecnico;
        if (idx.telefonoTecnico >= 0) newRow[idx.telefonoTecnico] = telefonoTecnico;
        if (idx.infoTecnico >= 0) newRow[idx.infoTecnico] = infoTecnico;
        newRow[idx.codigo] = codigo;
        newRow[idx.horaRestauracion] = horaRest;
        newRow[idx.descargo] = descargo;
        newRow[idx.sed] = sed;
        newRow[idx.suministro] = suministro;
        newRow[idx.intervalo] = intervalo;
        newRow[idx.usuario] = usuario;
        newRow[idx.historialJson] = serializeHistorySafe(initHist);
        if (idx.ordenRuta >= 0) newRow[idx.ordenRuta] = initOrdenRuta;
        if (idx.cerradoOms >= 0) newRow[idx.cerradoOms] = initCerradoOms;

        ticketToIdx[tKey] = allValues.length + rowsToAppend.length;
        rowsToAppend.push(newRow);
        inserted++;
      }
    }

    var dirtyKeys = Object.keys(dirtyRows);
    for (var d = 0; d < dirtyKeys.length; d++) {
      var rIdx = parseInt(dirtyKeys[d], 10);
      sheet.getRange(rIdx + 2, 1, 1, numCols).setValues([allValues[rIdx]]);
    }

    if (rowsToAppend.length > 0) {
      sheet.getRange(lastRow + 1, 1, rowsToAppend.length, numCols).setValues(rowsToAppend);
    }

    if (forbidden > 0 && inserted === 0 && updated === 0 && skipped === 0 && locked === 0) {
      return {
        success: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        forbidden: forbidden,
        locked: 0,
        lockedTickets: [],
        message: "No autorizado: el ticket pertenece a otra contratista."
      };
    }

    if (locked > 0 && inserted === 0 && updated === 0 && skipped === 0 && forbidden === 0) {
      return {
        success: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        forbidden: 0,
        locked: locked,
        lockedTickets: lockedTickets,
        message: "Ticket(s) ya cerrado(s) en OMS (Cerrado_OMS=SI) y bloqueado(s) contra edición: " + lockedTickets.join(", ") + "."
      };
    }

    var msgParts = [];
    if (inserted > 0) msgParts.push(inserted + " nuevos");
    if (updated > 0) msgParts.push(updated + " actualizados");
    if (skipped > 0) msgParts.push(skipped + " sin cambios");
    if (forbidden > 0) msgParts.push(forbidden + " omitidos por otra contratista");
    if (locked > 0) msgParts.push(locked + " bloqueados (Cerrado_OMS)");
    var summaryMsg = msgParts.length > 0
      ? CONTRACTOR_SHEET_NAME + ": " + msgParts.join(", ") + "."
      : "Sin cambios para registrar.";

    return {
      success: true,
      inserted: inserted,
      updated: updated,
      skipped: skipped,
      forbidden: forbidden,
      locked: locked,
      lockedTickets: lockedTickets,
      message: summaryMsg
    };
  } finally {
    if (acquiredHere) {
      lock.releaseLock();
    }
  }
}

function readContractorLogsFromSheet(ss, empresaFilter) {
  var targetEmpresa = empresaFilter ? String(empresaFilter).trim().toUpperCase() : "";
  var targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
  var sheet = targetSs.getSheetByName(CONTRACTOR_SHEET_NAME)
    || targetSs.getSheetByName(CONTRACTOR_SHEET_NAME.toLowerCase());
  if (!sheet || sheet.getLastRow() <= 1) {
    return [];
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var lastRow = sheet.getLastRow();
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headerRow = (values[0] || []).map(function(h) {
    return String(h || "").trim();
  });
  var idx = buildContractorColIndexMap(headerRow);

  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var ticket = idx.ticket >= 0 ? cleanSupField(row[idx.ticket]) : "";
    if (!ticket) continue;
    var empresaVal = idx.empresa >= 0 ? cleanSupField(row[idx.empresa]).toUpperCase() : "";
    if (targetEmpresa && empresaVal !== targetEmpresa) continue;

    out.push({
      Fecha_Actualizacion: idx.fecha >= 0 ? formatCellDateLima(row[idx.fecha]) : "",
      Ticket: ticket,
      ODM: idx.odm >= 0 ? cleanSupField(row[idx.odm]) : "",
      Empresa: empresaVal,
      Estado: idx.estado >= 0 ? cleanSupField(row[idx.estado]).toUpperCase() : "",
      Tecnico: idx.tecnico >= 0 ? cleanSupField(row[idx.tecnico]) : "",
      Codigo: idx.codigo >= 0 ? cleanSupField(row[idx.codigo]) : "",
      Hora_Restauracion: idx.horaRestauracion >= 0 ? formatCellDateLima(row[idx.horaRestauracion]) : "",
      Descargo: idx.descargo >= 0 ? cleanSupField(row[idx.descargo]) : "",
      SED: idx.sed >= 0 ? cleanSupField(row[idx.sed]).toUpperCase() : "",
      Suministro: idx.suministro >= 0 ? cleanSupField(row[idx.suministro]) : "",
      Intervalo: idx.intervalo >= 0 ? formatCellDateLima(row[idx.intervalo]) : "",
      Usuario: idx.usuario >= 0 ? cleanSupField(row[idx.usuario]) : "",
      Historial_JSON: idx.historialJson >= 0 ? cleanSupField(row[idx.historialJson]) : "",
      Telefono_Tecnico: idx.telefonoTecnico >= 0 ? cleanSupField(row[idx.telefonoTecnico]) : "",
      Info_Tecnico: idx.infoTecnico >= 0 ? cleanSupField(row[idx.infoTecnico]) : "",
      Orden_Ruta: idx.ordenRuta >= 0 ? cleanSupField(row[idx.ordenRuta]) : "",
      Cerrado_OMS: idx.cerradoOms >= 0 ? cleanSupField(row[idx.cerradoOms]).toUpperCase() : ""
    });
  }
  return out;
}

function readSheetRowsFilteredByEmpresa(spreadsheetId, sheetName, empresaFilter) {
  var targetEmpresa = empresaFilter ? String(empresaFilter).trim().toUpperCase() : "";
  var ss = null;
  try {
    ss = spreadsheetId ? SpreadsheetApp.openById(spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();
  } catch (e) {
    return [];
  }
  if (!ss) return [];
  var sheet = ss.getSheetByName(sheetName) || ss.getSheetByName(String(sheetName || "").toLowerCase());
  if (!sheet || sheet.getLastRow() <= 1) return [];

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var lastRow = sheet.getLastRow();
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = (values[0] || []).map(function(h) { return String(h || "").trim(); });
  var companyColIdx = -1;
  for (var c = 0; c < headers.length; c++) {
    var lower = headers[c].toLowerCase();
    if (lower === "empresa" || lower === "contratista") {
      companyColIdx = c;
      break;
    }
  }

  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (targetEmpresa && companyColIdx >= 0) {
      var emp = cleanSupField(row[companyColIdx]).toUpperCase();
      if (emp !== targetEmpresa) continue;
    } else if (targetEmpresa && companyColIdx < 0) {
      continue;
    }
    var obj = {};
    var hasAny = false;
    for (var k = 0; k < headers.length; k++) {
      var hdr = headers[k];
      if (!hdr) continue;
      var val = row[k];
      var strVal = (val instanceof Date && !isNaN(val.getTime())) ? formatCellDateLima(val) : (val !== undefined && val !== null ? String(val).trim() : "");
      if (strVal !== "") hasAny = true;
      obj[hdr] = strVal;
    }
    if (hasAny) out.push(obj);
  }
  return out;
}

function readContractorClosuresFromSheets(empresaFilter) {
  var targetEmpresa = empresaFilter ? String(empresaFilter).trim().toUpperCase() : "";
  var props = null;
  try {
    props = PropertiesService.getScriptProperties();
  } catch (e) {}
  var cerrarId = (props ? String(props.getProperty("CERRAR_OMS_SPREADSHEET_ID") || "").trim() : "")
    || String(CERRAR_OMS_SPREADSHEET_ID || "").trim();
  var closedId = (props ? String(props.getProperty("CLOSED_CONTRACTOR_SPREADSHEET_ID") || "").trim() : "")
    || String(CLOSED_CONTRACTOR_SPREADSHEET_ID || "").trim();

  var cierreOmsRows = readSheetRowsFilteredByEmpresa(cerrarId, CERRAR_OMS_SHEET_NAME, targetEmpresa);
  var contractorClosedRows = readSheetRowsFilteredByEmpresa(closedId, CONTRACTOR_CLOSED_SHEET_NAME, targetEmpresa);

  var res = {
    success: true,
    closuresSupported: true,
    scope: "closures",
    cierreOmsRows: cierreOmsRows,
    contractorClosedRows: contractorClosedRows
  };
  if (targetEmpresa) {
    res.filteredByEmpresa = targetEmpresa;
  }
  return res;
}

function deleteContractorEntries(ss, rawTickets, empresaRestriction) {
  var lock = LockService.getScriptLock();
  var acquiredHere = false;
  if (typeof lock.hasLock !== "function" || !lock.hasLock()) {
    if (!lock.tryLock(25000)) {
      return {
        success: false,
        deleted: 0,
        tickets: [],
        message: "Servidor ocupado, reintenta en unos segundos."
      };
    }
    acquiredHere = true;
  }

  try {
    var inputList = Array.isArray(rawTickets)
      ? rawTickets
      : (rawTickets !== undefined && rawTickets !== null ? [rawTickets] : []);
    var targetTicketMap = {};
    var hasTargets = false;
    for (var i = 0; i < inputList.length; i++) {
      var cleanT = cleanSupField(inputList[i]);
      if (cleanT) {
        targetTicketMap[cleanT.toUpperCase()] = true;
        hasTargets = true;
      }
    }

    if (!hasTargets) {
      return {
        success: true,
        deleted: 0,
        tickets: [],
        message: "Sin tickets para eliminar."
      };
    }

    var targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
    var sheet = targetSs.getSheetByName(CONTRACTOR_SHEET_NAME)
      || targetSs.getSheetByName(CONTRACTOR_SHEET_NAME.toLowerCase());
    if (!sheet || sheet.getLastRow() <= 1) {
      return {
        success: true,
        deleted: 0,
        tickets: [],
        message: "Hoja vacía o inexistente."
      };
    }

    var empresaFilter = cleanSupField(empresaRestriction).toUpperCase();
    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h) {
      return String(h || "").trim();
    });
    var numCols = headerRow.length;
    var idx = buildContractorColIndexMap(headerRow);
    var lastRow = sheet.getLastRow();
    var dataRows = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();

    var keepRows = [];
    var deletedTickets = [];
    var deletedCount = 0;

    for (var r = 0; r < dataRows.length; r++) {
      var row = dataRows[r];
      var rowTicket = idx.ticket >= 0 ? cleanSupField(row[idx.ticket]) : "";
      var tUpper = rowTicket.toUpperCase();
      var rowEmpresa = idx.empresa >= 0 ? cleanSupField(row[idx.empresa]).toUpperCase() : "";

      var matchesTicket = Boolean(tUpper && targetTicketMap.hasOwnProperty(tUpper));
      var matchesEmpresa = !empresaFilter || (rowEmpresa === empresaFilter);

      if (matchesTicket && matchesEmpresa) {
        deletedCount++;
        deletedTickets.push(rowTicket);
      } else {
        keepRows.push(row);
      }
    }

    if (deletedCount > 0) {
      if (keepRows.length > 0) {
        sheet.getRange(2, 1, keepRows.length, numCols).setValues(keepRows);
      }
      var remainingRows = (lastRow - 1) - keepRows.length;
      if (remainingRows > 0) {
        sheet.getRange(2 + keepRows.length, 1, remainingRows, numCols).clearContent();
      }
    }

    return {
      success: true,
      deleted: deletedCount,
      tickets: deletedTickets,
      message: deletedCount > 0
        ? (CONTRACTOR_SHEET_NAME + ": " + deletedCount + " registro(s) eliminado(s).")
        : "No se encontraron registros coincidentes para eliminar."
    };
  } finally {
    if (acquiredHere) {
      lock.releaseLock();
    }
  }
}

function upsertCerrarOmsEntry(rawEntry) {
  var entry = rawEntry || {};
  var cleanTicket = cleanSupField(entry.ticket !== undefined ? entry.ticket : entry.Ticket);
  if (!cleanTicket) {
    return {
      success: false,
      message: "Ticket requerido para cerrar OMS."
    };
  }

  var propId = "";
  try {
    if (typeof PropertiesService !== "undefined" && PropertiesService.getScriptProperties) {
      var props = PropertiesService.getScriptProperties();
      if (props && typeof props.getProperty === "function") {
        propId = String(props.getProperty("CERRAR_OMS_SPREADSHEET_ID") || "").trim();
      }
    }
  } catch (propErr) {
    Logger.log("upsertCerrarOmsEntry: error leyendo ScriptProperties: " + propErr);
  }

  var targetId = propId || String(CERRAR_OMS_SPREADSHEET_ID || "").trim();
  var targetSs = SpreadsheetApp.openById(targetId);

  var sheet = targetSs.getSheetByName(CERRAR_OMS_SHEET_NAME)
    || targetSs.getSheetByName(CERRAR_OMS_SHEET_NAME.toLowerCase());
  if (!sheet && typeof targetSs.getSheets === "function") {
    var allSheets = targetSs.getSheets();
    var targetUpper = CERRAR_OMS_SHEET_NAME.toUpperCase();
    for (var s = 0; s < allSheets.length; s++) {
      if (String(allSheets[s].getName() || "").trim().toUpperCase() === targetUpper) {
        sheet = allSheets[s];
        break;
      }
    }
  }
  if (!sheet) {
    sheet = targetSs.insertSheet(CERRAR_OMS_SHEET_NAME);
  }

  var headerRow = ensureContractorHeaders(sheet, CERRAR_OMS_HEADERS);
  var numCols = headerRow.length;
  var colMap = {};
  for (var c = 0; c < headerRow.length; c++) {
    var k = normalizeSupHeaderKey(headerRow[c]);
    if (k && !colMap.hasOwnProperty(k)) {
      colMap[k] = c;
    }
  }

  var ticketCol = colMap.ticket !== undefined ? colMap.ticket : 1;
  var lastRow = sheet.getLastRow();
  var allValues = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, numCols).getValues()
    : [];

  var tKey = cleanTicket.toUpperCase();
  var existingIdx = -1;
  for (var r = 0; r < allValues.length; r++) {
    var existingTicket = cleanSupField(allValues[r][ticketCol]).toUpperCase();
    if (existingTicket === tKey) {
      existingIdx = r;
      break;
    }
  }

  var fechaReg = cleanSupField(entry.fecha || entry.fechaRegistro || entry.Fecha_Registro || entry.fechaActualizacion || entry.Fecha_Actualizacion)
    || Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");
  var odm = cleanSupField(entry.odm !== undefined ? entry.odm : entry.ODM);
  var empresa = cleanSupField(
    entry.empresa !== undefined ? entry.empresa
      : (entry.Empresa !== undefined ? entry.Empresa
        : (entry.contratista !== undefined ? entry.contratista : entry.Contratista))
  ).toUpperCase();
  var estado = cleanSupField(entry.estado !== undefined ? entry.estado : entry.Estado).toUpperCase();
  var tecnico = cleanSupField(entry.tecnico !== undefined ? entry.tecnico : entry.Tecnico);
  var codigo = cleanSupField(entry.codigo !== undefined ? entry.codigo : entry.Codigo);
  var horaInicio = cleanSupField(
    entry.horaInicio !== undefined ? entry.horaInicio
      : (entry.Hora_Inicio !== undefined ? entry.Hora_Inicio
        : (entry.fechaInicio !== undefined ? entry.fechaInicio : entry.fecha_inicio))
  );
  var horaRest = cleanSupField(
    entry.horaRestauracion !== undefined ? entry.horaRestauracion
      : (entry.hora_restauracion !== undefined ? entry.hora_restauracion : entry.Hora_Restauracion)
  );
  var descargo = cleanSupField(entry.descargo !== undefined ? entry.descargo : entry.Descargo);
  var sed = cleanSupField(entry.sed !== undefined ? entry.sed : entry.SED).toUpperCase();
  var suministro = cleanSupField(entry.suministro !== undefined ? entry.suministro : entry.Suministro);
  var intervalo = cleanSupField(entry.intervalo !== undefined ? entry.intervalo : entry.Intervalo);
  var usuario = cleanSupField(entry.usuario !== undefined ? entry.usuario : entry.Usuario) || "CONTRATISTA";

  var existingRow = existingIdx >= 0 ? allValues[existingIdx] : null;
  if (existingRow && colMap.hasOwnProperty("empresa")) {
    var existingEmpresa = cleanSupField(existingRow[colMap.empresa]).toUpperCase();
    if (existingEmpresa && empresa && existingEmpresa !== empresa) {
      return {
        success: false,
        message: "No autorizado: el cierre OMS pertenece a otra contratista."
      };
    }
  }
  var outRow = [];
  for (var oc = 0; oc < numCols; oc++) {
    outRow.push(existingRow ? existingRow[oc] : "");
  }

  function setCol(key, val, preserveIfEmpty) {
    if (!colMap.hasOwnProperty(key)) return;
    var idx = colMap[key];
    if (preserveIfEmpty && !val && existingRow) {
      outRow[idx] = existingRow[idx];
    } else {
      outRow[idx] = val;
    }
  }

  setCol("fecha_registro", fechaReg, false);
  setCol("ticket", cleanTicket, false);
  setCol("odm", odm, true);
  setCol("empresa", empresa, true);
  setCol("estado", estado, true);
  setCol("tecnico", tecnico, true);
  setCol("codigo", codigo, true);
  setCol("hora_inicio", horaInicio, true);
  setCol("hora_restauracion", horaRest, true);
  setCol("descargo", descargo, true);
  setCol("sed", sed, true);
  setCol("suministro", suministro, true);
  setCol("intervalo", intervalo, true);
  setCol("usuario", usuario, true);

  var action = "inserted";
  if (existingIdx >= 0) {
    sheet.getRange(existingIdx + 2, 1, 1, numCols).setValues([outRow]);
    action = "updated";
  } else {
    sheet.getRange(lastRow + 1, 1, 1, numCols).setValues([outRow]);
  }

  return {
    success: true,
    targetSpreadsheetId: targetId,
    sheetName: CERRAR_OMS_SHEET_NAME,
    action: action,
    ticket: cleanTicket
  };
}

/**
 * Migra los tickets de SEGUIMIENTO_CONTRATISTA que ya no figuran en BASE_PENDIENTES
 * hacia SEGUIMIENTO_CONTRATISTA_CERRADOS en un Spreadsheet separado (o fallback seguro al activo).
 */
function migrarSeguimientoContratistaCerrados() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    Logger.log("migrarSeguimientoContratistaCerrados: no se pudo adquirir LockService.");
    return { migrated: 0, kept: 0 };
  }

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CONTRACTOR_SHEET_NAME)
      || ss.getSheetByName(CONTRACTOR_SHEET_NAME.toLowerCase());
    if (!sheet || sheet.getLastRow() <= 1) {
      return { migrated: 0, kept: 0 };
    }

    var headerRow = ensureContractorHeaders(sheet, CONTRACTOR_HEADERS);
    var numCols = headerRow.length;
    var idx = buildContractorColIndexMap(headerRow);
    var lastRow = sheet.getLastRow();
    var dataRows = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();

    // 1. Leer tickets activos desde BASE_PENDIENTES
    var pendSheet = ss.getSheetByName("BASE_PENDIENTES");
    if (!pendSheet || pendSheet.getLastRow() <= 1) {
      Logger.log("migrarSeguimientoContratistaCerrados: BASE_PENDIENTES no existe o está vacía. Migración abortada por seguridad.");
      return { migrated: 0, kept: dataRows.length };
    }

    var pendVals = pendSheet.getDataRange().getValues();
    var pendHeaders = pendVals[0] || [];
    var pendTicketCol = 0;
    for (var c = 0; c < pendHeaders.length; c++) {
      var ph = normalizeSupHeaderKey(pendHeaders[c]);
      if (ph.indexOf("ticket") !== -1 || ph.indexOf("incidencia") !== -1 || ph.indexOf("aviso") !== -1) {
        pendTicketCol = c;
        break;
      }
    }

    var activeTickets = {};
    var activeCount = 0;
    for (var p = 1; p < pendVals.length; p++) {
      var pt = cleanSupField(pendVals[p][pendTicketCol]).toUpperCase();
      if (pt && !activeTickets.hasOwnProperty(pt)) {
        activeTickets[pt] = true;
        activeCount++;
      }
    }

    if (activeCount === 0) {
      Logger.log("migrarSeguimientoContratistaCerrados: 0 tickets activos detectados en BASE_PENDIENTES. Migración abortada por seguridad.");
      return { migrated: 0, kept: dataRows.length };
    }

    // 2. Particionar filas activas vs cerradas
    var keepRows = [];
    var migrateSourceRows = [];
    for (var r = 0; r < dataRows.length; r++) {
      var row = dataRows[r];
      var tKey = cleanSupField(row[idx.ticket]).toUpperCase();
      if (!tKey) continue;

      if (activeTickets.hasOwnProperty(tKey)) {
        keepRows.push(row);
      } else {
        migrateSourceRows.push(row);
      }
    }

    if (migrateSourceRows.length === 0) {
      return { migrated: 0, kept: keepRows.length };
    }

    // 3. Resolver Spreadsheet destino para cerrados
    var propId = "";
    try {
      if (typeof PropertiesService !== "undefined" && PropertiesService.getScriptProperties) {
        var props = PropertiesService.getScriptProperties();
        if (props && typeof props.getProperty === "function") {
          propId = String(props.getProperty("CLOSED_CONTRACTOR_SPREADSHEET_ID") || "").trim();
        }
      }
    } catch (propErr) {
      Logger.log("migrarSeguimientoContratistaCerrados: error leyendo ScriptProperties: " + propErr);
    }

    var targetId = propId || String(CLOSED_CONTRACTOR_SPREADSHEET_ID || "").trim();
    var targetSs = ss;
    if (targetId) {
      targetSs = SpreadsheetApp.openById(targetId);
    } else {
      Logger.log("migrarSeguimientoContratistaCerrados: CLOSED_CONTRACTOR_SPREADSHEET_ID no configurado; usando Spreadsheet activo como fallback seguro.");
    }

    var closedSheet = targetSs.getSheetByName(CONTRACTOR_CLOSED_SHEET_NAME)
      || targetSs.getSheetByName(CONTRACTOR_CLOSED_SHEET_NAME.toLowerCase());
    if (!closedSheet) {
      closedSheet = targetSs.insertSheet(CONTRACTOR_CLOSED_SHEET_NAME);
    }

    var destHeaderRow = ensureContractorHeaders(closedSheet, CONTRACTOR_CLOSED_HEADERS);
    var destNumCols = destHeaderRow.length;
    var destKeyToIdx = {};
    for (var dc = 0; dc < destHeaderRow.length; dc++) {
      destKeyToIdx[normalizeSupHeaderKey(destHeaderRow[dc])] = dc;
    }

    var migrationDateStr = Utilities.formatDate(new Date(), "GMT-5", "yyyy-MM-dd HH:mm:ss");
    var destRows = [];
    for (var m = 0; m < migrateSourceRows.length; m++) {
      var srcRow = migrateSourceRows[m];
      var outRow = [];
      for (var oc = 0; oc < destNumCols; oc++) outRow.push("");
      for (var sc = 0; sc < headerRow.length; sc++) {
        var sKey = normalizeSupHeaderKey(headerRow[sc]);
        if (destKeyToIdx.hasOwnProperty(sKey)) {
          outRow[destKeyToIdx[sKey]] = srcRow[sc];
        }
      }
      if (destKeyToIdx.hasOwnProperty("fecha_migracion")) {
        outRow[destKeyToIdx["fecha_migracion"]] = migrationDateStr;
      }
      destRows.push(outRow);
    }

    // 4. Escribir lote migrado en SEGUIMIENTO_CONTRATISTA_CERRADOS
    var closedLastRow = closedSheet.getLastRow();
    closedSheet.getRange(closedLastRow + 1, 1, destRows.length, destNumCols).setValues(destRows);

    // 5. Reescribir SEGUIMIENTO_CONTRATISTA en bloque (preserva gid)
    if (keepRows.length > 0) {
      sheet.getRange(2, 1, keepRows.length, numCols).setValues(keepRows);
    }
    var remainingRows = (lastRow - 1) - keepRows.length;
    if (remainingRows > 0) {
      sheet.getRange(2 + keepRows.length, 1, remainingRows, numCols).clearContent();
    }

    Logger.log("migrarSeguimientoContratistaCerrados: migradas " + destRows.length + " filas, conservadas " + keepRows.length + " filas.");
    return {
      migrated: destRows.length,
      kept: keepRows.length,
      targetSpreadsheetId: targetId || "active"
    };
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
