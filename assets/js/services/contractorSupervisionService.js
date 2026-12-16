/**
 * Contractor Supervision Service - Supervisión Contratista (p. ej. ALFACO)
 * Gestión de estados de supervisión, descargos, JC (OperaLog aislado),
 * renderizado de celda en tabla TD-OMS, indicador y tarjeta de solo lectura para PLUZ,
 * y controlador del modal de registro para contratistas habilitados.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ContractorSupervisionService = api;
        root.openContractorSupModal = api.openContractorSupModal;
        root.closeContractorSupModal = api.closeContractorSupModal;
        root.initContractorSupModalEvents = api.initContractorSupModalEvents;
        if (typeof window !== 'undefined' && window !== root) {
            window.ContractorSupervisionService = api;
            window.openContractorSupModal = api.openContractorSupModal;
            window.closeContractorSupModal = api.closeContractorSupModal;
            window.initContractorSupModalEvents = api.initContractorSupModalEvents;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    const OPERALOG_CACHE_TTL_MS = 5 * 60 * 1000;
    const EMPTY_OPERALOG_CACHE_TTL_MS = 2 * 60 * 1000;
    const LIVE_LOGS_CLIENT_CACHE_KEY = 'oms_contractor_live_logs_v1';
    const LIVE_LOGS_CLIENT_TTL_MS = 10 * 60 * 1000;
    const LIVE_LOGS_LAST_MUTATION_KEY = 'oms_contractor_last_mut_ts';
    const BROWSER_HTTP_CACHE_BYPASS_WINDOW_MS = 130 * 1000;
    let _lastLocalMutationAt = 0;
    let _operaLogTurnsCache = [];
    let _operaLogCachedAt = 0;
    let _operaLogCachedKey = '';
    let _operaLogCachedStorageRef = null;
    let _operaLogInFlight = null;
    let _liveLogsInFlight = null;
    let _currentContractorModalTicket = null;
    let _currentContractorModalOmsMeta = { odm: '', sed: '', suministro: '', intervalo: '', horaInicio: '' };
    let _boundModalOverlayRef = null;

    function clearContractorLiveLogsClientCache() {
        const sStorage = getStorage();
        if (sStorage) {
            try { sStorage.removeItem(LIVE_LOGS_CLIENT_CACHE_KEY); } catch (_) {}
        }
        if (typeof window !== 'undefined' && window.localStorage) {
            try { window.localStorage.removeItem(LIVE_LOGS_CLIENT_CACHE_KEY); } catch (_) {}
        }
        if (root && root.localStorage && (typeof window === 'undefined' || root.localStorage !== window.localStorage)) {
            try { root.localStorage.removeItem(LIVE_LOGS_CLIENT_CACHE_KEY); } catch (_) {}
        }
    }

    function markLocalContractorMutation() {
        _lastLocalMutationAt = Date.now();
        const sStorage = getStorage();
        if (sStorage) {
            try { sStorage.setItem(LIVE_LOGS_LAST_MUTATION_KEY, String(_lastLocalMutationAt)); } catch (_) {}
        }
    }

    function hasRecentLocalContractorMutation() {
        let ts = _lastLocalMutationAt;
        if (!ts) {
            const sStorage = getStorage();
            if (sStorage) {
                try {
                    const raw = sStorage.getItem(LIVE_LOGS_LAST_MUTATION_KEY);
                    if (raw) ts = Number(raw) || 0;
                } catch (_) {}
            }
        }
        return ts > 0 && (Date.now() - ts) < BROWSER_HTTP_CACHE_BYPASS_WINDOW_MS;
    }

    function notifyUnauthorizedIfNeeded(resp) {
        if (!resp || resp.status !== 401) return false;
        const fn = (typeof window !== 'undefined' && typeof window.handleAuthUnauthorized === 'function')
            ? window.handleAuthUnauthorized
            : (root && typeof root.handleAuthUnauthorized === 'function' ? root.handleAuthUnauthorized : null);
        if (typeof fn === 'function') {
            try { fn(); } catch (_) {}
        }
        return true;
    }

    function _resetContractorServiceStateForTests() {
        _operaLogTurnsCache = [];
        _operaLogCachedAt = 0;
        _operaLogCachedKey = '';
        _operaLogCachedStorageRef = null;
        _operaLogInFlight = null;
        _liveLogsInFlight = null;
        _lastLocalMutationAt = 0;
        clearContractorLiveLogsClientCache();
        const sStorage = getStorage();
        if (sStorage) {
            try { sStorage.removeItem(LIVE_LOGS_LAST_MUTATION_KEY); } catch (_) {}
        }
        _currentContractorModalTicket = null;
        _currentContractorModalOmsMeta = { odm: '', sed: '', suministro: '', intervalo: '', horaInicio: '' };
        _boundModalOverlayRef = null;
    }

    function cleanVal(raw) {
        if (raw === null || raw === undefined || raw === '') return '';
        const s = String(raw).trim();
        return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
    }

    function escapeHtmlSafe(val) {
        if (typeof root !== 'undefined' && typeof root.escapeHtml === 'function') {
            return root.escapeHtml(val);
        }
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(val);
        }
        return String(val || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function getPropSafe(obj, ...keys) {
        if (!obj || typeof obj !== 'object') return '';
        if (typeof root !== 'undefined' && typeof root.getProp === 'function') {
            const val = root.getProp(obj, ...keys);
            if (val !== undefined && val !== null && val !== '' && val !== 'N/A') return val;
        }
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
                return obj[k];
            }
        }
        return '';
    }

    function getBadgeClassSafe(status) {
        if (typeof root !== 'undefined' && typeof root.getSupervisorBadgeClass === 'function') {
            return root.getSupervisorBadgeClass(status);
        }
        if (typeof window !== 'undefined' && typeof window.getSupervisorBadgeClass === 'function') {
            return window.getSupervisorBadgeClass(status);
        }
        const s = String(status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (s.includes('camino')) return 'sup-status-en-camino';
        if (s.includes('sitio')) return 'sup-status-en-sitio';
        if (s.includes('ejecuc')) return 'sup-status-en-ejecucion';
        if (s.includes('pendient')) return 'sup-status-pendiente';
        if (s.includes('impedid')) return 'sup-status-impedido';
        if (s.includes('derivad')) return 'sup-status-derivado';
        if (s.includes('ejecutad') || s.includes('normaliz') || s.includes('resuelt') || s.includes('cerrad') || s.includes('campo')) {
            return 'sup-status-normalizado';
        }
        return 'sup-status-generic';
    }

    function getStorage() {
        if (typeof sessionStorage !== 'undefined') return sessionStorage;
        if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
        if (root && root.sessionStorage) return root.sessionStorage;
        return null;
    }

    function getStore() {
        if (typeof window !== 'undefined' && window.omsStore) return window.omsStore;
        if (root && root.omsStore) return root.omsStore;
        return null;
    }

    function getContractorRecordsMapRef() {
        if (typeof window !== 'undefined' && window.contractorRecordsMap instanceof Map) {
            return window.contractorRecordsMap;
        }
        if (root && root.contractorRecordsMap instanceof Map) {
            return root.contractorRecordsMap;
        }
        const store = getStore();
        if (store && typeof store.get === 'function') {
            const m = store.get('contractorRecordsMap');
            if (m instanceof Map) return m;
        }
        const created = new Map();
        if (typeof window !== 'undefined') window.contractorRecordsMap = created;
        if (root) root.contractorRecordsMap = created;
        if (store && typeof store.setState === 'function') {
            store.setState({ contractorRecordsMap: created });
        }
        return created;
    }

    function getEnabledContractorsList() {
        let list = null;
        if (typeof window !== 'undefined' && Array.isArray(window.CONTRACTOR_SUPERVISION_ENABLED)) {
            list = window.CONTRACTOR_SUPERVISION_ENABLED;
        } else if (root && Array.isArray(root.CONTRACTOR_SUPERVISION_ENABLED)) {
            list = root.CONTRACTOR_SUPERVISION_ENABLED;
        } else {
            const store = getStore();
            if (store && typeof store.get === 'function' && Array.isArray(store.get('CONTRACTOR_SUPERVISION_ENABLED'))) {
                list = store.get('CONTRACTOR_SUPERVISION_ENABLED');
            }
        }
        return Array.isArray(list)
            ? list.map(v => String(v || '').trim().toUpperCase()).filter(Boolean)
            : [];
    }

    function isFeatureEnabledForCurrentUser() {
        if (typeof window !== 'undefined' && window.CONTRACTOR_SUPERVISION_ACTIVE === true) return true;
        if (root && root.CONTRACTOR_SUPERVISION_ACTIVE === true) return true;
        const store = getStore();
        if (store && typeof store.get === 'function' && store.get('CONTRACTOR_SUPERVISION_ACTIVE') === true) {
            return true;
        }
        return false;
    }

    function canEditContractorSupervision() {
        if (!isFeatureEnabledForCurrentUser()) return false;
        const storage = getStorage();
        if (!storage) return false;
        const role = String(storage.getItem('oms_user_role') || '').trim().toLowerCase();
        if (role !== 'contractor') return false;
        const assigned = String(storage.getItem('oms_assigned_contractor') || '').trim().toUpperCase();
        if (!assigned || assigned === '*') return false;
        const enabled = getEnabledContractorsList();
        return enabled.includes(assigned);
    }

    function canViewContractorBadgeInPluz() {
        if (!isFeatureEnabledForCurrentUser()) return false;
        const storage = getStorage();
        if (!storage) return false;
        return String(storage.getItem('oms_user_role') || '').trim().toLowerCase() === 'admin';
    }

    function canDeleteContractorSupervision() {
        if (!isFeatureEnabledForCurrentUser()) return false;
        if (canEditContractorSupervision()) return true;
        const storage = getStorage();
        if (!storage) return false;
        const role = String(storage.getItem('oms_user_role') || '').trim().toLowerCase();
        return role === 'admin';
    }

    function parseClosedOms(raw) {
        if (!raw || typeof raw !== 'object') return false;
        return Boolean(
            raw.closedOms === true ||
            raw.closeOms === true ||
            /^(si|sí|true|1)$/i.test(cleanVal(getPropSafe(raw, 'Cerrado_OMS', 'cerrado_oms', 'cerradoOms')))
        );
    }

    function parseOrdenRuta(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const v = raw.ordenRuta ?? raw.Orden_Ruta ?? raw.orden_ruta ?? getPropSafe(raw, 'Orden_Ruta', 'orden_ruta', 'ordenRuta');
        if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null;
        const num = Number(v);
        if (Number.isFinite(num) && num >= 1) {
            return Math.floor(num);
        }
        return null;
    }

    function normalizeEntry(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const ticket = cleanVal(raw.ticket || raw.Ticket || raw.TICKET);
        if (!ticket) return null;
        return {
            fecha: cleanVal(raw.fecha || raw.fechaActualizacion || raw.Fecha_Actualizacion || raw.fecha_actualizacion || raw.f),
            ticket,
            odm: cleanVal(raw.odm || raw.ODM),
            empresa: cleanVal(raw.empresa || raw.Empresa || raw.EMPRESA || raw.contratista || raw.Contratista).toUpperCase(),
            estado: cleanVal(raw.estado || raw.Estado || raw.ESTADO || raw.est || raw.e).toUpperCase(),
            tecnico: cleanVal(raw.tecnico || raw.Tecnico || raw.TECNICO || raw.jc || raw.JC || raw.tec || raw.t).toUpperCase(),
            tecnicoTelefono: cleanVal(raw.tecnicoTelefono || raw.telefonoTecnico || raw.Telefono_Tecnico || raw.telefono_tecnico || raw.celular),
            tecnicoInfo: cleanVal(raw.tecnicoInfo || raw.infoTecnico || raw.Info_Tecnico || raw.info_tecnico),
            codigo: cleanVal(raw.codigo || raw.Codigo || raw.CODIGO || raw.cod || raw.c),
            horaRestauracion: cleanVal(raw.horaRestauracion || raw.hora_restauracion || raw.Hora_Restauracion || raw.hr),
            descargo: cleanVal(raw.descargo || raw.Descargo || raw.DESCARGO || raw.d),
            sed: cleanVal(raw.sed || raw.SED),
            suministro: cleanVal(raw.suministro || raw.Suministro || raw.SUMINISTRO),
            intervalo: cleanVal(raw.intervalo || raw.Intervalo || raw.INTERVALO),
            closedOms: parseClosedOms(raw),
            ordenRuta: parseOrdenRuta(raw),
            usuario: cleanVal(raw.usuario || raw.Usuario || raw.u) || 'CONTRATISTA'
        };
    }

    function buildContractorMapFromRows(rows, targetMap, options = {}) {
        const mapRef = targetMap || getContractorRecordsMapRef();
        if (mapRef && typeof mapRef.clear === 'function') {
            mapRef.clear();
        }
        if (!mapRef) return mapRef;

        if (Array.isArray(rows) && rows.length > 0) {
            rows.forEach((r) => {
            if (!r || typeof r !== 'object') return;
            const ticketVal = getPropSafe(r, 'Ticket', 'ticket', 'TICKET', 'nro_ticket');
            const tKey = String(ticketVal || '').trim().toLowerCase();
            if (!tKey) return;

            const cleanProp = (...keys) => cleanVal(getPropSafe(r, ...keys));

            const ticketClean = String(ticketVal).trim();
            const odmVal = cleanProp('ODM', 'odm');
            const empresaVal = cleanProp('Empresa', 'empresa', 'Contratista', 'contratista').toUpperCase();
            const sedVal = cleanProp('SED', 'sed', 'Sed');
            const suministroVal = cleanProp('Suministro', 'suministro', 'SUMINISTRO');
            const intervaloVal = cleanProp('Intervalo', 'intervalo', 'INTERVALO');

            const latestEntry = {
                fecha: cleanProp('Fecha_Actualizacion', 'fecha_actualizacion', 'Fecha', 'fecha', 'Fecha_Hora', 'Timestamp'),
                ticket: ticketClean,
                odm: odmVal,
                empresa: empresaVal,
                estado: cleanProp('Estado', 'estado', 'ESTADO').toUpperCase(),
                tecnico: cleanProp('Tecnico', 'tecnico', 'TECNICO', 'JC', 'jc', 'Jefe_Cuadrilla').toUpperCase(),
                tecnicoTelefono: cleanProp('Telefono_Tecnico', 'telefono_tecnico', 'tecnicoTelefono', 'Celular', 'celular'),
                tecnicoInfo: cleanProp('Info_Tecnico', 'info_tecnico', 'tecnicoInfo'),
                codigo: cleanProp('Codigo', 'codigo', 'CODIGO'),
                horaRestauracion: cleanProp('Hora_Restauracion', 'hora_restauracion', 'HoraRestauracion'),
                descargo: cleanProp('Descargo', 'descargo', 'DESCARGO'),
                sed: sedVal,
                suministro: suministroVal,
                intervalo: intervaloVal,
                closedOms: parseClosedOms(r),
                ordenRuta: parseOrdenRuta(r),
                usuario: cleanProp('Usuario', 'usuario') || empresaVal || 'CONTRATISTA'
            };

            const rawHistJson = cleanProp('Historial_JSON', 'historial_json', 'Historial', 'historial');
            const prevEvents = [];
            if (rawHistJson) {
                try {
                    const parsed = JSON.parse(rawHistJson);
                    if (Array.isArray(parsed)) {
                        for (let i = 0; i < parsed.length; i++) {
                            const ev = parsed[i];
                            if (!ev || typeof ev !== 'object') continue;
                            prevEvents.push({
                                fecha: cleanVal(ev.f !== undefined ? ev.f : (ev.fecha || ev.Fecha_Actualizacion)),
                                ticket: ticketClean,
                                odm: cleanVal(ev.odm !== undefined ? ev.odm : odmVal),
                                empresa: cleanVal(ev.emp !== undefined ? ev.emp : (ev.empresa || empresaVal)).toUpperCase(),
                                estado: cleanVal(ev.est !== undefined ? ev.est : (ev.e !== undefined ? ev.e : ev.estado)).toUpperCase(),
                                tecnico: cleanVal(ev.tec !== undefined ? ev.tec : (ev.t !== undefined ? ev.t : (ev.tecnico || ev.jc))).toUpperCase(),
                                codigo: cleanVal(ev.cod !== undefined ? ev.cod : (ev.c !== undefined ? ev.c : ev.codigo)),
                                horaRestauracion: cleanVal(ev.hr !== undefined ? ev.hr : (ev.horaRestauracion || ev.hora_restauracion)),
                                descargo: cleanVal(ev.d !== undefined ? ev.d : ev.descargo),
                                sed: cleanVal(ev.sed !== undefined ? ev.sed : sedVal),
                                suministro: cleanVal(ev.sum !== undefined ? ev.sum : (ev.suministro || suministroVal)),
                                intervalo: cleanVal(ev.int !== undefined ? ev.int : (ev.intervalo || intervaloVal)),
                                usuario: cleanVal(ev.u !== undefined ? ev.u : ev.usuario) || empresaVal || 'CONTRATISTA'
                            });
                        }
                    }
                } catch (e) {
                    console.warn(`⚠️ [Supervisión Contratista] Historial_JSON inválido en ticket ${ticketClean}:`, e);
                }
            }

            const prevDesc = prevEvents.slice().reverse();
            if (
                prevDesc.length > 0 &&
                prevDesc[0].fecha === latestEntry.fecha &&
                prevDesc[0].estado === latestEntry.estado &&
                prevDesc[0].tecnico === latestEntry.tecnico &&
                prevDesc[0].codigo === latestEntry.codigo &&
                prevDesc[0].descargo === latestEntry.descargo
            ) {
                prevDesc.shift();
            }

            let record = mapRef.get(tKey);
            if (!record) {
                record = { latest: latestEntry, history: [latestEntry, ...prevDesc] };
                mapRef.set(tKey, record);
            } else {
                record.latest = latestEntry;
                record.history.unshift(latestEntry, ...prevDesc);
            }
            });
        }

        // Fusionar registros optimistas recientes en sessionStorage (cubre el delay del CDN de Google Sheets /pub?output=csv)
        mergeRecentOptimisticIntoMap(mapRef, options);

        const store = getStore();
        if (store && typeof store.setState === 'function') {
            store.setState({ contractorRecordsMap: mapRef });
        }

        if (typeof window !== 'undefined' && typeof window.renderContratistaView === 'function') {
            try { window.renderContratistaView(); } catch (_) {}
        }

        refreshMapContractorVisuals();

        return mapRef;
    }

    const MAP_COLOR_MODE_STORAGE_KEY = 'oms_contractor_map_color_mode';

    function getContractorMapStatusCategory(estado) {
        const norm = String(estado || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
        if (!norm) return '';
        if (norm === 'PENDIENTE') return 'pendiente';
        if (norm === 'EN CAMINO' || norm === 'EN EJECUCION' || norm === 'EN SITIO') return 'encurso';
        if (norm === 'IMPEDIDO') return 'impedido';
        if (norm === 'DERIVADO') return 'derivado';
        if (norm === 'C. CAMPO' || norm === 'C.CAMPO' || norm === 'EJECUTADO') return 'cerrado';
        return '';
    }

    function isClosureState(estado) {
        const norm = String(estado || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
        return norm === 'C. CAMPO' || norm === 'C.CAMPO' || norm === 'EJECUTADO';
    }

    function isClosedPendingOms(entry) {
        return Boolean(entry && typeof entry === 'object' && isClosureState(entry.estado) && entry.closedOms !== true);
    }

    function parseComparableDateTime(raw) {
        const s = cleanVal(raw);
        if (!s) return NaN;

        // ISO string con zona horaria explícita (Z o ±HH:MM / ±HHMM)
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
            const parsed = Date.parse(s);
            return Number.isFinite(parsed) ? parsed : NaN;
        }

        // YYYY-MM-DD HH:mm(:ss) o YYYY-MM-DDTHH:mm(:ss)
        let m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (m) {
            const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
            const h = Number(m[4]), mi = Number(m[5]), se = Number(m[6] || 0);
            if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return NaN;
            const dt = new Date(y, mo - 1, d, h, mi, se);
            if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return NaN;
            return dt.getTime();
        }

        // DD/MM/YYYY HH:mm(:ss) o DD-MM-YYYY HH:mm(:ss)
        m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (m) {
            const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
            const h = Number(m[4]), mi = Number(m[5]), se = Number(m[6] || 0);
            if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return NaN;
            const dt = new Date(y, mo - 1, d, h, mi, se);
            if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return NaN;
            return dt.getTime();
        }

        const fallback = Date.parse(s);
        return Number.isFinite(fallback) ? fallback : NaN;
    }

    function validateContractorClosureFields(fields = {}, options = {}) {
        const { estado, tecnico, codigo, horaRestauracion, descargo, horaInicio } = fields || {};
        const requireAllFields = !options || options.requireAllFields !== false;
        if (requireAllFields && isClosureState(estado)) {
            const missing = [];
            if (!cleanVal(tecnico)) missing.push('Técnico (JC)');
            if (!cleanVal(codigo)) missing.push('Código');
            if (!cleanVal(horaRestauracion)) missing.push('Hora de Restauración');
            if (!cleanVal(descargo)) missing.push('Descargo');
            if (missing.length > 0) {
                return {
                    valid: false,
                    missing,
                    message: `Para Cerrar OMS (C. CAMPO o EJECUTADO) debes completar: ${missing.join(', ')}.`
                };
            }
        }

        const tsRest = parseComparableDateTime(horaRestauracion);
        const tsInicio = parseComparableDateTime(horaInicio);
        if (Number.isFinite(tsRest) && Number.isFinite(tsInicio) && tsRest < tsInicio) {
            return {
                valid: false,
                invalidField: 'horaRestauracion',
                message: `La hora de restauración no puede ser menor a la hora de inicio del ticket (${cleanVal(horaInicio)}).`
            };
        }

        if (Number.isFinite(tsRest)) {
            const nowMs = Number.isFinite(options && options.nowMs) ? options.nowMs : Date.now();
            const maxAllowedMs = nowMs + 2 * 60 * 60 * 1000;
            if (tsRest > maxAllowedMs) {
                return {
                    valid: false,
                    invalidField: 'horaRestauracion',
                    message: 'La hora de restauración no puede ser una fecha futura.'
                };
            }
        }

        return { valid: true };
    }

    function getContractorStatusLabelForMap(ticket) {
        const data = getContractorDataForTicket(ticket);
        const estado = data && data.latest ? cleanVal(data.latest.estado).toUpperCase() : '';
        return estado || 'SIN ESTADO';
    }

    function getContractorJcLabelForMap(ticket, omsRecordOverride) {
        const data = getContractorDataForTicket(ticket);
        const contractorJc = data && data.latest ? cleanVal(data.latest.tecnico).toUpperCase() : '';
        if (contractorJc) return contractorJc;

        const omsRecord = (omsRecordOverride && typeof omsRecordOverride === 'object')
            ? omsRecordOverride
            : findOmsRecordByTicket(ticket);
        const fsmTech = omsRecord
            ? cleanVal(omsRecord.tecnico_fsm || omsRecord.tecnicoFsm || getPropSafe(omsRecord, 'Tecnico', 'Técnico', 'TECNICO', 'tecnico')).toUpperCase()
            : '';
        return fsmTech || 'SIN JC';
    }

    function isContractorMapColorModeEnabled() {
        if (!canEditContractorSupervision()) return false;
        const storage = getStorage();
        if (!storage) return true;
        try {
            const raw = storage.getItem(MAP_COLOR_MODE_STORAGE_KEY);
            if (raw === null || raw === undefined || raw === '') return true;
            return raw === '1';
        } catch (_) {
            return true;
        }
    }

    function setContractorMapColorModeEnabled(enabled) {
        const normalized = Boolean(enabled);
        const storage = getStorage();
        if (storage) {
            try {
                storage.setItem(MAP_COLOR_MODE_STORAGE_KEY, normalized ? '1' : '0');
            } catch (_) {}
        }
        refreshMapContractorVisuals();
        return normalized;
    }

    function refreshMapContractorVisuals(tickets) {
        if (typeof window === 'undefined') return;
        try {
            if (window.MarkersManager && typeof window.MarkersManager.refreshContractorMarkers === 'function') {
                window.MarkersManager.refreshContractorMarkers(tickets);
            } else if (window.markerMap instanceof Map && window.MapPopups) {
                const targetKeys = Array.isArray(tickets) && tickets.length > 0
                    ? tickets.map(t => String(t || '').trim().toLowerCase()).filter(Boolean)
                    : Array.from(window.markerMap.keys());
                const getIconFn = (window.MarkersManager && typeof window.MarkersManager.getMarkerIcon === 'function')
                    ? window.MarkersManager.getMarkerIcon
                    : (typeof window.getMarkerIcon === 'function' ? window.getMarkerIcon : null);

                targetKeys.forEach((key) => {
                    const item = window.markerMap.get(key);
                    if (!item || !item.marker || !item.loc) return;
                    const { marker, loc } = item;
                    if (typeof marker.setIcon === 'function') {
                        if (getIconFn) {
                            marker.setIcon(getIconFn(loc));
                        } else if (typeof window.L !== 'undefined' && typeof window.L.divIcon === 'function' && typeof window.MapPopups.renderIncidentIcon === 'function') {
                            marker.setIcon(window.L.divIcon({
                                className: 'custom-pin-icon',
                                html: window.MapPopups.renderIncidentIcon(loc),
                                iconSize: [28, 28],
                                iconAnchor: [14, 14]
                            }));
                        }
                    }
                    if (typeof marker.setPopupContent === 'function' && typeof window.MapPopups.renderIncidentPopup === 'function') {
                        marker.setPopupContent(window.MapPopups.renderIncidentPopup(loc));
                    }
                });
            }
            if (window.ContractorMapBulkManager && typeof window.ContractorMapBulkManager.refreshContractorLegendCounts === 'function') {
                window.ContractorMapBulkManager.refreshContractorLegendCounts();
            }
        } catch (_) {}
    }

    const OPTIMISTIC_STORAGE_KEY = 'oms_contractor_optimistic_v1';
    const OPTIMISTIC_TTL_MS = 10 * 60 * 1000;
    const OPTIMISTIC_LIVE_GRACE_MS = 15 * 1000;

    function readRecentOptimisticEntries() {
        const storage = getStorage();
        if (!storage) return {};
        try {
            const raw = storage.getItem(OPTIMISTIC_STORAGE_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return {};
            const now = Date.now();
            const valid = {};
            let changed = false;
            Object.keys(parsed).forEach((k) => {
                const item = parsed[k];
                if (item && (item.entry || item.deleted === true) && typeof item.ts === 'number' && (now - item.ts) <= OPTIMISTIC_TTL_MS) {
                    valid[k] = item;
                } else {
                    changed = true;
                }
            });
            if (changed) {
                storage.setItem(OPTIMISTIC_STORAGE_KEY, JSON.stringify(valid));
            }
            return valid;
        } catch (_) {
            return {};
        }
    }

    function persistRecentOptimisticEntry(normalized) {
        const storage = getStorage();
        if (!storage || !normalized || !normalized.ticket) return;
        try {
            const current = readRecentOptimisticEntries();
            const key = normalized.ticket.toLowerCase();
            current[key] = { ts: Date.now(), entry: normalized };
            storage.setItem(OPTIMISTIC_STORAGE_KEY, JSON.stringify(current));
            storage.removeItem('oms_contractor_supervisor_csv');
        } catch (_) {}
    }

    function persistOptimisticTombstones(tickets) {
        const storage = getStorage();
        if (!storage || !Array.isArray(tickets) || tickets.length === 0) return;
        try {
            const current = readRecentOptimisticEntries();
            const now = Date.now();
            tickets.forEach((t) => {
                const key = String(t || '').trim().toLowerCase();
                if (key) {
                    current[key] = { ts: now, deleted: true };
                }
            });
            storage.setItem(OPTIMISTIC_STORAGE_KEY, JSON.stringify(current));
            storage.removeItem('oms_contractor_supervisor_csv');
        } catch (_) {}
    }

    function clearContractorOptimisticCache() {
        const storage = getStorage();
        if (storage) {
            try {
                storage.removeItem(OPTIMISTIC_STORAGE_KEY);
            } catch (_) {}
        }
        clearContractorLiveLogsClientCache();
    }

    function mergeRecentOptimisticIntoMap(mapRef, options = {}) {
        if (!mapRef || typeof mapRef.get !== 'function') return;
        const fromLiveApi = Boolean(options && options.fromLiveApi === true);
        const recent = readRecentOptimisticEntries();
        const now = Date.now();
        let storageMutated = false;

        Object.keys(recent).forEach((key) => {
            const item = recent[key];
            if (!item) return;
            if (item.deleted === true) {
                if (typeof mapRef.delete === 'function') {
                    mapRef.delete(key);
                }
                return;
            }
            if (fromLiveApi) {
                if ((now - Number(item.ts || 0)) > OPTIMISTIC_LIVE_GRACE_MS) {
                    if (!mapRef.has(key)) {
                        delete recent[key];
                        storageMutated = true;
                    }
                    return;
                }
            }
            const entry = item.entry ? normalizeEntry(item.entry) : null;
            if (!entry) return;
            const existing = mapRef.get(key);
            if (!existing || !existing.latest) {
                mapRef.set(key, { latest: entry, history: [entry] });
            } else {
                const existingFecha = String(existing.latest.fecha || '');
                const optFecha = String(entry.fecha || '');
                if (!existingFecha || (optFecha && optFecha >= existingFecha)) {
                    existing.latest = entry;
                    if (!Array.isArray(existing.history)) existing.history = [];
                    if (!existing.history.some((h) => h && h.fecha === entry.fecha && h.estado === entry.estado)) {
                        existing.history.unshift(entry);
                    }
                }
            }
        });

        if (storageMutated) {
            const storage = getStorage();
            if (storage) {
                try {
                    storage.setItem(OPTIMISTIC_STORAGE_KEY, JSON.stringify(recent));
                } catch (_) {}
            }
        }
    }

    function getContractorDataForTicket(ticket) {
        if (!ticket) return null;
        const key = String(ticket).trim().toLowerCase();
        const mapRef = getContractorRecordsMapRef();
        return mapRef.get(key) || null;
    }

    function addContractorLogOptimistic(entry) {
        const normalized = normalizeEntry(entry);
        if (!normalized) return null;

        if (!normalized.fecha) {
            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            normalized.fecha = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
        }

        const mapRef = getContractorRecordsMapRef();
        const key = normalized.ticket.toLowerCase();
        let data = mapRef.get(key);
        const existingLatest = data && data.latest ? data.latest : null;

        if (entry && (entry.ordenRuta === '' || entry.ordenRuta === null || entry.ordenRuta === 0 || entry.ordenRuta === '0')) {
            normalized.ordenRuta = null;
        } else if (
            entry &&
            entry.ordenRuta === undefined &&
            entry.Orden_Ruta === undefined &&
            entry.orden_ruta === undefined &&
            existingLatest &&
            existingLatest.ordenRuta
        ) {
            normalized.ordenRuta = existingLatest.ordenRuta;
        }

        const rawInputTel = entry
            ? cleanVal(entry.tecnicoTelefono || entry.telefonoTecnico || entry.Telefono_Tecnico || entry.telefono_tecnico || entry.celular)
            : '';
        if (existingLatest) {
            const prevTec = cleanVal(existingLatest.tecnico).toUpperCase();
            if (prevTec !== normalized.tecnico && !rawInputTel) {
                normalized.tecnicoTelefono = '';
                if (!entry || !cleanVal(entry.tecnicoInfo) || cleanVal(entry.tecnicoInfo) === cleanVal(existingLatest.tecnicoInfo)) {
                    normalized.tecnicoInfo = '';
                }
            } else if (prevTec && prevTec === normalized.tecnico) {
                if (!normalized.tecnicoTelefono && entry && entry.tecnicoTelefono === undefined) {
                    normalized.tecnicoTelefono = cleanVal(existingLatest.tecnicoTelefono);
                }
                if (!normalized.tecnicoInfo && entry && entry.tecnicoInfo === undefined) {
                    normalized.tecnicoInfo = cleanVal(existingLatest.tecnicoInfo);
                }
            }
        }

        if (!data) {
            data = { latest: normalized, history: [normalized] };
            mapRef.set(key, data);
        } else {
            data.latest = normalized;
            if (!Array.isArray(data.history)) data.history = [];
            data.history.unshift(normalized);
        }

        persistRecentOptimisticEntry(normalized);

        const store = getStore();
        if (store && typeof store.setState === 'function') {
            store.setState({ contractorRecordsMap: mapRef });
        }
        return data;
    }

    function getTodayLimaDateStr() {
        try {
            return new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Lima',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).format(new Date());
        } catch (_) {
            const d = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        }
    }

    function getOperaLogClientCacheTtlMs(nowDate = new Date()) {
        const target = nowDate instanceof Date ? nowDate : new Date(nowDate);
        let hour = 12;
        try {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone: 'America/Lima',
                hour: '2-digit',
                hour12: false
            }).formatToParts(target);
            const hPart = parts.find(p => p.type === 'hour');
            if (hPart) {
                hour = parseInt(hPart.value, 10) % 24;
            }
        } catch (_) {
            hour = ((target.getUTCHours() - 5) + 24) % 24;
        }
        return (hour >= 6 && hour < 11) ? (15 * 60 * 1000) : (45 * 60 * 1000);
    }

    function getOperaLogCacheStorage() {
        try {
            if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
            if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
            if (root && root.localStorage) return root.localStorage;
        } catch (_) {}
        return getStorage();
    }

    function getOperaLogSessionCacheKey(storage) {
        const rawAssigned = storage ? cleanVal(storage.getItem('oms_assigned_contractor')).toUpperCase() : '';
        const assignedContractor = (rawAssigned && rawAssigned !== '*') ? rawAssigned : '';
        const todayLima = getTodayLimaDateStr();
        return `oms_contractor_operalog_bt_${assignedContractor || 'ALL'}_${todayLima}`;
    }

    function syncOperaLogCacheWithStorage() {
        const sessionRef = getStorage();
        const cacheStorage = getOperaLogCacheStorage();
        const cacheKey = getOperaLogSessionCacheKey(sessionRef);
        const ttlMs = getOperaLogClientCacheTtlMs();
        if (cacheStorage !== _operaLogCachedStorageRef || cacheKey !== _operaLogCachedKey) {
            _operaLogTurnsCache = [];
            _operaLogCachedAt = 0;
            _operaLogCachedStorageRef = cacheStorage;
            _operaLogCachedKey = cacheKey;
        }
        if (_operaLogTurnsCache.length === 0 && _operaLogCachedAt === 0 && cacheStorage) {
            try {
                const raw = cacheStorage.getItem(cacheKey);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    const ts = parsed && typeof parsed === 'object' ? Number(parsed.ts ?? parsed.timestamp ?? 0) : 0;
                    const rows = parsed && Array.isArray(parsed.rows) ? parsed.rows : (parsed && Array.isArray(parsed.data) ? parsed.data : null);
                    if (rows && ts > 0) {
                        const normalizedRows = rows.map(normalizeTurnRow).filter(Boolean);
                        const effectiveTtl = normalizedRows.length > 0 ? ttlMs : Math.min(ttlMs, EMPTY_OPERALOG_CACHE_TTL_MS);
                        if ((Date.now() - ts) < effectiveTtl) {
                            _operaLogTurnsCache = normalizedRows;
                            _operaLogCachedAt = ts;
                        } else {
                            cacheStorage.removeItem(cacheKey);
                        }
                    }
                }
            } catch (_) {}
        }
        return { storage: sessionRef, cacheStorage, cacheKey, ttlMs };
    }

    function isOperaLogLoading() {
        return Boolean(_operaLogInFlight);
    }

    function normalizeTurnRow(row) {
        if (!row || typeof row !== 'object') return null;
        const nombres = cleanVal(row.nombres || row.Nombres || row.nombre || row.Nombre || row.jc || row.JC || row.jefeCuadrilla).toUpperCase();
        if (!nombres) return null;
        return {
            id: cleanVal(row.id || row.ID),
            contratista: cleanVal(row.contratista || row.Contratista || row.empresa || row.Empresa).toUpperCase(),
            frente: cleanVal(row.frente || row.Frente).toUpperCase(),
            nombres,
            skill: cleanVal(row.skill || row.Skill).toUpperCase(),
            celular: cleanVal(row.celular || row.Celular || row.telefono || row.Telefono),
            usuario_ssam: cleanVal(row.usuario_ssam || row.usuarioSsam || row.Usuario_SSAM).toUpperCase()
        };
    }

    async function loadContractorOperaLogTurns(forceRefresh = false) {
        const { storage, cacheStorage, cacheKey, ttlMs } = syncOperaLogCacheWithStorage();
        const effectiveTtl = _operaLogTurnsCache.length > 0 ? ttlMs : Math.min(ttlMs, EMPTY_OPERALOG_CACHE_TTL_MS);
        const isFresh = !forceRefresh && _operaLogCachedAt > 0 && (Date.now() - _operaLogCachedAt) < effectiveTtl;
        if (isFresh) {
            return { ok: true, rows: _operaLogTurnsCache };
        }
        if (_operaLogInFlight && !forceRefresh) {
            return _operaLogInFlight;
        }

        const token = storage ? (storage.getItem('oms_auth_token') || '') : '';
        const fetchFn = (typeof fetch === 'function') ? fetch : (typeof window !== 'undefined' ? window.fetch : null);
        if (typeof fetchFn !== 'function') {
            return { ok: false, rows: _operaLogTurnsCache, message: 'fetch no disponible' };
        }

        const endpointUrl = forceRefresh ? '/api/operalog-turns?servicio=BT&force=1' : '/api/operalog-turns?servicio=BT';

        _operaLogInFlight = (async () => {
            try {
                const resp = await fetchFn(endpointUrl, {
                    method: 'GET',
                    headers: {
                        'Authorization': `Bearer ${token}`
                    }
                });
                if (!resp || !resp.ok) {
                    notifyUnauthorizedIfNeeded(resp);
                    return { ok: false, rows: _operaLogTurnsCache, status: resp ? resp.status : 0 };
                }
                const data = await resp.json();
                const rawRows = Array.isArray(data && data.rows) ? data.rows : [];
                const normalized = rawRows.map(normalizeTurnRow).filter(Boolean);
                const now = Date.now();
                _operaLogTurnsCache = normalized;
                _operaLogCachedAt = now;
                _operaLogCachedStorageRef = cacheStorage;
                _operaLogCachedKey = cacheKey;
                if (cacheStorage) {
                    try {
                        cacheStorage.setItem(cacheKey, JSON.stringify({ ts: now, rows: normalized }));
                    } catch (_) {}
                }
                return { ok: Boolean(data && data.ok !== false), rows: normalized, contratista: data && data.contratista };
            } catch (err) {
                console.warn('⚠️ [Supervisión Contratista] Error consultando /api/operalog-turns:', err);
                return { ok: false, rows: _operaLogTurnsCache, message: err && err.message };
            } finally {
                _operaLogInFlight = null;
                if (typeof document !== 'undefined') {
                    const overlay = document.getElementById('contractorSupModalOverlay');
                    const inTecnico = document.getElementById('contractorSupInputTecnico');
                    if (overlay && overlay.style.display !== 'none' && inTecnico && document.activeElement === inTecnico) {
                        renderContractorJcDropdown(inTecnico.value);
                    }
                }
            }
        })();

        return _operaLogInFlight;
    }

    const FIELD_FRONTS = new Set(['REPARACIONES', 'TEKO', 'RECLAMOS', 'LOCALIZADORES']);

    function normalizeJcText(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
    }

    function getJcCandidates(query = '') {
        syncOperaLogCacheWithStorage();
        const q = normalizeJcText(query);
        const qDigits = String(query || '').replace(/\D+/g, '');
        if (!Array.isArray(_operaLogTurnsCache) || _operaLogTurnsCache.length === 0) return [];
        const fieldRows = _operaLogTurnsCache.filter((r) => r && FIELD_FRONTS.has(normalizeJcText(r.frente)));
        const sourceRows = fieldRows.length > 0 ? fieldRows : _operaLogTurnsCache;
        const seen = new Set();
        const results = [];
        for (let i = 0; i < sourceRows.length; i++) {
            const item = sourceRows[i];
            if (!item || !item.nombres) continue;
            if (seen.has(item.nombres)) continue;
            if (q || qDigits) {
                const haystack = `${item.nombres} ${item.frente || ''} ${item.skill || ''} ${item.celular || ''} ${item.usuario_ssam || ''}`
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
                const phoneDigits = String(item.celular || '').replace(/\D+/g, '');
                const matchesText = q && haystack.includes(q);
                const matchesDigits = qDigits && phoneDigits.includes(qDigits);
                if (!matchesText && !matchesDigits) continue;
            }
            seen.add(item.nombres);
            results.push(item);
        }
        results.sort((a, b) => a.nombres.localeCompare(b.nombres));
        return results.slice(0, 60);
    }

    function resolveJcTurnSmart(jcName, turnsOverride) {
        const normInput = normalizeJcText(jcName);
        if (!normInput) return null;

        let turns = [];
        if (Array.isArray(turnsOverride)) {
            turns = turnsOverride.map(normalizeTurnRow).filter(Boolean);
        } else {
            syncOperaLogCacheWithStorage();
            turns = Array.isArray(_operaLogTurnsCache) ? _operaLogTurnsCache : [];
        }
        if (turns.length === 0) return null;

        const fieldTurns = turns.filter((r) => r && FIELD_FRONTS.has(normalizeJcText(r.frente)));

        let matched = fieldTurns.find((r) => normalizeJcText(r.nombres) === normInput)
            || turns.find((r) => normalizeJcText(r.nombres) === normInput)
            || null;

        if (!matched) {
            const inputTokens = normInput.split(' ').filter(Boolean);
            const findByTokens = (pool) => {
                const matches = pool.filter((r) => {
                    const normName = normalizeJcText(r.nombres);
                    if (!normName) return false;
                    const turnTokens = normName.split(' ').filter(Boolean);
                    return inputTokens.every((tok) => turnTokens.includes(tok));
                });
                if (matches.length === 0) return null;
                matches.sort((a, b) => {
                    const normA = normalizeJcText(a.nombres);
                    const normB = normalizeJcText(b.nombres);
                    const aStarts = normA.startsWith(normInput) ? 0 : 1;
                    const bStarts = normB.startsWith(normInput) ? 0 : 1;
                    if (aStarts !== bStarts) return aStarts - bStarts;
                    if (normA.length !== normB.length) return normA.length - normB.length;
                    return normA.localeCompare(normB);
                });
                return matches[0];
            };
            matched = findByTokens(fieldTurns) || findByTokens(turns);
        }

        if (!matched) return null;

        const fmtService = (typeof OperaLogService !== 'undefined' && OperaLogService)
            ? OperaLogService
            : (root && root.OperaLogService ? root.OperaLogService : null);
        const rawPhone = cleanVal(matched.celular);
        let formattedPhone = rawPhone;
        if (fmtService && typeof fmtService.formatPhoneForCopy === 'function') {
            const fmtRes = fmtService.formatPhoneForCopy(rawPhone);
            if (fmtRes && typeof fmtRes === 'object' && cleanVal(fmtRes.display)) {
                formattedPhone = cleanVal(fmtRes.display);
            } else if (typeof fmtRes === 'string' && cleanVal(fmtRes)) {
                formattedPhone = cleanVal(fmtRes);
            }
        }
        const frente = cleanVal(matched.frente).toUpperCase();
        const skill = cleanVal(matched.skill).toUpperCase();
        const tecnicoInfo = [frente, skill].filter(Boolean).join(' · ');

        return {
            nombres: cleanVal(matched.nombres).toUpperCase(),
            celular: rawPhone,
            frente,
            skill,
            tecnicoTelefono: formattedPhone,
            tecnicoInfo
        };
    }

    function normalizeTechNameTokens(name) {
        const cleaned = cleanVal(name);
        if (!cleaned) return [];
        return cleaned
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toUpperCase()
            .replace(/[^A-Z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(Boolean);
    }

    function matchTechnicianNames(nameA, nameB) {
        const tokensA = normalizeTechNameTokens(nameA);
        const tokensB = normalizeTechNameTokens(nameB);
        if (tokensA.length === 0 || tokensB.length === 0) return false;

        // Regla 1: igualdad exacta tras normalizar acentos, puntuación, mayúsculas y espacios
        if (tokensA.join(' ') === tokensB.join(' ')) return true;

        const setA = new Set(tokensA);
        const setB = new Set(tokensB);

        // Regla 2: mismo conjunto de tokens con >= 2 palabras (orden distinto)
        if (setA.size >= 2 && setA.size === setB.size) {
            let allMatch = true;
            for (const tok of setA) {
                if (!setB.has(tok)) {
                    allMatch = false;
                    break;
                }
            }
            if (allMatch) return true;
        }

        // Regla 3: subconjunto íntegro de >= 2 palabras
        const smaller = setA.size <= setB.size ? setA : setB;
        const larger = setA.size <= setB.size ? setB : setA;
        if (smaller.size >= 2) {
            for (const tok of smaller) {
                if (!larger.has(tok)) return false;
            }
            return true;
        }

        return false;
    }

    function resolveCanonicalOperaLogName(sapName, candidatesOverride) {
        const cleanedSap = cleanVal(sapName).toUpperCase();
        if (!cleanedSap) {
            return { matched: false, canonicalName: '', telefono: '', info: '' };
        }

        let candidates = [];
        if (Array.isArray(candidatesOverride)) {
            candidates = candidatesOverride.map(normalizeTurnRow).filter(Boolean);
        } else {
            candidates = getJcCandidates('');
        }

        const matches = candidates.filter((cand) => cand && cand.nombres && matchTechnicianNames(cleanedSap, cand.nombres));
        if (matches.length === 0) {
            return { matched: false, canonicalName: cleanedSap, telefono: '', info: '' };
        }

        const sapTokensJoined = normalizeTechNameTokens(cleanedSap).join(' ');
        matches.sort((a, b) => {
            const exactA = normalizeTechNameTokens(a.nombres).join(' ') === sapTokensJoined ? 0 : 1;
            const exactB = normalizeTechNameTokens(b.nombres).join(' ') === sapTokensJoined ? 0 : 1;
            if (exactA !== exactB) return exactA - exactB;
            const fieldA = FIELD_FRONTS.has(normalizeJcText(a.frente)) ? 0 : 1;
            const fieldB = FIELD_FRONTS.has(normalizeJcText(b.frente)) ? 0 : 1;
            if (fieldA !== fieldB) return fieldA - fieldB;
            return a.nombres.localeCompare(b.nombres);
        });

        const matched = matches[0];
        const fmtService = (typeof OperaLogService !== 'undefined' && OperaLogService)
            ? OperaLogService
            : (root && root.OperaLogService ? root.OperaLogService : null);
        const rawPhone = cleanVal(matched.celular);
        let formattedPhone = rawPhone;
        if (fmtService && typeof fmtService.formatPhoneForCopy === 'function') {
            const fmtRes = fmtService.formatPhoneForCopy(rawPhone);
            if (fmtRes && typeof fmtRes === 'object' && cleanVal(fmtRes.display)) {
                formattedPhone = cleanVal(fmtRes.display);
            } else if (typeof fmtRes === 'string' && cleanVal(fmtRes)) {
                formattedPhone = cleanVal(fmtRes);
            }
        }
        const frente = cleanVal(matched.frente).toUpperCase();
        const skill = cleanVal(matched.skill).toUpperCase();
        const info = [frente, skill].filter(Boolean).join(' · ');

        return {
            matched: true,
            canonicalName: cleanVal(matched.nombres).toUpperCase(),
            telefono: formattedPhone,
            info
        };
    }

    function getOmsStatusClassSafe(status) {
        if (typeof DomUtils !== 'undefined' && typeof DomUtils.getOmsStatusClass === 'function') {
            return DomUtils.getOmsStatusClass(status);
        }
        if (typeof window !== 'undefined' && typeof window.getOmsStatusClass === 'function') {
            return window.getOmsStatusClass(status);
        }
        if (root && typeof root.getOmsStatusClass === 'function') {
            return root.getOmsStatusClass(status);
        }
        const normalized = String(status || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        if (normalized.includes('pendient')) return 'pendiente';
        if (normalized.includes('por fuera') || normalized.includes('asignado_fuera')) return 'asignado_fuera';
        if (normalized.includes('asignad')) return 'asignado';
        if (normalized.includes('ejecuc')) return 'ejecucion';
        if (normalized.includes('ejecutad') || normalized.includes('finaliz') || normalized.includes('cerrad') || normalized.includes('restaur')) return 'ejecutado';
        return 'otros';
    }

    function findOmsRecordByTicket(ticket) {
        const key = cleanVal(ticket).toLowerCase();
        if (!key) return null;

        const pools = [];
        if (typeof window !== 'undefined') {
            if (Array.isArray(window.tdOmsRecords)) pools.push(window.tdOmsRecords);
            if (Array.isArray(window.mapLocations)) pools.push(window.mapLocations);
        }
        if (root) {
            if (Array.isArray(root.tdOmsRecords)) pools.push(root.tdOmsRecords);
            if (Array.isArray(root.mapLocations)) pools.push(root.mapLocations);
        }
        const store = getStore();
        if (store && typeof store.get === 'function') {
            const storeTd = store.get('tdOmsRecords');
            const storeMap = store.get('mapLocations');
            if (Array.isArray(storeTd)) pools.push(storeTd);
            if (Array.isArray(storeMap)) pools.push(storeMap);
        }

        for (let i = 0; i < pools.length; i++) {
            const found = pools[i].find((r) => r && cleanVal(r.ticket || r.Ticket || r.TICKET).toLowerCase() === key);
            if (found) return found;
        }
        return null;
    }

    function getSapFsmAssignmentInfo(ticket, omsRecordOverride) {
        const omsRecord = (omsRecordOverride && typeof omsRecordOverride === 'object')
            ? omsRecordOverride
            : findOmsRecordByTicket(ticket);

        if (!omsRecord || typeof omsRecord !== 'object') {
            return { isAssigned: false, omsEstado: '', fsmTecnico: '', summary: '' };
        }

        const rawFsmTec = cleanVal(
            omsRecord.tecnico_fsm ||
            omsRecord.tecnicoFsm ||
            getPropSafe(omsRecord, 'Tecnico', 'Técnico', 'TECNICO', 'tecnico')
        );
        const fsmTecnico = /^sin\s*asignar$/i.test(rawFsmTec) ? '' : rawFsmTec;
        const omsEstado = cleanVal(omsRecord.estado || omsRecord.Estados || omsRecord.Estado || omsRecord.WO_STATUS_NAME);
        const normEstado = omsEstado
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        const statusClass = getOmsStatusClassSafe(omsEstado);
        const isPorFuera = normEstado.includes('por fuera') || normEstado.includes('asignado_fuera');

        const isAssigned = !isPorFuera && (
            statusClass === 'asignado' ||
            statusClass === 'ejecucion' ||
            normEstado.includes('escalado asignado') ||
            Boolean(fsmTecnico)
        );

        const summary = isAssigned
            ? `${omsEstado || 'Asignado'}${fsmTecnico ? ` · Técnico: ${fsmTecnico}` : ''}`
            : '';

        return {
            isAssigned,
            omsEstado,
            fsmTecnico,
            summary
        };
    }

    function evaluateFsmTechnicianDiscrepancy(ticket, contractorTecnico, omsRecordOverride) {
        const omsRecord = (omsRecordOverride && typeof omsRecordOverride === 'object')
            ? omsRecordOverride
            : findOmsRecordByTicket(ticket);

        const fsmTecnico = omsRecord
            ? cleanVal(omsRecord.tecnico_fsm || omsRecord.tecnicoFsm || getPropSafe(omsRecord, 'Tecnico', 'Técnico', 'TECNICO', 'tecnico'))
            : '';
        const omsEstado = omsRecord
            ? cleanVal(omsRecord.estado || omsRecord.Estados || omsRecord.Estado || omsRecord.WO_STATUS_NAME)
            : '';
        const statusClass = getOmsStatusClassSafe(omsEstado);
        const hasFsmAssignment = Boolean(fsmTecnico) || statusClass === 'asignado' || statusClass === 'ejecucion';

        const cleanContractorTec = cleanVal(contractorTecnico);
        let isSameTech = false;
        let hasDiscrepancy = false;

        if (hasFsmAssignment && fsmTecnico && cleanContractorTec) {
            isSameTech = matchTechnicianNames(fsmTecnico, cleanContractorTec);
            hasDiscrepancy = !isSameTech;
        }

        return {
            hasFsmAssignment,
            isSameTech,
            hasDiscrepancy,
            fsmTecnico,
            omsEstado
        };
    }

    function triggerContractorUiRefresh() {
        if (typeof window !== 'undefined') {
            if (typeof window.renderTdOmsTable === 'function' && typeof window.getFilteredTdOms === 'function') {
                window.renderTdOmsTable(window.getFilteredTdOms());
            }
            if (typeof window.renderContratistaView === 'function') {
                window.renderContratistaView();
            }
        } else if (root) {
            if (typeof root.renderTdOmsTable === 'function' && typeof root.getFilteredTdOms === 'function') {
                root.renderTdOmsTable(root.getFilteredTdOms());
            }
            if (typeof root.renderContratistaView === 'function') {
                root.renderContratistaView();
            }
        }
    }

    async function saveContractorLog(payload) {
        const storage = getStorage();
        const token = storage ? (storage.getItem('oms_auth_token') || '') : '';
        const fetchFn = (typeof fetch === 'function') ? fetch : (typeof window !== 'undefined' ? window.fetch : null);
        if (typeof fetchFn !== 'function') {
            throw new Error('fetch no disponible');
        }

        // Actualización optimista INMEDIATA (<50ms) antes de esperar a Google Apps Script
        const assignedContractor = storage ? cleanVal(storage.getItem('oms_assigned_contractor')).toUpperCase() : '';
        const userId = storage ? cleanVal(storage.getItem('oms_user_id')) : '';
        const optimisticEntry = Object.assign({
            empresa: assignedContractor,
            usuario: userId || assignedContractor || 'CONTRATISTA'
        }, payload || {});

        addContractorLogOptimistic(optimisticEntry);
        markLocalContractorMutation();
        patchLiveLogsClientCacheOnUpsert([optimisticEntry]);
        triggerContractorUiRefresh();
        refreshMapContractorVisuals(optimisticEntry.ticket ? [optimisticEntry.ticket] : undefined);

        const resp = await fetchFn('/api/update-contractor-status', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload || {})
        });

        notifyUnauthorizedIfNeeded(resp);
        const result = await resp.json().catch(() => ({}));
        if (!resp.ok || !result.success) {
            return {
                success: false,
                status: resp.status,
                message: (result && result.message) || 'Error al guardar actualización del contratista.'
            };
        }

        if (result.entry) {
            const mergedEntry = (payload && (payload.closeOms === true || payload.closedOms === true) && result.entry.closedOms === undefined && result.entry.closeOms === undefined && getPropSafe(result.entry, 'Cerrado_OMS', 'cerrado_oms', 'cerradoOms') === '')
                ? Object.assign({}, result.entry, { closedOms: true })
                : result.entry;
            addContractorLogOptimistic(mergedEntry);
            patchLiveLogsClientCacheOnUpsert([mergedEntry]);
            triggerContractorUiRefresh();
            refreshMapContractorVisuals(mergedEntry.ticket ? [mergedEntry.ticket] : undefined);
        }

        return result;
    }

    function getLimaTimestampStr(dateObj) {
        const target = dateObj instanceof Date ? dateObj : new Date();
        try {
            const parts = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Lima',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            }).formatToParts(target);
            const map = {};
            for (let i = 0; i < parts.length; i++) {
                map[parts[i].type] = parts[i].value;
            }
            const hh = map.hour === '24' ? '00' : map.hour;
            return `${map.year}-${map.month}-${map.day} ${hh}:${map.minute}:${map.second}`;
        } catch (_) {
            const pad = (n) => String(n).padStart(2, '0');
            return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())} ${pad(target.getHours())}:${pad(target.getMinutes())}:${pad(target.getSeconds())}`;
        }
    }

    function getNowLimaTimestampStr() {
        return getLimaTimestampStr(new Date());
    }

    function upsertOptimisticCierreOmsRecord(payload) {
        if (!payload || typeof payload !== 'object') return null;
        const ticketVal = cleanVal(payload.ticket || payload.Ticket);
        if (!ticketVal) return null;

        const storage = getStorage();
        const assignedContractor = storage ? cleanVal(storage.getItem('oms_assigned_contractor')).toUpperCase() : '';
        const userId = storage ? cleanVal(storage.getItem('oms_user_id')) : '';

        const record = {
            Fecha_Registro: getNowLimaTimestampStr(),
            Ticket: ticketVal,
            ODM: cleanVal(payload.odm || payload.ODM),
            Empresa: cleanVal(payload.empresa || payload.Empresa || assignedContractor).toUpperCase(),
            Estado: cleanVal(payload.estado || payload.Estado).toUpperCase(),
            Tecnico: cleanVal(payload.tecnico || payload.Tecnico).toUpperCase(),
            Codigo: cleanVal(payload.codigo || payload.Codigo),
            Hora_Restauracion: cleanVal(payload.horaRestauracion || payload.Hora_Restauracion || payload.hora_restauracion),
            Descargo: cleanVal(payload.descargo || payload.Descargo),
            SED: cleanVal(payload.sed || payload.SED),
            Suministro: cleanVal(payload.suministro || payload.Suministro),
            Intervalo: cleanVal(payload.intervalo || payload.Intervalo),
            Usuario: cleanVal(payload.usuario || payload.Usuario || userId || assignedContractor) || 'CONTRATISTA'
        };

        const existingList = (typeof window !== 'undefined' && Array.isArray(window.contractorCierreOmsRecords))
            ? window.contractorCierreOmsRecords.slice()
            : (root && Array.isArray(root.contractorCierreOmsRecords) ? root.contractorCierreOmsRecords.slice() : []);

        const key = ticketVal.toLowerCase();
        const idx = existingList.findIndex(r => r && cleanVal(r.Ticket || r.ticket).toLowerCase() === key);
        if (idx >= 0) {
            existingList[idx] = record;
        } else {
            existingList.unshift(record);
        }

        if (typeof window !== 'undefined') {
            window.contractorCierreOmsRecords = existingList;
        }
        if (root) {
            root.contractorCierreOmsRecords = existingList;
        }
        const store = getStore();
        if (store && typeof store.setState === 'function') {
            store.setState({ contractorCierreOmsRecords: existingList });
        }
        return record;
    }

    async function closeOmsContractorLog(payload) {
        const finalPayload = Object.assign({}, payload || {}, { closeOms: true });
        upsertOptimisticCierreOmsRecord(finalPayload);
        return saveContractorLog(finalPayload);
    }

    function getClientCacheStorageTargets() {
        const targets = [];
        const sStorage = getStorage();
        if (sStorage) targets.push(sStorage);
        if (typeof window !== 'undefined' && window.localStorage && !targets.includes(window.localStorage)) {
            targets.push(window.localStorage);
        }
        if (root && root.localStorage && !targets.includes(root.localStorage)) {
            targets.push(root.localStorage);
        }
        return targets;
    }

    function entryToClientCacheRow(rawEntry) {
        const norm = normalizeEntry(rawEntry);
        if (!norm || !norm.ticket) return null;
        const row = {
            Fecha_Actualizacion: norm.fecha || getNowLimaTimestampStr(),
            Ticket: norm.ticket,
            ODM: norm.odm || '',
            Empresa: norm.empresa || '',
            Estado: norm.estado || '',
            Tecnico: norm.tecnico || '',
            Telefono_Tecnico: norm.tecnicoTelefono || '',
            Info_Tecnico: norm.tecnicoInfo || '',
            Codigo: norm.codigo || '',
            Hora_Restauracion: norm.horaRestauracion || '',
            Descargo: norm.descargo || '',
            SED: norm.sed || '',
            Suministro: norm.suministro || '',
            Intervalo: norm.intervalo || '',
            Usuario: norm.usuario || ''
        };
        if (norm.closedOms) {
            row.Cerrado_OMS = 'SI';
            row.closedOms = true;
        }
        if (norm.ordenRuta !== null && norm.ordenRuta !== undefined) {
            row.Orden_Ruta = norm.ordenRuta;
        } else if (rawEntry && (rawEntry.ordenRuta === '' || rawEntry.Orden_Ruta === '')) {
            row.Orden_Ruta = '';
        }
        return row;
    }

    function patchLiveLogsClientCacheOnUpsert(entries) {
        if (!Array.isArray(entries) || entries.length === 0) return;
        const sStorage = getStorage();
        const token = sStorage ? (sStorage.getItem('oms_auth_token') || '') : '';
        if (!token) return;

        const mappedRows = entries.map(entryToClientCacheRow).filter(Boolean);
        if (mappedRows.length === 0) return;

        const now = Date.now();
        const targets = getClientCacheStorageTargets();
        for (let i = 0; i < targets.length; i++) {
            try {
                const raw = targets[i].getItem(LIVE_LOGS_CLIENT_CACHE_KEY);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (
                    !parsed ||
                    parsed.token !== token ||
                    typeof parsed.ts !== 'number' ||
                    (now - parsed.ts) >= LIVE_LOGS_CLIENT_TTL_MS ||
                    !Array.isArray(parsed.rows)
                ) {
                    continue;
                }
                const nextRows = parsed.rows.slice();
                for (let j = 0; j < mappedRows.length; j++) {
                    const newRow = mappedRows[j];
                    const tUpper = String(newRow.Ticket || '').trim().toUpperCase();
                    if (!tUpper) continue;
                    const idx = nextRows.findIndex((r) => r && cleanVal(getPropSafe(r, 'Ticket', 'ticket', 'TICKET')).toUpperCase() === tUpper);
                    if (idx >= 0) {
                        const prevHist = getPropSafe(nextRows[idx], 'Historial_JSON', 'historial_json', 'Historial', 'historial');
                        nextRows[idx] = prevHist ? Object.assign({ Historial_JSON: prevHist }, newRow) : newRow;
                    } else {
                        nextRows.push(newRow);
                    }
                }
                targets[i].setItem(LIVE_LOGS_CLIENT_CACHE_KEY, JSON.stringify({
                    ts: parsed.ts,
                    token: parsed.token,
                    rows: nextRows
                }));
            } catch (_) {}
        }
    }

    function patchLiveLogsClientCacheOnDelete(tickets) {
        if (!Array.isArray(tickets) || tickets.length === 0) return;
        const sStorage = getStorage();
        const token = sStorage ? (sStorage.getItem('oms_auth_token') || '') : '';
        if (!token) return;

        const delSet = new Set(tickets.map((t) => cleanVal(t).toUpperCase()).filter(Boolean));
        if (delSet.size === 0) return;

        const now = Date.now();
        const targets = getClientCacheStorageTargets();
        for (let i = 0; i < targets.length; i++) {
            try {
                const raw = targets[i].getItem(LIVE_LOGS_CLIENT_CACHE_KEY);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (
                    !parsed ||
                    parsed.token !== token ||
                    typeof parsed.ts !== 'number' ||
                    (now - parsed.ts) >= LIVE_LOGS_CLIENT_TTL_MS ||
                    !Array.isArray(parsed.rows)
                ) {
                    continue;
                }
                const nextRows = parsed.rows.filter((r) => {
                    const rTicket = cleanVal(getPropSafe(r, 'Ticket', 'ticket', 'TICKET')).toUpperCase();
                    return !delSet.has(rTicket);
                });
                targets[i].setItem(LIVE_LOGS_CLIENT_CACHE_KEY, JSON.stringify({
                    ts: parsed.ts,
                    token: parsed.token,
                    rows: nextRows
                }));
            } catch (_) {}
        }
    }

    function readLiveLogsClientCache(token) {
        const now = Date.now();
        const sources = getClientCacheStorageTargets();
        for (let i = 0; i < sources.length; i++) {
            try {
                const raw = sources[i].getItem(LIVE_LOGS_CLIENT_CACHE_KEY);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (
                    parsed &&
                    parsed.token === token &&
                    typeof parsed.ts === 'number' &&
                    (now - parsed.ts) < LIVE_LOGS_CLIENT_TTL_MS &&
                    Array.isArray(parsed.rows)
                ) {
                    return parsed.rows;
                }
            } catch (_) {}
        }
        return null;
    }

    function writeLiveLogsClientCache(token, rows) {
        const payload = JSON.stringify({ ts: Date.now(), token, rows });
        const targets = getClientCacheStorageTargets();
        for (let i = 0; i < targets.length; i++) {
            try { targets[i].setItem(LIVE_LOGS_CLIENT_CACHE_KEY, payload); } catch (_) {}
        }
    }

    async function loadContractorLogsLive(options = {}) {
        const forceRefresh = Boolean(options && options.forceRefresh === true);
        const bypassHttpCache = forceRefresh || Boolean(options && options.bypassHttpCache === true) || hasRecentLocalContractorMutation();
        const storage = getStorage();
        const token = storage ? (storage.getItem('oms_auth_token') || '') : '';
        const fetchFn = (typeof fetch === 'function') ? fetch : (typeof window !== 'undefined' ? window.fetch : null);
        if (typeof fetchFn !== 'function') {
            return { ok: false, liveSupported: false, rows: [] };
        }

        if (!forceRefresh && token) {
            const cachedRows = readLiveLogsClientCache(token);
            if (cachedRows) {
                buildContractorMapFromRows(cachedRows, getContractorRecordsMapRef(), { fromLiveApi: true });
                return { ok: true, liveSupported: true, rows: cachedRows, fromCache: true };
            }
        }

        if (_liveLogsInFlight && !forceRefresh) {
            return _liveLogsInFlight;
        }

        const runFetch = (async () => {
            try {
                const url = forceRefresh ? '/api/update-contractor-status?force=1' : '/api/update-contractor-status';
                const fetchOpts = {
                    method: 'GET',
                    headers: {
                        'Authorization': `Bearer ${token}`
                    }
                };
                if (bypassHttpCache && !forceRefresh) {
                    fetchOpts.cache = 'reload';
                }
                const resp = await fetchFn(url, fetchOpts);
                if (!resp || !resp.ok) {
                    notifyUnauthorizedIfNeeded(resp);
                    return { ok: false, status: resp ? resp.status : 0, liveSupported: false, rows: [] };
                }
                const data = await resp.json().catch(() => null);
                if (data && data.success && data.liveSupported === true && Array.isArray(data.rows)) {
                    if (token) {
                        writeLiveLogsClientCache(token, data.rows);
                    }
                    buildContractorMapFromRows(data.rows, getContractorRecordsMapRef(), { fromLiveApi: true });
                    return { ok: true, liveSupported: true, rows: data.rows };
                }
                return { ok: false, liveSupported: false, rows: [] };
            } catch (err) {
                console.warn('⚠️ [Supervisión Contratista] Error consultando logs en vivo:', err);
                return { ok: false, liveSupported: false, rows: [] };
            } finally {
                if (_liveLogsInFlight === runFetch) {
                    _liveLogsInFlight = null;
                }
            }
        })();

        if (!forceRefresh) {
            _liveLogsInFlight = runFetch;
        }
        return runFetch;
    }

    async function deleteContractorLog(ticketOrTickets) {
        if (!canDeleteContractorSupervision()) {
            return {
                success: false,
                deletedTickets: [],
                message: 'No autorizado para eliminar supervisión de contratista.'
            };
        }

        const rawList = Array.isArray(ticketOrTickets) ? ticketOrTickets : [ticketOrTickets];
        const seen = new Set();
        const tickets = [];
        rawList.forEach((t) => {
            const cleaned = cleanVal(t);
            const key = cleaned.toLowerCase();
            if (cleaned && !seen.has(key)) {
                seen.add(key);
                tickets.push(cleaned);
            }
        });

        if (tickets.length === 0) {
            return {
                success: false,
                deletedTickets: [],
                message: 'Debes especificar al menos un ticket válido para eliminar.'
            };
        }

        const mapRef = getContractorRecordsMapRef();
        tickets.forEach((t) => {
            mapRef.delete(t.toLowerCase());
        });
        persistOptimisticTombstones(tickets);
        markLocalContractorMutation();
        patchLiveLogsClientCacheOnDelete(tickets);

        const store = getStore();
        if (store && typeof store.setState === 'function') {
            store.setState({ contractorRecordsMap: mapRef });
        }

        triggerContractorUiRefresh();
        refreshMapContractorVisuals(tickets);

        const storage = getStorage();
        const token = storage ? (storage.getItem('oms_auth_token') || '') : '';
        const fetchFn = (typeof fetch === 'function') ? fetch : (typeof window !== 'undefined' ? window.fetch : null);
        if (typeof fetchFn !== 'function') {
            throw new Error('fetch no disponible');
        }

        const resp = await fetchFn('/api/update-contractor-status', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ action: 'delete', tickets })
        });
        notifyUnauthorizedIfNeeded(resp);
        const result = await resp.json().catch(() => ({}));
        return {
            success: Boolean(resp && resp.ok && result && result.success),
            deletedTickets: tickets,
            message: result && result.message
        };
    }

    async function saveContractorBatchLog(rawEntries) {
        if (!canEditContractorSupervision()) {
            return {
                success: false,
                syncedToSheets: false,
                count: 0,
                entries: [],
                message: 'No autorizado para registrar supervisión de contratista.'
            };
        }
        if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
            return {
                success: false,
                syncedToSheets: false,
                count: 0,
                entries: [],
                message: 'Debes enviar al menos un registro válido con ticket y estado.'
            };
        }

        const payloadEntries = rawEntries
            .filter((item) => item && typeof item === 'object' && cleanVal(item.ticket) && cleanVal(item.estado))
            .map((item) => Object.assign({}, item, {
                ticket: cleanVal(item.ticket),
                estado: cleanVal(item.estado).toUpperCase()
            }));

        if (payloadEntries.length === 0) {
            return {
                success: false,
                syncedToSheets: false,
                count: 0,
                entries: [],
                message: 'Debes enviar al menos un registro válido con ticket y estado.'
            };
        }

        const storage = getStorage();
        const token = storage ? (storage.getItem('oms_auth_token') || '') : '';
        const assignedContractor = storage ? cleanVal(storage.getItem('oms_assigned_contractor')).toUpperCase() : '';
        const userId = storage ? cleanVal(storage.getItem('oms_user_id')) : '';
        const fetchFn = (typeof fetch === 'function') ? fetch : (typeof window !== 'undefined' ? window.fetch : null);
        if (typeof fetchFn !== 'function') {
            throw new Error('fetch no disponible');
        }

        const ticketList = [];
        payloadEntries.forEach((item) => {
            const optimisticEntry = Object.assign({
                empresa: assignedContractor,
                usuario: userId || assignedContractor || 'CONTRATISTA'
            }, item);
            addContractorLogOptimistic(optimisticEntry);
            ticketList.push(item.ticket);
        });

        const refreshBatchUi = () => {
            triggerContractorUiRefresh();
            if (typeof window !== 'undefined' && typeof window.applyDashboardFilters === 'function') {
                try { window.applyDashboardFilters(); } catch (_) {}
            } else if (root && typeof root.applyDashboardFilters === 'function') {
                try { root.applyDashboardFilters(); } catch (_) {}
            }
            refreshMapContractorVisuals(ticketList);
        };

        refreshBatchUi();
        markLocalContractorMutation();
        patchLiveLogsClientCacheOnUpsert(payloadEntries.map((item) => Object.assign({
            empresa: assignedContractor,
            usuario: userId || assignedContractor || 'CONTRATISTA'
        }, item)));

        const resp = await fetchFn('/api/update-contractor-status', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ entries: payloadEntries })
        });

        notifyUnauthorizedIfNeeded(resp);
        const result = await resp.json().catch(() => ({}));
        if (!resp.ok || !result.success) {
            return {
                success: false,
                syncedToSheets: false,
                status: resp.status,
                count: 0,
                entries: [],
                message: (result && result.message) || 'Error al guardar actualización masiva del contratista.'
            };
        }

        if (Array.isArray(result.entries) && result.entries.length > 0) {
            result.entries.forEach((serverEntry) => addContractorLogOptimistic(serverEntry));
            patchLiveLogsClientCacheOnUpsert(result.entries);
            refreshBatchUi();
        }

        return {
            success: true,
            syncedToSheets: Boolean(result.syncedToSheets),
            count: typeof result.count === 'number'
                ? result.count
                : (Array.isArray(result.entries) ? result.entries.length : payloadEntries.length),
            entries: Array.isArray(result.entries) ? result.entries : payloadEntries,
            message: result.message || `${payloadEntries.length} registro(s) actualizados exitosamente.`
        };
    }

    async function saveContractorRouteOrder(routeUpdates) {
        if (!Array.isArray(routeUpdates) || routeUpdates.length === 0) {
            return {
                success: false,
                syncedToSheets: false,
                count: 0,
                entries: [],
                message: 'Debes enviar al menos un ticket para actualizar orden de ruta.'
            };
        }

        const batchEntries = [];
        routeUpdates.forEach((item) => {
            if (!item || typeof item !== 'object') return;
            const ticket = cleanVal(item.ticket);
            if (!ticket) return;
            const existing = getContractorDataForTicket(ticket);
            const latest = existing && existing.latest ? existing.latest : null;
            const omsRec = findOmsRecordForTicket(ticket);
            const meta = extractOmsMeta(omsRec, latest);
            const rawOrden = item.ordenRuta;
            const numOrden = (rawOrden !== null && rawOrden !== '' && typeof rawOrden !== 'boolean')
                ? Number(rawOrden)
                : NaN;
            const ordenRuta = (Number.isFinite(numOrden) && numOrden >= 1)
                ? Math.floor(numOrden)
                : '';

            batchEntries.push({
                ticket,
                estado: (latest && cleanVal(latest.estado)) ? cleanVal(latest.estado).toUpperCase() : 'PENDIENTE',
                tecnico: latest ? cleanVal(latest.tecnico) : '',
                tecnicoTelefono: latest ? cleanVal(latest.tecnicoTelefono) : '',
                tecnicoInfo: latest ? cleanVal(latest.tecnicoInfo) : '',
                codigo: latest ? cleanVal(latest.codigo) : '',
                horaRestauracion: latest ? cleanVal(latest.horaRestauracion) : '',
                descargo: latest ? cleanVal(latest.descargo) : '',
                odm: (latest && cleanVal(latest.odm)) || meta.odm || '',
                sed: (latest && cleanVal(latest.sed)) || meta.sed || '',
                suministro: (latest && cleanVal(latest.suministro)) || meta.suministro || '',
                intervalo: (latest && cleanVal(latest.intervalo)) || meta.intervalo || '',
                ordenRuta
            });
        });

        return saveContractorBatchLog(batchEntries);
    }

    function renderContractorTableCellHtml(record) {
        const ticket = record && record.ticket ? String(record.ticket).trim() : '';
        const escTicket = escapeHtmlSafe(ticket);
        const data = getContractorDataForTicket(ticket);

        if (!data || !data.latest) {
            return `
                <td data-label="Sup. Contratista" class="td-cell-contractor-sup">
                    <button type="button" class="btn-sup-new btn-contractor-sup-new" onclick="openContractorSupModal('${escTicket}')" title="Registrar supervisión del contratista">
                        ➕ Registrar
                    </button>
                </td>
            `;
        }

        const latest = data.latest;
        const estado = latest.estado || 'PENDIENTE';
        const isClosed = isTicketClosedForContractor(ticket);
        const badgeClass = getBadgeClassSafe(estado);
        const countHist = Array.isArray(data.history) ? data.history.length : 1;
        const tecnico = cleanVal(latest.tecnico);
        const codigo = cleanVal(latest.codigo);
        const horaRest = cleanVal(latest.horaRestauracion);
        const descargo = cleanVal(latest.descargo);
        const descargoSnippet = descargo ? escapeHtmlSafe(descargo.length > 42 ? descargo.slice(0, 39) + '...' : descargo) : '';
        const actionBtnTitle = isClosed
            ? `Ticket cerrado (${estado}) - Solo lectura`
            : `Historial (${countHist}) - Clic para actualizar`;
        const actionBtnAria = isClosed
            ? 'Ver seguimiento cerrado del contratista (solo lectura)'
            : 'Actualizar supervisión contratista';
        const actionBtnIcon = isClosed ? '🔒' : '🔄';
        const pendingOmsBadgeHtml = isClosedPendingOms(latest)
            ? '<span class="contr-pending-oms-badge" title="Guardado como cerrado pero pendiente de presionar Cerrar OMS">⏳ Falta Cerrar OMS</span>'
            : '';

        return `
            <td data-label="Sup. Contratista" class="td-cell-contractor-sup">
                <div class="sup-cell-top">
                    <span class="sup-status-badge ${badgeClass}">${escapeHtmlSafe(estado)}</span>
                    ${pendingOmsBadgeHtml}
                    <button type="button" class="btn-sup-action${isClosed ? ' is-locked' : ''}" onclick="openContractorSupModal('${escTicket}')" title="${escapeHtmlSafe(actionBtnTitle)}" aria-label="${escapeHtmlSafe(actionBtnAria)}">
                        ${actionBtnIcon}
                    </button>
                </div>
                ${tecnico ? `<div class="sup-cell-jc">JC: ${escapeHtmlSafe(tecnico)}</div>` : ''}
                ${(codigo || horaRest) ? `<div class="contractor-sup-meta">${codigo ? `<span>Cód: ${escapeHtmlSafe(codigo)}</span>` : ''}${codigo && horaRest ? ' · ' : ''}${horaRest ? `<span>Rest: ${escapeHtmlSafe(horaRest)}</span>` : ''}</div>` : ''}
                ${descargoSnippet ? `<div class="sup-cell-snippet" title="${escapeHtmlSafe(descargo)}">"${descargoSnippet}"</div>` : ''}
            </td>
        `;
    }

    function renderPluzContractorIndicatorHtml(ticket) {
        if (!canViewContractorBadgeInPluz()) return '';
        const data = getContractorDataForTicket(ticket);
        if (!data || !data.latest) return '';

        const latest = data.latest;
        const empresa = cleanVal(latest.empresa) || 'CONTRATISTA';
        const estado = cleanVal(latest.estado) || 'REGISTRADO';
        const tecnico = cleanVal(latest.tecnico);
        const codigo = cleanVal(latest.codigo);
        const horaRest = cleanVal(latest.horaRestauracion);
        const descargo = cleanVal(latest.descargo);

        const tooltipParts = [`Reporte Contratista (${empresa}): ${estado}`];
        if (tecnico) tooltipParts.push(`JC: ${tecnico}`);
        if (codigo) tooltipParts.push(`Cód: ${codigo}`);
        if (horaRest) tooltipParts.push(`Rest: ${horaRest}`);
        if (descargo) tooltipParts.push(`Descargo: ${descargo.length > 90 ? descargo.slice(0, 87) + '...' : descargo}`);

        const cleanTicket = escapeHtmlSafe(String(ticket || '').trim());
        const titleAttr = escapeHtmlSafe(tooltipParts.join(' | '));

        return `<span class="contractor-sup-indicator" title="${titleAttr}" onclick="event.stopPropagation(); openSupervisorModal('${cleanTicket}')" role="button" tabindex="0">👷 ${escapeHtmlSafe(empresa)}</span>`;
    }

    function renderPluzModalContractorCardHtml(ticket) {
        if (!canViewContractorBadgeInPluz()) return '';
        const data = getContractorDataForTicket(ticket);
        if (!data || !data.latest) return '';

        const latest = data.latest;
        const empresa = cleanVal(latest.empresa) || 'CONTRATISTA';
        const estado = cleanVal(latest.estado) || 'SIN ESTADO';
        const badgeClass = getBadgeClassSafe(estado);
        const fecha = cleanVal(latest.fecha);
        const tecnico = cleanVal(latest.tecnico) || '--';
        const tecnicoTel = cleanVal(latest.tecnicoTelefono);
        const tecnicoInfo = cleanVal(latest.tecnicoInfo);
        const codigo = cleanVal(latest.codigo) || '--';
        const horaRest = cleanVal(latest.horaRestauracion) || '--';
        const sed = cleanVal(latest.sed) || '--';
        const suministro = cleanVal(latest.suministro) || '--';
        const intervalo = cleanVal(latest.intervalo) || '--';
        const descargo = cleanVal(latest.descargo);

        return `
            <div class="sup-contractor-card" role="region" aria-label="Reporte de Supervisión Contratista">
                <div class="sup-contractor-card-header">
                    <div class="sup-contractor-card-title">
                        <span>👷 Reporte / Descargo Contratista — ${escapeHtmlSafe(empresa)}</span>
                        <span class="sup-status-badge ${badgeClass}">${escapeHtmlSafe(estado)}</span>
                    </div>
                    ${fecha ? `<span class="sup-contractor-card-date">🕒 ${escapeHtmlSafe(fecha)}</span>` : ''}
                </div>
                <div class="sup-contractor-card-grid">
                    <div class="sup-contractor-card-field">
                        <span class="sup-contractor-card-label">Técnico (JC)</span>
                        <span class="sup-contractor-card-value">${escapeHtmlSafe(tecnico)}${tecnicoTel ? ` · 📞 ${escapeHtmlSafe(tecnicoTel)}` : ''}</span>
                        ${tecnicoInfo ? `<span class="contractor-sup-meta">${escapeHtmlSafe(tecnicoInfo)}</span>` : ''}
                    </div>
                    <div class="sup-contractor-card-field">
                        <span class="sup-contractor-card-label">Código</span>
                        <span class="sup-contractor-card-value">${escapeHtmlSafe(codigo)}</span>
                    </div>
                    <div class="sup-contractor-card-field">
                        <span class="sup-contractor-card-label">Hora de Restauración</span>
                        <span class="sup-contractor-card-value">${escapeHtmlSafe(horaRest)}</span>
                    </div>
                    <div class="sup-contractor-card-field">
                        <span class="sup-contractor-card-label">SED / Suministro / Intervalo</span>
                        <span class="sup-contractor-card-value">${escapeHtmlSafe(sed)} / ${escapeHtmlSafe(suministro)} / ${escapeHtmlSafe(intervalo)}</span>
                    </div>
                </div>
                <div class="sup-contractor-card-descargo">
                    <span class="sup-contractor-card-label">Descargo</span>
                    <div class="sup-contractor-card-descargo-text">${descargo ? escapeHtmlSafe(descargo) : '<span class="sup-cell-muted">Sin descargo registrado</span>'}</div>
                </div>
            </div>
        `;
    }

    function findOmsRecordForTicket(ticket) {
        const cleanTicket = String(ticket || '').trim().toLowerCase();
        if (!cleanTicket) return {};
        const tdList = (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords))
            ? window.tdOmsRecords
            : (root && Array.isArray(root.tdOmsRecords) ? root.tdOmsRecords : []);
        const mapList = (typeof window !== 'undefined' && Array.isArray(window.mapLocations))
            ? window.mapLocations
            : (root && Array.isArray(root.mapLocations) ? root.mapLocations : []);
        return tdList.find(r => String(r && r.ticket || '').trim().toLowerCase() === cleanTicket) ||
               mapList.find(l => String(l && l.ticket || '').trim().toLowerCase() === cleanTicket) ||
               {};
    }

    function extractOmsMeta(rec, existingLatest) {
        const sed = cleanVal(rec && rec.sed) || cleanVal(existingLatest && existingLatest.sed);
        const suministro = cleanVal(rec && (rec.suministro || rec.nro_suministro || rec.cliente)) || cleanVal(existingLatest && existingLatest.suministro);
        const intervalo = cleanVal(rec && rec.intervalo) || cleanVal(existingLatest && existingLatest.intervalo);
        const odm = cleanVal(rec && rec.odm) || cleanVal(existingLatest && existingLatest.odm);
        const horaInicio = cleanVal(rec && (rec.fecha_inicio || rec['Fecha Inicio'] || rec.Fecha_Inicio || rec.horaInicio)) || cleanVal(existingLatest && existingLatest.horaInicio);
        return { odm, sed, suministro, intervalo, horaInicio };
    }

    function syncClosureFieldsUiState(estadoVal) {
        if (typeof document === 'undefined') return;
        const isClose = isClosureState(estadoVal);
        const reqIds = [
            'contractorSupInputTecnico',
            'contractorSupInputCodigo',
            'contractorSupInputHoraRest',
            'contractorSupInputDescargo'
        ];
        // No bloquear el submit nativo de "Guardar Supervisión"; la obligatoriedad se valida solo al presionar "Cerrar OMS"
        reqIds.forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.required = false;
        });
        const overlay = document.getElementById('contractorSupModalOverlay');
        if (overlay && typeof overlay.querySelectorAll === 'function') {
            overlay.querySelectorAll('[data-closure-req]').forEach((span) => {
                span.hidden = !isClose;
            });
        }
        const btnCloseOms = document.getElementById('btnCloseOmsContractor');
        if (btnCloseOms) {
            btnCloseOms.hidden = !isClose;
            btnCloseOms.style.display = '';
        }
    }

    function focusFirstValidationError(validation) {
        if (typeof document === 'undefined' || !validation) return;
        const missingToId = {
            'Técnico (JC)': 'contractorSupInputTecnico',
            'Código': 'contractorSupInputCodigo',
            'Hora de Restauración': 'contractorSupInputHoraRest',
            'Descargo': 'contractorSupInputDescargo'
        };
        let targetId = '';
        if (Array.isArray(validation.missing) && validation.missing.length > 0) {
            targetId = missingToId[validation.missing[0]] || '';
        } else if (validation.invalidField === 'horaRestauracion') {
            targetId = 'contractorSupInputHoraRest';
        }
        if (targetId) {
            const el = document.getElementById(targetId);
            if (el && typeof el.focus === 'function') el.focus();
        }
    }

    function setSupFeedback(feedbackEl, message, variant) {
        if (!feedbackEl) return;
        if (!message) {
            feedbackEl.textContent = '';
            feedbackEl.hidden = true;
            feedbackEl.className = 'sup-save-feedback';
            if (feedbackEl.style) {
                feedbackEl.style.color = '';
                feedbackEl.style.display = '';
            }
            return;
        }
        feedbackEl.textContent = message;
        feedbackEl.hidden = false;
        feedbackEl.className = variant ? `sup-save-feedback sup-save-feedback--${variant}` : 'sup-save-feedback';
        if (feedbackEl.style) {
            feedbackEl.style.color = '';
            feedbackEl.style.display = '';
        }
    }

    function updateContractorModalChips(selectedState) {
        if (typeof document === 'undefined') return;
        const clean = String(selectedState || '').trim().toUpperCase();
        const chips = document.querySelectorAll('#contractorSupEstadoChips .sup-chip-btn');
        chips.forEach((btn) => {
            const val = String(btn.getAttribute('data-val') || '').trim().toUpperCase();
            const isAct = val === clean && clean !== '';
            btn.classList.toggle('active', isAct);
            if (typeof btn.setAttribute === 'function') {
                btn.setAttribute('aria-pressed', String(isAct));
            }
        });
    }

    function hideContractorJcDropdown() {
        if (typeof document === 'undefined') return;
        const dd = document.getElementById('contractorSupJcDropdown');
        if (dd) dd.hidden = true;
    }

    function renderContractorJcDropdown(query) {
        if (typeof document === 'undefined') return;
        const dd = document.getElementById('contractorSupJcDropdown');
        const input = document.getElementById('contractorSupInputTecnico');
        if (!dd || !input) return;

        syncOperaLogCacheWithStorage();
        if (_operaLogTurnsCache.length === 0 && _operaLogInFlight) {
            if (typeof dd.setAttribute === 'function') dd.setAttribute('role', 'status');
            dd.innerHTML = `<div class="sup-jc-empty">⏳ Cargando cuadrillas en turno de OperaLog...</div>`;
            dd.hidden = false;
            return;
        }

        const candidates = getJcCandidates(query);
        if (candidates.length === 0) {
            if (typeof dd.setAttribute === 'function') dd.setAttribute('role', 'status');
            dd.innerHTML = `<div class="sup-jc-empty">Sin coincidencias en OperaLog. Puedes escribir el JC manualmente.</div>`;
            dd.hidden = false;
            return;
        }

        const storage = getStorage();
        const assignedCompany = storage ? cleanVal(storage.getItem('oms_assigned_contractor')).toUpperCase() : '';
        const groupLabel = assignedCompany && assignedCompany !== '*' ? `En turno — ${escapeHtmlSafe(assignedCompany)}` : 'En turno BT';
        const formatPhone = (rawPhone) => {
            if (typeof OperaLogService !== 'undefined' && typeof OperaLogService.formatPhoneForCopy === 'function') {
                return OperaLogService.formatPhoneForCopy(rawPhone).display;
            }
            return cleanVal(rawPhone);
        };

        if (typeof dd.setAttribute === 'function') dd.setAttribute('role', 'listbox');
        dd.innerHTML = `<div class="sup-jc-group-title" role="presentation">${groupLabel} (${candidates.length})</div>` + candidates.map((c) => {
            const phoneDisplay = formatPhone(c.celular);
            return `
                <button type="button" class="sup-jc-option" role="option" data-jc="${escapeHtmlSafe(c.nombres)}">
                    <div class="sup-jc-option-top">
                        <span class="sup-jc-option-name">${escapeHtmlSafe(c.nombres)}</span>
                    </div>
                    <div class="sup-jc-option-meta">
                        ${c.frente ? `<span class="sup-jc-badge sup-jc-badge-frente">${escapeHtmlSafe(c.frente)}</span>` : ''}
                        ${c.skill ? `<span class="sup-jc-badge sup-jc-badge-skill">${escapeHtmlSafe(c.skill)}</span>` : ''}
                        ${phoneDisplay ? `<span class="sup-jc-phone-val">📞 ${escapeHtmlSafe(phoneDisplay)}</span>` : ''}
                    </div>
                </button>
            `;
        }).join('');
        dd.hidden = false;
    }

    function toDateTimeLocalInputValue(raw) {
        const s = cleanVal(raw);
        if (!s) return '';
        const pad = (n) => String(n).padStart(2, '0');
        // YYYY-MM-DD HH:MM(:SS) o YYYY-MM-DDTHH:MM(:SS)
        let m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})/);
        if (m) {
            return `${m[1]}-${pad(m[2])}-${pad(m[3])}T${pad(m[4])}:${pad(m[5])}`;
        }
        // DD/MM/YYYY HH:MM
        m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})[T\s]+(\d{1,2}):(\d{2})/);
        if (m) {
            return `${m[3]}-${pad(m[2])}-${pad(m[1])}T${pad(m[4])}:${pad(m[5])}`;
        }
        // Solo hora HH:MM -> fecha de hoy en Lima
        m = s.match(/^(\d{1,2}):(\d{2})/);
        if (m) {
            let today = '';
            try {
                today = new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'America/Lima',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit'
                }).format(new Date());
            } catch (_) {
                const d = new Date();
                today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            }
            return `${today}T${pad(m[1])}:${pad(m[2])}`;
        }
        return '';
    }

    function fromDateTimeLocalInputValue(raw) {
        const s = cleanVal(raw);
        if (!s) return '';
        const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
        if (m) return `${m[1]} ${m[2]}`;
        return s;
    }

    function isTicketClosedForContractor(ticket) {
        const data = getContractorDataForTicket(ticket);
        return Boolean(data && data.latest && data.latest.closedOms === true);
    }

    function openContractorSupModal(ticket) {
        if (!canEditContractorSupervision()) return;
        const cleanTicket = String(ticket || '').trim();
        if (!cleanTicket || typeof document === 'undefined') return;

        initContractorSupModalEvents();

        _currentContractorModalTicket = cleanTicket;
        const rec = findOmsRecordForTicket(cleanTicket);
        const existing = getContractorDataForTicket(cleanTicket);
        const latest = existing ? existing.latest : null;
        _currentContractorModalOmsMeta = extractOmsMeta(rec, latest);

        const overlay = document.getElementById('contractorSupModalOverlay');
        const titleTicket = document.getElementById('contractorSupModalTicketNum');
        const pillTicket = document.getElementById('contractorSupPillTicket');
        const pillOdm = document.getElementById('contractorSupPillOdm');
        const pillSed = document.getElementById('contractorSupPillSed');
        const pillSum = document.getElementById('contractorSupPillSuministro');
        const pillInt = document.getElementById('contractorSupPillIntervalo');
        const pillHoraInicio = document.getElementById('contractorSupPillHoraInicio');
        const inEstado = document.getElementById('contractorSupInputEstado');
        const inTecnico = document.getElementById('contractorSupInputTecnico');
        const inCodigo = document.getElementById('contractorSupInputCodigo');
        const inHoraRest = document.getElementById('contractorSupInputHoraRest');
        const inDescargo = document.getElementById('contractorSupInputDescargo');
        const feedback = document.getElementById('contractorSupFeedback');

        if (titleTicket) titleTicket.textContent = cleanTicket;
        if (pillTicket) pillTicket.textContent = cleanTicket || '--';
        if (pillOdm) pillOdm.textContent = _currentContractorModalOmsMeta.odm || '--';
        if (pillSed) pillSed.textContent = _currentContractorModalOmsMeta.sed || '--';
        if (pillSum) pillSum.textContent = _currentContractorModalOmsMeta.suministro || '--';
        if (pillInt) pillInt.textContent = _currentContractorModalOmsMeta.intervalo || '--';
        if (pillHoraInicio) pillHoraInicio.textContent = _currentContractorModalOmsMeta.horaInicio || '--';

        const initialEstado = (latest && latest.estado) ? latest.estado : 'PENDIENTE';
        if (inEstado) inEstado.value = initialEstado;
        if (inTecnico) inTecnico.value = (latest && latest.tecnico) ? latest.tecnico : '';
        if (inCodigo) inCodigo.value = (latest && latest.codigo) ? latest.codigo : '';
        if (inHoraRest) {
            inHoraRest.value = (latest && latest.horaRestauracion) ? toDateTimeLocalInputValue(latest.horaRestauracion) : '';
            const minHoraInicio = toDateTimeLocalInputValue(_currentContractorModalOmsMeta.horaInicio);
            if (minHoraInicio) {
                inHoraRest.setAttribute('min', minHoraInicio);
            } else {
                inHoraRest.removeAttribute('min');
            }
            const maxHoraRest = toDateTimeLocalInputValue(getLimaTimestampStr(new Date(Date.now() + 2 * 60 * 60 * 1000)));
            if (maxHoraRest) {
                inHoraRest.setAttribute('max', maxHoraRest);
            } else {
                inHoraRest.removeAttribute('max');
            }
        }
        if (inDescargo) inDescargo.value = (latest && latest.descargo) ? latest.descargo : '';

        setSupFeedback(feedback, '');

        updateContractorModalChips(initialEstado);
        syncClosureFieldsUiState(initialEstado);
        hideContractorJcDropdown();

        const isLocked = isTicketClosedForContractor(cleanTicket);
        const sapWarningEl = document.getElementById('contractorSupSapWarning');
        if (sapWarningEl) {
            const omsRecForSap = (rec && typeof rec === 'object' && Object.keys(rec).length > 0) ? rec : undefined;
            const sapInfo = getSapFsmAssignmentInfo(cleanTicket, omsRecForSap);
            if (sapInfo.isAssigned && !isLocked) {
                sapWarningEl.textContent = `⚠️ Este ticket ya figura asignado en SAP/FSM (${sapInfo.omsEstado || 'Asignado'}${sapInfo.fsmTecnico ? ' · Técnico: ' + sapInfo.fsmTecnico : ''}). Puedes continuar si deseas registrarlo igualmente.`;
                sapWarningEl.hidden = false;
                sapWarningEl.style.display = 'block';
            } else {
                sapWarningEl.textContent = '';
                sapWarningEl.hidden = true;
                sapWarningEl.style.display = 'none';
            }
        }
        const btnRefreshJc = document.getElementById('btnRefreshContractorOperaLogJc');
        const btnSave = document.getElementById('btnSaveContractorSupLog');
        const btnCloseOms = document.getElementById('btnCloseOmsContractor');
        const btnDelete = document.getElementById('btnDeleteContractorSupLog');
        [inEstado, inTecnico, inCodigo, inHoraRest, inDescargo, btnRefreshJc].forEach((el) => {
            if (el) el.disabled = isLocked;
        });
        document.querySelectorAll('#contractorSupEstadoChips .sup-chip-btn').forEach((chip) => {
            chip.disabled = isLocked;
        });
        if (btnSave) {
            btnSave.hidden = isLocked;
            btnSave.style.display = isLocked ? 'none' : '';
        }
        if (btnCloseOms && isLocked) {
            btnCloseOms.hidden = true;
            btnCloseOms.style.display = '';
        }
        if (btnDelete) {
            const showDel = Boolean(latest && !isLocked && canDeleteContractorSupervision());
            btnDelete.hidden = !showDel;
            btnDelete.style.display = showDel ? '' : 'none';
        }
        if (feedback && isLocked) {
            setSupFeedback(feedback, `🔒 Ticket cerrado en estado ${latest.estado} (solo lectura, no se puede editar).`, 'muted');
        }

        // Precargar turnos de OperaLog para el contratista
        if (!isLocked) {
            loadContractorOperaLogTurns(false).catch(() => {});
        }

        if (overlay) {
            overlay.hidden = false;
            overlay.style.display = 'flex';
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                ModalA11y.openModal(overlay, {
                    role: 'dialog',
                    initialFocus: !isLocked ? inTecnico : document.getElementById('btnCloseContractorSupModal'),
                    focusDelay: 80,
                    canClose: () => {
                        const dd = document.getElementById('contractorSupJcDropdown');
                        if (dd && !dd.hidden) {
                            hideContractorJcDropdown();
                            return false;
                        }
                        return true;
                    },
                    onClose: closeContractorSupModal
                });
            } else if (!isLocked) {
                setTimeout(() => {
                    if (inTecnico) inTecnico.focus();
                }, 80);
            }
        }
    }

    function closeContractorSupModal() {
        hideContractorJcDropdown();
        if (typeof document !== 'undefined') {
            const overlay = document.getElementById('contractorSupModalOverlay');
            if (overlay) {
                overlay.hidden = true;
                overlay.style.display = 'none';
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(overlay, { setInertOnClose: true });
                } else if (typeof overlay.setAttribute === 'function') {
                    overlay.setAttribute('aria-hidden', 'true');
                    overlay.setAttribute('inert', '');
                }
            }
        }
        _currentContractorModalTicket = null;
    }

    function initContractorSupModalEvents() {
        if (typeof document === 'undefined') return;
        const overlay = document.getElementById('contractorSupModalOverlay');
        if (!overlay || _boundModalOverlayRef === overlay) return;
        _boundModalOverlayRef = overlay;

        const btnClose = document.getElementById('btnCloseContractorSupModal');
        const btnCancel = document.getElementById('btnCancelContractorSupModal');
        const form = document.getElementById('contractorSupForm');
        const chipsContainer = document.getElementById('contractorSupEstadoChips');
        const inEstado = document.getElementById('contractorSupInputEstado');
        const inTecnico = document.getElementById('contractorSupInputTecnico');
        const ddJc = document.getElementById('contractorSupJcDropdown');
        const btnRefreshJc = document.getElementById('btnRefreshContractorOperaLogJc');
        const btnSave = document.getElementById('btnSaveContractorSupLog');
        const feedback = document.getElementById('contractorSupFeedback');

        if (btnClose) btnClose.addEventListener('click', closeContractorSupModal);
        if (btnCancel) btnCancel.addEventListener('click', closeContractorSupModal);

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeContractorSupModal();
        });

        document.addEventListener('keydown', (e) => {
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.hasOpenModal === 'function' && ModalA11y.hasOpenModal()) {
                return;
            }
            if (e.key === 'Escape' && overlay.style.display !== 'none') {
                closeContractorSupModal();
            }
        });

        if (chipsContainer && inEstado) {
            chipsContainer.addEventListener('click', (e) => {
                const btn = e.target && e.target.closest ? e.target.closest('.sup-chip-btn') : null;
                if (!btn) return;
                const val = String(btn.getAttribute('data-val') || '').trim().toUpperCase();
                inEstado.value = val;
                updateContractorModalChips(val);
                syncClosureFieldsUiState(val);
            });
            inEstado.addEventListener('input', () => {
                updateContractorModalChips(inEstado.value);
                syncClosureFieldsUiState(inEstado.value);
            });
            inEstado.addEventListener('change', () => {
                updateContractorModalChips(inEstado.value);
                syncClosureFieldsUiState(inEstado.value);
            });
        }

        if (inTecnico && ddJc) {
            inTecnico.addEventListener('focus', () => {
                syncOperaLogCacheWithStorage();
                if (_operaLogTurnsCache.length === 0) {
                    loadContractorOperaLogTurns(false).catch(() => {});
                }
                renderContractorJcDropdown(inTecnico.value);
            });
            inTecnico.addEventListener('input', () => {
                renderContractorJcDropdown(inTecnico.value);
            });
            ddJc.addEventListener('mousedown', (e) => {
                const opt = e.target && e.target.closest ? e.target.closest('.sup-jc-option') : null;
                if (!opt) return;
                e.preventDefault();
                inTecnico.value = opt.getAttribute('data-jc') || '';
                hideContractorJcDropdown();
            });
            document.addEventListener('click', (e) => {
                if (!inTecnico.contains(e.target) && !ddJc.contains(e.target)) {
                    hideContractorJcDropdown();
                }
            });
        }

        if (btnRefreshJc) {
            btnRefreshJc.addEventListener('click', async () => {
                btnRefreshJc.disabled = true;
                const origText = btnRefreshJc.textContent;
                btnRefreshJc.textContent = '⏳ Cargando...';
                try {
                    const res = await loadContractorOperaLogTurns(true);
                    if (res && res.ok) {
                        if (inTecnico) renderContractorJcDropdown(inTecnico.value);
                        if (feedback && feedback.textContent && feedback.textContent.includes('OperaLog')) {
                            setSupFeedback(feedback, '', '');
                        }
                    } else {
                        setSupFeedback(feedback, '⚠️ OperaLog no respondió a tiempo. Reintenta actualizar los JC.', 'error');
                    }
                } finally {
                    btnRefreshJc.disabled = false;
                    btnRefreshJc.textContent = origText;
                }
            });
        }

        const buildAndValidateModalPayload = (options) => {
            const forCloseOms = Boolean(options && options.forCloseOms);
            const ticketVal = cleanVal(_currentContractorModalTicket);
            const odmVal = cleanVal(_currentContractorModalOmsMeta.odm);
            const estadoVal = cleanVal(inEstado ? inEstado.value : '').toUpperCase();
            const tecnicoVal = cleanVal(inTecnico ? inTecnico.value : '').toUpperCase();
            const codigoVal = cleanVal(document.getElementById('contractorSupInputCodigo')?.value);
            const horaRestVal = fromDateTimeLocalInputValue(document.getElementById('contractorSupInputHoraRest')?.value);
            const descargoVal = cleanVal(document.getElementById('contractorSupInputDescargo')?.value);

            if (isTicketClosedForContractor(ticketVal)) {
                setSupFeedback(feedback, '🔒 Este ticket ya está cerrado (EJECUTADO / C. CAMPO) y no se puede editar.', 'muted');
                return null;
            }

            if (!ticketVal || !estadoVal) {
                setSupFeedback(feedback, '⚠️ Debes seleccionar un estado operativo válido.', 'error');
                return null;
            }

            // Siempre incluir sed, suministro, intervalo y horaInicio desde OMS y refrescarlos en EJECUTADO / C. CAMPO
            let meta = Object.assign({}, _currentContractorModalOmsMeta);
            if (isClosureState(estadoVal) || !meta.sed || !meta.suministro || !meta.intervalo || !meta.horaInicio) {
                const freshRec = findOmsRecordForTicket(ticketVal);
                const existing = getContractorDataForTicket(ticketVal);
                meta = extractOmsMeta(freshRec, existing ? existing.latest : null);
            }

            // Resolver teléfono e info (frente · skill) del técnico desde OperaLog si coincide
            let resolvedTecnicoVal = tecnicoVal;
            const matchedTurn = resolveJcTurnSmart(tecnicoVal);
            const existingDataForJc = getContractorDataForTicket(ticketVal);
            const prevLatest = existingDataForJc ? existingDataForJc.latest : null;
            let tecnicoTelVal = '';
            let tecnicoInfoVal = '';
            if (matchedTurn) {
                resolvedTecnicoVal = matchedTurn.nombres;
                if (inTecnico) inTecnico.value = matchedTurn.nombres;
                tecnicoTelVal = matchedTurn.tecnicoTelefono;
                tecnicoInfoVal = matchedTurn.tecnicoInfo;
            } else if (prevLatest && cleanVal(prevLatest.tecnico).toUpperCase() === resolvedTecnicoVal) {
                tecnicoTelVal = cleanVal(prevLatest.tecnicoTelefono);
                tecnicoInfoVal = cleanVal(prevLatest.tecnicoInfo);
            }

            const payload = {
                ticket: ticketVal,
                odm: odmVal || meta.odm || '',
                estado: estadoVal,
                tecnico: resolvedTecnicoVal,
                tecnicoTelefono: tecnicoTelVal,
                tecnicoInfo: tecnicoInfoVal,
                codigo: codigoVal,
                horaRestauracion: horaRestVal,
                descargo: descargoVal,
                sed: meta.sed || '',
                suministro: meta.suministro || '',
                intervalo: meta.intervalo || '',
                horaInicio: meta.horaInicio || ''
            };

            const validation = validateContractorClosureFields(payload, { requireAllFields: forCloseOms });
            if (!validation.valid) {
                setSupFeedback(feedback, `⚠️ ${validation.message}`, 'error');
                focusFirstValidationError(validation);
                return null;
            }

            return payload;
        };

        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const payload = buildAndValidateModalPayload({ forCloseOms: false });
                if (!payload) return;

                const sapInfo = getSapFsmAssignmentInfo(payload.ticket);
                if (sapInfo.isAssigned) {
                    const confirmFn = typeof confirm === 'function'
                        ? confirm
                        : (typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm : null);
                    if (confirmFn) {
                        const confirmed = confirmFn(
                            `⚠️ El ticket #${payload.ticket} ya figura asignado en SAP/FSM (${sapInfo.omsEstado || 'Asignado'}, Técnico: ${sapInfo.fsmTecnico || 'No especificado'}). ¿Deseas continuar de todos modos?`
                        );
                        if (!confirmed) return;
                    }
                }

                const ticketVal = payload.ticket;

                if (btnSave) {
                    btnSave.disabled = true;
                    btnSave.textContent = '⏳ Guardando...';
                }
                setSupFeedback(feedback, 'Guardando actualización...', 'info');

                const savePromise = saveContractorLog(payload);

                // Cerrar inmediatamente tras el guardado optimista (igual que Supervisión PLUZ)
                if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                    if (isClosureState(payload.estado)) {
                        window.showAppNotification(`⚠️ Ticket #${ticketVal} guardado como ${payload.estado}, pero aún falta enviarlo con "Cerrar OMS".`, 'warning');
                    } else {
                        window.showAppNotification(`Supervisión guardada para ticket #${ticketVal} (sincronizando con Sheets...)`, 'success');
                    }
                }
                closeContractorSupModal();
                if (btnSave) {
                    btnSave.disabled = false;
                    btnSave.textContent = '💾 Guardar Supervisión';
                }

                savePromise.then((result) => {
                    if (!result || !result.success) {
                        if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                            window.showAppNotification(`⚠️ No se pudo sincronizar ticket #${ticketVal} con Google Sheets: ${(result && result.message) || 'error'}`, 'warning');
                        }
                    }
                }).catch((err) => {
                    if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                        window.showAppNotification(`⚠️ Error de red al sincronizar ticket #${ticketVal}: ${err && err.message ? err.message : 'desconocido'}`, 'warning');
                    }
                });
            });
        }

        const btnCloseOms = document.getElementById('btnCloseOmsContractor');
        if (btnCloseOms) {
            btnCloseOms.addEventListener('click', async () => {
                const payload = buildAndValidateModalPayload({ forCloseOms: true });
                if (!payload) return;

                const ticketVal = payload.ticket;
                const origText = btnCloseOms.textContent;
                btnCloseOms.disabled = true;
                btnCloseOms.textContent = '⏳ Enviando...';
                setSupFeedback(feedback, 'Enviando a Cerrar OMS...', 'info');

                const closePromise = closeOmsContractorLog(payload);

                if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                    window.showAppNotification(`🔒 Ticket #${ticketVal} enviado a Cerrar OMS (sincronizando con Sheets...)`, 'success');
                }
                closeContractorSupModal();
                btnCloseOms.disabled = false;
                btnCloseOms.textContent = origText || '🔒 Cerrar OMS';

                closePromise.then((result) => {
                    if (!result || !result.success) {
                        if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                            window.showAppNotification(`⚠️ No se pudo enviar ticket #${ticketVal} a Cerrar OMS: ${(result && result.message) || 'error'}`, 'warning');
                        }
                    }
                }).catch((err) => {
                    if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                        window.showAppNotification(`⚠️ Error de red al enviar ticket #${ticketVal} a Cerrar OMS: ${err && err.message ? err.message : 'desconocido'}`, 'warning');
                    }
                });
            });
        }

        const btnDelete = document.getElementById('btnDeleteContractorSupLog');
        if (btnDelete) {
            btnDelete.addEventListener('click', () => {
                const cleanTicket = cleanVal(_currentContractorModalTicket);
                if (!cleanTicket || isTicketClosedForContractor(cleanTicket) || !canDeleteContractorSupervision()) return;
                const confirmFn = typeof confirm === 'function'
                    ? confirm
                    : (typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm : null);
                const confirmed = confirmFn
                    ? confirmFn(`¿Eliminar el registro de supervisión del ticket #${cleanTicket}?`)
                    : true;
                if (!confirmed) return;

                const deletePromise = deleteContractorLog(cleanTicket);
                if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                    window.showAppNotification(`🗑️ Registro eliminado para ticket #${cleanTicket} (sincronizando con Sheets...)`, 'info');
                }
                closeContractorSupModal();

                deletePromise.then((result) => {
                    if (!result || !result.success) {
                        if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                            window.showAppNotification(`⚠️ No se pudo eliminar ticket #${cleanTicket} en Google Sheets: ${(result && result.message) || 'error'}`, 'warning');
                        }
                    }
                }).catch((err) => {
                    if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
                        window.showAppNotification(`⚠️ Error de red al eliminar ticket #${cleanTicket}: ${err && err.message ? err.message : 'desconocido'}`, 'warning');
                    }
                });
            });
        }
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => initContractorSupModalEvents());
        } else {
            initContractorSupModalEvents();
        }
    }

    return {
        isFeatureEnabledForCurrentUser,
        canEditContractorSupervision,
        canDeleteContractorSupervision,
        canViewContractorBadgeInPluz,
        buildContractorMapFromRows,
        clearContractorOptimisticCache,
        clearContractorLiveLogsClientCache,
        getContractorDataForTicket,
        addContractorLogOptimistic,
        loadContractorOperaLogTurns,
        getOperaLogClientCacheTtlMs,
        isOperaLogLoading,
        getJcCandidates,
        resolveJcTurnSmart,
        normalizeTechNameTokens,
        matchTechnicianNames,
        resolveCanonicalOperaLogName,
        getSapFsmAssignmentInfo,
        evaluateFsmTechnicianDiscrepancy,
        loadContractorLogsLive,
        saveContractorLog,
        closeOmsContractorLog,
        deleteContractorLog,
        saveContractorBatchLog,
        saveContractorRouteOrder,
        isClosureState,
        isClosedPendingOms,
        isTicketClosedForContractor,
        parseComparableDateTime,
        validateContractorClosureFields,
        getContractorStatusLabelForMap,
        getContractorJcLabelForMap,
        getContractorMapStatusCategory,
        isContractorMapColorModeEnabled,
        setContractorMapColorModeEnabled,
        refreshMapContractorVisuals,
        renderContractorTableCellHtml,
        renderPluzContractorIndicatorHtml,
        renderPluzModalContractorCardHtml,
        openContractorSupModal,
        closeContractorSupModal,
        initContractorSupModalEvents,
        _resetContractorServiceStateForTests
    };
}));
