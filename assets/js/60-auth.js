// ==========================================
// OMS Map - Auth, Caching & Data Loader
// ==========================================

const OMS_CACHE_TTL_MS = 5 * 60 * 1000;
const CONFIG_DATA_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SED_LAYERS_CACHE_TTL_MS = 45 * 60 * 1000;
const CONTRACTOR_CLOSURES_CACHE_TTL_MS = 20 * 60 * 1000;
const CONTRACTOR_LIVE_SILENT_REFRESH_MS = 10 * 60 * 1000;
const PERSISTED_SESSION_KEY = 'oms_persisted_session_v1';
let _lastSilentContractorLogsFetchAt = 0;
let _contractorClosuresMemCache = null;
let _contractorClosuresInFlight = null;

function _clearContractorClosuresMemCache() {
    _contractorClosuresMemCache = null;
    _contractorClosuresInFlight = null;
}

function decodeAuthTokenExp(token) {
    if (typeof token !== 'string' || !token) return null;
    const payloadPart = token.split('.')[0];
    if (!payloadPart) return null;
    try {
        let b64 = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) b64 += '=';
        let jsonStr = '';
        if (typeof atob === 'function') {
            jsonStr = atob(b64);
        } else if (typeof Buffer !== 'undefined') {
            jsonStr = Buffer.from(b64, 'base64').toString('utf8');
        } else {
            return null;
        }
        const parsed = JSON.parse(jsonStr);
        if (parsed && typeof parsed.exp === 'number' && Number.isFinite(parsed.exp)) {
            return parsed.exp;
        }
        return null;
    } catch (_) {
        return null;
    }
}

function isAuthTokenExpired(token) {
    if (typeof token !== 'string' || !token) return false;
    const exp = decodeAuthTokenExp(token);
    if (typeof exp === 'number' && Number.isFinite(exp)) {
        return Date.now() >= exp;
    }
    return false;
}

function persistSessionToLocalStorage({ token, user, contractor, role, cartoApiKey } = {}) {
    const localStorageRef = (typeof localStorage !== 'undefined') ? localStorage : (typeof window !== 'undefined' ? window.localStorage : null);
    if (!localStorageRef || !token) return;
    try {
        const decodedExp = decodeAuthTokenExp(token);
        const exp = (typeof decodedExp === 'number' && Number.isFinite(decodedExp))
            ? decodedExp
            : (Date.now() + 24 * 3600 * 1000);
        localStorageRef.setItem(PERSISTED_SESSION_KEY, JSON.stringify({
            token,
            user,
            contractor,
            role,
            cartoApiKey: cartoApiKey || '',
            exp
        }));
    } catch (_) {}
}

function hydrateSessionFromLocalStorage() {
    const storage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
    const existingToken = storage ? storage.getItem('oms_auth_token') : null;
    if (existingToken) {
        if (isAuthTokenExpired(existingToken)) {
            try { storage.removeItem('oms_auth_token'); } catch (_) {}
            clearPersistedSession();
            return false;
        }
        return true;
    }
    const localStorageRef = (typeof localStorage !== 'undefined') ? localStorage : (typeof window !== 'undefined' ? window.localStorage : null);
    if (!localStorageRef) return false;
    try {
        const raw = localStorageRef.getItem(PERSISTED_SESSION_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !parsed.token || typeof parsed.exp !== 'number' || Date.now() >= parsed.exp) {
            try { localStorageRef.removeItem(PERSISTED_SESSION_KEY); } catch (_) {}
            return false;
        }
        if (storage) {
            storage.setItem('oms_auth_token', parsed.token);
            if (parsed.user !== undefined && parsed.user !== null) storage.setItem('oms_user_id', parsed.user);
            if (parsed.contractor !== undefined && parsed.contractor !== null) storage.setItem('oms_assigned_contractor', parsed.contractor);
            if (parsed.role !== undefined && parsed.role !== null) storage.setItem('oms_user_role', parsed.role);
            if (parsed.cartoApiKey) storage.setItem('oms_carto_key', parsed.cartoApiKey);
        }
        return true;
    } catch (_) {
        try { localStorageRef.removeItem(PERSISTED_SESSION_KEY); } catch (__) {}
        return false;
    }
}

function clearPersistedSession() {
    const localStorageRef = (typeof localStorage !== 'undefined') ? localStorage : (typeof window !== 'undefined' ? window.localStorage : null);
    if (!localStorageRef) return;
    try {
        localStorageRef.removeItem(PERSISTED_SESSION_KEY);
    } catch (_) {}
}

/**
 * Reconstruye supervisorRecordsMap y supervisorRecordsBySedMap desde las filas CSV de SEGUIMIENTO_SUPERVISOR.
 * Soporta el modelo compacto (1 fila por ticket + columna Historial_JSON con eventos previos)
 * y mantiene 100% retrocompatibilidad con filas legacy planas (múltiples filas por ticket).
 */
function buildSupervisorMapsFromRows(rows, targetTicketMap, targetSedMap) {
    if (targetTicketMap && typeof targetTicketMap.clear === 'function') {
        targetTicketMap.clear();
    }
    if (targetSedMap && typeof targetSedMap.clear === 'function') {
        targetSedMap.clear();
    }
    if (!Array.isArray(rows) || rows.length === 0) return;

    const cleanVal = (raw) => {
        if (raw === null || raw === undefined || raw === '') return '';
        const s = String(raw).trim();
        return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
    };

    const indexBySed = (entry) => {
        if (!entry || !entry.sed || !targetSedMap) return;
        const sKey = entry.sed.toUpperCase();
        let sList = targetSedMap.get(sKey);
        if (!sList) {
            sList = [];
            targetSedMap.set(sKey, sList);
        }
        sList.push(entry);
    };

    rows.forEach(r => {
        const ticketVal = typeof getProp === 'function' ? getProp(r, 'Ticket', 'ticket', 'TICKET', 'nro_ticket') : (r.Ticket || r.ticket);
        const tKey = String(ticketVal || '').trim().toLowerCase();
        if (!tKey) return;

        const cleanProp = (...keys) => {
            const raw = typeof getProp === 'function' ? getProp(r, ...keys) : r[keys[0]];
            return cleanVal(raw);
        };

        const ticketClean = String(ticketVal).trim();
        const sedVal = cleanProp('SED', 'sed', 'Sed', 'Subestacion', 'subestacion');
        const horaIniVal = cleanProp('Hora_Inicio', 'hora_inicio', 'Hora Inicio', 'Fecha_Inicio', 'fecha_inicio', 'HoraInicio');
        const alimentadorVal = cleanProp('Alimentador', 'alimentador', 'ALIMENTADOR');
        const empresaVal = cleanProp('Empresa', 'empresa', 'Contratista', 'contratista');

        const estadoOperativo = cleanProp('Estado_Operativo', 'estado_operativo', 'Estado_Supervisor', 'estado_supervisor', 'Estado', 'estado');
        const detalleOperativo = cleanProp('Detalle_Operativo', 'detalle_operativo', 'Detalle', 'detalle', 'Observaciones', 'observaciones', 'novedad');
        const jefeCuadrilla = cleanProp('Jefe_Cuadrilla', 'jefe_cuadrilla', 'JC', 'jc', 'JefeCuadrilla');
        const finEstimado = cleanProp('Fin_Estimado ', 'fin_estimado ', 'Fin_Estimado', 'fin_estimado', 'FinEstimado', 'Hora_Fin_Estimada', 'hora_fin_estimada', 'Fecha_Fin_Estimada', 'fecha_fin_estimada', 'Hora_Limite', 'hora_limite', 'Hora Fin', 'hora_fin');
        const estadoCritico = cleanProp('Estado_Critico', 'estado_critico', 'Criticidad', 'criticidad');
        const detalleCritico = cleanProp('Detalle_Critico', 'detalle_critico');

        let resolvedOperativo = estadoOperativo;
        let resolvedCritico = estadoCritico;
        let resolvedDetalleOp = detalleOperativo;
        let resolvedDetalleCrit = detalleCritico;

        if (!resolvedCritico && (resolvedOperativo.toUpperCase() === 'QUANTICO' || resolvedOperativo.toUpperCase() === 'CRITICO')) {
            resolvedCritico = resolvedOperativo.toUpperCase();
            resolvedDetalleCrit = resolvedDetalleOp;
            resolvedOperativo = '';
            resolvedDetalleOp = '';
        }

        const latestEntry = {
            fecha: cleanProp('Fecha_Hora', 'fecha_hora', 'Fecha', 'fecha', 'Timestamp', 'timestamp'),
            ticket: ticketClean,
            sed: sedVal,
            horaInicio: horaIniVal,
            alimentador: alimentadorVal,
            empresa: empresaVal,
            estadoOperativo: resolvedOperativo,
            detalleOperativo: resolvedDetalleOp,
            jefeCuadrilla: jefeCuadrilla,
            finEstimado: finEstimado,
            estadoCritico: resolvedCritico,
            detalleCritico: resolvedDetalleCrit,
            estado: resolvedOperativo || resolvedCritico,
            detalle: resolvedDetalleOp || resolvedDetalleCrit,
            usuario: cleanProp('Usuario', 'usuario', 'perfil') || 'PLUZ'
        };

        // Expandir Historial_JSON (array cronológico antiguo -> penúltimo)
        const rawHistJson = cleanProp('Historial_JSON', 'historial_json', 'Historial', 'historial');
        const prevEvents = [];
        if (rawHistJson) {
            try {
                const parsed = JSON.parse(rawHistJson);
                if (Array.isArray(parsed)) {
                    for (let i = 0; i < parsed.length; i++) {
                        const ev = parsed[i];
                        if (!ev || typeof ev !== 'object') continue;
                        let evOp = cleanVal(ev.op !== undefined ? ev.op : ev.estadoOperativo);
                        let evDetOp = cleanVal(ev.do !== undefined ? ev.do : ev.detalleOperativo);
                        let evCrit = cleanVal(ev.cr !== undefined ? ev.cr : ev.estadoCritico);
                        let evDetCrit = cleanVal(ev.dc !== undefined ? ev.dc : ev.detalleCritico);
                        if (!evCrit && (evOp.toUpperCase() === 'QUANTICO' || evOp.toUpperCase() === 'CRITICO')) {
                            evCrit = evOp.toUpperCase();
                            evDetCrit = evDetOp;
                            evOp = '';
                            evDetOp = '';
                        }
                        prevEvents.push({
                            fecha: cleanVal(ev.f !== undefined ? ev.f : ev.fecha),
                            ticket: ticketClean,
                            sed: sedVal,
                            horaInicio: horaIniVal,
                            alimentador: alimentadorVal,
                            empresa: empresaVal,
                            estadoOperativo: evOp,
                            detalleOperativo: evDetOp,
                            jefeCuadrilla: cleanVal(ev.jc !== undefined ? ev.jc : ev.jefeCuadrilla),
                            finEstimado: cleanVal(ev.fe !== undefined ? ev.fe : ev.finEstimado),
                            estadoCritico: evCrit,
                            detalleCritico: evDetCrit,
                            estado: evOp || evCrit,
                            detalle: evDetOp || evDetCrit,
                            usuario: cleanVal(ev.u !== undefined ? ev.u : ev.usuario) || 'PLUZ'
                        });
                    }
                }
            } catch (e) {
                console.warn(`⚠️ [Supervisión PLUZ] Historial_JSON inválido en ticket ${ticketClean}:`, e);
            }
        }

        if (targetTicketMap) {
            let record = targetTicketMap.get(tKey);
            // Ordenar eventos previos del más reciente al más antiguo después de latestEntry
            const prevDesc = prevEvents.slice().reverse();
            if (!record) {
                record = { latest: latestEntry, history: [latestEntry, ...prevDesc] };
                targetTicketMap.set(tKey, record);
            } else {
                record.latest = latestEntry;
                record.history.unshift(latestEntry, ...prevDesc);
            }
        }

        indexBySed(latestEntry);
        for (let j = prevEvents.length - 1; j >= 0; j--) {
            indexBySed(prevEvents[j]);
        }
    });
}

// Utilidades de Caché con TTL en sessionStorage y localStorage (para config persistente entre pestañas)
function getSessionCache(key, ttlMs = OMS_CACHE_TTL_MS) {
    const isConfigKey = typeof key === 'string' && key.startsWith('oms_config_data_');
    const storage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
    const localStorageRef = (typeof localStorage !== 'undefined') ? localStorage : (typeof window !== 'undefined' ? window.localStorage : null);

    // 1. Intentar leer de sessionStorage
    if (storage) {
        try {
            const raw = storage.getItem(key);
            if (raw) {
                const item = JSON.parse(raw);
                if (item && typeof item === 'object' && typeof item.timestamp === 'number') {
                    if (typeof ttlMs === 'number' && ttlMs > 0 && (Date.now() - item.timestamp > ttlMs)) {
                        storage.removeItem(key);
                    } else if (item.data !== undefined) {
                        return item.data;
                    }
                }
            }
        } catch (e) {
            console.warn(`[Cache] Error al leer clave '${key}' de sessionStorage:`, e);
        }
    }

    // 2. Si es clave de configuración (oms_config_data_*) y no se encontró en sessionStorage, intentar localStorage
    if (isConfigKey && localStorageRef) {
        try {
            const localRaw = localStorageRef.getItem(key);
            if (localRaw) {
                const localItem = JSON.parse(localRaw);
                if (localItem && typeof localItem === 'object' && typeof localItem.timestamp === 'number') {
                    if (typeof ttlMs === 'number' && ttlMs > 0 && (Date.now() - localItem.timestamp > ttlMs)) {
                        localStorageRef.removeItem(key);
                    } else if (localItem.data !== undefined) {
                        // Sincronizar en sessionStorage para lecturas rápidas
                        if (storage) {
                            try {
                                storage.setItem(key, localRaw);
                            } catch (_) {}
                        }
                        return localItem.data;
                    }
                }
            }
        } catch (e) {
            console.warn(`[Cache] Error al leer clave '${key}' de localStorage:`, e);
        }
    }

    return null;
}

function setSessionCache(key, data) {
    const isConfigKey = typeof key === 'string' && key.startsWith('oms_config_data_');
    const storage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
    const localStorageRef = (typeof localStorage !== 'undefined') ? localStorage : (typeof window !== 'undefined' ? window.localStorage : null);

    const payload = JSON.stringify({
        timestamp: Date.now(),
        data: data
    });

    if (storage) {
        try {
            storage.setItem(key, payload);
        } catch (e) {
            console.warn(`[Cache] Error o StorageQuota al guardar clave '${key}' en sessionStorage:`, e);
            try {
                storage.removeItem(key);
            } catch (_) {}
        }
    }

    if (isConfigKey && localStorageRef) {
        try {
            localStorageRef.setItem(key, payload);
        } catch (e) {
            console.warn(`[Cache] Error o StorageQuota al guardar clave '${key}' en localStorage:`, e);
            try {
                localStorageRef.removeItem(key);
            } catch (_) {}
        }
    }
}

// Fetch con AbortController nativo y timeout configurable
async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);

    try {
        const fetchFn = (typeof fetch === 'function') ? fetch : (typeof window !== 'undefined' ? window.fetch : globalThis.fetch);
        if (typeof fetchFn !== 'function') {
            throw new Error('fetch no está disponible en este entorno');
        }
        const { ...fetchOptions } = options;
        const response = await fetchFn(url, {
            ...fetchOptions,
            signal: controller.signal
        });
        return response;
    } catch (err) {
        if (timedOut || err.name === 'AbortError') {
            const timeoutError = new Error(`Timeout de red (${timeoutMs}ms) al consultar: ${url}`);
            timeoutError.name = 'TimeoutError';
            throw timeoutError;
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

// Global Ticket Index Map O(1)
if (typeof window !== 'undefined') {
    window.omsRecordsByTicketMap = window.omsRecordsByTicketMap || new Map();
} else if (typeof globalThis !== 'undefined') {
    globalThis.omsRecordsByTicketMap = globalThis.omsRecordsByTicketMap || new Map();
}

function rebuildOmsTicketIndex() {
    let targetMap = null;
    if (typeof window !== 'undefined') {
        if (!window.omsRecordsByTicketMap) {
            window.omsRecordsByTicketMap = new Map();
        }
        targetMap = window.omsRecordsByTicketMap;
    } else if (typeof globalThis !== 'undefined') {
        if (!globalThis.omsRecordsByTicketMap) {
            globalThis.omsRecordsByTicketMap = new Map();
        }
        targetMap = globalThis.omsRecordsByTicketMap;
    } else {
        targetMap = new Map();
    }

    targetMap.clear();

    const getPropVal = (obj, ...keys) => {
        if (!obj || typeof obj !== 'object') return null;
        for (const k of keys) {
            if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
                return obj[k];
            }
        }
        return null;
    };

    const getNormalizeFn = () => {
        if (typeof normalizeTicketId === 'function') return normalizeTicketId;
        if (typeof window !== 'undefined' && typeof window.normalizeTicketId === 'function') return window.normalizeTicketId;
        if (typeof globalThis !== 'undefined' && typeof globalThis.normalizeTicketId === 'function') return globalThis.normalizeTicketId;
        return null;
    };

    const normFn = getNormalizeFn();

    const indexKey = (val, rec) => {
        if (val === undefined || val === null) return;
        const rawStr = String(val).trim();
        if (!rawStr) return;

        if (!targetMap.has(rawStr)) {
            targetMap.set(rawStr, rec);
        }

        const lowerStr = rawStr.toLowerCase();
        if (!targetMap.has(lowerStr)) {
            targetMap.set(lowerStr, rec);
        }

        if (normFn) {
            try {
                const norm = normFn(rawStr);
                if (norm && !targetMap.has(norm)) {
                    targetMap.set(norm, rec);
                }
            } catch (_) {}
        }
    };

    const resolveList = (name) => {
        if (typeof window !== 'undefined' && Array.isArray(window[name])) return window[name];
        if (typeof globalThis !== 'undefined' && Array.isArray(globalThis[name])) return globalThis[name];
        try {
            if (name === 'tdOmsRecords' && typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords)) return tdOmsRecords;
            if (name === 'ejecutadosRecords' && typeof ejecutadosRecords !== 'undefined' && Array.isArray(ejecutadosRecords)) return ejecutadosRecords;
            if (name === 'llamadasRecords' && typeof llamadasRecords !== 'undefined' && Array.isArray(llamadasRecords)) return llamadasRecords;
        } catch (_) {}
        return [];
    };

    const sources = [
        resolveList('tdOmsRecords'),
        resolveList('ejecutadosRecords'),
        resolveList('llamadasRecords')
    ];

    sources.forEach(sourceList => {
        if (!Array.isArray(sourceList)) return;
        sourceList.forEach(rec => {
            if (!rec || typeof rec !== 'object') return;
            const ticketVal = getPropVal(rec, 'ticket', 'Ticket', 'TICKET', 'nro_ticket', 'Nro_Ticket');
            const casoVal = getPropVal(rec, 'caso', 'Caso', 'CASO');
            const nroCasoVal = getPropVal(rec, 'nro_caso', 'Nro_Caso', 'nroCaso', 'NroCaso', 'NRO_CASO');
            const incidenciaVal = getPropVal(rec, 'incidencia', 'Incidencia', 'INCIDENCIA', 'Numero de Incidencia');

            indexKey(ticketVal, rec);
            indexKey(casoVal, rec);
            indexKey(nroCasoVal, rec);
            indexKey(incidenciaVal, rec);
        });
    });

    return targetMap;
}

if (typeof window !== 'undefined') {
    window.OMS_CACHE_TTL_MS = OMS_CACHE_TTL_MS;
    window.getSessionCache = getSessionCache;
    window.setSessionCache = setSessionCache;
    window.fetchWithTimeout = fetchWithTimeout;
    window.rebuildOmsTicketIndex = rebuildOmsTicketIndex;
}

function updateUserBadge() {
    const userId = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem("oms_user_id") : null) || "Invitado";
    const contractor = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem("oms_assigned_contractor") : null) || "*";
    const userRole = String((typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : '') || '').trim().toLowerCase();
    const isAdmin = userRole === 'admin';
    const isOca = userRole === 'oca';
    const canViewEstadoPluz = isAdmin || isOca;
    const isSuperAdmin = isAdmin && contractor.trim() === '*';
    const tabTdOms = document.getElementById('tabTdOms');
    if (tabTdOms) tabTdOms.style.display = isOca ? 'none' : '';
    const tabLlamadas = document.getElementById('tabLlamadas');
    if (tabLlamadas) tabLlamadas.style.display = isAdmin ? '' : 'none';
    const tabHistorialPluz = document.getElementById('tabHistorialPluz');
    if (tabHistorialPluz) tabHistorialPluz.style.display = isAdmin ? '' : 'none';
    const tabTecnicos = document.getElementById('tabTecnicos');
    if (tabTecnicos) tabTecnicos.style.display = isOca ? 'none' : '';
    const tabContratista = document.getElementById('tabContratista');
    if (tabContratista) {
        const showContrTab = !isOca && Boolean(typeof window !== 'undefined' && window.CONTRACTOR_SUPERVISION_ACTIVE);
        tabContratista.hidden = !showContrTab;
        tabContratista.style.display = showContrTab ? '' : 'none';
    }
    if (typeof window !== 'undefined') {
        if (window.ContractorExcelBulkManager && typeof window.ContractorExcelBulkManager.syncExcelBulkButtonsVisibility === 'function') {
            window.ContractorExcelBulkManager.syncExcelBulkButtonsVisibility();
        }
        if (window.ContractorMapBulkManager && typeof window.ContractorMapBulkManager.syncContractorMapToolbarVisibility === 'function') {
            window.ContractorMapBulkManager.syncContractorMapToolbarVisibility();
        }
    }
    const tabSeguimientoDia = document.getElementById('tabSeguimientoDia');
    if (tabSeguimientoDia) {
        tabSeguimientoDia.style.display = '';
        if (isOca) tabSeguimientoDia.style.display = 'none';
    }
    const linkOperaLog = document.getElementById('linkOperaLog');
    if (linkOperaLog) linkOperaLog.style.display = isOca ? 'none' : '';
    ['btn-download-base', 'btn-download-ejecutados', 'btn-mobile-download-base', 'btn-mobile-download-ejecutados'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = isOca ? 'none' : '';
    });
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const navActionsRow = document.querySelector('.nav-kpi-item--actions');
        if (navActionsRow) navActionsRow.style.display = isOca ? 'none' : '';
    }
    const btnSubnavCallsFromSeg = document.getElementById('btnSubnavCallsFromSeg');
    if (btnSubnavCallsFromSeg) btnSubnavCallsFromSeg.style.display = isAdmin ? '' : 'none';
    const tabCreacionOrdenes = document.getElementById('tabCreacionOrdenes');
    if (tabCreacionOrdenes) tabCreacionOrdenes.style.display = isAdmin ? '' : 'none';
    const btnSubnavCreacionFromSeg = document.getElementById('btnSubnavCreacionFromSeg');
    if (btnSubnavCreacionFromSeg) btnSubnavCreacionFromSeg.style.display = isAdmin ? '' : 'none';
    const btnSubnavCreacionFromCalls = document.getElementById('btnSubnavCreacionFromCalls');
    if (btnSubnavCreacionFromCalls) btnSubnavCreacionFromCalls.style.display = isAdmin ? '' : 'none';
    const btnSubnavCallsFromCreacion = document.getElementById('btnSubnavCallsFromCreacion');
    if (btnSubnavCallsFromCreacion) btnSubnavCallsFromCreacion.style.display = isAdmin ? '' : 'none';
    const btnOpenHistorialPluzFromTdOms = document.getElementById('btnOpenHistorialPluzFromTdOms');
    if (btnOpenHistorialPluzFromTdOms) btnOpenHistorialPluzFromTdOms.style.display = isAdmin ? 'inline-flex' : 'none';
    const btnOpenBulkPluzEnEjecucion = document.getElementById('btnOpenBulkPluzEnEjecucion');
    if (btnOpenBulkPluzEnEjecucion) btnOpenBulkPluzEnEjecucion.style.display = isAdmin ? 'inline-flex' : 'none';
    const btnSubnavOpenBulkPluz = document.getElementById('btnSubnavOpenBulkPluz');
    if (btnSubnavOpenBulkPluz) btnSubnavOpenBulkPluz.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblCriticaMap = document.getElementById("lblCriticaMap");
    if (lblCriticaMap) lblCriticaMap.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblCriticaModal = document.getElementById("lblCriticaModal");
    if (lblCriticaModal) lblCriticaModal.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblImpSuminMap = document.getElementById("lblImpSuminMap");
    if (lblImpSuminMap) lblImpSuminMap.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblImpSuminModal = document.getElementById("lblImpSuminModal");
    if (lblImpSuminModal) lblImpSuminModal.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblDamMap = document.getElementById("lblDamMap");
    if (lblDamMap) lblDamMap.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblDamModal = document.getElementById("lblDamModal");
    if (lblDamModal) lblDamModal.style.display = isAdmin ? 'inline-flex' : 'none';
    const lblFilterQC = document.getElementById("lblFilterQuanticoCritico");
    if (lblFilterQC) lblFilterQC.style.display = isAdmin ? 'inline-flex' : 'none';
    const mapMultiEstadoPluz = document.getElementById("mapMultiEstadoPluz");
    if (mapMultiEstadoPluz) mapMultiEstadoPluz.style.display = canViewEstadoPluz ? '' : 'none';
    const mapMultiTecnicoPluz = document.getElementById("mapMultiTecnicoPluz");
    if (mapMultiTecnicoPluz) mapMultiTecnicoPluz.style.display = isAdmin ? '' : 'none';
    if (typeof window !== 'undefined' && typeof window.updateMapFiltrosDropdownLabel === 'function') {
        window.updateMapFiltrosDropdownLabel();
    }
    const tdFilterGroupEstadoPluz = document.getElementById("tdFilterGroupEstadoPluz");
    if (tdFilterGroupEstadoPluz) tdFilterGroupEstadoPluz.style.display = canViewEstadoPluz ? '' : 'none';
    const reportBtns = document.getElementById("contractorReportBtnsContainer");
    if (reportBtns) reportBtns.style.display = isAdmin ? 'inline-flex' : 'none';
    const navUserName = document.getElementById("navUserName");
    if (navUserName) {
        navUserName.innerText = `👤 ${userId}`;
    }

    const btnOpenConfig = document.getElementById("btnOpenConfig");
    if (btnOpenConfig) {
        btnOpenConfig.style.display = isSuperAdmin ? 'inline-flex' : 'none';
        btnOpenConfig.onclick = () => {
            const pinModal = document.getElementById("configPinModalOverlay");
            const pinInput = document.getElementById("configPinInput");
            const pinErrMsg = document.getElementById("configPinErrMsg");
            if (pinErrMsg) pinErrMsg.style.display = "none";
            if (pinInput) pinInput.value = "";
            if (pinModal) {
                pinModal.style.display = "flex";
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                    ModalA11y.openModal(pinModal, {
                        role: 'dialog',
                        trigger: btnOpenConfig,
                        initialFocus: pinInput,
                        onClose: () => {
                            pinModal.style.display = "none";
                            if (typeof ModalA11y.closeModal === 'function') ModalA11y.closeModal(pinModal);
                        }
                    });
                } else if (pinInput) {
                    pinInput.focus();
                }
            }
        };
    }

    const btnLogout = document.getElementById("btnLogout");
    if (btnLogout) {
        btnLogout.onclick = () => {
            clearPersistedSession();
            sessionStorage.clear();
            location.reload();
        };
    }
}

// Carga de Datos optimizada con Caché TTL y Descarga en Paralelo
let _reloadCacheClearedOnce = false;

function isPageReloadNavigation() {
    try {
        if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
            const navEntries = performance.getEntriesByType('navigation');
            if (Array.isArray(navEntries) && navEntries.length > 0 && navEntries[0] && navEntries[0].type === 'reload') {
                return true;
            }
        }
    } catch (_) {}
    return false;
}

async function fetchDirectGvizCsvRows(url, fetchFn) {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl || !cleanUrl.includes('gviz/tq') || cleanUrl.includes('/pub')) {
        return { ok: false, rows: [] };
    }
    if (typeof Papa === 'undefined' || typeof Papa.parse !== 'function') {
        return { ok: false, rows: [] };
    }
    const targetUrl = cleanUrl + (cleanUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
    try {
        const resp = await fetchFn(targetUrl, { method: 'GET' });
        if (!resp || !resp.ok) return { ok: false, rows: [] };
        const csvText = typeof resp.text === 'function' ? await resp.text() : '';
        const trimmed = String(csvText || '').replace(/^\uFEFF/, '').trimStart();
        if (!trimmed || trimmed.startsWith('<')) return { ok: false, rows: [] };
        const parsed = await new Promise((resolve) => {
            Papa.parse(csvText, {
                header: true,
                skipEmptyLines: true,
                complete: (res) => resolve({ ok: true, rows: Array.isArray(res && res.data) ? res.data : [] }),
                error: () => resolve({ ok: false, rows: [] })
            });
        });
        return parsed;
    } catch (_) {
        return { ok: false, rows: [] };
    }
}

async function loadContractorClosureHistory(options = {}) {
    const forceRefresh = Boolean(options && options.forceRefresh);
    if (typeof CONTRACTOR_SUPERVISION_ACTIVE === 'undefined' || !CONTRACTOR_SUPERVISION_ACTIVE) {
        _contractorClosuresMemCache = null;
        if (typeof window !== 'undefined') {
            window.contractorCierreOmsRecords = [];
            window.contractorClosedHistoryRecords = [];
        } else if (typeof globalThis !== 'undefined') {
            globalThis.contractorCierreOmsRecords = [];
            globalThis.contractorClosedHistoryRecords = [];
        }
        if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
            omsStore.setState({
                contractorCierreOmsRecords: [],
                contractorClosedHistoryRecords: []
            });
        }
        return { success: false, cierreOmsRows: [], contractorClosedRows: [] };
    }

    const token = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_auth_token') : null) || '';
    if (!token) {
        return { success: false, cierreOmsRows: [], contractorClosedRows: [] };
    }

    const applyClosuresToStateAndRender = (cierreOmsRows, contractorClosedRows) => {
        if (typeof window !== 'undefined') {
            window.contractorCierreOmsRecords = cierreOmsRows;
            window.contractorClosedHistoryRecords = contractorClosedRows;
        } else if (typeof globalThis !== 'undefined') {
            globalThis.contractorCierreOmsRecords = cierreOmsRows;
            globalThis.contractorClosedHistoryRecords = contractorClosedRows;
        }
        if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
            omsStore.setState({
                contractorCierreOmsRecords: cierreOmsRows,
                contractorClosedHistoryRecords: contractorClosedRows
            });
        }
        if (typeof renderContratistaView === 'function') {
            renderContratistaView();
        } else if (typeof window !== 'undefined' && typeof window.renderContratistaView === 'function') {
            window.renderContratistaView();
        }
    };

    if (!forceRefresh) {
        if (
            _contractorClosuresMemCache &&
            _contractorClosuresMemCache.token === token &&
            (Date.now() - _contractorClosuresMemCache.ts) < CONTRACTOR_CLOSURES_CACHE_TTL_MS
        ) {
            applyClosuresToStateAndRender(
                _contractorClosuresMemCache.cierreOmsRows,
                _contractorClosuresMemCache.contractorClosedRows
            );
            return {
                success: true,
                cierreOmsRows: _contractorClosuresMemCache.cierreOmsRows,
                contractorClosedRows: _contractorClosuresMemCache.contractorClosedRows,
                fromCache: true
            };
        }

        const cached = getSessionCache('oms_contractor_closures_v1', CONTRACTOR_CLOSURES_CACHE_TTL_MS);
        if (cached && Array.isArray(cached.cierreOmsRows) && Array.isArray(cached.contractorClosedRows)) {
            _contractorClosuresMemCache = {
                ts: Date.now(),
                token,
                cierreOmsRows: cached.cierreOmsRows,
                contractorClosedRows: cached.contractorClosedRows
            };
            applyClosuresToStateAndRender(cached.cierreOmsRows, cached.contractorClosedRows);
            return {
                success: true,
                cierreOmsRows: cached.cierreOmsRows,
                contractorClosedRows: cached.contractorClosedRows,
                fromCache: true
            };
        }

        if (_contractorClosuresInFlight) {
            return _contractorClosuresInFlight;
        }
    }

    const runFetch = (async () => {
        try {
            const fetchFn = typeof fetchWithTimeout === 'function'
                ? (url, opts) => fetchWithTimeout(url, opts, 12000)
                : (url, opts) => fetch(url, opts);

            const currentRole = String((typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : '') || '').trim().toLowerCase();
            const directCierreUrl = (typeof window !== 'undefined' && window.GOOGLE_SHEET_CIERRE_OMS_URL)
                ? window.GOOGLE_SHEET_CIERRE_OMS_URL
                : (typeof globalThis !== 'undefined' ? globalThis.GOOGLE_SHEET_CIERRE_OMS_URL : '');
            const directClosedUrl = (typeof window !== 'undefined' && window.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL)
                ? window.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL
                : (typeof globalThis !== 'undefined' ? globalThis.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL : '');

            const directFetchFn = typeof fetchWithTimeout === 'function'
                ? (url, opts) => fetchWithTimeout(url, opts, 20000)
                : (url, opts) => fetch(url, opts);

            if (
                (currentRole === 'admin' || currentRole === 'contractor') &&
                directCierreUrl &&
                directClosedUrl &&
                directCierreUrl.includes('gviz/tq') &&
                directClosedUrl.includes('gviz/tq') &&
                !directCierreUrl.includes('/pub') &&
                !directClosedUrl.includes('/pub') &&
                typeof Papa !== 'undefined' &&
                typeof Papa.parse === 'function'
            ) {
                const [cierreDirect, closedDirect] = await Promise.all([
                    fetchDirectGvizCsvRows(directCierreUrl, directFetchFn),
                    fetchDirectGvizCsvRows(directClosedUrl, directFetchFn)
                ]);
                if (cierreDirect.ok && closedDirect.ok) {
                    const cierreOmsRows = cierreDirect.rows;
                    const contractorClosedRows = closedDirect.rows;
                    _contractorClosuresMemCache = {
                        ts: Date.now(),
                        token,
                        cierreOmsRows,
                        contractorClosedRows
                    };
                    setSessionCache('oms_contractor_closures_v1', { cierreOmsRows, contractorClosedRows });
                    applyClosuresToStateAndRender(cierreOmsRows, contractorClosedRows);
                    console.log(`📦 [Historial Cierres Directo gviz] CIERRE_OMS: ${cierreOmsRows.length} | CERRADOS: ${contractorClosedRows.length}`);
                    return { success: true, cierreOmsRows, contractorClosedRows, directGviz: true };
                }
            }

            const closuresUrl = forceRefresh
                ? '/api/update-contractor-status?scope=closures&force=1'
                : '/api/update-contractor-status?scope=closures';

            const resp = await fetchFn(closuresUrl, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (resp && resp.status === 401) {
                handleAuthUnauthorized();
                return { success: false, status: 401, cierreOmsRows: [], contractorClosedRows: [] };
            }

            if (!resp || !resp.ok) {
                return { success: false, cierreOmsRows: [], contractorClosedRows: [] };
            }

            const data = await resp.json();
            if (!data || !data.success) {
                return { success: false, cierreOmsRows: [], contractorClosedRows: [] };
            }

            const cierreOmsRows = Array.isArray(data.cierreOmsRows) ? data.cierreOmsRows : [];
            const contractorClosedRows = Array.isArray(data.contractorClosedRows) ? data.contractorClosedRows : [];

            _contractorClosuresMemCache = {
                ts: Date.now(),
                token,
                cierreOmsRows,
                contractorClosedRows
            };
            setSessionCache('oms_contractor_closures_v1', { cierreOmsRows, contractorClosedRows });
            applyClosuresToStateAndRender(cierreOmsRows, contractorClosedRows);

            console.log(`📦 [Historial Cierres Contratista] CIERRE_OMS: ${cierreOmsRows.length} | CERRADOS: ${contractorClosedRows.length}`);

            return { success: true, cierreOmsRows, contractorClosedRows };
        } catch (e) {
            console.warn("⚠️ No se pudo cargar historial de cierres de contratista:", e);
            return { success: false, cierreOmsRows: [], contractorClosedRows: [] };
        } finally {
            if (_contractorClosuresInFlight === runFetch) {
                _contractorClosuresInFlight = null;
            }
        }
    })();

    if (!forceRefresh) {
        _contractorClosuresInFlight = runFetch;
    }
    return runFetch;
}

if (typeof window !== 'undefined') {
    window.loadContractorClosureHistory = loadContractorClosureHistory;
} else if (typeof globalThis !== 'undefined') {
    globalThis.loadContractorClosureHistory = loadContractorClosureHistory;
}

function _resetReloadCacheFlagForTests() {
    _reloadCacheClearedOnce = false;
}

function shouldLoadContractorLogsInCurrentView({ isAdmin, isSilent, forceApiRefresh, activeView } = {}) {
    if (!isAdmin || !isSilent || forceApiRefresh) return true;
    const view = String(activeView || 'map').trim();
    return view === 'map' || view === 'contratista' || view === 'tdOms' || view === '';
}

function canUseDirectGvizForContractorLogs({ isAdmin, sheetUrl } = {}) {
    if (!isAdmin) return false;
    const url = String(sheetUrl || '').trim();
    return Boolean(url && url.includes('docs.google.com/spreadsheets') && url.includes('gviz/tq') && !url.includes('/pub'));
}

async function loadData(options = {}) {
    const isSilent = Boolean(options && options.silent);
    const forceApiRefresh = Boolean(options && options.forceApiRefresh);
    if (!_reloadCacheClearedOnce && isPageReloadNavigation()) {
        _reloadCacheClearedOnce = true;
        const reloadStorage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
        if (reloadStorage) {
            try {
                reloadStorage.removeItem('oms_contractor_supervisor_csv');
                reloadStorage.removeItem('oms_contractor_live_logs_v1');
                reloadStorage.removeItem('oms_supervisor_csv');
                reloadStorage.removeItem('oms_sed_bitacora_cache_v1');
            } catch (_) {}
        }
    }
    if (typeof setAppDataLoadState === 'function') setAppDataLoadState('loading');
    const userRole = String((typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : null) || 'contractor').trim().toLowerCase();
    const isAdmin = userRole === 'admin';
    const isOca = userRole === 'oca';
    const canViewEstadoPluz = isAdmin || isOca;
    try {
        // 1. Revisar si config-data está en caché (TTL 60 min), evitando invocar Serverless si es reciente
        const assignedContractorUpper = String((typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_assigned_contractor') : '') || '').trim().toUpperCase();
        let cfg = getSessionCache('oms_config_data_' + userRole, CONFIG_DATA_CACHE_TTL_MS);
        if (cfg && (cfg.contractor_supervision_active === undefined || (cfg.contractor_supervision_active && (cfg.sheets_url_contractor_supervisor === undefined || cfg.sheets_url_cierre_oms === undefined)))) {
            cfg = null;
        }
        if (!isAdmin && !isOca && cfg && assignedContractorUpper && assignedContractorUpper !== '*') {
            const enabledInCfg = Array.isArray(cfg.contractor_supervision_enabled)
                ? cfg.contractor_supervision_enabled.map(c => String(c || '').trim().toUpperCase())
                : [];
            const assignedList = assignedContractorUpper.split(',').map(c => c.trim()).filter(Boolean);
            const hasOverlap = assignedList.some(c => enabledInCfg.includes(c));
            if (Boolean(cfg.contractor_supervision_active) !== hasOverlap && enabledInCfg.length > 0) {
                cfg = null;
            }
        }
        if (isAdmin && cfg && (!cfg.sheets_url_suministros_importantes || cfg.operalog_gas_url === undefined || cfg.sheets_url_creacion_odm === undefined)) {
            cfg = null;
        }
        if (!cfg) {
            try {
                const token = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_auth_token') : null) || '';
                const cfgResp = await fetchWithTimeout(`/api/config-data?role=${encodeURIComponent(userRole)}`, {
                    headers: {
                        'Authorization': `Bearer ${token}`
                    }
                }, 12000);
                if (cfgResp && cfgResp.status === 401 && token) {
                    handleAuthUnauthorized();
                    return;
                }
                if (cfgResp && cfgResp.ok) {
                    cfg = await cfgResp.json();
                    setSessionCache('oms_config_data_' + userRole, cfg);
                }
            } catch(e) {
                console.warn("No se pudo cargar config remota vía /api/config-data:", e);
            }
        }

        if (!cfg) {
            try {
                const localResp = await fetchWithTimeout('config.json', {}, 12000);
                if (localResp && localResp.ok) cfg = await localResp.json();
            } catch(e) {
                console.warn("No se pudo cargar config local:", e);
            }
        }

        if (cfg) {
            if (cfg.sheets_url) GOOGLE_SHEET_CSV_URL = cfg.sheets_url;
            GOOGLE_SHEET_EJECUTADOS_URL = (!isOca && cfg.sheets_url_ejecutados) ? cfg.sheets_url_ejecutados : "";
            GOOGLE_SHEET_LLAMADAS_URL = (isAdmin && cfg.sheets_url_llamadas) ? cfg.sheets_url_llamadas : "";
            GOOGLE_SHEET_TECNICOS_URL = (!isOca && cfg.sheets_url_tecnicos) ? cfg.sheets_url_tecnicos : "";
            GOOGLE_SHEET_SED_CRITICAS_URL = (isAdmin && cfg.sheets_url_sed_criticas) ? cfg.sheets_url_sed_criticas : "";
            GOOGLE_SHEET_SUMINISTROS_IMPORTANTES_URL = (isAdmin && cfg.sheets_url_suministros_importantes) ? cfg.sheets_url_suministros_importantes : "";
            GOOGLE_SHEET_SUPERVISOR_URL = (canViewEstadoPluz && cfg.sheets_url_supervisor) ? cfg.sheets_url_supervisor : "";
            CONTRACTOR_SUPERVISION_ACTIVE = Boolean(cfg.contractor_supervision_active);
            CONTRACTOR_SUPERVISION_ENABLED = Array.isArray(cfg.contractor_supervision_enabled) ? cfg.contractor_supervision_enabled : [];
            GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL = (CONTRACTOR_SUPERVISION_ACTIVE && cfg.sheets_url_contractor_supervisor) ? String(cfg.sheets_url_contractor_supervisor).trim() : "";
            const cierreOmsUrl = (CONTRACTOR_SUPERVISION_ACTIVE && cfg.sheets_url_cierre_oms) ? String(cfg.sheets_url_cierre_oms).trim() : "";
            const contractorClosedUrl = (CONTRACTOR_SUPERVISION_ACTIVE && cfg.sheets_url_contractor_closed) ? String(cfg.sheets_url_contractor_closed).trim() : "";
            if (typeof window !== 'undefined') {
                window.CONTRACTOR_SUPERVISION_ACTIVE = CONTRACTOR_SUPERVISION_ACTIVE;
                window.CONTRACTOR_SUPERVISION_ENABLED = CONTRACTOR_SUPERVISION_ENABLED;
                window.GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL = GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL;
                window.GOOGLE_SHEET_CIERRE_OMS_URL = cierreOmsUrl;
                window.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL = contractorClosedUrl;
            } else if (typeof globalThis !== 'undefined') {
                globalThis.GOOGLE_SHEET_CIERRE_OMS_URL = cierreOmsUrl;
                globalThis.GOOGLE_SHEET_CONTRACTOR_CLOSED_URL = contractorClosedUrl;
            }
            if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                omsStore.setState({
                    CONTRACTOR_SUPERVISION_ACTIVE,
                    CONTRACTOR_SUPERVISION_ENABLED,
                    GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL
                });
            }
            if (typeof document !== 'undefined') {
                const tabContratista = document.getElementById('tabContratista');
                if (tabContratista) {
                    const showContr = !isOca && CONTRACTOR_SUPERVISION_ACTIVE;
                    tabContratista.hidden = !showContr;
                    tabContratista.style.display = showContr ? '' : 'none';
                }
            }
            if (typeof window !== 'undefined') {
                if (window.ContractorExcelBulkManager && typeof window.ContractorExcelBulkManager.syncExcelBulkButtonsVisibility === 'function') {
                    window.ContractorExcelBulkManager.syncExcelBulkButtonsVisibility();
                }
                if (window.ContractorMapBulkManager && typeof window.ContractorMapBulkManager.syncContractorMapToolbarVisibility === 'function') {
                    window.ContractorMapBulkManager.syncContractorMapToolbarVisibility();
                }
            }
            if (!isSilent && CONTRACTOR_SUPERVISION_ACTIVE && !isAdmin && typeof ContractorSupervisionService !== 'undefined' && typeof ContractorSupervisionService.loadContractorOperaLogTurns === 'function') {
                ContractorSupervisionService.loadContractorOperaLogTurns(forceApiRefresh).catch(() => {});
            }
            GOOGLE_SHEET_CREACION_ODM_URL = (isAdmin && cfg.sheets_url_creacion_odm) ? cfg.sheets_url_creacion_odm : "";
            if (typeof window !== 'undefined') window.GOOGLE_SHEET_CREACION_ODM_URL = GOOGLE_SHEET_CREACION_ODM_URL;
            const operalogGasUrl = (isAdmin && cfg.operalog_gas_url) ? String(cfg.operalog_gas_url).trim() : "";
            if (typeof window !== 'undefined') window.OPERALOG_GAS_URL = operalogGasUrl;
            if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                omsStore.setState({ OPERALOG_GAS_URL: operalogGasUrl });
            }
            if (!isSilent && isAdmin && operalogGasUrl && typeof OperaLogService !== 'undefined' && typeof OperaLogService.loadTodayTurns === 'function') {
                OperaLogService.loadTodayTurns(forceApiRefresh).then((res) => {
                    if (!res || !res.ok || !Array.isArray(res.rows) || res.rows.length === 0) return;
                    if (typeof renderTdOmsTable === 'function' && typeof getFilteredTdOms === 'function') {
                        renderTdOmsTable(getFilteredTdOms());
                    }
                    if (typeof renderHistorialPluz === 'function' && typeof document !== 'undefined' && document.body && document.body.dataset.primaryView === 'historialPluz') {
                        renderHistorialPluz();
                    }
                }).catch(() => {});
            }
            if (cfg.carto_api_key) {
                if (typeof sessionStorage !== 'undefined') sessionStorage.setItem("oms_carto_key", cfg.carto_api_key);
                if (typeof applyBaseLayers === 'function') applyBaseLayers(cfg.carto_api_key);
            }
        }
    } catch (e) {
        console.warn("No se pudo configurar URLs remotas:", e);
    }

    try {
        // 2. Descarga en paralelo de SEDS_CRITICAS y SEGUIMIENTO_SUPERVISOR con Promise.allSettled
        const sedsCriticasPromise = (async () => {
            if (isAdmin && GOOGLE_SHEET_SED_CRITICAS_URL) {
                let csvText = getSessionCache('oms_seds_criticas_csv', OMS_CACHE_TTL_MS);
                if (!csvText) {
                    let critUrl = GOOGLE_SHEET_SED_CRITICAS_URL;
                    if (critUrl.includes('docs.google.com/spreadsheets') && !critUrl.includes('gviz/tq') && !critUrl.includes('/pub')) {
                        const match = critUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
                        if (match) {
                            critUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=SEDS_CRITICAS`;
                        }
                    }
                    if (critUrl.includes('docs.google.com')) {
                        critUrl += (critUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
                    }

                    try {
                        const resp = await fetchWithTimeout(critUrl, {}, 12000);
                        if (resp && resp.ok) {
                            csvText = await resp.text();
                            setSessionCache('oms_seds_criticas_csv', csvText);
                        }
                    } catch (e) {
                        console.warn("⚠️ fetchWithTimeout falló para SEDS_CRITICAS:", e);
                    }
                }

                if (csvText) {
                    await new Promise((resolve) => {
                        Papa.parse(csvText, {
                            header: true,
                            skipEmptyLines: true,
                            complete: function(results) {
                                if (typeof sedCriticasSet !== 'undefined' && sedCriticasSet.clear) sedCriticasSet.clear();
                                if (typeof sedCriticasMap !== 'undefined' && sedCriticasMap.clear) sedCriticasMap.clear();
                                (results.data || []).forEach(row => {
                                    const sedVal = typeof getProp === 'function'
                                        ? getProp(row, 'SED', 'sed', 'Sed', 'CODIGO_SED', 'Codigo_SED', 'COD_SED')
                                        : (row.SED || row.sed || row.COD_SED);
                                    const norm = typeof normalizeSedCode === 'function' ? normalizeSedCode(sedVal) : String(sedVal || '').trim().toUpperCase();
                                    const isTop4 = String(typeof getProp === 'function'
                                        ? getProp(row, 'ES_TOP_4_CRITICA', 'es_top_4_critica')
                                        : row.ES_TOP_4_CRITICA).trim().toUpperCase() === 'TRUE';
                                    if (norm) {
                                        if (typeof sedCriticasMap !== 'undefined') sedCriticasMap.set(norm, row);
                                        if (isTop4 && typeof sedCriticasSet !== 'undefined') {
                                            sedCriticasSet.add(norm);
                                        }
                                    }
                                });
                                console.log(`🚨 [SEDs Críticas Top 4] ${typeof sedCriticasSet !== 'undefined' ? sedCriticasSet.size : 0} SEDs Top 4 Críticas cargadas.`);
                                resolve();
                            },
                            error: function(err) {
                                console.warn("⚠️ No se pudo procesar SED_CRITICAS:", err);
                                resolve();
                            }
                        });
                    });
                }
            } else {
                if (typeof sedCriticasSet !== 'undefined' && sedCriticasSet.clear) sedCriticasSet.clear();
                if (typeof sedCriticasMap !== 'undefined' && sedCriticasMap.clear) sedCriticasMap.clear();
            }
        })();

        const supervisorPromise = (async () => {
            if (canViewEstadoPluz && GOOGLE_SHEET_SUPERVISOR_URL) {
                let supCsv = getSessionCache('oms_supervisor_csv', OMS_CACHE_TTL_MS);
                if (!supCsv) {
                    let supUrl = GOOGLE_SHEET_SUPERVISOR_URL;
                    if (supUrl.includes('docs.google.com/spreadsheets') && !supUrl.includes('gviz/tq') && !supUrl.includes('/pub')) {
                        const match = supUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
                        if (match) {
                            supUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_SUPERVISOR`;
                        }
                    }
                    if (supUrl.includes('docs.google.com')) {
                        supUrl += (supUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
                    }

                    try {
                        const resp = await fetchWithTimeout(supUrl, {}, 12000);
                        if (resp && resp.ok) {
                            supCsv = await resp.text();
                            setSessionCache('oms_supervisor_csv', supCsv);
                        }
                    } catch (e) {
                        console.warn("⚠️ fetchWithTimeout falló para SEGUIMIENTO_SUPERVISOR:", e);
                    }
                }

                if (supCsv) {
                    await new Promise((resolve) => {
                        Papa.parse(supCsv, {
                            header: true,
                            skipEmptyLines: true,
                            complete: function(results) {
                                buildSupervisorMapsFromRows(
                                    results.data || [],
                                    typeof supervisorRecordsMap !== 'undefined' ? supervisorRecordsMap : null,
                                    typeof supervisorRecordsBySedMap !== 'undefined' ? supervisorRecordsBySedMap : null
                                );
                                console.log(`🛡️ [Supervisión PLUZ] ${typeof supervisorRecordsMap !== 'undefined' ? supervisorRecordsMap.size : 0} tickets con novedades cargados.`);
                                resolve();
                            },
                            error: function(err) {
                                console.warn("⚠️ No se pudo cargar SEGUIMIENTO_SUPERVISOR:", err);
                                resolve();
                            }
                        });
                    });
                }
            } else {
                if (typeof supervisorRecordsMap !== 'undefined' && supervisorRecordsMap.clear) {
                    supervisorRecordsMap.clear();
                }
                if (typeof supervisorRecordsBySedMap !== 'undefined' && supervisorRecordsBySedMap.clear) {
                    supervisorRecordsBySedMap.clear();
                }
            }
        })();

        const sedLayersPromise = (async () => {
            if (isAdmin) {
                let cachedLayers = getSessionCache('oms_config_data_sed_layers', SED_LAYERS_CACHE_TTL_MS);
                if (!cachedLayers) {
                    try {
                        const token = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_auth_token') : null) || '';
                        const sedLayersUrl = `/api/sed-layers?role=${encodeURIComponent(userRole)}`;
                        const resp = await fetchWithTimeout(sedLayersUrl, {
                            headers: {
                                'Authorization': `Bearer ${token}`,
                                'x-user-role': userRole
                            }
                        }, 10000);
                        if (resp && resp.status === 401 && token) {
                            handleAuthUnauthorized();
                            return;
                        }
                        if (resp && resp.ok) {
                            const json = await resp.json();
                            if (json && Array.isArray(json.layers)) {
                                cachedLayers = json.layers;
                                setSessionCache('oms_config_data_sed_layers', cachedLayers);
                            }
                        }
                    } catch (e) {
                        console.warn("⚠️ No se pudo cargar CAPAS_SED desde /api/sed-layers:", e);
                    }
                }
                if (!cachedLayers && typeof localStorage !== 'undefined') {
                    try {
                        const backupRaw = localStorage.getItem('oms_sed_layers_backup');
                        if (backupRaw) {
                            const parsed = JSON.parse(backupRaw);
                            if (Array.isArray(parsed)) cachedLayers = parsed;
                        }
                    } catch (_) {}
                }
                if (Array.isArray(cachedLayers) && typeof setSedLayersList === 'function') {
                    setSedLayersList(cachedLayers);
                    console.log(`🗂️ [Capas SED] ${cachedLayers.length} capas cargadas.`);
                }
            } else if (typeof setSedLayersList === 'function') {
                setSedLayersList([]);
            }
        })();

        // Precarga paralela y no bloqueante de Alertas Globales por Distrito (exclusivo PLUZ / admin)
        if (isAdmin && typeof DistrictAlertsService !== 'undefined' && typeof DistrictAlertsService.loadConfiguredDistrictsFromApi === 'function') {
            DistrictAlertsService.loadConfiguredDistrictsFromApi({
                force: Boolean(options && options.forceReload)
            }).then(() => {
                if (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords) && window.tdOmsRecords.length > 0 && typeof DistrictAlertsService.evaluateAndRenderAlerts === 'function') {
                    DistrictAlertsService.evaluateAndRenderAlerts(window.tdOmsRecords, {
                        currentCutRaw: window.lastUploadTimeRaw || '',
                        previousCutRaw: window.lastPrevUploadTimeRaw || ''
                    });
                }
            }).catch((e) => {
                console.warn("⚠️ No se pudo precargar ALERTAS_DISTRITOS desde /api/district-alerts:", e);
            });
        } else if (!isAdmin && typeof DistrictAlertsService !== 'undefined') {
            if (typeof DistrictAlertsService.setConfiguredDistricts === 'function') {
                DistrictAlertsService.setConfiguredDistricts([]);
            }
            if (typeof DistrictAlertsService.clearDistrictAlertsUi === 'function') {
                DistrictAlertsService.clearDistrictAlertsUi();
            }
        }

        // Precarga paralela y no bloqueante de Bitácora Permanente por SED (exclusivo PLUZ / admin)
        if (isAdmin && !isSilent && typeof SedBitacoraService !== 'undefined' && typeof SedBitacoraService.loadSedBitacoraFromApi === 'function') {
            SedBitacoraService.loadSedBitacoraFromApi(false).catch((e) => {
                console.warn("⚠️ No se pudo precargar BITACORA_SED desde /api/sed-bitacora:", e);
            });
        } else if (!isAdmin && typeof SedBitacoraService !== 'undefined' && typeof SedBitacoraService.setSedBitacoraEntries === 'function') {
            SedBitacoraService.setSedBitacoraEntries([]);
        }

        const suministrosImportantesPromise = (async () => {
            if (isAdmin && GOOGLE_SHEET_SUMINISTROS_IMPORTANTES_URL) {
                let impCsv = getSessionCache('oms_suministros_importantes_csv', OMS_CACHE_TTL_MS);
                if (!impCsv) {
                    let impUrl = GOOGLE_SHEET_SUMINISTROS_IMPORTANTES_URL;
                    if (impUrl.includes('docs.google.com/spreadsheets') && !impUrl.includes('gviz/tq') && !impUrl.includes('/pub')) {
                        const match = impUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
                        if (match) {
                            impUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=SUMINISTROS_IMPORTANTES`;
                        }
                    }
                    if (impUrl.includes('docs.google.com')) {
                        impUrl += (impUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
                    }

                    try {
                        const resp = await fetchWithTimeout(impUrl, {}, 12000);
                        if (resp && resp.ok) {
                            impCsv = await resp.text();
                            setSessionCache('oms_suministros_importantes_csv', impCsv);
                        }
                    } catch (e) {
                        console.warn("⚠️ fetchWithTimeout falló para SUMINISTROS_IMPORTANTES:", e);
                    }
                }

                if (impCsv) {
                    await new Promise((resolve) => {
                        Papa.parse(impCsv, {
                            header: true,
                            skipEmptyLines: true,
                            complete: function(results) {
                                if (typeof suministrosImportantesMap !== 'undefined' && suministrosImportantesMap.clear) {
                                    suministrosImportantesMap.clear();
                                }
                                (results.data || []).forEach(row => {
                                    const sumVal = typeof getProp === 'function'
                                        ? getProp(row, 'Suministro', 'SUMINISTRO', 'suministro')
                                        : (row.Suministro || row.SUMINISTRO || row.suministro);
                                    const titVal = typeof getProp === 'function'
                                        ? getProp(row, 'Titular', 'TITULAR', 'titular', 'Cliente', 'CLIENTE')
                                        : (row.Titular || row.TITULAR || row.titular || '');
                                    const norm = typeof normalizeSuministroCode === 'function'
                                        ? normalizeSuministroCode(sumVal)
                                        : String(sumVal || '').trim().replace(/^0+/, '');
                                    if (norm && typeof suministrosImportantesMap !== 'undefined') {
                                        suministrosImportantesMap.set(norm, {
                                            suministro: String(sumVal || '').trim(),
                                            titular: (titVal && titVal !== 'N/A') ? String(titVal).trim() : 'CLIENTE IMPORTANTE'
                                        });
                                    }
                                });
                                console.log(`🔴 [Suministros Importantes] ${typeof suministrosImportantesMap !== 'undefined' ? suministrosImportantesMap.size : 0} suministros cargados.`);
                                resolve();
                            },
                            error: function(err) {
                                console.warn("⚠️ No se pudo procesar SUMINISTROS_IMPORTANTES:", err);
                                resolve();
                            }
                        });
                    });
                }
            } else if (typeof suministrosImportantesMap !== 'undefined' && suministrosImportantesMap.clear) {
                suministrosImportantesMap.clear();
            }
        })();

        const contractorSupervisorPromise = (async () => {
            if (CONTRACTOR_SUPERVISION_ACTIVE) {
                const activePrimaryView = (typeof document !== 'undefined' && document.body && document.body.dataset)
                    ? String(document.body.dataset.primaryView || 'map')
                    : 'map';
                const isContratistaViewActive = activePrimaryView === 'contratista';
                if (forceApiRefresh || isContratistaViewActive) {
                    loadContractorClosureHistory({ forceRefresh: forceApiRefresh }).catch((err) => {
                        console.warn("⚠️ Error no bloqueante cargando historial de cierres de contratista:", err);
                    });
                }

                if (!shouldLoadContractorLogsInCurrentView({ isAdmin, isSilent, forceApiRefresh, activeView: activePrimaryView })) {
                    return;
                }

                if (canUseDirectGvizForContractorLogs({ isAdmin, sheetUrl: GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL })) {
                    const directRes = await fetchDirectGvizCsvRows(GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL, fetchWithTimeout);
                    if (directRes.ok) {
                        if (typeof ContractorSupervisionService !== 'undefined' && typeof ContractorSupervisionService.buildContractorMapFromRows === 'function') {
                            ContractorSupervisionService.buildContractorMapFromRows(
                                directRes.rows,
                                typeof contractorRecordsMap !== 'undefined' ? contractorRecordsMap : null,
                                { fromLiveApi: true }
                            );
                        }
                        console.log(`👷 [Supervisión Contratista Directo gviz] ${typeof contractorRecordsMap !== 'undefined' ? contractorRecordsMap.size : directRes.rows.length} tickets cargados.`);
                        return;
                    }
                }

                if (typeof ContractorSupervisionService !== 'undefined' && typeof ContractorSupervisionService.loadContractorLogsLive === 'function') {
                    if (isSilent && !forceApiRefresh && _lastSilentContractorLogsFetchAt > 0 && (Date.now() - _lastSilentContractorLogsFetchAt) < CONTRACTOR_LIVE_SILENT_REFRESH_MS) {
                        return;
                    }
                    try {
                        const liveRes = await ContractorSupervisionService.loadContractorLogsLive({ forceRefresh: forceApiRefresh });
                        if (liveRes && liveRes.ok && liveRes.liveSupported) {
                            _lastSilentContractorLogsFetchAt = Date.now();
                            console.log(`👷 [Supervisión Contratista] ${typeof contractorRecordsMap !== 'undefined' ? contractorRecordsMap.size : liveRes.rows.length} tickets con reporte contratista cargados en vivo.`);
                            return;
                        }
                    } catch (e) {
                        console.warn("⚠️ Falló carga en vivo de SEGUIMIENTO_CONTRATISTA, usando respaldo CSV:", e);
                    }
                }

                if (GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL) {
                    let cSupCsv = getSessionCache('oms_contractor_supervisor_csv', OMS_CACHE_TTL_MS);
                    if (!cSupCsv) {
                        let cSupUrl = GOOGLE_SHEET_CONTRACTOR_SUPERVISOR_URL;
                        if (cSupUrl.includes('docs.google.com/spreadsheets') && !cSupUrl.includes('gviz/tq') && !cSupUrl.includes('/pub')) {
                            const match = cSupUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
                            if (match) {
                                cSupUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=SEGUIMIENTO_CONTRATISTA`;
                            }
                        }
                        if (cSupUrl.includes('docs.google.com')) {
                            cSupUrl += (cSupUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
                        }

                        try {
                            const resp = await fetchWithTimeout(cSupUrl, {}, 12000);
                            if (resp && resp.ok) {
                                cSupCsv = await resp.text();
                                setSessionCache('oms_contractor_supervisor_csv', cSupCsv);
                            }
                        } catch (e) {
                            console.warn("⚠️ fetchWithTimeout falló para SEGUIMIENTO_CONTRATISTA:", e);
                        }
                    }

                    if (cSupCsv) {
                        await new Promise((resolve) => {
                            Papa.parse(cSupCsv, {
                                header: true,
                                skipEmptyLines: true,
                                complete: function(results) {
                                    if (typeof ContractorSupervisionService !== 'undefined' && typeof ContractorSupervisionService.buildContractorMapFromRows === 'function') {
                                        ContractorSupervisionService.buildContractorMapFromRows(
                                            results.data || [],
                                            typeof contractorRecordsMap !== 'undefined' ? contractorRecordsMap : null
                                        );
                                    }
                                    console.log(`👷 [Supervisión Contratista] ${typeof contractorRecordsMap !== 'undefined' ? contractorRecordsMap.size : 0} tickets con reporte contratista cargados.`);
                                    resolve();
                                },
                                error: function(err) {
                                    console.warn("⚠️ No se pudo cargar SEGUIMIENTO_CONTRATISTA:", err);
                                    resolve();
                                }
                            });
                        });
                    }
                }
            } else {
                if (typeof contractorRecordsMap !== 'undefined' && contractorRecordsMap.clear) {
                    contractorRecordsMap.clear();
                }
                if (typeof window !== 'undefined') {
                    window.contractorCierreOmsRecords = [];
                    window.contractorClosedHistoryRecords = [];
                }
                if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                    omsStore.setState({
                        contractorCierreOmsRecords: [],
                        contractorClosedHistoryRecords: []
                    });
                }
            }
        })();

        await Promise.allSettled([sedsCriticasPromise, supervisorPromise]);
        await Promise.allSettled([sedLayersPromise, suministrosImportantesPromise, contractorSupervisorPromise]);

        // 3. Carga de Ejecutados (para alimentar el historial de 7 días y análisis, segmentado por contratista)
        if (!isOca && GOOGLE_SHEET_EJECUTADOS_URL) {
            let execUrl = GOOGLE_SHEET_EJECUTADOS_URL;
            if (execUrl.includes('docs.google.com')) {
                execUrl += (execUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
            }
            Papa.parse(execUrl, {
                download: true,
                header: true,
                skipEmptyLines: true,
                complete: function(results) {
                    const assignedContractor = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem("oms_assigned_contractor") : null) || "*";
                    const filtered = typeof filterRecordsForAssignedContractor === 'function'
                        ? filterRecordsForAssignedContractor(results.data || [], assignedContractor)
                        : (results.data || []);
                    if (typeof window !== 'undefined') {
                        window.ejecutadosRecords = filtered;
                    } else if (typeof globalThis !== 'undefined') {
                        globalThis.ejecutadosRecords = filtered;
                    }
                    console.log(`📋 [Ejecutados 7D] ${filtered.length} registros cargados.`);
                    if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                        omsStore.setState({ ejecutadosRecords: filtered });
                    }
                    if (typeof window !== 'undefined' && typeof window.renderSeguimientoDia === 'function') {
                        if (typeof document !== 'undefined' && document.body && document.body.dataset.primaryView === 'productivity') {
                            window.renderSeguimientoDia();
                        }
                    }
                    if (typeof window !== 'undefined' && typeof window.rebuildOmsTicketIndex === 'function') {
                        window.rebuildOmsTicketIndex();
                    } else if (typeof rebuildOmsTicketIndex === 'function') {
                        rebuildOmsTicketIndex();
                    }
                    if (typeof window !== 'undefined' && typeof window.onEjecutadosRecordsUpdatedForCerrados === 'function') {
                        window.onEjecutadosRecordsUpdatedForCerrados();
                    }
                    if (typeof window !== 'undefined' && typeof window.onEjecutadosRecordsUpdatedForTecnicos === 'function') {
                        window.onEjecutadosRecordsUpdatedForTecnicos();
                    }
                },
                error: function(err) {
                    console.warn("⚠️ No se pudo cargar BASE_EJECUTADOS en segundo plano:", err);
                }
            });
        }

        // 3b. Seguimiento de Cerrados (Solo PLUZ / admin): recarga silenciosa de SEGUIMIENTO_TECNICOS
        // para detectar nuevas actualizaciones en la base y mostrar pop-up de recién cerrados.
        const isPluzUser = (typeof isCurrentUserAdmin === 'function')
            ? isCurrentUserAdmin()
            : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');
        if (isPluzUser && GOOGLE_SHEET_TECNICOS_URL && typeof loadTecnicos === 'function') {
            loadTecnicos({ forceReload: true, silent: true }).catch(err => {
                console.warn("⚠️ No se pudo refrescar SEGUIMIENTO_TECNICOS en segundo plano:", err);
            });
        }

        // 4. Carga de Pendientes (BASE_PENDIENTES)
        let csvUrl = GOOGLE_SHEET_CSV_URL;
        if (csvUrl && csvUrl.includes('docs.google.com/spreadsheets') && !csvUrl.includes('gviz/tq') && !csvUrl.includes('/pub')) {
            const match = csvUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
            if (match) {
                csvUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=BASE_PENDIENTES`;
            }
        }

        let finalFetchUrl = csvUrl;
        if (finalFetchUrl && finalFetchUrl.includes('docs.google.com')) {
            finalFetchUrl += (finalFetchUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
        }

        if (!finalFetchUrl) throw new Error('Fuente de casos no configurada');

        await new Promise((resolve, reject) => {
            Papa.parse(finalFetchUrl, {
                download: true,
                header: true,
                skipEmptyLines: true,
                complete: function(results) {
                    try {
                        if (typeof processRawData === 'function') {
                            processRawData(results.data || []);
                        }
                        if (typeof enrichSupervisorRecordsWithOmsData === 'function') {
                            enrichSupervisorRecordsWithOmsData();
                        }
                        // Reconstrucción del índice O(1) de tickets OMS
                        if (typeof window !== 'undefined' && typeof window.rebuildOmsTicketIndex === 'function') {
                            window.rebuildOmsTicketIndex();
                        } else if (typeof rebuildOmsTicketIndex === 'function') {
                            rebuildOmsTicketIndex();
                        }
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                },
                error: reject
            });
        });
        if (typeof setAppDataLoadState === 'function') setAppDataLoadState('ready');

    } catch (err) {
        console.error("Error cargando datos:", err);
        if (typeof setAppDataLoadState === 'function') setAppDataLoadState('error', 'No pudimos cargar los datos.');
    }
}

// Proceso de Login y autenticación
async function handleLogin(selectedUser, passVal) {
    const response = await fetchWithTimeout('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: selectedUser, password: passVal })
    }, 12000);

    const data = await response.json();

    if (response.ok && data.success) {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem("oms_auth_token", data.token || "authenticated");
            sessionStorage.setItem("oms_user_id", data.user);
            sessionStorage.setItem("oms_assigned_contractor", data.contractor);
            sessionStorage.setItem("oms_user_role", data.role);
        }
        persistSessionToLocalStorage({
            token: data.token || "authenticated",
            user: data.user,
            contractor: data.contractor,
            role: data.role,
            cartoApiKey: data.cartoApiKey
        });
        if (data.config && data.role) {
            setSessionCache('oms_config_data_' + data.role, data.config);
        }
        if (data.cartoApiKey) {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem("oms_carto_key", data.cartoApiKey);
            }
            if (typeof applyBaseLayers === 'function') {
                applyBaseLayers(data.cartoApiKey);
            }
        }
    }
    return { response, data };
}

// ==========================================
// Live OMS Data Refresh & Auto-Refresh
// ==========================================
let _isRefreshingLiveOms = false;
let _liveOmsAutoRefreshTimer = null;

async function refreshLiveOmsData(options = {}) {
    if (_isRefreshingLiveOms) {
        console.warn("[LiveRefresh] Ya hay una actualización en curso.");
        return;
    }
    _isRefreshingLiveOms = true;

    if (typeof ContractorSupervisionService !== 'undefined' && typeof ContractorSupervisionService.clearContractorOptimisticCache === 'function') {
        ContractorSupervisionService.clearContractorOptimisticCache();
    }
    const btn = (typeof document !== 'undefined') ? document.getElementById('btnRefreshLiveOms') : null;
    let prevOpacity = '';
    let prevDisabled = false;

    if (btn) {
        prevOpacity = btn.style.opacity;
        prevDisabled = btn.disabled;
        btn.disabled = true;
        btn.style.opacity = '0.6';
        btn.setAttribute('data-refreshing', 'true');
    }

    try {
        const storage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
        if (storage) {
            storage.removeItem('oms_seds_criticas_csv');
            storage.removeItem('oms_supervisor_csv');
            storage.removeItem('oms_contractor_supervisor_csv');
            if (!options.silent) {
                _contractorClosuresMemCache = null;
                storage.removeItem('oms_contractor_live_logs_v1');
                storage.removeItem('oms_contractor_closures_v1');
                if (typeof ContractorSupervisionService !== 'undefined' && typeof ContractorSupervisionService.clearContractorLiveLogsClientCache === 'function') {
                    ContractorSupervisionService.clearContractorLiveLogsClientCache();
                }
            }
        }

        const loadFn = (typeof loadData === 'function') ? loadData : (typeof window !== 'undefined' ? window.loadData : null);
        if (typeof loadFn === 'function') {
            await loadFn({ silent: Boolean(options.silent), forceApiRefresh: !options.silent });
        }
        if (typeof window !== 'undefined' && typeof window.renderContratistaView === 'function') {
            window.renderContratistaView();
        }

        if (!options.silent) {
            const notifyFn = (typeof showAppNotification === 'function') ? showAppNotification : (typeof window !== 'undefined' ? window.showAppNotification : null);
            if (typeof notifyFn === 'function') {
                notifyFn('Datos OMS actualizados en vivo', 'success');
            }
        }
    } catch (err) {
        console.error("[LiveRefresh] Error al refrescar datos OMS:", err);
        if (!options.silent) {
            const notifyFn = (typeof showAppNotification === 'function') ? showAppNotification : (typeof window !== 'undefined' ? window.showAppNotification : null);
            if (typeof notifyFn === 'function') {
                notifyFn('Error al refrescar datos OMS en vivo', 'warning');
            }
        }
    } finally {
        if (btn) {
            btn.disabled = prevDisabled;
            btn.style.opacity = prevOpacity;
            btn.removeAttribute('data-refreshing');
        }
        _isRefreshingLiveOms = false;
    }
}

function stopLiveOmsAutoRefresh() {
    if (_liveOmsAutoRefreshTimer) {
        clearInterval(_liveOmsAutoRefreshTimer);
        _liveOmsAutoRefreshTimer = null;
    }
}

let _handlingAuthUnauthorized = false;
function handleAuthUnauthorized() {
    stopLiveOmsAutoRefresh();
    _contractorClosuresMemCache = null;
    clearPersistedSession();
    const storage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
    if (storage) {
        try { storage.removeItem('oms_auth_token'); } catch (_) {}
    }
    if (_handlingAuthUnauthorized) return;
    _handlingAuthUnauthorized = true;
    try {
        if (typeof document !== 'undefined') {
            const authOverlay = document.getElementById('authModalOverlay');
            if (authOverlay && typeof checkAuthentication === 'function') {
                checkAuthentication();
            } else if (authOverlay) {
                authOverlay.style.display = 'flex';
            }
            const errMsg = document.getElementById('authErrMsg');
            if (errMsg) {
                errMsg.innerText = '⚠️ Tu sesión expiró. Vuelve a iniciar sesión.';
                errMsg.style.display = 'block';
            }
        }
    } finally {
        _handlingAuthUnauthorized = false;
    }
}

function startLiveOmsAutoRefresh() {
    stopLiveOmsAutoRefresh();

    _liveOmsAutoRefreshTimer = setInterval(() => {
        try {
            const isVisible = (typeof document === 'undefined' || document.visibilityState !== 'hidden');
            const storage = (typeof sessionStorage !== 'undefined') ? sessionStorage : (typeof window !== 'undefined' ? window.sessionStorage : null);
            const rawToken = storage ? storage.getItem('oms_auth_token') : '';
            if (rawToken && isAuthTokenExpired(rawToken)) {
                handleAuthUnauthorized();
                return;
            }
            const isAuth = Boolean(rawToken);

            if (isVisible && isAuth) {
                refreshLiveOmsData({ silent: true });
            }
        } catch (e) {
            console.warn("[LiveRefresh] Error en auto-refresh timer:", e);
        }
    }, 300000);
}

function initAuth() {
    if (typeof document !== 'undefined') {
        const btnRefresh = document.getElementById('btnRefreshLiveOms');
        if (btnRefresh && !btnRefresh._hasRefreshLiveOmsListener) {
            btnRefresh.addEventListener('click', (e) => {
                if (e && typeof e.preventDefault === 'function') e.preventDefault();
                refreshLiveOmsData();
            });
            btnRefresh._hasRefreshLiveOmsListener = true;
        }
    }
}

async function loadPublicLoginProfiles() {
    if (typeof document === 'undefined') return;
    const userInput = document.getElementById("authUserInput");
    if (!userInput) return;

    try {
        const resp = await fetchWithTimeout('/api/get-users-admin?public=1', {}, 8000);
        if (!resp || !resp.ok) return;
        const data = await resp.json();
        if (!data || !data.success || !Array.isArray(data.profiles) || data.profiles.length === 0) return;

        const prevSelected = userInput.value || 'PLUZ';
        const merged = new Map();

        data.profiles.forEach(p => {
            if (!p || !p.user) return;
            const user = String(p.user).trim().toUpperCase();
            if (!user) return;
            merged.set(user, user);
        });

        if (merged.size === 0) return;

        userInput.innerHTML = '';
        merged.forEach((label, user) => {
            const opt = document.createElement('option');
            opt.value = user;
            opt.textContent = label;
            userInput.appendChild(opt);
        });

        if (merged.has(prevSelected)) {
            userInput.value = prevSelected;
        } else if (merged.has('PLUZ')) {
            userInput.value = 'PLUZ';
        }
    } catch (_) {
        // Silencioso si está offline o falla: mantiene las opciones estáticas
    }
}

function checkAuthentication() {
    initAuth();
    hydrateSessionFromLocalStorage();

    const authOverlay = document.getElementById("authModalOverlay");
    const userInput = document.getElementById("authUserInput");
    const passInput = document.getElementById("authPasswordInput");
    const btnLogin = document.getElementById("btnAuthLogin");
    const errMsg = document.getElementById("authErrMsg");

    if (Boolean(sessionStorage.getItem("oms_auth_token"))) {
        if (authOverlay) {
            authOverlay.style.display = "none";
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                ModalA11y.closeModal(authOverlay, { restoreFocus: false });
            }
        }
        updateUserBadge();
        if (typeof initMap === 'function') initMap();
        loadData();
        startLiveOmsAutoRefresh();
        return;
    }

    if (authOverlay) {
        authOverlay.style.display = "flex";
        if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
            ModalA11y.openModal(authOverlay, {
                role: 'dialog',
                closeOnEscape: false,
                restoreFocus: false,
                initialFocus: passInput || userInput
            });
        }
    }
    loadPublicLoginProfiles();

    async function validateLogin() {
        const selectedUser = userInput ? userInput.value : "PLUZ";
        const passVal = passInput ? passInput.value.trim() : "";

        if (!passVal) {
            if (errMsg) {
                errMsg.innerText = "❌ Ingresa una contraseña";
                errMsg.style.display = "block";
            }
            return;
        }

        if (btnLogin) {
            btnLogin.innerText = "⏳ Validando...";
            btnLogin.disabled = true;
        }

        try {
            const { response, data } = await handleLogin(selectedUser, passVal);

            if (response.ok && data.success) {
                if (authOverlay) {
                    authOverlay.style.display = "none";
                    if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                        ModalA11y.closeModal(authOverlay, { restoreFocus: false });
                    }
                }
                updateUserBadge();
                if (typeof initMap === 'function') initMap();
                loadData();
                startLiveOmsAutoRefresh();
            } else {
                if (errMsg) {
                    errMsg.innerText = "❌ " + (data.message || "Usuario o contraseña incorrectos");
                    errMsg.style.display = "block";
                }
                if (passInput) {
                    passInput.value = "";
                    passInput.focus();
                }
            }
        } catch (err) {
            console.error("Error al autenticar:", err);
            if (errMsg) {
                errMsg.innerText = "❌ Error de conexión al servidor";
                errMsg.style.display = "block";
            }
        } finally {
            if (btnLogin) {
                btnLogin.innerText = "Ingresar";
                btnLogin.disabled = false;
            }
        }
    }

    const authForm = document.getElementById("authLoginForm");
    if (authForm) {
        authForm.onsubmit = (e) => {
            e.preventDefault();
            validateLogin();
        };
    }
    if (btnLogin) {
        btnLogin.onclick = (e) => {
            e.preventDefault();
            validateLogin();
        };
    }
    if (passInput) {
        passInput.focus();
        passInput.onkeydown = (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                validateLogin();
            }
        };
    }
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAuth);
    } else {
        initAuth();
    }
}

if (typeof window !== 'undefined') {
    window.handleLogin = handleLogin;
    window.checkAuthentication = checkAuthentication;
    window.loadPublicLoginProfiles = loadPublicLoginProfiles;
    window.updateUserBadge = updateUserBadge;
    window.loadData = loadData;
    window.refreshLiveOmsData = refreshLiveOmsData;
    window.startLiveOmsAutoRefresh = startLiveOmsAutoRefresh;
    window.stopLiveOmsAutoRefresh = stopLiveOmsAutoRefresh;
    window.handleAuthUnauthorized = handleAuthUnauthorized;
    window.isAuthTokenExpired = isAuthTokenExpired;
    window.initAuth = initAuth;
    window.persistSessionToLocalStorage = persistSessionToLocalStorage;
    window.hydrateSessionFromLocalStorage = hydrateSessionFromLocalStorage;
    window.clearPersistedSession = clearPersistedSession;
} else if (typeof globalThis !== 'undefined') {
    globalThis.stopLiveOmsAutoRefresh = stopLiveOmsAutoRefresh;
    globalThis.handleAuthUnauthorized = handleAuthUnauthorized;
    globalThis.isAuthTokenExpired = isAuthTokenExpired;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        OMS_CACHE_TTL_MS,
        SED_LAYERS_CACHE_TTL_MS,
        CONTRACTOR_CLOSURES_CACHE_TTL_MS,
        PERSISTED_SESSION_KEY,
        getSessionCache,
        setSessionCache,
        fetchWithTimeout,
        rebuildOmsTicketIndex,
        isPageReloadNavigation,
        _resetReloadCacheFlagForTests,
        decodeAuthTokenExp,
        isAuthTokenExpired,
        persistSessionToLocalStorage,
        hydrateSessionFromLocalStorage,
        clearPersistedSession,
        loadContractorClosureHistory,
        _clearContractorClosuresMemCache,
        shouldLoadContractorLogsInCurrentView,
        canUseDirectGvizForContractorLogs,
        get omsRecordsByTicketMap() {
            return (typeof window !== 'undefined' && window.omsRecordsByTicketMap)
                || (typeof globalThis !== 'undefined' && globalThis.omsRecordsByTicketMap)
                || null;
        },
        handleLogin,
        loadData,
        checkAuthentication,
        loadPublicLoginProfiles,
        updateUserBadge,
        refreshLiveOmsData,
        startLiveOmsAutoRefresh,
        stopLiveOmsAutoRefresh,
        handleAuthUnauthorized,
        initAuth
    };
}
