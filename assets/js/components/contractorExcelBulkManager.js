/**
 * Contractor Excel Bulk Manager - Carga masiva desde Excel (Ticket + JC) para Contratistas
 * Permite pegar filas copiadas de Excel (Ticket\tJC), cruzar contra OperaLog y registros OMS,
 * detectar conflictos de reasignación y guardar en lote vía ContractorSupervisionService.
 * UMD / Browser friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ContractorExcelBulkManager = api;
        root.openContractorExcelBulkModal = api.openContractorExcelBulkModal;
        root.closeContractorExcelBulkModal = api.closeContractorExcelBulkModal;
        root.syncExcelBulkButtonsVisibility = api.syncExcelBulkButtonsVisibility;
        root.initContractorExcelBulkEvents = api.initContractorExcelBulkEvents;
        if (typeof window !== 'undefined' && window !== root) {
            window.ContractorExcelBulkManager = api;
            window.openContractorExcelBulkModal = api.openContractorExcelBulkModal;
            window.closeContractorExcelBulkModal = api.closeContractorExcelBulkModal;
            window.syncExcelBulkButtonsVisibility = api.syncExcelBulkButtonsVisibility;
            window.initContractorExcelBulkEvents = api.initContractorExcelBulkEvents;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    const DISPATCH_ONLY_STATES = Object.freeze([
        'PENDIENTE',
        'EN CAMINO',
        'EN EJECUCION',
        'IMPEDIDO',
        'DERIVADO'
    ]);

    const HEADER_TOKEN_REGEX = /^(ticket|incidencia|aviso|nro|n°)$/i;

    let _domEventsInitialized = false;
    let _selectedEstado = 'PENDIENTE';
    let _cachedTurns = [];
    let _isSaving = false;

    function cleanVal(raw) {
        if (raw === null || raw === undefined || raw === '') return '';
        const s = String(raw).trim();
        return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
    }

    function stripQuotesAndNormalizeSpaces(raw) {
        if (raw === null || raw === undefined) return '';
        return String(raw)
            .trim()
            .replace(/^["']+|["']+$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function normalizeKey(ticket) {
        return String(ticket || '').trim().toLowerCase();
    }

    function normalizeNameForMatch(name) {
        return String(name || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
    }

    function escapeHtmlSafe(val) {
        if (typeof root !== 'undefined' && typeof root.escapeHtml === 'function') {
            return root.escapeHtml(val);
        }
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(val);
        }
        return String(val || '').replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function getContractorService() {
        if (typeof window !== 'undefined' && window.ContractorSupervisionService) {
            return window.ContractorSupervisionService;
        }
        if (root && root.ContractorSupervisionService) {
            return root.ContractorSupervisionService;
        }
        return null;
    }

    function getMapBulkManager() {
        if (typeof window !== 'undefined' && window.ContractorMapBulkManager) {
            return window.ContractorMapBulkManager;
        }
        if (root && root.ContractorMapBulkManager) {
            return root.ContractorMapBulkManager;
        }
        return null;
    }

    function getOperaLogService() {
        if (typeof window !== 'undefined' && window.OperaLogService) {
            return window.OperaLogService;
        }
        if (root && root.OperaLogService) {
            return root.OperaLogService;
        }
        return null;
    }

    function getTdOmsRecords() {
        if (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)) {
            return window.tdOmsRecords;
        }
        if (root && Array.isArray(root.tdOmsRecords)) {
            return root.tdOmsRecords;
        }
        return [];
    }

    function getMapLocations() {
        if (typeof window !== 'undefined') {
            if (Array.isArray(window.mapLocations)) return window.mapLocations;
            if (window.markerMap instanceof Map) return window.markerMap;
        }
        if (root) {
            if (Array.isArray(root.mapLocations)) return root.mapLocations;
            if (root.markerMap instanceof Map) return root.markerMap;
        }
        return [];
    }

    function notifyUser(message, type) {
        if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
            window.showAppNotification(message, type || 'info');
        } else if (root && typeof root.showAppNotification === 'function') {
            root.showAppNotification(message, type || 'info');
        }
    }

    function canEdit() {
        const svc = getContractorService();
        if (svc && typeof svc.canEditContractorSupervision === 'function') {
            return Boolean(svc.canEditContractorSupervision());
        }
        return false;
    }

    function extractTurnsArray(rawTurns) {
        if (Array.isArray(rawTurns)) return rawTurns;
        if (rawTurns && Array.isArray(rawTurns.rows)) return rawTurns.rows;
        return [];
    }

    function getTurnJcName(turn) {
        if (!turn || typeof turn !== 'object') return '';
        return cleanVal(
            turn.nombres ||
            turn.Nombres ||
            turn.jc ||
            turn.JC ||
            turn.nombre ||
            turn.Nombre ||
            turn.jefeCuadrilla
        ).toUpperCase();
    }

    function formatTurnPhone(rawPhone) {
        const cleaned = cleanVal(rawPhone);
        if (!cleaned) return '';
        const operaSvc = getOperaLogService();
        if (operaSvc && typeof operaSvc.formatPhoneForCopy === 'function') {
            const formatted = operaSvc.formatPhoneForCopy(cleaned);
            if (formatted && formatted.display) return formatted.display;
        }
        return cleaned;
    }

    function pickField(obj, keys) {
        if (!obj || typeof obj !== 'object') return '';
        for (let i = 0; i < keys.length; i++) {
            const v = cleanVal(obj[keys[i]]);
            if (v) return v;
        }
        return '';
    }

    /**
     * Parsea líneas pegadas desde Excel / texto plano en pares { ticket, jc }.
     * Soporta tabulación (\t), punto y coma (;), pipe (|), 2+ espacios o espacio simple tras código de ticket.
     * Ignora líneas vacías y encabezados, y deduplica por ticket en minúsculas (última ocurrencia gana).
     */
    function parseContractorExcelLines(rawText) {
        if (typeof rawText !== 'string' || !rawText.trim()) return [];

        const lines = rawText.split(/\r?\n/);
        const dedupMap = new Map();

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i].trim();
            if (!rawLine) continue;

            let rawTicket = '';
            let rawJc = '';

            if (/[\t;|]/.test(rawLine)) {
                const parts = rawLine.split(/[\t;|]+/);
                rawTicket = parts[0] || '';
                rawJc = parts.length > 1 ? parts[1] : '';
            } else if (/\s{2,}/.test(rawLine)) {
                const parts = rawLine.split(/\s{2,}/);
                rawTicket = parts[0] || '';
                rawJc = parts.length > 1 ? parts.slice(1).join(' ') : '';
            } else {
                const singleSpaceMatch = rawLine.match(/^(\S+)\s+(.+)$/);
                if (singleSpaceMatch) {
                    const candidateTicket = stripQuotesAndNormalizeSpaces(singleSpaceMatch[1]);
                    const candidateRest = singleSpaceMatch[2];
                    const cleanHeaderCandidate = candidateTicket.replace(/[:.]+$/, '');
                    if (HEADER_TOKEN_REGEX.test(cleanHeaderCandidate) || /\d/.test(candidateTicket)) {
                        rawTicket = candidateTicket;
                        rawJc = candidateRest;
                    } else {
                        rawTicket = rawLine;
                        rawJc = '';
                    }
                } else {
                    rawTicket = rawLine;
                    rawJc = '';
                }
            }

            const ticket = stripQuotesAndNormalizeSpaces(rawTicket);
            if (!ticket) continue;

            const headerToken = ticket.replace(/[:.]+$/, '');
            if (HEADER_TOKEN_REGEX.test(headerToken)) continue;

            const jcClean = cleanVal(stripQuotesAndNormalizeSpaces(rawJc)).toUpperCase();
            const key = normalizeKey(ticket);
            if (!key) continue;

            dedupMap.set(key, {
                ticket,
                jc: jcClean
            });
        }

        return Array.from(dedupMap.values());
    }

    /**
     * Cruza cada ítem { ticket, jc } contra los turnos de OperaLog.
     * 1) Coincidencia exacta sin acentos.
     * 2) Coincidencia donde todos los tokens del JC ingresado están contenidos en el nombre del turno.
     */
    function resolveExcelItemsWithOperaLog(items, turns) {
        if (!Array.isArray(items) || items.length === 0) return [];
        const turnsList = turns !== undefined ? extractTurnsArray(turns) : _cachedTurns;

        const preparedTurns = turnsList
            .map((turn) => {
                const jcName = getTurnJcName(turn);
                if (!jcName) return null;
                const normName = normalizeNameForMatch(jcName);
                const tokens = normName.split(' ').filter(Boolean);
                return { turn, jcName, normName, tokens };
            })
            .filter(Boolean);

        return items.map((item) => {
            const ticket = cleanVal(item && item.ticket);
            const jcInput = cleanVal(item && (item.jc !== undefined ? item.jc : item.jcInput)).toUpperCase();
            const normInput = normalizeNameForMatch(jcInput);

            let matched = null;
            if (normInput && preparedTurns.length > 0) {
                // 1. Exact normalized match
                matched = preparedTurns.find((entry) => entry.normName === normInput) || null;

                // 2. All-tokens-included match
                if (!matched) {
                    const inputTokens = normInput.split(' ').filter(Boolean);
                    if (inputTokens.length > 0) {
                        const candidates = preparedTurns.filter((entry) =>
                            inputTokens.every((tok) => entry.tokens.includes(tok))
                        );
                        if (candidates.length > 0) {
                            candidates.sort((a, b) => {
                                const aStarts = a.normName.startsWith(normInput) ? 0 : 1;
                                const bStarts = b.normName.startsWith(normInput) ? 0 : 1;
                                if (aStarts !== bStarts) return aStarts - bStarts;
                                return a.normName.length - b.normName.length;
                            });
                            matched = candidates[0];
                        }
                    }
                }
            }

            if (matched) {
                const rawPhone = matched.turn.celular || matched.turn.Celular || matched.turn.telefono || matched.turn.Telefono;
                const tecnicoTelefono = formatTurnPhone(rawPhone);
                const frente = cleanVal(matched.turn.frente || matched.turn.Frente).toUpperCase();
                const skill = cleanVal(matched.turn.skill || matched.turn.Skill).toUpperCase();
                const tecnicoInfo = [frente, skill].filter(Boolean).join(' · ');

                return {
                    ticket,
                    jcInput,
                    resolvedJc: matched.jcName,
                    tecnicoTelefono,
                    tecnicoInfo,
                    matchedOperaLog: true
                };
            }

            return {
                ticket,
                jcInput,
                resolvedJc: jcInput,
                tecnicoTelefono: '',
                tecnicoInfo: '',
                matchedOperaLog: false
            };
        });
    }

    function lookupContractorRecord(ticket, key, contractorRecordsMapRef) {
        if (contractorRecordsMapRef) {
            if (typeof contractorRecordsMapRef.get === 'function') {
                return contractorRecordsMapRef.get(key) || contractorRecordsMapRef.get(ticket) || null;
            }
            if (typeof contractorRecordsMapRef === 'object') {
                return contractorRecordsMapRef[key] || contractorRecordsMapRef[ticket] || null;
            }
        }
        const svc = getContractorService();
        if (svc && typeof svc.getContractorDataForTicket === 'function') {
            return svc.getContractorDataForTicket(ticket);
        }
        return null;
    }

    function getSapFsmInfoSafe(ticket, omsRec) {
        const svc = getContractorService();
        if (svc && typeof svc.getSapFsmAssignmentInfo === 'function') {
            return svc.getSapFsmAssignmentInfo(ticket, omsRec);
        }
        if (!omsRec || typeof omsRec !== 'object') {
            return { isAssigned: false, omsEstado: '', fsmTecnico: '', summary: '' };
        }
        const rawFsmTec = cleanVal(
            omsRec.tecnico_fsm ||
            omsRec.tecnicoFsm ||
            omsRec.Tecnico ||
            omsRec['Técnico'] ||
            omsRec.TECNICO ||
            omsRec.tecnico
        );
        const fsmTecnico = /^sin\s*asignar$/i.test(rawFsmTec) ? '' : rawFsmTec;
        const omsEstado = cleanVal(omsRec.estado || omsRec.Estados || omsRec.Estado || omsRec.WO_STATUS_NAME);
        const normEstado = omsEstado
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        const isPorFuera = normEstado.includes('por fuera') || normEstado.includes('asignado_fuera');
        const isAssigned = !isPorFuera && (
            normEstado.includes('asignad') ||
            normEstado.includes('ejecuc') ||
            normEstado.includes('escalado asignado') ||
            Boolean(fsmTecnico)
        );
        const summary = isAssigned
            ? `${omsEstado || 'Asignado'}${fsmTecnico ? ` · Técnico: ${fsmTecnico}` : ''}`
            : '';
        return { isAssigned, omsEstado, fsmTecnico, summary };
    }

    function buildOmsRecordsIndex(omsRecordsRef) {
        if (omsRecordsRef !== undefined) {
            return buildRecordIndex(omsRecordsRef);
        }
        const index = buildRecordIndex(getTdOmsRecords());
        const locIndex = buildRecordIndex(getMapLocations());
        locIndex.forEach((rec, key) => {
            if (!index.has(key)) {
                index.set(key, rec);
            }
        });
        return index;
    }

    /**
     * Detecta tickets que ya tienen un técnico asignado distinto al nuevo JC (o cuando el nuevo JC está vacío),
     * tanto en SEGUIMIENTO_CONTRATISTA (source: 'sistema') como en SAP/FSM (source: 'fsm').
     */
    function detectExcelAssignedConflicts(items, contractorRecordsMapRef, omsRecordsRef) {
        if (!Array.isArray(items) || items.length === 0) return [];
        const conflicts = [];
        const svc = getContractorService();
        const omsByKey = buildOmsRecordsIndex(omsRecordsRef);

        const isSameTech = (nameA, nameB) => {
            if (svc && typeof svc.matchTechnicianNames === 'function') {
                return Boolean(svc.matchTechnicianNames(nameA, nameB));
            }
            return normalizeNameForMatch(nameA) === normalizeNameForMatch(nameB);
        };

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item) continue;
            const ticket = cleanVal(item.ticket);
            const key = normalizeKey(ticket);
            if (!key) continue;

            const existing = lookupContractorRecord(ticket, key, contractorRecordsMapRef);
            const latest = (existing && existing.latest) ? existing.latest : existing;
            const currentTecnico = cleanVal(latest && latest.tecnico).toUpperCase();
            const currentEstado = cleanVal(latest && latest.estado).toUpperCase();
            const newTecnico = cleanVal(item.resolvedJc || item.jc || item.jcInput).toUpperCase();

            let addedSystemConflict = false;
            if (currentTecnico) {
                if (!newTecnico || !isSameTech(currentTecnico, newTecnico)) {
                    const sysConflict = {
                        ticket,
                        key,
                        currentTecnico,
                        currentEstado,
                        newTecnico
                    };
                    Object.defineProperty(sysConflict, 'source', {
                        value: 'sistema',
                        enumerable: false,
                        configurable: true,
                        writable: true
                    });
                    conflicts.push(sysConflict);
                    addedSystemConflict = true;
                }
            }

            if (!addedSystemConflict && omsByKey.has(key)) {
                const omsRec = omsByKey.get(key);
                const sapInfo = getSapFsmInfoSafe(ticket, omsRec);
                if (sapInfo && sapInfo.isAssigned) {
                    const fsmTecnico = cleanVal(sapInfo.fsmTecnico);
                    const omsEstado = cleanVal(sapInfo.omsEstado);
                    const matchesFsm = Boolean(newTecnico && fsmTecnico && isSameTech(fsmTecnico, newTecnico));
                    if (!matchesFsm) {
                        conflicts.push({
                            ticket,
                            key,
                            currentTecnico: fsmTecnico || 'Asignado en FSM (SAP)',
                            currentEstado: omsEstado || 'ASIGNADO',
                            fsmEstado: omsEstado || 'ASIGNADO',
                            newTecnico,
                            source: 'fsm'
                        });
                    }
                }
            }
        }

        return conflicts;
    }

    function buildRecordIndex(source) {
        const index = new Map();
        if (!source) return index;

        if (source instanceof Map) {
            source.forEach((val, k) => {
                if (!val) return;
                const rec = (val && val.loc) ? val.loc : val;
                const recKey = normalizeKey((rec && (rec.ticket || rec.Ticket || rec.TICKET)) || k);
                if (recKey && !index.has(recKey)) {
                    index.set(recKey, rec);
                }
            });
            return index;
        }

        if (Array.isArray(source)) {
            for (let i = 0; i < source.length; i++) {
                const rec = source[i];
                if (!rec || typeof rec !== 'object') continue;
                const recKey = normalizeKey(rec.ticket || rec.Ticket || rec.TICKET);
                if (recKey && !index.has(recKey)) {
                    index.set(recKey, rec);
                }
            }
        }

        return index;
    }

    /**
     * Construye el array de entradas para ContractorSupervisionService.saveContractorBatchLog.
     * Rechaza estados fuera de DISPATCH_ONLY_STATES (nunca permite C. CAMPO ni EJECUTADO).
     */
    function buildExcelBatchEntries(options) {
        const opts = options && typeof options === 'object' ? options : {};
        const items = Array.isArray(opts.items) ? opts.items : [];
        const estadoVal = cleanVal(opts.estado).toUpperCase();

        if (!DISPATCH_ONLY_STATES.includes(estadoVal)) {
            throw new Error(
                `Estado "${estadoVal || '(vacío)'}" no permitido en carga masiva. Solo se permiten estados de despacho: ${DISPATCH_ONLY_STATES.join(', ')}.`
            );
        }

        const assignRouteOrder = Boolean(opts.assignRouteOrder);
        const perTechCounts = new Map();

        const tdIndex = buildRecordIndex(opts.tdOmsRecordsRef !== undefined ? opts.tdOmsRecordsRef : getTdOmsRecords());
        const locIndex = buildRecordIndex(opts.mapLocationsRef !== undefined ? opts.mapLocationsRef : getMapLocations());

        const entries = [];
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item) continue;
            const ticket = cleanVal(item.ticket);
            const key = normalizeKey(ticket);
            if (!key) continue;

            const tdRec = tdIndex.get(key) || null;
            const locRec = locIndex.get(key) || null;

            const odm = pickField(tdRec, ['odm', 'ODM']) || pickField(locRec, ['odm', 'ODM']);
            const sed = pickField(tdRec, ['sed', 'SED', 'Sed']) || pickField(locRec, ['sed', 'SED', 'Sed']);
            const suministro = pickField(tdRec, ['suministro', 'Suministro', 'SUMINISTRO']) || pickField(locRec, ['suministro', 'Suministro', 'SUMINISTRO']);
            const intervalo = pickField(tdRec, ['intervalo', 'Intervalo', 'INTERVALO']) || pickField(locRec, ['intervalo', 'Intervalo', 'INTERVALO']);
            const tecnicoUpper = cleanVal(item.resolvedJc || item.jc || item.jcInput).toUpperCase();

            const entryObj = {
                ticket,
                odm,
                sed,
                suministro,
                intervalo,
                estado: estadoVal,
                tecnico: tecnicoUpper,
                tecnicoTelefono: cleanVal(item.tecnicoTelefono),
                tecnicoInfo: cleanVal(item.tecnicoInfo),
                codigo: '',
                horaRestauracion: '',
                descargo: ''
            };

            if (assignRouteOrder) {
                const techKey = normalizeNameForMatch(tecnicoUpper) || '__SIN_TECNICO__';
                const nextSeq = (perTechCounts.get(techKey) || 0) + 1;
                perTechCounts.set(techKey, nextSeq);
                entryObj.ordenRuta = nextSeq;
            }

            entries.push(entryObj);
        }

        return entries;
    }

    // -------------------------------------------------------------------------
    // UI / Modal Controller
    // -------------------------------------------------------------------------

    function setAlertMessage(message, type) {
        if (typeof document === 'undefined') return;
        const alertEl = document.getElementById('contractorExcelBulkAlert');
        if (!alertEl) return;
        if (!message) {
            alertEl.textContent = '';
            alertEl.hidden = true;
            if (alertEl.style) alertEl.style.display = '';
            alertEl.className = 'bulk-alert-box';
            return;
        }
        alertEl.textContent = message;
        alertEl.hidden = false;
        if (alertEl.style) alertEl.style.display = '';
        alertEl.className = `bulk-alert-box bulk-alert-${type || 'error'}`;
    }

    function updateEstadoChipsUi(estado) {
        const normalized = cleanVal(estado).toUpperCase();
        if (DISPATCH_ONLY_STATES.includes(normalized)) {
            _selectedEstado = normalized;
        }
        if (typeof document === 'undefined') return;
        const container = document.getElementById('contractorExcelEstadoChips');
        if (!container) return;
        const chips = container.querySelectorAll('[data-val], [data-estado]');
        chips.forEach((chip) => {
            const val = cleanVal(chip.getAttribute('data-val') || chip.getAttribute('data-estado')).toUpperCase();
            const isActive = val === _selectedEstado;
            chip.classList.toggle('active', isActive);
            chip.setAttribute('aria-pressed', String(isActive));
        });
    }

    function updateContractorExcelPreview() {
        if (typeof document === 'undefined') {
            return { parsed: [], resolved: [], conflicts: [], matchedCount: 0 };
        }

        const inputEl = document.getElementById('contractorExcelTicketsInput');
        const detectionCountEl = document.getElementById('contractorExcelDetectionCount');
        const matchedCountEl = document.getElementById('contractorExcelMatchedCount');
        const previewContainer = document.getElementById('contractorExcelBulkPreviewContainer');
        const previewSummary = document.getElementById('contractorExcelBulkPreviewSummary');
        const previewList = document.getElementById('contractorExcelBulkPreviewList');

        const rawText = inputEl ? inputEl.value : '';
        const parsed = parseContractorExcelLines(rawText);
        const resolved = resolveExcelItemsWithOperaLog(parsed, _cachedTurns);
        const conflicts = detectExcelAssignedConflicts(resolved);
        const conflictByKey = new Map(conflicts.map((c) => [c.key, c]));

        const tdIndex = buildRecordIndex(getTdOmsRecords());
        const locIndex = buildRecordIndex(getMapLocations());

        let matchedCount = 0;
        for (let i = 0; i < resolved.length; i++) {
            const k = normalizeKey(resolved[i].ticket);
            if (tdIndex.has(k) || locIndex.has(k)) {
                matchedCount++;
            }
        }

        if (detectionCountEl) {
            detectionCountEl.textContent = String(resolved.length);
        }
        if (matchedCountEl) {
            matchedCountEl.textContent = String(matchedCount);
        }

        if (previewContainer && previewList) {
            if (resolved.length === 0) {
                previewContainer.hidden = true;
                if (previewContainer.style) previewContainer.style.display = '';
                previewList.innerHTML = '';
                if (previewSummary) previewSummary.textContent = '';
            } else {
                previewContainer.hidden = false;
                if (previewContainer.style) previewContainer.style.display = '';
                const operaMatchedCount = resolved.filter((r) => r.matchedOperaLog).length;
                if (previewSummary) {
                    const parts = [
                        `${resolved.length} ticket(s)`,
                        `${matchedCount} en OMS`,
                        `${operaMatchedCount} JC en OperaLog`
                    ];
                    if (conflicts.length > 0) {
                        parts.push(`⚠️ ${conflicts.length} ya asignado(s)`);
                    }
                    previewSummary.textContent = parts.join(' · ');
                }

                previewList.innerHTML = resolved.map((item) => {
                    const key = normalizeKey(item.ticket);
                    const conflict = conflictByKey.get(key);
                    const isClosed = isTicketClosedLocked(item.ticket);
                    const inOms = tdIndex.has(key) || locIndex.has(key);
                    const jcDisplay = item.resolvedJc || 'Sin JC';

                    const badges = [];
                    if (isClosed) {
                        badges.push('<span class="excel-bulk-badge excel-bulk-badge-conflict">🔒 Cerrado (no editable)</span>');
                    }
                    if (item.matchedOperaLog) {
                        badges.push('<span class="excel-bulk-badge excel-bulk-badge-operalog">✅ OperaLog</span>');
                    }
                    if (!isClosed && conflict) {
                        if (conflict.source === 'fsm') {
                            badges.push(`<span class="excel-bulk-badge excel-bulk-badge-fsm">🔵 SAP/FSM: ${escapeHtmlSafe(conflict.currentTecnico)}</span>`);
                        } else {
                            badges.push(`<span class="excel-bulk-badge excel-bulk-badge-conflict">⚠️ Ya asignado: ${escapeHtmlSafe(conflict.currentTecnico)}</span>`);
                        }
                    }
                    if (!inOms) {
                        badges.push('<span class="excel-bulk-badge excel-bulk-badge-no-oms">Sin cruce OMS</span>');
                    }

                    return `
                        <div class="excel-bulk-preview-row">
                            <span class="excel-bulk-preview-ticket">${escapeHtmlSafe(item.ticket)}</span>
                            <span class="excel-bulk-preview-jc">${escapeHtmlSafe(jcDisplay)}</span>
                            <span class="excel-bulk-preview-badges">${badges.join(' ')}</span>
                        </div>
                    `;
                }).join('');
            }
        }

        return { parsed, resolved, conflicts, matchedCount };
    }

    function openContractorExcelBulkModal() {
        if (!canEdit()) {
            notifyUser('⚠️ No tienes permisos para registrar carga masiva de contratista.', 'warning');
            return false;
        }
        if (typeof document === 'undefined') return false;

        const overlay = document.getElementById('contractorExcelBulkModalOverlay');
        const inputEl = document.getElementById('contractorExcelTicketsInput');
        const btnSave = document.getElementById('btnSaveContractorExcelBulk');

        _selectedEstado = 'PENDIENTE';
        updateEstadoChipsUi(_selectedEstado);
        setAlertMessage('');

        if (inputEl) {
            inputEl.value = '';
        }
        if (btnSave) {
            btnSave.disabled = false;
        }

        updateContractorExcelPreview();

        const svc = getContractorService();
        if (svc && typeof svc.loadContractorOperaLogTurns === 'function') {
            Promise.resolve(svc.loadContractorOperaLogTurns(false))
                .then((res) => {
                    const rows = extractTurnsArray(res);
                    if (rows.length > 0) {
                        _cachedTurns = rows;
                        updateContractorExcelPreview();
                    }
                })
                .catch(() => {});
        }

        if (overlay) {
            overlay.hidden = false;
            overlay.style.display = 'flex';
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                ModalA11y.openModal(overlay, {
                    role: 'dialog',
                    initialFocus: inputEl || document.getElementById('btnCloseContractorExcelBulk'),
                    focusDelay: 30,
                    onClose: closeContractorExcelBulkModal
                });
            } else if (inputEl && typeof inputEl.focus === 'function') {
                setTimeout(() => inputEl.focus(), 30);
            }
        } else if (inputEl && typeof inputEl.focus === 'function') {
            setTimeout(() => inputEl.focus(), 30);
        }
        return true;
    }

    function closeContractorExcelBulkModal() {
        if (typeof document === 'undefined') return;
        const overlay = document.getElementById('contractorExcelBulkModalOverlay');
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
        setAlertMessage('');
    }

    async function executeBatchSave(itemsToSave, estadoVal, assignRouteOrder = false) {
        const svc = getContractorService();
        if (!svc || typeof svc.saveContractorBatchLog !== 'function') {
            setAlertMessage('Servicio de supervisión de contratista no disponible.', 'error');
            return { success: false };
        }

        let entries;
        try {
            entries = buildExcelBatchEntries({
                items: itemsToSave,
                estado: estadoVal,
                assignRouteOrder: Boolean(assignRouteOrder)
            });
        } catch (err) {
            setAlertMessage((err && err.message) || 'Estado no válido para carga masiva.', 'error');
            return { success: false };
        }

        if (entries.length === 0) {
            setAlertMessage('No hay tickets válidos para guardar.', 'error');
            return { success: false };
        }

        const btnSave = typeof document !== 'undefined' ? document.getElementById('btnSaveContractorExcelBulk') : null;
        const origLabel = btnSave ? btnSave.textContent : '';
        _isSaving = true;
        if (btnSave) {
            btnSave.disabled = true;
            btnSave.textContent = `Guardando (${entries.length})...`;
        }
        setAlertMessage('');

        try {
            const result = await svc.saveContractorBatchLog(entries);
            if (!result || !result.success) {
                setAlertMessage((result && result.message) || 'Error al guardar la carga masiva.', 'error');
                return result || { success: false };
            }

            closeContractorExcelBulkModal();
            const count = result.count || entries.length;
            const syncMsg = result.syncedToSheets === false ? ' (guardado local, pendiente sincronización)' : '';
            notifyUser(`✅ ${count} ticket(s) actualizados a ${estadoVal}${syncMsg}.`, 'success');
            return result;
        } catch (err) {
            setAlertMessage((err && err.message) || 'Error inesperado al guardar la carga masiva.', 'error');
            return { success: false };
        } finally {
            _isSaving = false;
            if (btnSave) {
                btnSave.disabled = false;
                if (origLabel) btnSave.textContent = origLabel;
            }
        }
    }

    function isTicketClosedLocked(ticket) {
        const svc = getContractorService();
        if (!svc) return false;
        if (typeof svc.isTicketClosedForContractor === 'function') {
            return Boolean(svc.isTicketClosedForContractor(ticket));
        }
        if (typeof svc.getContractorDataForTicket === 'function' && typeof svc.isClosureState === 'function') {
            const data = svc.getContractorDataForTicket(ticket);
            return Boolean(data && data.latest && svc.isClosureState(data.latest.estado));
        }
        return false;
    }

    async function handleSaveContractorExcelBulk() {
        if (_isSaving) return;
        setAlertMessage('');

        if (!DISPATCH_ONLY_STATES.includes(_selectedEstado)) {
            setAlertMessage('Selecciona un estado de despacho válido (PENDIENTE, EN CAMINO, EN EJECUCION, IMPEDIDO o DERIVADO).', 'error');
            return;
        }

        if (_cachedTurns.length === 0) {
            const svc = getContractorService();
            if (svc && typeof svc.loadContractorOperaLogTurns === 'function') {
                try {
                    const res = await Promise.resolve(svc.loadContractorOperaLogTurns(false));
                    const rows = extractTurnsArray(res);
                    if (rows.length > 0) _cachedTurns = rows;
                } catch (_) {}
            }
        }

        const chkAssignRoute = typeof document !== 'undefined' ? document.getElementById('chkContractorExcelAssignRoute') : null;
        const assignRouteOrder = Boolean(chkAssignRoute && chkAssignRoute.checked);

        const { resolved } = updateContractorExcelPreview();
        if (!resolved || resolved.length === 0) {
            setAlertMessage('Pega al menos un ticket válido antes de guardar.', 'error');
            return;
        }

        const closedItems = resolved.filter((item) => isTicketClosedLocked(item.ticket));
        const editableItems = resolved.filter((item) => !isTicketClosedLocked(item.ticket));
        if (editableItems.length === 0) {
            setAlertMessage('🔒 Todos los tickets pegados ya están cerrados (EJECUTADO / C. CAMPO) y no se pueden editar.', 'error');
            return;
        }
        if (closedItems.length > 0) {
            notifyUser(`🔒 Se omitieron ${closedItems.length} ticket(s) cerrados (EJECUTADO / C. CAMPO).`, 'warning');
        }

        const conflicts = detectExcelAssignedConflicts(editableItems);
        const mapBulkMgr = getMapBulkManager();
        if (conflicts.length > 0 && mapBulkMgr && typeof mapBulkMgr.showReassignConflictModal === 'function') {
            const uniqueNewJcs = Array.from(new Set(
                conflicts.map((c) => c.newTecnico).filter(Boolean)
            ));
            const targetTecnicoLabel = uniqueNewJcs.length === 1
                ? uniqueNewJcs[0]
                : (uniqueNewJcs.length > 1 ? `${uniqueNewJcs.length} JCs del Excel` : 'Sin JC');

            const conflictKeys = new Set(conflicts.map((c) => c.key));
            mapBulkMgr.showReassignConflictModal({
                conflicts,
                targetTecnico: targetTecnicoLabel,
                onSkipAssigned: () => {
                    const remaining = editableItems.filter((item) => !conflictKeys.has(normalizeKey(item.ticket)));
                    if (remaining.length === 0) {
                        notifyUser('ℹ️ Todos los tickets editables ya tenían técnico asignado. No se realizaron cambios.', 'info');
                        return;
                    }
                    executeBatchSave(remaining, _selectedEstado, assignRouteOrder);
                },
                onReassignAll: () => {
                    executeBatchSave(editableItems, _selectedEstado, assignRouteOrder);
                },
                onCancel: () => {}
            });
            return;
        }

        await executeBatchSave(editableItems, _selectedEstado, assignRouteOrder);
    }

    function syncExcelBulkButtonsVisibility() {
        const editable = canEdit();
        if (typeof document !== 'undefined') {
            const btnTdOms = document.getElementById('btnOpenBulkContractorTdOms');
            const btnTab = document.getElementById('btnOpenBulkContractorTab');
            if (btnTdOms) {
                btnTdOms.hidden = !editable;
                if (btnTdOms.style) btnTdOms.style.display = editable ? '' : 'none';
            }
            if (btnTab) {
                btnTab.hidden = !editable;
                if (btnTab.style) btnTab.style.display = '';
            }
        }
        return editable;
    }

    function initContractorExcelBulkEvents() {
        if (_domEventsInitialized || typeof document === 'undefined') return;
        _domEventsInitialized = true;

        const btnOpenTdOms = document.getElementById('btnOpenBulkContractorTdOms');
        const btnOpenTab = document.getElementById('btnOpenBulkContractorTab');
        const overlay = document.getElementById('contractorExcelBulkModalOverlay');
        const btnClose = document.getElementById('btnCloseContractorExcelBulk');
        const btnCancel = document.getElementById('btnCancelContractorExcelBulk');
        const estadoChips = document.getElementById('contractorExcelEstadoChips');
        const ticketsInput = document.getElementById('contractorExcelTicketsInput');
        const btnSave = document.getElementById('btnSaveContractorExcelBulk');

        if (btnOpenTdOms && typeof btnOpenTdOms.addEventListener === 'function') {
            btnOpenTdOms.addEventListener('click', () => openContractorExcelBulkModal());
        }
        if (btnOpenTab && typeof btnOpenTab.addEventListener === 'function') {
            btnOpenTab.addEventListener('click', () => openContractorExcelBulkModal());
        }
        if (btnClose && typeof btnClose.addEventListener === 'function') {
            btnClose.addEventListener('click', () => closeContractorExcelBulkModal());
        }
        if (btnCancel && typeof btnCancel.addEventListener === 'function') {
            btnCancel.addEventListener('click', () => closeContractorExcelBulkModal());
        }
        if (overlay && typeof overlay.addEventListener === 'function') {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) closeContractorExcelBulkModal();
            });
        }

        if (typeof document.addEventListener === 'function') {
            document.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape') return;
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.hasOpenModal === 'function' && ModalA11y.hasOpenModal()) {
                    return;
                }
                if (overlay && overlay.style.display && overlay.style.display !== 'none') {
                    closeContractorExcelBulkModal();
                }
            });
        }

        if (estadoChips && typeof estadoChips.addEventListener === 'function') {
            estadoChips.addEventListener('click', (e) => {
                const chip = e.target && e.target.closest ? e.target.closest('[data-val], [data-estado]') : null;
                if (!chip) return;
                const val = cleanVal(chip.getAttribute('data-val') || chip.getAttribute('data-estado')).toUpperCase();
                if (DISPATCH_ONLY_STATES.includes(val)) {
                    updateEstadoChipsUi(val);
                    setAlertMessage('');
                }
            });
        }

        if (ticketsInput && typeof ticketsInput.addEventListener === 'function') {
            ticketsInput.addEventListener('input', () => {
                updateContractorExcelPreview();
            });
        }

        if (btnSave && typeof btnSave.addEventListener === 'function') {
            btnSave.addEventListener('click', () => {
                handleSaveContractorExcelBulk();
            });
        }

        syncExcelBulkButtonsVisibility();
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initContractorExcelBulkEvents);
        } else {
            initContractorExcelBulkEvents();
        }
    }

    return {
        DISPATCH_ONLY_STATES,
        parseContractorExcelLines,
        resolveExcelItemsWithOperaLog,
        detectExcelAssignedConflicts,
        buildExcelBatchEntries,
        openContractorExcelBulkModal,
        closeContractorExcelBulkModal,
        updateContractorExcelPreview,
        handleSaveContractorExcelBulk,
        syncExcelBulkButtonsVisibility,
        initContractorExcelBulkEvents
    };
}));
