/**
 * assets/js/46-contratista-view.js
 * Vista dedicada de Supervisión Contratista — Registros Activos
 * Muestra únicamente los registros activos en `window.contractorRecordsMap`
 * con aislamiento estricto por empresa para usuarios contratistas y vista global para admin PLUZ.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ContratistaView = api;
        root.renderContratistaView = api.renderContratistaView;
        root.sortContratistaTable = api.sortContratistaTable;
        if (typeof window !== 'undefined' && window !== root) {
            window.ContratistaView = api;
            window.renderContratistaView = api.renderContratistaView;
            window.sortContratistaTable = api.sortContratistaTable;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    let boundOverlayEl = null;
    let boundTableBodyEl = null;
    let boundChartsGridEl = null;
    let lastVisibleEntries = [];
    let lastClosedOutsideData = { targetDate: '', list: [] };
    let activePlazoFilter = '';
    let activeWorkloadChannelFilter = 'all';
    let selectedClosureDate = '';
    let isClosedOutsideExpanded = false;
    const WORKLOAD_COLLAPSE_STORAGE_KEY = 'oms_contractor_workload_collapsed';
    let workloadCollapsedState = null;
    let currentSortCol = null;
    let currentSortDir = 'asc';
    const SIN_TECNICO_KEY = '__SIN_TECNICO__';
    const SIN_TECNICO_LABEL = 'Sin técnico asignado';

    const CAT_EN_CURSO = '__CAT_EN_CURSO__';
    const CAT_CERRADO = '__CAT_CERRADO__';
    const CAT_PENDIENTE_OMS = '__CAT_PENDIENTE_OMS__';

    const VALID_PLAZO_FILTERS = new Set(['overdue', 'warning', 'within']);
    const PLAZO_FILTER_LABELS = {
        overdue: 'Fuera de plazo',
        warning: 'Por vencer (75–99%)',
        within: 'En plazo (<75%)'
    };

    const CAT_EN_CURSO_STATES = new Set([
        'EN CAMINO',
        'EN EJECUCION',
        'EN EJECUCION (FSM)',
        'EN SITIO'
    ]);

    const EN_CURSO_STATES = new Set([
        'EN CAMINO',
        'EN EJECUCION',
        'EN EJECUCION (FSM)',
        'ASIGNADO (FSM)',
        'EN SITIO',
        'PENDIENTE',
        'IMPEDIDO'
    ]);

    const EJECUTADO_STATES = new Set([
        'EJECUTADO',
        'C. CAMPO',
        'C.CAMPO'
    ]);

    function isClosedPendingOmsSafe(row) {
        if (!row || typeof row !== 'object') return false;
        const svc = getContractorServiceSafe();
        if (svc && typeof svc.isClosedPendingOms === 'function') {
            return Boolean(svc.isClosedPendingOms(row));
        }
        return EJECUTADO_STATES.has(normalizeText(row.estado)) && row.closedOms !== true;
    }

    function normalizeText(val) {
        return String(val === null || val === undefined ? '' : val)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .toUpperCase();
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
        return String(val === null || val === undefined ? '' : val).replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function getBadgeClassSafe(status) {
        if (typeof root !== 'undefined' && typeof root.getSupervisorBadgeClass === 'function') {
            return root.getSupervisorBadgeClass(status);
        }
        if (typeof window !== 'undefined' && typeof window.getSupervisorBadgeClass === 'function') {
            return window.getSupervisorBadgeClass(status);
        }
        const s = normalizeText(status).toLowerCase();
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

    function parseFechaTimestamp(fechaStr) {
        const s = cleanVal(fechaStr);
        if (!s) return 0;
        const isoLike = s.includes('T') ? s : s.replace(' ', 'T');
        const ts = Date.parse(isoLike);
        if (!Number.isNaN(ts)) return ts;
        // Fallback para formato DD/MM/YYYY HH:mm(:ss)
        const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (m) {
            const d = new Date(
                Number(m[3]),
                Number(m[2]) - 1,
                Number(m[1]),
                Number(m[4] || 0),
                Number(m[5] || 0),
                Number(m[6] || 0)
            ).getTime();
            if (!Number.isNaN(d)) return d;
        }
        return 0;
    }

    function parseIntervalRank(val) {
        const s = cleanVal(val);
        if (!s) return null;
        const gt = s.match(/^>\s*(\d+)/);
        if (gt) return Number(gt[1]) + 0.5;
        const m = s.match(/(\d+)/);
        return m ? Number(m[1]) : null;
    }

    function sortContractorEntries(entries, sortCol, sortDir) {
        const list = Array.isArray(entries) ? [...entries] : [];
        const col = cleanVal(sortCol);
        if (!col || list.length <= 1) return list;
        const mult = sortDir === 'desc' ? -1 : 1;

        return list.sort((a, b) => {
            if (col === 'ordenRuta') {
                const ra = parseOrdenRuta(a && a.ordenRuta);
                const rb = parseOrdenRuta(b && b.ordenRuta);
                if (ra === null && rb === null) return 0;
                if (ra === null) return 1;
                if (rb === null) return -1;
                return (ra - rb) * mult;
            }
            if (col === 'fecha') {
                const ta = parseFechaTimestamp(a && a.fecha);
                const tb = parseFechaTimestamp(b && b.fecha);
                if (!ta && !tb) return 0;
                if (!ta) return 1;
                if (!tb) return -1;
                return (ta - tb) * mult;
            }
            if (col === 'intervalo') {
                const ia = cleanVal(a && a.intervalo);
                const ib = cleanVal(b && b.intervalo);
                if (!ia && !ib) return 0;
                if (!ia) return 1;
                if (!ib) return -1;
                const sortIntFn = (typeof sortIntervals === 'function')
                    ? sortIntervals
                    : (typeof window !== 'undefined' && typeof window.sortIntervals === 'function' ? window.sortIntervals : null);
                if (sortIntFn) {
                    return sortIntFn(ia, ib) * mult;
                }
                const ra = parseIntervalRank(ia);
                const rb = parseIntervalRank(ib);
                if (ra !== null && rb !== null && ra !== rb) return (ra - rb) * mult;
                return ia.localeCompare(ib, 'es', { numeric: true, sensitivity: 'base' }) * mult;
            }

            const va = cleanVal(a && a[col]);
            const vb = cleanVal(b && b[col]);
            if (!va && !vb) return 0;
            if (!va) return 1;
            if (!vb) return -1;
            return va.localeCompare(vb, 'es', { numeric: true, sensitivity: 'base' }) * mult;
        });
    }

    function updateContratistaSortHeaders() {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
        const headers = document.querySelectorAll('#contratistaTable th[data-contr-sort]');
        headers.forEach(th => {
            const key = th.getAttribute('data-contr-sort');
            const label = th.getAttribute('data-label') || th.textContent.trim();
            const target = (typeof th.querySelector === 'function' && th.querySelector('.td-sort-btn')) || th;
            if (key === currentSortCol) {
                const icon = currentSortDir === 'asc' ? '▲' : '▼';
                target.innerHTML = `${escapeHtmlSafe(label)} <span class="td-sort-icon td-sort-icon--active" aria-hidden="true">${icon}</span>`;
                th.setAttribute('aria-sort', currentSortDir === 'asc' ? 'ascending' : 'descending');
            } else {
                target.innerHTML = `${escapeHtmlSafe(label)} <span class="td-sort-icon" aria-hidden="true">↕</span>`;
                th.setAttribute('aria-sort', 'none');
            }
        });
    }

    function sortContratistaTable(colKey) {
        const key = cleanVal(colKey);
        if (!key) return;
        if (currentSortCol === key) {
            currentSortDir = currentSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            currentSortCol = key;
            currentSortDir = 'asc';
        }
        updateContratistaSortHeaders();
        renderContratistaView();
    }

    function getActivePlazoFilter() {
        return activePlazoFilter;
    }

    function setActivePlazoFilter(val) {
        const norm = String(val === null || val === undefined ? '' : val).trim().toLowerCase();
        activePlazoFilter = VALID_PLAZO_FILTERS.has(norm) ? norm : '';
        return activePlazoFilter;
    }

    /**
     * Parsea ordenRuta devolviendo entero positivo >= 1 o null.
     */
    function parseOrdenRuta(val) {
        if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
        const str = typeof val === 'string' ? val.trim() : String(val);
        if (!str) return null;
        const num = Number(str);
        if (!Number.isFinite(num) || num < 1) return null;
        return Math.floor(num);
    }

    /**
     * Reordena un ticket (-1 o +1) dentro de las entradas visibles (acotado al mismo técnico si aplica)
     * y devuelve el arreglo de actualizaciones [{ ticket, ordenRuta }] numerado secuencialmente 1..K.
     */
    function reorderContractorRouteEntries(entries, ticket, direction) {
        const list = Array.isArray(entries) ? entries : [];
        const targetTicket = cleanVal(ticket).toUpperCase();
        const dir = direction === 'up' || Number(direction) < 0
            ? -1
            : (direction === 'down' || Number(direction) > 0 ? 1 : 0);
        if (!list.length || !targetTicket || dir === 0) return [];

        const targetRow = list.find(r => r && cleanVal(r.ticket).toUpperCase() === targetTicket);
        if (!targetRow) return [];

        const targetTech = normalizeText(cleanVal(targetRow.tecnico));
        const scoped = targetTech
            ? list.filter(r => r && cleanVal(r.ticket) && normalizeText(cleanVal(r.tecnico)) === targetTech)
            : list.filter(r => Boolean(r && cleanVal(r.ticket)));

        const ordered = scoped
            .map((item, origIdx) => ({ item, origIdx }))
            .sort((a, b) => {
                const ra = parseOrdenRuta(a.item.ordenRuta);
                const rb = parseOrdenRuta(b.item.ordenRuta);
                if (ra !== null && rb !== null) {
                    if (ra !== rb) return ra - rb;
                    return a.origIdx - b.origIdx;
                }
                if (ra !== null && rb === null) return -1;
                if (ra === null && rb !== null) return 1;
                return a.origIdx - b.origIdx;
            })
            .map(x => x.item);

        const idx = ordered.findIndex(r => cleanVal(r.ticket).toUpperCase() === targetTicket);
        const newIdx = idx + dir;
        if (idx === -1 || newIdx < 0 || newIdx >= ordered.length) return [];

        const temp = ordered[idx];
        ordered[idx] = ordered[newIdx];
        ordered[newIdx] = temp;

        return ordered.map((r, i) => ({
            ticket: cleanVal(r.ticket),
            ordenRuta: i + 1
        }));
    }

    /**
     * Resuelve el bucket de plazo SLA ('overdue' | 'warning' | 'within' | '') para un ticket
     * consultando primero `tdOmsRecords` y luego `mapLocations`.
     */
    function resolveDeadlineBucketForTicket(ticket, tdOmsRecordsRef, mapLocationsRef) {
        const target = cleanVal(ticket).toUpperCase();
        if (!target) return '';

        const tdOmsRecords = Array.isArray(tdOmsRecordsRef)
            ? tdOmsRecordsRef
            : (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)
                ? window.tdOmsRecords
                : (root && Array.isArray(root.tdOmsRecords) ? root.tdOmsRecords : []));

        const mapLocations = Array.isArray(mapLocationsRef)
            ? mapLocationsRef
            : (typeof window !== 'undefined' && Array.isArray(window.mapLocations)
                ? window.mapLocations
                : (root && Array.isArray(root.mapLocations) ? root.mapLocations : []));

        const extractPct = (rec) => {
            if (!rec || typeof rec !== 'object' || !rec.sla || typeof rec.sla !== 'object') return NaN;
            const raw = rec.sla.pct;
            if (raw === null || raw === undefined || raw === '') return NaN;
            return Number(raw);
        };

        const tdMatch = tdOmsRecords.find(item => extractTicketIdFromSource(item).toUpperCase() === target) || null;
        let pct = extractPct(tdMatch);
        if (!Number.isFinite(pct)) {
            const locMatch = mapLocations.find(item => extractTicketIdFromSource(item).toUpperCase() === target) || null;
            pct = extractPct(locMatch);
        }

        if (!Number.isFinite(pct)) return '';
        if (pct >= 100) return 'overdue';
        if (pct >= 75) return 'warning';
        return 'within';
    }

    /**
     * Filtra los registros OMS de empresa aplicando aislamiento estricto por contratista.
     */
    function getScopedCompanyOmsRecords({
        tdOmsRecordsRef,
        role = '',
        assignedContractor = '',
        empresaFilter = ''
    } = {}) {
        const source = Array.isArray(tdOmsRecordsRef)
            ? tdOmsRecordsRef
            : (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)
                ? window.tdOmsRecords
                : (root && Array.isArray(root.tdOmsRecords) ? root.tdOmsRecords : []));

        const normRole = String(role || '').trim().toLowerCase();
        const isAdmin = normRole === 'admin';
        const normAssigned = normalizeText(assignedContractor);
        const normEmpresa = normalizeText(empresaFilter);

        if (!isAdmin) {
            if (!normAssigned || normAssigned === '*') return [];
            return source.filter(rec => rec && typeof rec === 'object' && normalizeText(rec.empresa) === normAssigned);
        }

        if (normEmpresa && normEmpresa !== 'ALL') {
            return source.filter(rec => rec && typeof rec === 'object' && normalizeText(rec.empresa) === normEmpresa);
        }

        return source.filter(rec => rec && typeof rec === 'object');
    }

    function normalizeTechNameTokensFallback(name) {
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

    function matchTechnicianNamesFallback(nameA, nameB) {
        const tokensA = normalizeTechNameTokensFallback(nameA);
        const tokensB = normalizeTechNameTokensFallback(nameB);
        if (tokensA.length === 0 || tokensB.length === 0) return false;
        if (tokensA.join(' ') === tokensB.join(' ')) return true;

        const setA = new Set(tokensA);
        const setB = new Set(tokensB);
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

        const smaller = setA.size <= setB.size ? setA : setB;
        const larger = setA.size <= setB.size ? setB : setA;
        if (smaller.size >= 2) {
            let allInLarger = true;
            for (const tok of smaller) {
                if (!larger.has(tok)) {
                    allInLarger = false;
                    break;
                }
            }
            if (allInLarger) return true;

            // Regla 4: soporte para iniciales abreviadas (1-3 letras) en cualquiera de los dos lados
            // (ej. "Romario R." o "Romario Ram." <-> "ROMARIO RAMIREZ" o "ROMARIO RAMIREZ LOPEZ")
            const matchesWithInitials = (shortArr, longArr) => {
                const used = new Set();
                const remaining = [];
                let fullMatches = 0;
                for (let i = 0; i < shortArr.length; i++) {
                    const tok = shortArr[i];
                    if (tok.length >= 2) {
                        const idx = longArr.findIndex((lt, li) => !used.has(li) && lt === tok);
                        if (idx !== -1) {
                            used.add(idx);
                            fullMatches += 1;
                            continue;
                        }
                    }
                    remaining.push(tok);
                }
                if (fullMatches < 1) return false;
                for (let i = 0; i < remaining.length; i++) {
                    const tok = remaining[i];
                    if (tok.length < 1 || tok.length > 3) return false;
                    const idx = longArr.findIndex((lt, li) => !used.has(li) && lt.startsWith(tok));
                    if (idx === -1) return false;
                    used.add(idx);
                }
                return true;
            };

            const arrA = Array.from(setA);
            const arrB = Array.from(setB);
            if (matchesWithInitials(arrA, arrB) || matchesWithInitials(arrB, arrA)) {
                return true;
            }
        }
        return false;
    }

    function getTodayLimaDateStr() {
        try {
            const formatted = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Lima',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).format(new Date());
            if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) return formatted;
        } catch (_) {
            // fallback below
        }
        const d = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    function normalizeDateToYmd(raw) {
        if (!raw) return '';
        if (raw instanceof Date) {
            if (Number.isNaN(raw.getTime())) return '';
            const pad = n => String(n).padStart(2, '0');
            return `${raw.getFullYear()}-${pad(raw.getMonth() + 1)}-${pad(raw.getDate())}`;
        }
        const s = cleanVal(raw);
        if (!s) return '';
        const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (isoMatch) {
            const y = isoMatch[1];
            const m = String(Number(isoMatch[2])).padStart(2, '0');
            const d = String(Number(isoMatch[3])).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }
        const latMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
        if (latMatch) {
            const d = String(Number(latMatch[1])).padStart(2, '0');
            const m = String(Number(latMatch[2])).padStart(2, '0');
            const y = latMatch[3];
            return `${y}-${m}-${d}`;
        }
        return '';
    }

    function extractRowField(row, keys) {
        if (!row || typeof row !== 'object') return '';
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
                return cleanVal(row[k]);
            }
        }
        return '';
    }

    function extractCierreOmsDateYmd(row) {
        if (!row || typeof row !== 'object') return '';
        const todayLima = getTodayLimaDateStr();
        const restCandidates = [
            row.Hora_Restauracion,
            row.horaRestauracion,
            row.hora_restauracion
        ];
        for (let i = 0; i < restCandidates.length; i++) {
            const ymd = normalizeDateToYmd(restCandidates[i]);
            if (ymd && ymd >= '2020-01-01' && ymd <= todayLima) return ymd;
        }
        const fallbackCandidates = [
            row.Fecha_Registro,
            row.fecha_registro,
            row.Fecha_Hora,
            row.fecha_hora,
            row.Fecha,
            row.fecha
        ];
        for (let i = 0; i < fallbackCandidates.length; i++) {
            const ymd = normalizeDateToYmd(fallbackCandidates[i]);
            if (ymd) return ymd;
        }
        for (let i = 0; i < restCandidates.length; i++) {
            const ymd = normalizeDateToYmd(restCandidates[i]);
            if (ymd) return ymd;
        }
        return '';
    }

    function extractTecnicosRowDateYmd(row) {
        if (!row || typeof row !== 'object') return '';
        const candidates = [
            row['día'],
            row.dia,
            row.Dia,
            row.Fecha,
            row.fecha,
            row['Último trabajo'],
            row['Primer trabajo'],
            row.Hora_Restauracion,
            row.horaRestauracion
        ];
        for (let i = 0; i < candidates.length; i++) {
            const ymd = normalizeDateToYmd(candidates[i]);
            if (ymd) return ymd;
        }
        return '';
    }

    function parseTecnicosRowTickets(row) {
        if (!row || typeof row !== 'object') return [];
        const rawDetail = row.Tickets_Detalle || row.tickets_detalle || row.tickets;
        if (Array.isArray(rawDetail)) {
            return rawDetail.map(item => {
                if (typeof item === 'string') return cleanVal(item).toUpperCase();
                return extractTicketIdFromSource(item).toUpperCase();
            }).filter(Boolean);
        }
        if (typeof rawDetail === 'string' && rawDetail.trim()) {
            try {
                const parsed = JSON.parse(rawDetail);
                if (Array.isArray(parsed)) {
                    return parsed.map(item => {
                        if (typeof item === 'string') return cleanVal(item).toUpperCase();
                        return extractTicketIdFromSource(item).toUpperCase();
                    }).filter(Boolean);
                }
            } catch (_) {
                // ignore malformed JSON
            }
        }
        const singleTicket = extractTicketIdFromSource(row).toUpperCase();
        return singleTicket ? [singleTicket] : [];
    }

    function classifyOmsFsmStatus(rawEstado) {
        const norm = String(rawEstado === null || rawEstado === undefined ? '' : rawEstado)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
        if (!norm) return '';
        if (norm.includes('por fuera') || norm.includes('asignado_fuera')) return '';
        if (norm.includes('ejecuc')) return 'ejecucion';
        if (norm.includes('asignad')) return 'asignado';
        return '';
    }

    function extractOmsFsmTechName(rec) {
        if (!rec || typeof rec !== 'object') return '';
        return cleanVal(
            rec.tecnico_fsm
            || rec.tecnicoFsm
            || rec.Tecnico
            || rec['Técnico']
            || rec.TECNICO
            || rec.tecnico
            || ''
        );
    }

    function extractOmsEstadoRaw(rec) {
        if (!rec || typeof rec !== 'object') return '';
        return cleanVal(rec.estado || rec.Estados || rec.Estado || rec.WO_STATUS_NAME || '');
    }

    function resolveCanonicalOperaLogNameSafe(sapName, candidatesOverride, svcOverride) {
        const cleanedSap = cleanVal(sapName).toUpperCase();
        if (!cleanedSap) {
            return { matched: false, canonicalName: '', telefono: '', info: '' };
        }
        const svc = svcOverride || getContractorServiceSafe();
        if (svc && typeof svc.resolveCanonicalOperaLogName === 'function') {
            const res = svc.resolveCanonicalOperaLogName(cleanedSap, candidatesOverride);
            if (res && typeof res === 'object') {
                return {
                    matched: Boolean(res.matched),
                    canonicalName: cleanVal(res.canonicalName || cleanedSap).toUpperCase(),
                    telefono: cleanVal(res.telefono),
                    info: cleanVal(res.info)
                };
            }
        }

        const candidates = Array.isArray(candidatesOverride) ? candidatesOverride : [];
        const match = candidates.find(c => {
            if (!c || typeof c !== 'object') return false;
            const cName = cleanVal(c.nombres || c.nombre || c.tecnico || '');
            return cName && matchTechnicianNamesFallback(cleanedSap, cName);
        });
        if (!match) {
            return { matched: false, canonicalName: cleanedSap, telefono: '', info: '' };
        }
        const frente = cleanVal(match.frente).toUpperCase();
        const skill = cleanVal(match.skill).toUpperCase();
        const info = cleanVal(match.info) || [frente, skill].filter(Boolean).join(' · ');
        return {
            matched: true,
            canonicalName: cleanVal(match.nombres || match.nombre || match.tecnico).toUpperCase(),
            telefono: cleanVal(match.celular || match.telefono || ''),
            info
        };
    }

    function evaluateFsmDiscrepancySafe(ticket, contractorTecnico, omsRec, svcOverride) {
        const svc = svcOverride || getContractorServiceSafe();
        if (svc && typeof svc.evaluateFsmTechnicianDiscrepancy === 'function') {
            const res = svc.evaluateFsmTechnicianDiscrepancy(ticket, contractorTecnico, omsRec);
            if (res && typeof res === 'object') {
                return {
                    hasFsmAssignment: Boolean(res.hasFsmAssignment),
                    fsmEstado: cleanVal(res.fsmEstado || res.omsEstado || ''),
                    fsmTecnico: cleanVal(res.fsmTecnico || ''),
                    isSameTech: Boolean(res.isSameTech),
                    hasDiscrepancy: Boolean(res.hasDiscrepancy)
                };
            }
        }

        const fsmTecnico = extractOmsFsmTechName(omsRec);
        const fsmEstado = extractOmsEstadoRaw(omsRec);
        const statusClass = classifyOmsFsmStatus(fsmEstado);
        const hasFsmAssignment = Boolean(fsmTecnico) || statusClass === 'asignado' || statusClass === 'ejecucion';
        const cleanContr = cleanVal(contractorTecnico);
        let isSameTech = false;
        let hasDiscrepancy = false;
        if (hasFsmAssignment && fsmTecnico && cleanContr) {
            isSameTech = matchTechnicianNamesFallback(fsmTecnico, cleanContr);
            hasDiscrepancy = !isSameTech;
        }
        return {
            hasFsmAssignment,
            fsmEstado,
            fsmTecnico,
            isSameTech,
            hasDiscrepancy
        };
    }

    function matchesCompanyIsolation(empresa, isAdmin, normAssigned, normEmpresa) {
        const rowEmpresa = normalizeText(empresa);
        if (!isAdmin) {
            if (!normAssigned || normAssigned === '*') return false;
            return rowEmpresa === normAssigned;
        }
        if (normEmpresa && normEmpresa !== 'ALL') {
            return rowEmpresa === normEmpresa;
        }
        return true;
    }

    /**
     * Unifica las entradas activas de `recordsMap` (fuente 'sistema') con tickets OMS/FSM
     * en estado 'Asignado' o 'En Ejecución' (fuente 'fsm') sin duplicar tickets existentes,
     * resolviendo nombres canónicos de OperaLog y marcando discrepancias de técnico FSM.
     */
    function buildUnifiedContractorEntries(recordsMap, omsRecords = [], options = {}) {
        const opts = options && typeof options === 'object' ? options : {};
        const normRole = String(opts.role || '').trim().toLowerCase();
        const isAdmin = normRole === 'admin';
        const normAssigned = normalizeText(opts.assignedContractor);
        const normEmpresa = normalizeText(opts.empresaFilter);
        const svc = opts.service || getContractorServiceSafe();
        const candidatesOverride = Array.isArray(opts.operaLogCandidates) ? opts.operaLogCandidates : undefined;

        const omsList = Array.isArray(omsRecords) ? omsRecords : [];
        const omsByTicket = new Map();
        for (let i = 0; i < omsList.length; i++) {
            const rec = omsList[i];
            if (!rec || typeof rec !== 'object') continue;
            const tkKey = extractTicketIdFromSource(rec).toUpperCase();
            if (tkKey && !omsByTicket.has(tkKey)) {
                omsByTicket.set(tkKey, rec);
            }
        }

        const unified = [];
        const seenTickets = new Set();

        if (recordsMap && typeof recordsMap.values === 'function') {
            for (const rec of recordsMap.values()) {
                const latest = rec && rec.latest ? rec.latest : null;
                if (!latest || typeof latest !== 'object') continue;

                const tkKey = cleanVal(latest.ticket).toUpperCase();
                if (tkKey) seenTickets.add(tkKey);

                if (!matchesCompanyIsolation(latest.empresa, isAdmin, normAssigned, normEmpresa)) continue;

                const matchedOms = tkKey ? (omsByTicket.get(tkKey) || null) : null;
                let fsmMismatch = false;
                let fsmTecnico = '';
                let fsmEstado = '';
                if (matchedOms) {
                    const disc = evaluateFsmDiscrepancySafe(latest.ticket, latest.tecnico, matchedOms, svc);
                    fsmMismatch = Boolean(disc.hasDiscrepancy);
                    fsmTecnico = disc.fsmTecnico || '';
                    fsmEstado = disc.fsmEstado || '';
                }

                unified.push(Object.assign({}, latest, {
                    source: 'sistema',
                    fsmMismatch,
                    fsmTecnico,
                    fsmEstado
                }));
            }
        }

        for (let i = 0; i < omsList.length; i++) {
            const rec = omsList[i];
            if (!rec || typeof rec !== 'object') continue;

            const ticket = extractTicketIdFromSource(rec);
            const tkKey = ticket.toUpperCase();
            if (!tkKey || seenTickets.has(tkKey)) continue;

            const statusClass = classifyOmsFsmStatus(extractOmsEstadoRaw(rec));
            if (statusClass !== 'asignado' && statusClass !== 'ejecucion') continue;

            const recEmpresa = cleanVal(rec.empresa || rec.Empresa || rec.contratista || '').toUpperCase();
            if (!matchesCompanyIsolation(recEmpresa, isAdmin, normAssigned, normEmpresa)) continue;

            seenTickets.add(tkKey);

            const rawFsmTech = extractOmsFsmTechName(rec);
            const resolved = resolveCanonicalOperaLogNameSafe(rawFsmTech, candidatesOverride, svc);
            const isExec = statusClass === 'ejecucion';

            unified.push({
                source: 'fsm',
                ticket,
                odm: cleanVal(rec.odm || rec.ODM || rec.nro_odm || ''),
                empresa: recEmpresa,
                estado: isExec ? 'EN EJECUCION (FSM)' : 'ASIGNADO (FSM)',
                tecnico: resolved.canonicalName || rawFsmTech.toUpperCase(),
                tecnicoTelefono: resolved.telefono || '',
                tecnicoInfo: resolved.info || '',
                sed: cleanVal(rec.sed || rec.SED || ''),
                suministro: cleanVal(rec.suministro || rec.Suministro || ''),
                intervalo: cleanVal(rec.intervalo || rec.Intervalo || ''),
                fecha: cleanVal(rec.fecha_inicio || rec.fechaInicio || rec.fecha || ''),
                codigo: '',
                horaRestauracion: '',
                descargo: '',
                usuario: 'SAP/FSM',
                fsmMismatch: false,
                fsmTecnico: rawFsmTech,
                fsmEstado: extractOmsEstadoRaw(rec)
            });
        }

        return unified;
    }

    /**
     * Extrae y filtra los registros activos visibles desde `recordsMap` unificados con FSM.
     * Función pura para facilitar pruebas unitarias y reutilización.
     */
    function getVisibleContractorEntries({
        recordsMap,
        role = '',
        assignedContractor = '',
        estadoFilter = '',
        tecnicoFilter = '',
        plazoFilter = '',
        empresaFilter = '',
        query = '',
        tdOmsRecords,
        tdOmsRecordsRef,
        mapLocationsRef,
        operaLogCandidates,
        service
    } = {}) {
        const omsSource = Array.isArray(tdOmsRecords)
            ? tdOmsRecords
            : (Array.isArray(tdOmsRecordsRef)
                ? tdOmsRecordsRef
                : (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)
                    ? window.tdOmsRecords
                    : (root && Array.isArray(root.tdOmsRecords) ? root.tdOmsRecords : [])));

        const hasValidMap = Boolean(recordsMap && typeof recordsMap.values === 'function');
        if (!hasValidMap && omsSource.length === 0) return [];

        const rawEstadoFilter = String(estadoFilter === null || estadoFilter === undefined ? '' : estadoFilter).trim();
        const normEstado = normalizeText(rawEstadoFilter);
        const rawTecnicoFilter = String(tecnicoFilter === null || tecnicoFilter === undefined ? '' : tecnicoFilter).trim();
        const isSinTecnicoFilter = rawTecnicoFilter === SIN_TECNICO_KEY;
        const normTecnico = isSinTecnicoFilter ? '' : normalizeText(rawTecnicoFilter);
        const normPlazo = String(plazoFilter === null || plazoFilter === undefined ? '' : plazoFilter).trim().toLowerCase();
        const hasPlazoFilter = VALID_PLAZO_FILTERS.has(normPlazo);
        const normQuery = normalizeText(query);

        const unified = buildUnifiedContractorEntries(
            hasValidMap ? recordsMap : new Map(),
            omsSource,
            {
                role,
                assignedContractor,
                empresaFilter,
                operaLogCandidates,
                service
            }
        );

        const entries = [];
        for (let i = 0; i < unified.length; i++) {
            const latest = unified[i];
            if (!latest || typeof latest !== 'object') continue;

            if (rawEstadoFilter && normEstado && normEstado !== 'ALL') {
                const st = normalizeText(latest.estado);
                if (rawEstadoFilter === CAT_EN_CURSO || normEstado === 'EN_CURSO' || normEstado === 'EN CURSO') {
                    if (!CAT_EN_CURSO_STATES.has(st)) continue;
                } else if (rawEstadoFilter === CAT_PENDIENTE_OMS || normEstado === 'PENDIENTE_OMS') {
                    if (!isClosedPendingOmsSafe(latest)) continue;
                } else if (rawEstadoFilter === CAT_CERRADO || normEstado === 'CERRADO') {
                    if (!EJECUTADO_STATES.has(st)) continue;
                } else if (st !== normEstado) {
                    continue;
                }
            }

            if (isSinTecnicoFilter) {
                if (cleanVal(latest.tecnico) !== '') continue;
            } else if (normTecnico && normTecnico !== 'ALL') {
                if (normalizeText(cleanVal(latest.tecnico)) !== normTecnico) continue;
            }

            if (hasPlazoFilter) {
                if (resolveDeadlineBucketForTicket(latest.ticket, omsSource, mapLocationsRef) !== normPlazo) continue;
            }

            if (normQuery) {
                const haystack = normalizeText([
                    latest.ticket,
                    latest.odm,
                    latest.tecnico,
                    latest.fsmTecnico,
                    latest.tecnicoTelefono,
                    latest.tecnicoInfo,
                    latest.codigo,
                    latest.descargo,
                    latest.sed,
                    latest.suministro
                ].filter(Boolean).join(' '));
                if (!haystack.includes(normQuery)) continue;
            }

            entries.push(latest);
        }

        entries.sort((a, b) => {
            const ra = parseOrdenRuta(a.ordenRuta);
            const rb = parseOrdenRuta(b.ordenRuta);
            if (ra !== null && rb !== null) {
                if (ra !== rb) return ra - rb;
                const tecCmp = normalizeText(cleanVal(a.tecnico)).localeCompare(normalizeText(cleanVal(b.tecnico)));
                if (tecCmp !== 0) return tecCmp;
            } else if (ra !== null && rb === null) {
                return -1;
            } else if (ra === null && rb !== null) {
                return 1;
            }
            const diff = parseFechaTimestamp(b.fecha) - parseFechaTimestamp(a.fecha);
            if (diff !== 0) return diff;
            return String(b.fecha || '').localeCompare(String(a.fecha || ''));
        });

        return entries;
    }

    /**
     * Calcula los 4 KPIs operativos de la vista Contratista.
     */
    function computeContractorKpis(entries) {
        const list = Array.isArray(entries) ? entries : [];
        let enCurso = 0;
        let ejecutados = 0;
        let conDescargo = 0;

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row) continue;
            const st = normalizeText(row.estado);
            if (EN_CURSO_STATES.has(st)) enCurso++;
            if (EJECUTADO_STATES.has(st)) ejecutados++;
            if (cleanVal(row.codigo) && cleanVal(row.descargo)) conDescargo++;
        }

        return {
            total: list.length,
            enCurso,
            ejecutados,
            conDescargo
        };
    }

    /**
     * Agrupa la carga de tickets por técnico (JC) con desglose operativo,
     * clasificación por canal (FSM vs. Fuera de Campo) y cierres diarios
     * desde `CIERRE_OMS` y `SEGUIMIENTO_TECNICOS`, deduplicando por Ticket.
     */
    function computeContractorTechWorkload(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        const opts = options && typeof options === 'object' ? options : {};
        const svc = opts.service || getContractorServiceSafe();
        const candidatesOverride = Array.isArray(opts.operaLogCandidates) ? opts.operaLogCandidates : undefined;

        const hasExplicitCierre = Object.prototype.hasOwnProperty.call(opts, 'cierreOmsRows');
        const hasExplicitTecnicos = Object.prototype.hasOwnProperty.call(opts, 'tecnicosRecords');

        const rawCierreOms = hasExplicitCierre
            ? (Array.isArray(opts.cierreOmsRows) ? opts.cierreOmsRows : [])
            : (typeof window !== 'undefined' && Array.isArray(window.contractorCierreOmsRecords)
                ? window.contractorCierreOmsRecords
                : (root && Array.isArray(root.contractorCierreOmsRecords) ? root.contractorCierreOmsRecords : []));

        const rawTecnicos = hasExplicitTecnicos
            ? (Array.isArray(opts.tecnicosRecords) ? opts.tecnicosRecords : [])
            : (typeof window !== 'undefined' && Array.isArray(window.tecnicosRecords)
                ? window.tecnicosRecords
                : (root && Array.isArray(root.tecnicosRecords) ? root.tecnicosRecords : []));

        const storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
        const hasRoleOpt = opts.role !== undefined && opts.role !== null && String(opts.role).trim() !== '';
        const resolvedRole = hasRoleOpt
            ? String(opts.role).trim().toLowerCase()
            : String(storage ? (storage.getItem('oms_user_role') || '') : '').trim().toLowerCase();
        const resolvedAssigned = opts.assignedContractor !== undefined
            ? String(opts.assignedContractor || '').trim()
            : String(storage ? (storage.getItem('oms_assigned_contractor') || '') : '').trim();
        const resolvedEmpresaFilter = opts.empresaFilter !== undefined ? String(opts.empresaFilter || '').trim() : '';

        const shouldIsolate = Boolean(resolvedRole) || Boolean(resolvedEmpresaFilter);
        const isAdmin = resolvedRole === 'admin';
        const normAssigned = normalizeText(resolvedAssigned);
        const normEmpresa = normalizeText(resolvedEmpresaFilter);

        const filterRowByCompany = (row) => {
            if (!row || typeof row !== 'object') return false;
            if (!shouldIsolate) return true;
            const emp = extractRowField(row, ['Empresa', 'empresa', 'Contratista', 'CONTRATISTA', 'contratista', 'Pto.tbjo.responsable']);
            if (!resolvedRole) {
                return !normEmpresa || normEmpresa === 'ALL' || normalizeText(emp) === normEmpresa;
            }
            return matchesCompanyIsolation(emp, isAdmin, normAssigned, normEmpresa);
        };

        const scopedCierreOms = rawCierreOms.filter(filterRowByCompany);
        const scopedTecnicos = rawTecnicos.filter(filterRowByCompany);

        // Resolver fecha objetivo (targetDate explícita, o hoy Lima si existe, o último día disponible)
        const availDateSet = new Set();
        for (let i = 0; i < scopedCierreOms.length; i++) {
            const d = extractCierreOmsDateYmd(scopedCierreOms[i]);
            if (d) availDateSet.add(d);
        }
        for (let i = 0; i < scopedTecnicos.length; i++) {
            const d = extractTecnicosRowDateYmd(scopedTecnicos[i]);
            if (d) availDateSet.add(d);
        }
        const todayLima = getTodayLimaDateStr();
        const availDates = Array.from(availDateSet)
            .filter(d => d <= todayLima)
            .sort((a, b) => b.localeCompare(a));
        const explicitDate = normalizeDateToYmd(opts.targetDate);
        const targetDate = explicitDate
            || (availDates.includes(todayLima) ? todayLima : (availDates[0] || todayLima));

        const groups = new Map();

        const createBucket = (key, displayName, telefono, info) => ({
            key,
            tecnico: displayName,
            channel: 'outside',
            total: 0,
            activeTotal: 0,
            pendiente: 0,
            enCurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0,
            pendienteOms: 0,
            cerradosOmsHoy: 0,
            cerradosFsmHoy: 0,
            totalCerradosHoy: 0,
            telefono: telefono || '',
            info: info || '',
            _seenActiveTickets: new Set(),
            _seenCierreOmsTickets: new Set(),
            _seenFsmClosedTickets: new Set()
        });

        const getOrMergeBucket = (rawName, hintTel, hintInfo) => {
            const cleaned = cleanVal(rawName);
            if (!cleaned) {
                let sinBucket = groups.get(SIN_TECNICO_KEY);
                if (!sinBucket) {
                    sinBucket = createBucket(SIN_TECNICO_KEY, SIN_TECNICO_LABEL, '', '');
                    groups.set(SIN_TECNICO_KEY, sinBucket);
                }
                return sinBucket;
            }

            const resolved = resolveCanonicalOperaLogNameSafe(cleaned, candidatesOverride, svc);
            const canonicalKey = cleanVal(resolved.canonicalName || cleaned).toUpperCase();
            const displayName = resolved.matched ? canonicalKey : cleaned;
            const resolvedTel = cleanVal(hintTel || resolved.telefono);
            const resolvedInfo = cleanVal(hintInfo || resolved.info);

            let bucket = groups.get(canonicalKey);
            if (!bucket) {
                // Buscar coincidencia flexible con buckets existentes (ej. "Romario R." <-> "ROMARIO RAMIREZ")
                for (const [existingKey, existingBucket] of groups.entries()) {
                    if (existingKey === SIN_TECNICO_KEY) continue;
                    if (matchTechnicianNamesFallback(canonicalKey, existingKey)) {
                        bucket = existingBucket;
                        // Preferir el nombre más completo/canónico como clave y etiqueta visible
                        if (resolved.matched || canonicalKey.length > existingKey.length) {
                            groups.delete(existingKey);
                            bucket.key = canonicalKey;
                            bucket.tecnico = resolved.matched ? canonicalKey : (canonicalKey.length > existingBucket.tecnico.length ? displayName : existingBucket.tecnico);
                            groups.set(canonicalKey, bucket);
                        }
                        break;
                    }
                }
            }

            if (!bucket) {
                bucket = createBucket(canonicalKey, displayName, resolvedTel, resolvedInfo);
                groups.set(canonicalKey, bucket);
            } else {
                if (!bucket.telefono && resolvedTel) bucket.telefono = resolvedTel;
                if (!bucket.info && resolvedInfo) bucket.info = resolvedInfo;
            }

            return bucket;
        };

        // 1. Procesar entradas activas (SEGUIMIENTO_CONTRATISTA + FSM activas)
        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row || typeof row !== 'object') continue;

            const rawName = cleanVal(row.tecnico);
            const bucket = getOrMergeBucket(rawName, row.tecnicoTelefono, row.tecnicoInfo);

            const tkKey = extractTicketIdFromSource(row).toUpperCase();
            if (tkKey) bucket._seenActiveTickets.add(tkKey);

            bucket.activeTotal += 1;
            bucket.total += 1;

            const st = normalizeText(row.estado);
            if (st === 'PENDIENTE' || st === 'ASIGNADO (FSM)') {
                bucket.pendiente += 1;
            } else if (CAT_EN_CURSO_STATES.has(st)) {
                bucket.enCurso += 1;
            } else if (st === 'IMPEDIDO') {
                bucket.impedido += 1;
            } else if (st === 'DERIVADO') {
                bucket.derivado += 1;
            } else if (EJECUTADO_STATES.has(st)) {
                bucket.cerrado += 1;
            }

            if (isClosedPendingOmsSafe(row)) {
                bucket.pendienteOms += 1;
            }

            // Clasificación de canal (NUNCA usa usuario_ssam)
            const fsmTech = cleanVal(row.fsmTecnico);
            if (row.source === 'fsm') {
                bucket.channel = 'fsm';
            } else if (fsmTech && bucket.key !== SIN_TECNICO_KEY && matchTechnicianNamesFallback(fsmTech, bucket.key)) {
                bucket.channel = 'fsm';
            }
        }

        // 2. Procesar cierres diarios en CIERRE_OMS (deduplicados por Ticket)
        for (let i = 0; i < scopedCierreOms.length; i++) {
            const row = scopedCierreOms[i];
            const rowDate = extractCierreOmsDateYmd(row);
            if (rowDate && rowDate !== targetDate) continue;
            if (!rowDate && opts.targetDate) continue;

            const rawTech = extractRowField(row, ['Tecnico', 'tecnico', 'Técnico', 'Tecnico (JC)', 'TECNICO']);
            const bucket = getOrMergeBucket(rawTech, '', '');
            const tkKey = extractTicketIdFromSource(row).toUpperCase();

            if (tkKey && bucket._seenCierreOmsTickets.has(tkKey)) continue;
            if (tkKey) bucket._seenCierreOmsTickets.add(tkKey);

            bucket.cerradosOmsHoy += 1;
            if (!tkKey || !bucket._seenActiveTickets.has(tkKey)) {
                bucket.total += 1;
            }
        }

        // 3. Procesar cierres diarios FSM en SEGUIMIENTO_TECNICOS
        for (let i = 0; i < scopedTecnicos.length; i++) {
            const row = scopedTecnicos[i];
            if (!row || row.__isSynthetic) continue;

            const rowDate = extractTecnicosRowDateYmd(row);
            if (rowDate && rowDate !== targetDate) continue;
            if (!rowDate && opts.targetDate) continue;

            const rawTech = extractRowField(row, ['Tecnico visible', 'Tecnico', 'Técnico', 'tecnico', 'nombre']);
            if (!rawTech || normalizeText(rawTech) === 'SIN ASIGNAR') continue;

            const bucket = getOrMergeBucket(rawTech, '', '');
            bucket.channel = 'fsm';

            const tickets = parseTecnicosRowTickets(row);
            if (tickets.length > 0) {
                for (let j = 0; j < tickets.length; j++) {
                    const tkKey = tickets[j];
                    if (bucket._seenFsmClosedTickets.has(tkKey)) continue;
                    bucket._seenFsmClosedTickets.add(tkKey);
                    bucket.cerradosFsmHoy += 1;
                    if (!bucket._seenActiveTickets.has(tkKey) && !bucket._seenCierreOmsTickets.has(tkKey)) {
                        bucket.total += 1;
                    }
                }
            } else {
                const qty = Number(row['Cantidad de trabajos'] || row.cantidad || row.total || 0);
                if (Number.isFinite(qty) && qty > 0) {
                    bucket.cerradosFsmHoy += qty;
                    bucket.total += qty;
                }
            }
        }

        const results = Array.from(groups.values()).map(bucket => {
            let overlapCount = 0;
            for (const tkKey of bucket._seenFsmClosedTickets) {
                if (bucket._seenCierreOmsTickets.has(tkKey)) overlapCount += 1;
            }
            bucket.totalCerradosHoy = Math.max(0, bucket.cerradosOmsHoy + bucket.cerradosFsmHoy - overlapCount);
            delete bucket._seenActiveTickets;
            delete bucket._seenCierreOmsTickets;
            delete bucket._seenFsmClosedTickets;
            return bucket;
        });

        return results.sort((a, b) => {
            if (a.key === SIN_TECNICO_KEY && b.key !== SIN_TECNICO_KEY) return 1;
            if (b.key === SIN_TECNICO_KEY && a.key !== SIN_TECNICO_KEY) return -1;
            if (b.total !== a.total) return b.total - a.total;
            return a.tecnico.localeCompare(b.tecnico);
        });
    }

    function parseFiniteCoord(val) {
        if (val === null || val === undefined || val === '') return null;
        const num = typeof val === 'number' ? val : Number(String(val).replace(',', '.').trim());
        return Number.isFinite(num) ? num : null;
    }

    function extractTicketIdFromSource(item) {
        if (!item || typeof item !== 'object') return '';
        return cleanVal(item.ticket || item.Ticket || item.TICKET || item.incidencia || item.nro_incidencia || item.codigo_incidencia || '');
    }

    /**
     * Enriquece un ticket con dirección, distrito, falla y coordenadas desde `mapLocations` / `tdOmsRecords`.
     */
    function resolveOmsGeoForTicket(ticket, mapLocationsRef, tdOmsRecordsRef) {
        const emptyResult = {
            direccion: '',
            distrito: '',
            direccionCompleta: '',
            falla: '',
            lat: null,
            lon: null,
            mapsUrl: ''
        };
        const target = cleanVal(ticket).toUpperCase();
        if (!target) return emptyResult;

        const mapLocations = Array.isArray(mapLocationsRef)
            ? mapLocationsRef
            : (typeof window !== 'undefined' && Array.isArray(window.mapLocations)
                ? window.mapLocations
                : (root && Array.isArray(root.mapLocations) ? root.mapLocations : []));

        const tdOmsRecords = Array.isArray(tdOmsRecordsRef)
            ? tdOmsRecordsRef
            : (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)
                ? window.tdOmsRecords
                : (root && Array.isArray(root.tdOmsRecords) ? root.tdOmsRecords : []));

        const locMatch = mapLocations.find(item => extractTicketIdFromSource(item).toUpperCase() === target) || null;
        const tdMatch = tdOmsRecords.find(item => extractTicketIdFromSource(item).toUpperCase() === target) || null;

        const sources = [locMatch, tdMatch].filter(Boolean);
        if (sources.length === 0) return emptyResult;

        let direccion = '';
        let distrito = '';
        let falla = '';
        let lat = null;
        let lon = null;

        for (let i = 0; i < sources.length; i++) {
            const src = sources[i];
            if (!direccion) direccion = cleanVal(src.direccion || src.address || src.dir);
            if (!distrito) distrito = cleanVal(src.distrito || src.district);
            if (!falla) falla = cleanVal(src.falla || src.tipoFalla || src.tipo_falla || src.evento);
            if (lat === null) {
                const candidateLat = parseFiniteCoord(src.lat !== undefined ? src.lat : (src.latitud !== undefined ? src.latitud : src.latitude));
                if (candidateLat !== null) lat = candidateLat;
            }
            if (lon === null) {
                const candidateLon = parseFiniteCoord(src.lon !== undefined ? src.lon : (src.lng !== undefined ? src.lng : (src.longitud !== undefined ? src.longitud : src.longitude)));
                if (candidateLon !== null) lon = candidateLon;
            }
        }

        let direccionCompleta = direccion;
        if (distrito) {
            if (!direccionCompleta) {
                direccionCompleta = distrito;
            } else if (!normalizeText(direccionCompleta).includes(normalizeText(distrito))) {
                direccionCompleta = `${direccionCompleta}, ${distrito}`;
            }
        }

        const mapsUrl = (lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon))
            ? `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}`
            : '';

        return {
            direccion,
            distrito,
            direccionCompleta,
            falla,
            lat,
            lon,
            mapsUrl
        };
    }

    /**
     * Genera enlace de Google Maps con ruta multi-parada (2 a 10 paradas únicas consecutivas).
     */
    function buildContratistaMultiStopMapsUrl(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        if (list.length < 2) return '';
        const opts = options && typeof options === 'object' ? options : {};
        const coords = [];

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            const ticket = cleanVal(row && row.ticket);
            const geo = resolveOmsGeoForTicket(ticket, opts.mapLocations, opts.tdOmsRecords);
            if (geo.lat !== null && geo.lon !== null && Number.isFinite(geo.lat) && Number.isFinite(geo.lon)) {
                const key = `${geo.lat.toFixed(6)},${geo.lon.toFixed(6)}`;
                if (coords.length === 0 || coords[coords.length - 1].key !== key) {
                    coords.push({ lat: geo.lat, lon: geo.lon, key });
                }
            }
        }

        if (coords.length >= 2 && coords.length <= 10) {
            return `https://www.google.com/maps/dir/${coords.map(c => `${c.lat.toFixed(6)},${c.lon.toFixed(6)}`).join('/')}`;
        }
        return '';
    }

    /**
     * Genera mensaje estructurado para despacho rápido por WhatsApp.
     */
    function buildContratistaWhatsappDispatch(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        if (list.length === 0) return '';

        const opts = options && typeof options === 'object' ? options : {};
        const sortedList = list
            .map((item, origIdx) => ({ item, origIdx }))
            .sort((a, b) => {
                const ra = parseOrdenRuta(a.item && a.item.ordenRuta);
                const rb = parseOrdenRuta(b.item && b.item.ordenRuta);
                if (ra !== null && rb !== null) {
                    if (ra !== rb) return ra - rb;
                    return a.origIdx - b.origIdx;
                }
                if (ra !== null && rb === null) return -1;
                if (ra === null && rb !== null) return 1;
                return a.origIdx - b.origIdx;
            })
            .map(x => x.item);

        const rawTecFilter = cleanVal(opts.tecnicoFilter);
        const rawEstFilter = cleanVal(opts.estadoFilter);
        const hasExplicitTec = Boolean(rawTecFilter && rawTecFilter !== SIN_TECNICO_KEY && rawTecFilter.toUpperCase() !== 'ALL');
        const hasEstadoFilter = Boolean(rawEstFilter && rawEstFilter.toUpperCase() !== 'ALL');

        const uniqueTecs = new Map();
        let hasMissingTec = false;
        for (let i = 0; i < sortedList.length; i++) {
            const tec = cleanVal(sortedList[i] && sortedList[i].tecnico);
            if (!tec) {
                hasMissingTec = true;
            } else {
                const norm = normalizeText(tec);
                if (!uniqueTecs.has(norm)) uniqueTecs.set(norm, tec);
            }
        }

        let tecnicoLabel = 'EQUIPO CONTRATISTA';
        if (hasExplicitTec) {
            tecnicoLabel = rawTecFilter;
        } else if (uniqueTecs.size === 1 && !hasMissingTec) {
            tecnicoLabel = Array.from(uniqueTecs.values())[0];
        }

        const hasSingleTecnico = hasExplicitTec || (uniqueTecs.size === 1 && !hasMissingTec);
        let estadoLabel = 'TODOS';
        if (hasEstadoFilter) {
            if (rawEstFilter === CAT_EN_CURSO) estadoLabel = 'EN CURSO';
            else if (rawEstFilter === CAT_PENDIENTE_OMS) estadoLabel = 'PENDIENTE CERRAR OMS';
            else if (rawEstFilter === CAT_CERRADO) estadoLabel = 'CERRADO';
            else estadoLabel = rawEstFilter.toUpperCase();
        }
        const ticketWord = sortedList.length === 1 ? 'ticket' : 'tickets';

        const header = [
            `📋 *CARGA ASIGNADA — ${tecnicoLabel}*`,
            `Estado: *${estadoLabel}* | Total: *${sortedList.length} ${ticketWord}*`,
            '────────────────────'
        ].join('\n');

        const blocks = sortedList.map((row, idx) => {
            const ticket = cleanVal(row && row.ticket) || '--';
            const odm = cleanVal(row && row.odm);
            const tecnico = cleanVal(row && row.tecnico);
            const estado = cleanVal(row && row.estado) || 'PENDIENTE';
            const suministro = cleanVal(row && row.suministro) || '--';
            const sed = cleanVal(row && row.sed) || '--';
            const ordenVal = parseOrdenRuta(row && row.ordenRuta);
            const geo = resolveOmsGeoForTicket(ticket, opts.mapLocations, opts.tdOmsRecords);
            const falla = cleanVal(geo.falla || (row && row.falla));
            const direccionCompleta = geo.direccionCompleta || 'Sin dirección';

            const lines = [
                `*${idx + 1}. OMS ${ticket}*${odm ? ` | ODM: ${odm}` : ''}${ordenVal !== null ? ` *(Ruta #${ordenVal})*` : ''}`
            ];

            if (!hasSingleTecnico) {
                lines.push(`• Técnico: ${tecnico || 'Sin asignar'} | Estado: ${estado}`);
            } else if (!hasEstadoFilter) {
                lines.push(`• Estado: ${estado}`);
            }

            lines.push(`• Sum: ${suministro} | SED: ${sed}${falla ? ` | Falla: ${falla}` : ''}`);
            lines.push(`• Dir: ${direccionCompleta}`);

            if (geo.mapsUrl) {
                lines.push(`🗺️ ${geo.mapsUrl}`);
            }

            return lines.join('\n');
        });

        const multiStopUrl = buildContratistaMultiStopMapsUrl(sortedList, opts);
        const coordsCount = multiStopUrl
            ? multiStopUrl.replace('https://www.google.com/maps/dir/', '').split('/').length
            : 0;
        const routeFooter = multiStopUrl
            ? `\n\n🧭 *Ruta completa (${coordsCount} paradas):*\n${multiStopUrl}`
            : '';

        return `${header}\n\n${blocks.join('\n\n')}${routeFooter}`;
    }

    function sanitizeTsvCell(val) {
        return String(val === null || val === undefined ? '' : val)
            .replace(/[\t\r\n]+/g, ' ')
            .trim();
    }

    /**
     * Construye tabla TSV (tab-separated values) lista para pegar en Excel / Google Sheets.
     */
    function buildContratistaTsvTable(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        const opts = options && typeof options === 'object' ? options : {};
        const headers = [
            'Ticket',
            'ODM',
            'Estado',
            'Técnico (JC)',
            'Suministro',
            'SED',
            'Falla',
            'Dirección',
            'Google Maps'
        ];

        const rows = list.map(row => {
            const ticket = cleanVal(row && row.ticket);
            const geo = resolveOmsGeoForTicket(ticket, opts.mapLocations, opts.tdOmsRecords);
            return [
                ticket,
                cleanVal(row && row.odm),
                cleanVal(row && row.estado) || 'PENDIENTE',
                cleanVal(row && row.tecnico),
                cleanVal(row && row.suministro),
                cleanVal(row && row.sed),
                cleanVal(geo.falla || (row && row.falla)),
                cleanVal(geo.direccionCompleta),
                cleanVal(geo.mapsUrl)
            ].map(sanitizeTsvCell).join('\t');
        });

        return [headers.map(sanitizeTsvCell).join('\t'), ...rows].join('\n');
    }

    function flashCopyButtonFeedback(btnEl, feedbackText = '✅ Copiado', durationMs = 1500) {
        if (!btnEl) return;
        if (!btnEl.dataset) btnEl.dataset = {};
        if (!btnEl.dataset.origHtml) {
            btnEl.dataset.origHtml = btnEl.innerHTML;
        }
        if (btnEl._copyFeedbackTimer) {
            clearTimeout(btnEl._copyFeedbackTimer);
        }
        btnEl.textContent = feedbackText;
        btnEl._copyFeedbackTimer = setTimeout(() => {
            if (btnEl.dataset && btnEl.dataset.origHtml !== undefined) {
                btnEl.innerHTML = btnEl.dataset.origHtml;
            }
            btnEl._copyFeedbackTimer = null;
        }, durationMs);
    }

    function copyTextToClipboardSafe(text, onSuccess) {
        if (!text) return false;
        const fallbackCopy = () => {
            if (typeof document === 'undefined') return false;
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            textarea.style.left = '-9999px';
            document.body.appendChild(textarea);
            textarea.select();
            let ok = false;
            try {
                ok = Boolean(document.execCommand && document.execCommand('copy'));
            } catch (_) {
                ok = false;
            }
            document.body.removeChild(textarea);
            if (ok && typeof onSuccess === 'function') onSuccess();
            return ok;
        };

        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(() => {
                if (typeof onSuccess === 'function') onSuccess();
            }).catch(() => {
                fallbackCopy();
            });
            return true;
        }
        return fallbackCopy();
    }

    function copyContratistaWhatsapp(entries, btnEl, options = {}) {
        const list = Array.isArray(entries) ? entries : lastVisibleEntries;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay registros activos visibles para copiar.');
            }
            return false;
        }

        const opts = Object.assign({}, options || {});
        if (typeof document !== 'undefined') {
            if (opts.tecnicoFilter === undefined) {
                const tecSel = document.getElementById('selectContratistaTecnico');
                opts.tecnicoFilter = tecSel ? tecSel.value : '';
            }
            if (opts.estadoFilter === undefined) {
                const estSel = document.getElementById('selectContratistaEstado');
                opts.estadoFilter = estSel ? estSel.value : '';
            }
        }

        const text = buildContratistaWhatsappDispatch(list, opts);
        if (!text) return false;
        return copyTextToClipboardSafe(text, () => flashCopyButtonFeedback(btnEl, '✅ Copiado', 1500));
    }

    function copyContratistaTable(entries, btnEl, options = {}) {
        const list = Array.isArray(entries) ? entries : lastVisibleEntries;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay registros activos visibles para copiar.');
            }
            return false;
        }

        const text = buildContratistaTsvTable(list, options);
        if (!text) return false;
        return copyTextToClipboardSafe(text, () => flashCopyButtonFeedback(btnEl, '✅ Copiado', 1500));
    }

    function escapeCsvCell(value) {
        const str = String(value === null || value === undefined ? '' : value);
        if (/[",\r\n]/.test(str)) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    function buildContratistaCsvContent(entries) {
        const headers = [
            'Ticket',
            'ODM',
            'Empresa',
            'Estado',
            'Técnico (JC)',
            'Teléfono Técnico',
            'Info Técnico',
            'Orden Ruta',
            'Código',
            'Hora Restauración',
            'Descargo',
            'SED',
            'Suministro',
            'Intervalo',
            'Actualización',
            'Usuario'
        ];
        const rows = (Array.isArray(entries) ? entries : []).map(r => {
            const ordenVal = parseOrdenRuta(r && r.ordenRuta);
            return [
                cleanVal(r.ticket),
                cleanVal(r.odm),
                cleanVal(r.empresa),
                cleanVal(r.estado),
                cleanVal(r.tecnico),
                cleanVal(r.tecnicoTelefono),
                cleanVal(r.tecnicoInfo),
                ordenVal !== null ? String(ordenVal) : '',
                cleanVal(r.codigo),
                cleanVal(r.horaRestauracion),
                cleanVal(r.descargo),
                cleanVal(r.sed),
                cleanVal(r.suministro),
                cleanVal(r.intervalo),
                cleanVal(r.fecha),
                cleanVal(r.usuario)
            ].map(escapeCsvCell).join(',');
        });

        return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    }

    let _localXlsxLoadPromise = null;
    function ensureXlsxAvailable() {
        if (typeof XLSX !== 'undefined') return Promise.resolve(true);
        if (typeof window !== 'undefined' && typeof window.XLSX !== 'undefined') return Promise.resolve(true);
        if (typeof window !== 'undefined' && typeof window.ensureXlsxLoaded === 'function') {
            return Promise.resolve(window.ensureXlsxLoaded());
        }
        if (typeof document === 'undefined') return Promise.resolve(false);
        if (_localXlsxLoadPromise) return _localXlsxLoadPromise;
        _localXlsxLoadPromise = new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
            script.onload = () => resolve(typeof XLSX !== 'undefined' || (typeof window !== 'undefined' && typeof window.XLSX !== 'undefined'));
            script.onerror = () => resolve(false);
            document.head.appendChild(script);
        });
        return _localXlsxLoadPromise;
    }

    function buildContratistaExcelRows(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        const mapLocs = options.mapLocations;
        const tdRecs = options.tdOmsRecords;
        return list.map((r) => {
            const geo = resolveOmsGeoForTicket(r.ticket, mapLocs, tdRecs);
            const ordenVal = parseOrdenRuta(r && r.ordenRuta);
            return {
                'Ticket': cleanVal(r.ticket),
                'ODM': cleanVal(r.odm),
                'Empresa': cleanVal(r.empresa),
                'Estado': cleanVal(r.estado),
                'Técnico (JC)': cleanVal(r.tecnico),
                'Teléfono Técnico': cleanVal(r.tecnicoTelefono),
                'Info Técnico': cleanVal(r.tecnicoInfo),
                'Orden Ruta': ordenVal !== null ? ordenVal : '',
                'Código': cleanVal(r.codigo),
                'Hora Restauración': cleanVal(r.horaRestauracion),
                'Descargo': cleanVal(r.descargo),
                'SED': cleanVal(r.sed),
                'Suministro': cleanVal(r.suministro),
                'Intervalo': cleanVal(r.intervalo),
                'Dirección': geo.direccionCompleta || '',
                'Google Maps': geo.mapsUrl || '',
                'Actualización': cleanVal(r.fecha),
                'Usuario': cleanVal(r.usuario)
            };
        });
    }

    async function exportContratistaXlsx(entries) {
        const list = Array.isArray(entries) ? entries : lastVisibleEntries;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay registros activos visibles para exportar.');
            }
            return false;
        }

        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const dateTag = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const filename = `supervision_contratista_activos_${dateTag}.xlsx`;

        const xlsxReady = await ensureXlsxAvailable();
        const xlsxLib = (typeof XLSX !== 'undefined') ? XLSX : (typeof window !== 'undefined' ? window.XLSX : null);
        if (!xlsxReady || !xlsxLib || !xlsxLib.utils || typeof xlsxLib.writeFile !== 'function') {
            return exportContratistaCsv(list);
        }

        const rows = buildContratistaExcelRows(list);
        const ws = xlsxLib.utils.json_to_sheet(rows);
        ws['!cols'] = [
            { wch: 14 }, // Ticket
            { wch: 14 }, // ODM
            { wch: 14 }, // Empresa
            { wch: 15 }, // Estado
            { wch: 24 }, // Técnico
            { wch: 15 }, // Teléfono
            { wch: 24 }, // Info
            { wch: 12 }, // Orden Ruta
            { wch: 12 }, // Código
            { wch: 18 }, // Hora Restauración
            { wch: 36 }, // Descargo
            { wch: 10 }, // SED
            { wch: 14 }, // Suministro
            { wch: 14 }, // Intervalo
            { wch: 34 }, // Dirección
            { wch: 42 }, // Google Maps
            { wch: 19 }, // Actualización
            { wch: 16 }  // Usuario
        ];
        const wb = xlsxLib.utils.book_new();
        xlsxLib.utils.book_append_sheet(wb, ws, 'Supervision_Contratista');
        xlsxLib.writeFile(wb, filename);
        return true;
    }

    function exportContratistaCsv(entries) {
        const list = Array.isArray(entries) ? entries : lastVisibleEntries;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay registros activos visibles para exportar.');
            }
            return false;
        }

        const csvContent = buildContratistaCsvContent(list);
        if (typeof Blob === 'undefined' || typeof document === 'undefined' || typeof URL === 'undefined') {
            return csvContent;
        }

        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const dateTag = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const filename = `supervision_contratista_activos_${dateTag}.csv`;

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    }

    function buildClosedOutsideExcelRows(items) {
        const list = Array.isArray(items) ? items : [];
        return list.map(item => ({
            'Fecha Registro': cleanVal(item && item.fechaRegistro),
            'Ticket': cleanVal(item && item.ticket),
            'ODM': cleanVal(item && item.odm),
            'Empresa': cleanVal(item && item.empresa),
            'Estado': cleanVal(item && item.estado),
            'Estado OMS': cleanVal(item && item.omsStatus),
            'Técnico (JC)': cleanVal(item && item.tecnico),
            'Código': cleanVal(item && item.codigo),
            'Hora Inicio': cleanVal(item && item.horaInicio),
            'Hora Restauración': cleanVal(item && item.horaRestauracion),
            'Descargo': cleanVal(item && item.descargo),
            'SED': cleanVal(item && item.sed),
            'Suministro': cleanVal(item && item.suministro),
            'Intervalo': cleanVal(item && item.intervalo),
            'Usuario': cleanVal(item && item.usuario)
        }));
    }

    function buildClosedOutsideCsvContent(items) {
        const headers = [
            'Fecha Registro',
            'Ticket',
            'ODM',
            'Empresa',
            'Estado',
            'Estado OMS',
            'Técnico (JC)',
            'Código',
            'Hora Inicio',
            'Hora Restauración',
            'Descargo',
            'SED',
            'Suministro',
            'Intervalo',
            'Usuario'
        ];
        const rows = (Array.isArray(items) ? items : []).map(item => [
            cleanVal(item && item.fechaRegistro),
            cleanVal(item && item.ticket),
            cleanVal(item && item.odm),
            cleanVal(item && item.empresa),
            cleanVal(item && item.estado),
            cleanVal(item && item.omsStatus),
            cleanVal(item && item.tecnico),
            cleanVal(item && item.codigo),
            cleanVal(item && item.horaInicio),
            cleanVal(item && item.horaRestauracion),
            cleanVal(item && item.descargo),
            cleanVal(item && item.sed),
            cleanVal(item && item.suministro),
            cleanVal(item && item.intervalo),
            cleanVal(item && item.usuario)
        ].map(escapeCsvCell).join(','));

        return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    }

    function exportClosedOutsideCsv(items, targetDate) {
        const list = Array.isArray(items) ? items : lastClosedOutsideData.list;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay cierres registrados para la fecha seleccionada.');
            }
            return false;
        }

        const csvContent = buildClosedOutsideCsvContent(list);
        if (typeof Blob === 'undefined' || typeof document === 'undefined' || typeof URL === 'undefined') {
            return csvContent;
        }

        const dateTag = cleanVal(targetDate || lastClosedOutsideData.targetDate) || getTodayLimaDateStr();
        const filename = `cierres_contratista_${dateTag}.csv`;

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    }

    async function exportClosedOutsideXlsx(items, targetDate) {
        const list = Array.isArray(items) ? items : lastClosedOutsideData.list;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay cierres registrados para la fecha seleccionada.');
            }
            return false;
        }

        const dateTag = cleanVal(targetDate || lastClosedOutsideData.targetDate) || getTodayLimaDateStr();
        const filename = `cierres_contratista_${dateTag}.xlsx`;

        const xlsxReady = await ensureXlsxAvailable();
        const xlsxLib = (typeof XLSX !== 'undefined') ? XLSX : (typeof window !== 'undefined' ? window.XLSX : null);
        if (!xlsxReady || !xlsxLib || !xlsxLib.utils || typeof xlsxLib.writeFile !== 'function') {
            return exportClosedOutsideCsv(list, dateTag);
        }

        const rows = buildClosedOutsideExcelRows(list);
        const ws = xlsxLib.utils.json_to_sheet(rows);
        ws['!cols'] = [
            { wch: 19 }, // Fecha Registro
            { wch: 14 }, // Ticket
            { wch: 14 }, // ODM
            { wch: 12 }, // Empresa
            { wch: 14 }, // Estado
            { wch: 16 }, // Estado OMS
            { wch: 24 }, // Técnico (JC)
            { wch: 12 }, // Código
            { wch: 19 }, // Hora Inicio
            { wch: 19 }, // Hora Restauración
            { wch: 40 }, // Descargo
            { wch: 10 }, // SED
            { wch: 14 }, // Suministro
            { wch: 12 }, // Intervalo
            { wch: 14 }  // Usuario
        ];
        const sheetName = `Cerrados_${dateTag}`.slice(0, 31);
        const wb = xlsxLib.utils.book_new();
        xlsxLib.utils.book_append_sheet(wb, ws, sheetName);
        xlsxLib.writeFile(wb, filename);
        return true;
    }

    function syncSelectOptions(selectEl, values, allLabel) {
        if (!selectEl) return;
        const prevVal = selectEl.value || '';
        const sorted = Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b));
        const optionsHtml = [`<option value="">${escapeHtmlSafe(allLabel)}</option>`]
            .concat(sorted.map(v => `<option value="${escapeHtmlSafe(v)}">${escapeHtmlSafe(v)}</option>`))
            .join('');
        selectEl.innerHTML = optionsHtml;
        if (prevVal && sorted.includes(prevVal)) {
            selectEl.value = prevVal;
        } else {
            selectEl.value = '';
        }
    }

    const ESTADO_OPERATIONAL_ORDER = [
        'PENDIENTE',
        'ASIGNADO (FSM)',
        'EN CAMINO',
        'EN EJECUCION',
        'EN EJECUCION (FSM)',
        'EN SITIO',
        'IMPEDIDO',
        'DERIVADO',
        'C. CAMPO',
        'EJECUTADO'
    ];

    function syncEstadoSelectOptions(selectEl, values, allLabel = 'Todos los estados', options = {}) {
        if (!selectEl) return;
        const prevVal = selectEl.value || '';
        const list = Array.isArray(values) ? values : [];
        let hasPendingOms = Boolean(options && options.hasPendingOms);
        if (!hasPendingOms && options && Array.isArray(options.entries)) {
            hasPendingOms = options.entries.some(isClosedPendingOmsSafe);
        }

        const cleaned = [];
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (item && typeof item === 'object') {
                if (isClosedPendingOmsSafe(item)) hasPendingOms = true;
                const st = cleanVal(item.estado).toUpperCase();
                if (st) cleaned.push(st);
            } else {
                const st = cleanVal(item);
                if (st) cleaned.push(st);
            }
        }
        const getOrderRank = (val) => {
            const idx = ESTADO_OPERATIONAL_ORDER.indexOf(normalizeText(val));
            return idx >= 0 ? idx : ESTADO_OPERATIONAL_ORDER.length;
        };
        const sorted = Array.from(new Set(cleaned)).sort((a, b) => {
            const ra = getOrderRank(a);
            const rb = getOrderRank(b);
            if (ra !== rb) return ra - rb;
            return a.localeCompare(b);
        });

        const hasEnCurso = sorted.some(v => CAT_EN_CURSO_STATES.has(normalizeText(v)));

        const validValues = [];
        const optionsHtml = [`<option value="">${escapeHtmlSafe(allLabel)}</option>`];

        if (hasPendingOms) {
            validValues.push(CAT_PENDIENTE_OMS);
            optionsHtml.push(`<option value="${CAT_PENDIENTE_OMS}">⏳ Cerrado sin enviar a OMS</option>`);
        }
        if (hasEnCurso) {
            validValues.push(CAT_EN_CURSO);
            optionsHtml.push(`<option value="${CAT_EN_CURSO}">⚡ En curso (Camino / Ejecución)</option>`);
        }

        for (let i = 0; i < sorted.length; i++) {
            const v = sorted[i];
            validValues.push(v);
            optionsHtml.push(`<option value="${escapeHtmlSafe(v)}">${escapeHtmlSafe(v)}</option>`);
        }

        selectEl.innerHTML = optionsHtml.join('');
        if (prevVal && validValues.includes(prevVal)) {
            selectEl.value = prevVal;
        } else {
            selectEl.value = '';
        }
    }

    function syncTecnicoSelectOptions(selectEl, entries, allLabel = 'Todos los técnicos') {
        if (!selectEl) return;
        const prevVal = selectEl.value || '';
        const list = Array.isArray(entries) ? entries : [];
        const techNames = [];
        let hasUnassigned = false;

        for (let i = 0; i < list.length; i++) {
            const name = cleanVal(list[i] && list[i].tecnico).toUpperCase();
            if (name) {
                techNames.push(name);
            } else {
                hasUnassigned = true;
            }
        }

        const sorted = Array.from(new Set(techNames)).sort((a, b) => a.localeCompare(b));
        const validValues = sorted.slice();
        const optionsHtml = [`<option value="">${escapeHtmlSafe(allLabel)}</option>`]
            .concat(sorted.map(v => `<option value="${escapeHtmlSafe(v)}">${escapeHtmlSafe(v)}</option>`));

        if (hasUnassigned) {
            validValues.push(SIN_TECNICO_KEY);
            optionsHtml.push(`<option value="${SIN_TECNICO_KEY}">${escapeHtmlSafe(SIN_TECNICO_LABEL)}</option>`);
        }

        selectEl.innerHTML = optionsHtml.join('');
        if (prevVal && validValues.includes(prevVal)) {
            selectEl.value = prevVal;
        } else {
            selectEl.value = '';
        }
    }

    function renderContractorWorkloadGrid(workloadGrid, workloadSection, workloadBaseEntries, activeTecnicoFilter, workloadOptions = {}) {
        if (!workloadGrid) return;
        const fullWorkload = computeContractorTechWorkload(workloadBaseEntries, workloadOptions);

        if (workloadSection) {
            workloadSection.style.display = fullWorkload.length > 0 ? '' : 'none';
        }

        const fsmCount = fullWorkload.filter(w => w.channel === 'fsm').length;
        const outsideCount = fullWorkload.filter(w => w.channel === 'outside').length;

        const channelBar = typeof document !== 'undefined'
            ? document.getElementById('contratistaWorkloadChannelBar')
            : null;
        if (channelBar) {
            if (fullWorkload.length === 0) {
                channelBar.innerHTML = '';
            } else {
                const pills = [
                    { key: 'all', label: `Todos (${fullWorkload.length})` },
                    { key: 'fsm', label: `🔵 FSM (${fsmCount})` },
                    { key: 'outside', label: `🟠 Fuera de Campo (${outsideCount})` }
                ];
                channelBar.innerHTML = pills.map(p => {
                    const isAct = activeWorkloadChannelFilter === p.key;
                    return `<button type="button" class="contr-channel-pill${isAct ? ' is-active' : ''}" data-workload-channel="${p.key}" role="tab" aria-selected="${isAct ? 'true' : 'false'}">${escapeHtmlSafe(p.label)}</button>`;
                }).join('');
            }
        }

        const workload = activeWorkloadChannelFilter === 'all'
            ? fullWorkload
            : fullWorkload.filter(w => w.channel === activeWorkloadChannelFilter);

        if (workload.length === 0) {
            workloadGrid.innerHTML = fullWorkload.length > 0
                ? `<div class="contr-chart-empty" role="status">Sin técnicos en el canal seleccionado</div>`
                : '';
            return;
        }

        const activeKey = activeTecnicoFilter === SIN_TECNICO_KEY
            ? SIN_TECNICO_KEY
            : cleanVal(activeTecnicoFilter).toUpperCase();

        workloadGrid.innerHTML = workload.map(item => {
            const isActive = Boolean(activeKey && item.key === activeKey);
            const metaParts = [item.telefono ? `📞 ${item.telefono}` : '', item.info || ''].filter(Boolean);
            const channelBadgeHtml = item.channel === 'fsm'
                ? '<span class="contr-channel-badge contr-channel-badge--fsm" title="Técnico con actividad SAP/FSM">🔵 FSM</span>'
                : '<span class="contr-channel-badge contr-channel-badge--outside" title="Técnico operando Fuera de Campo">🟠 Fuera</span>';
            return `
                <button type="button" class="contr-workload-card${isActive ? ' active' : ''}" data-tech-key="${escapeHtmlSafe(item.key)}" data-tech-channel="${escapeHtmlSafe(item.channel)}" aria-pressed="${isActive ? 'true' : 'false'}">
                    <div class="contr-workload-card-head">
                        <span class="contr-workload-tech">${escapeHtmlSafe(item.tecnico)} ${channelBadgeHtml}</span>
                        <span class="contr-workload-total">${item.total}</span>
                    </div>
                    ${metaParts.length > 0 ? `<div class="contr-workload-meta">${escapeHtmlSafe(metaParts.join(' · '))}</div>` : ''}
                    <div class="contr-workload-pills">
                        <span class="contr-wl-pill contr-wl-pendiente" title="Pendientes">Pend: ${item.pendiente}</span>
                        <span class="contr-wl-pill contr-wl-encurso" title="En camino / En ejecución">Curso: ${item.enCurso}</span>
                        ${item.impedido > 0 ? `<span class="contr-wl-pill contr-wl-impedido" title="Impedido">Imp: ${item.impedido}</span>` : ''}
                        ${item.derivado > 0 ? `<span class="contr-wl-pill contr-wl-derivado" title="Derivado">Der: ${item.derivado}</span>` : ''}
                        ${item.pendienteOms > 0 ? `<span class="contr-wl-pill contr-wl-pending-oms" title="Cerrados en campo pendientes de Cerrar OMS">⏳ Sin OMS: ${item.pendienteOms}</span>` : ''}
                        ${(item.cerrado > 0 || item.totalCerradosHoy === 0) ? `<span class="contr-wl-pill contr-wl-cerrado" title="Ejecutado / C. Campo activo">Cerr: ${item.cerrado}</span>` : ''}
                        ${item.cerradosOmsHoy > 0 ? `<span class="contr-wl-pill contr-wl-cerrado-oms-hoy" title="Cerrados hoy en CIERRE_OMS">✅ Cerr. OMS: ${item.cerradosOmsHoy}</span>` : ''}
                        ${item.cerradosFsmHoy > 0 ? `<span class="contr-wl-pill contr-wl-cerrado-fsm-hoy" title="Cerrados hoy en SAP/FSM">🔵 Cerr. FSM: ${item.cerradosFsmHoy}</span>` : ''}
                    </div>
                </button>
            `;
        }).join('');
    }

    function syncContratistaFechaSelect(fsmVsOutsideData, chartsMgr) {
        if (typeof document === 'undefined') return;
        const fechaSelect = document.getElementById('selectContratistaFecha');
        if (!fechaSelect) return;

        const d = fsmVsOutsideData && typeof fsmVsOutsideData === 'object' ? fsmVsOutsideData : {};
        const available = Array.isArray(d.availableDates) ? d.availableDates : [];
        const target = cleanVal(d.targetDate);
        const dateOptionsList = available.length > 0
            ? (target && !available.includes(target) ? [target, ...available] : available)
            : (target ? [target] : []);

        const formatPe = chartsMgr && typeof chartsMgr.formatYmdToPe === 'function'
            ? chartsMgr.formatYmdToPe
            : (ymd => {
                const m = cleanVal(ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
                return m ? `${m[3]}/${m[2]}/${m[1]}` : cleanVal(ymd);
            });
        const todayLima = chartsMgr && typeof chartsMgr.getTodayLimaDateStr === 'function'
            ? chartsMgr.getTodayLimaDateStr()
            : '';

        if (dateOptionsList.length === 0) {
            fechaSelect.innerHTML = '<option value="">Sin cortes</option>';
            fechaSelect.value = '';
            return;
        }

        fechaSelect.innerHTML = dateOptionsList.map((dt, idx) => {
            const peDate = formatPe(dt);
            let label = peDate;
            if (todayLima && dt === todayLima) {
                label = `${peDate} · Hoy`;
            } else if (idx === 0) {
                label = `${peDate} · Último corte`;
            }
            return `<option value="${escapeHtmlSafe(dt)}">${escapeHtmlSafe(label)}</option>`;
        }).join('');

        const nextVal = target || dateOptionsList[0] || '';
        if (nextVal) fechaSelect.value = nextVal;
    }

    function renderClosedOutsideHistorySection(fsmVsOutsideData) {
        if (typeof document === 'undefined') return;
        const sectionEl = document.getElementById('contratistaClosedOutsideSection');
        if (!sectionEl) return;

        const data = fsmVsOutsideData && typeof fsmVsOutsideData === 'object' ? fsmVsOutsideData : null;
        const list = data && Array.isArray(data.outsideTicketsList) ? data.outsideTicketsList : [];
        const hasAnyData = Boolean(data && (list.length > 0 || data.totalEjecutados > 0 || (Array.isArray(data.availableDates) && data.availableDates.length > 0)));
        const exportBtn = document.getElementById('btnExportClosedOutsideXlsx');

        sectionEl.hidden = !hasAnyData;
        sectionEl.style.display = hasAnyData ? '' : 'none';
        if (!hasAnyData) {
            lastClosedOutsideData = { targetDate: '', list: [] };
            if (exportBtn) {
                exportBtn.disabled = true;
                exportBtn.title = 'Sin cierres para exportar en esta fecha';
            }
            return;
        }

        lastClosedOutsideData = { targetDate: cleanVal(data.targetDate), list };
        if (exportBtn) {
            exportBtn.disabled = list.length === 0;
            exportBtn.title = list.length > 0
                ? `Exportar ${list.length} cierre(s) del ${data.targetDate || 'día'} a Excel (.xlsx)`
                : 'Sin cierres para exportar en esta fecha';
        }

        const titleEl = document.getElementById('contratistaClosedOutsideTitle');
        const dateBadgeEl = document.getElementById('contratistaClosedOutsideDateBadge');
        const toggleBtn = document.getElementById('btnToggleClosedOutside');
        const bodyEl = document.getElementById('contratistaClosedOutsideBody');
        const tbodyEl = document.getElementById('contratistaClosedOutsideTableBody');

        if (titleEl) {
            titleEl.textContent = `📋 Historial de Cerrados del Día — Fuera de Campo (${list.length})`;
        }
        if (dateBadgeEl) {
            dateBadgeEl.textContent = data.targetDate ? `Fecha: ${data.targetDate}` : '';
        }
        if (toggleBtn) {
            toggleBtn.setAttribute('aria-expanded', isClosedOutsideExpanded ? 'true' : 'false');
            const chevron = toggleBtn.querySelector ? toggleBtn.querySelector('.contr-closed-outside-chevron') : null;
            if (chevron) chevron.textContent = isClosedOutsideExpanded ? '▾' : '▸';
        }
        if (bodyEl) {
            bodyEl.hidden = !isClosedOutsideExpanded;
            bodyEl.style.display = '';
        }
        if (!tbodyEl) return;

        if (list.length === 0) {
            tbodyEl.innerHTML = `
                <tr>
                    <td colspan="7" class="td-empty-cell">Sin cierres Fuera de Campo registrados en CIERRE_OMS para ${escapeHtmlSafe(data.targetDate || 'esta fecha')}.</td>
                </tr>
            `;
            return;
        }

        tbodyEl.innerHTML = list.map(item => {
            const isConfirmed = item.omsStatus === 'Confirmado OMS';
            const statusBadge = isConfirmed
                ? '<span class="contr-oms-status-badge contr-oms-status-badge--confirmed">✅ Confirmado OMS</span>'
                : '<span class="contr-oms-status-badge contr-oms-status-badge--queue">🟡 En cola PLUZ</span>';
            const descargo = cleanVal(item.descargo);
            return `
                <tr>
                    <td class="td-cell-mono"><strong>${escapeHtmlSafe(cleanVal(item.ticket) || '--')}</strong></td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(item.odm) || '--')}</td>
                    <td>${escapeHtmlSafe(cleanVal(item.tecnico) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(item.horaRestauracion || item.fechaRegistro) || '--')}</td>
                    <td>${statusBadge}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(item.codigo) || '--')}</td>
                    <td class="contratista-descargo-cell" title="${escapeHtmlSafe(descargo)}">${descargo ? escapeHtmlSafe(descargo) : '<span class="sup-cell-muted">Sin descargo</span>'}</td>
                </tr>
            `;
        }).join('');
    }

    function findMatchingOptionValue(selectEl, rawVal) {
        const str = String(rawVal === null || rawVal === undefined ? '' : rawVal).trim();
        if (!str) return '';
        if (str === SIN_TECNICO_KEY) return SIN_TECNICO_KEY;
        const upper = str.toUpperCase();
        if (selectEl && selectEl.options && selectEl.options.length) {
            const normTarget = normalizeText(str);
            for (let i = 0; i < selectEl.options.length; i++) {
                const optVal = selectEl.options[i].value;
                if (optVal === str || optVal === upper || normalizeText(optVal) === normTarget) {
                    return optVal;
                }
            }
        }
        return upper;
    }

    function renderActiveChartFilterBar(filterBarEl) {
        if (!filterBarEl) return;
        if (!activePlazoFilter || !PLAZO_FILTER_LABELS[activePlazoFilter]) {
            filterBarEl.hidden = true;
            filterBarEl.style.display = '';
            filterBarEl.innerHTML = '';
            return;
        }
        const label = PLAZO_FILTER_LABELS[activePlazoFilter];
        filterBarEl.hidden = false;
        filterBarEl.style.display = '';
        filterBarEl.innerHTML = `
            <span class="contr-chart-filter-chip contr-chart-filter-chip--${escapeHtmlSafe(activePlazoFilter)}">
                <span>Filtro Plazo: <strong>${escapeHtmlSafe(label)}</strong></span>
                <button type="button" class="contr-chart-filter-chip-clear" data-clear-plazo="1" aria-label="Quitar filtro de plazo" title="Quitar filtro de plazo">×</button>
            </span>
        `;
    }

    function mapChartEstadoToSelectValue(rawVal, selectEl) {
        const str = String(rawVal === null || rawVal === undefined ? '' : rawVal).trim();
        if (!str) return '';
        const norm = normalizeText(str);
        if (norm === 'SIN_TOMAR' || norm === 'SIN TOMAR') return '';
        if (str === CAT_EN_CURSO || norm === 'EN_CURSO' || norm === 'EN CURSO') return CAT_EN_CURSO;
        if (str === CAT_CERRADO || norm === 'CERRADO') {
            if (selectEl && selectEl.options && selectEl.options.length) {
                const opts = Array.from(selectEl.options).map(o => o.value);
                if (opts.includes(CAT_CERRADO)) return CAT_CERRADO;
                const closureOpt = opts.find(v => EJECUTADO_STATES.has(normalizeText(v)));
                if (closureOpt) return closureOpt;
            }
            return 'EJECUTADO';
        }
        return findMatchingOptionValue(selectEl, str);
    }

    function mapSelectEstadoToChartFilter(estadoVal) {
        const str = String(estadoVal === null || estadoVal === undefined ? '' : estadoVal).trim();
        if (!str) return '';
        const norm = normalizeText(str);
        if (str === CAT_EN_CURSO || norm === 'EN_CURSO' || norm === 'EN CURSO') return 'EN_CURSO';
        if (str === CAT_CERRADO || norm === 'CERRADO' || EJECUTADO_STATES.has(norm)) return 'CERRADO';
        return str;
    }

    function handleChartFilterSelect(evt) {
        if (!evt || typeof evt !== 'object') return;
        const type = String(evt.type || '').trim().toLowerCase();
        const tecSel = typeof document !== 'undefined' ? document.getElementById('selectContratistaTecnico') : null;
        const estSel = typeof document !== 'undefined' ? document.getElementById('selectContratistaEstado') : null;

        if (type === 'tecnico') {
            const nextTec = findMatchingOptionValue(tecSel, evt.value);
            if (tecSel) {
                const currTec = tecSel.value || '';
                tecSel.value = (currTec === nextTec) ? '' : nextTec;
            }
        } else if (type === 'estado') {
            const nextEst = mapChartEstadoToSelectValue(evt.value, estSel);
            if (estSel) {
                if (!nextEst) {
                    estSel.value = '';
                } else {
                    const currEst = estSel.value || '';
                    const isSame = (currEst === nextEst) || (normalizeText(currEst) === normalizeText(nextEst));
                    estSel.value = isSame ? '' : nextEst;
                }
            }
        } else if (type === 'tecnico_estado') {
            const nextTec = findMatchingOptionValue(tecSel, evt.value);
            const nextEst = mapChartEstadoToSelectValue(evt.estado, estSel);
            const currTec = tecSel ? (tecSel.value || '') : '';
            const currEst = estSel ? (estSel.value || '') : '';
            const bothMatch = (currTec === nextTec) && (
                (currEst === nextEst) || (normalizeText(currEst) === normalizeText(nextEst))
            );
            if (bothMatch) {
                if (tecSel) tecSel.value = '';
                if (estSel) estSel.value = '';
            } else {
                if (tecSel) tecSel.value = nextTec;
                if (estSel) estSel.value = nextEst;
            }
        } else if (type === 'plazo') {
            const nextPlazo = String(evt.value === null || evt.value === undefined ? '' : evt.value).trim().toLowerCase();
            if (VALID_PLAZO_FILTERS.has(nextPlazo)) {
                activePlazoFilter = (activePlazoFilter === nextPlazo) ? '' : nextPlazo;
            } else {
                activePlazoFilter = '';
            }
        } else if (type === 'clear') {
            activePlazoFilter = '';
            if (tecSel) tecSel.value = '';
            if (estSel) estSel.value = '';
        }

        renderContratistaView();
    }

    function getContractorServiceSafe() {
        if (typeof window !== 'undefined' && window.ContractorSupervisionService) {
            return window.ContractorSupervisionService;
        }
        if (root && root.ContractorSupervisionService) {
            return root.ContractorSupervisionService;
        }
        return null;
    }

    function readWorkloadCollapsedState() {
        if (typeof workloadCollapsedState === 'boolean') return workloadCollapsedState;
        try {
            if (typeof sessionStorage !== 'undefined') {
                const raw = sessionStorage.getItem(WORKLOAD_COLLAPSE_STORAGE_KEY);
                if (raw === '0' || raw === 'false') {
                    workloadCollapsedState = false;
                    return false;
                }
                if (raw === '1' || raw === 'true') {
                    workloadCollapsedState = true;
                    return true;
                }
            }
        } catch (_) {}
        workloadCollapsedState = true; // Escondido por defecto
        return true;
    }

    function setWorkloadCollapsedState(collapsed) {
        workloadCollapsedState = Boolean(collapsed);
        try {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem(WORKLOAD_COLLAPSE_STORAGE_KEY, workloadCollapsedState ? '1' : '0');
            }
        } catch (_) {}
        syncWorkloadCollapseUi();
        return workloadCollapsedState;
    }

    function syncWorkloadCollapseUi() {
        if (typeof document === 'undefined') return;
        const collapsed = readWorkloadCollapsedState();
        const btn = document.getElementById('btnToggleContratistaWorkload');
        const grid = document.getElementById('contratistaWorkloadGrid');
        if (btn) {
            btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            if (btn.classList) btn.classList.toggle('is-collapsed', collapsed);
            btn.innerHTML = collapsed
                ? '<span class="contr-workload-chevron" aria-hidden="true">▸</span> Mostrar técnicos'
                : '<span class="contr-workload-chevron" aria-hidden="true">▸</span> Ocultar técnicos';
        }
        if (grid) {
            grid.hidden = collapsed;
            if (grid.classList) grid.classList.toggle('is-collapsed', collapsed);
        }
    }

    function bindContratistaEventsOnce() {
        if (typeof document === 'undefined') return;
        const overlay = document.getElementById('contratistaOverlay');
        if (!overlay) return;

        if (boundOverlayEl !== overlay) {
            boundOverlayEl = overlay;

            const searchInput = document.getElementById('inputContratistaSearch');
            const estadoSelect = document.getElementById('selectContratistaEstado');
            const tecnicoSelect = document.getElementById('selectContratistaTecnico');
            const empresaSelect = document.getElementById('selectContratistaEmpresa');
            const fechaSelect = document.getElementById('selectContratistaFecha');
            const btnExport = document.getElementById('btnExportContratistaCsv');
            const btnCopyWhatsapp = document.getElementById('btnCopyContratistaWhatsapp');
            const btnCopyTable = document.getElementById('btnCopyContratistaTable');
            const workloadGrid = document.getElementById('contratistaWorkloadGrid');
            const workloadChannelBar = document.getElementById('contratistaWorkloadChannelBar');
            const btnToggleWorkload = document.getElementById('btnToggleContratistaWorkload');
            const btnClearFilters = document.getElementById('btnClearContratistaFilters');
            const chartFilterBar = document.getElementById('contratistaActiveChartFilterBar');
            const pendingOmsAlert = document.getElementById('contratistaPendingOmsAlert');
            const btnToggleClosedOutside = document.getElementById('btnToggleClosedOutside');
            const btnExportClosedOutside = document.getElementById('btnExportClosedOutsideXlsx');

            if (searchInput && typeof searchInput.addEventListener === 'function') {
                const onSearch = typeof debounceUi === 'function'
                    ? debounceUi(() => renderContratistaView(), 120)
                    : () => renderContratistaView();
                searchInput.addEventListener('input', onSearch);
            }
            if (estadoSelect && typeof estadoSelect.addEventListener === 'function') {
                estadoSelect.addEventListener('change', () => renderContratistaView());
            }
            if (tecnicoSelect && typeof tecnicoSelect.addEventListener === 'function') {
                tecnicoSelect.addEventListener('change', () => renderContratistaView());
            }
            if (empresaSelect && typeof empresaSelect.addEventListener === 'function') {
                empresaSelect.addEventListener('change', () => renderContratistaView());
            }
            if (fechaSelect && typeof fechaSelect.addEventListener === 'function') {
                fechaSelect.addEventListener('change', () => {
                    selectedClosureDate = cleanVal(fechaSelect.value);
                    renderContratistaView();
                });
            }
            if (btnExport && typeof btnExport.addEventListener === 'function') {
                btnExport.addEventListener('click', () => exportContratistaXlsx(lastVisibleEntries));
            }
            if (btnCopyWhatsapp && typeof btnCopyWhatsapp.addEventListener === 'function') {
                btnCopyWhatsapp.addEventListener('click', () => copyContratistaWhatsapp(lastVisibleEntries, btnCopyWhatsapp));
            }
            if (btnCopyTable && typeof btnCopyTable.addEventListener === 'function') {
                btnCopyTable.addEventListener('click', () => copyContratistaTable(lastVisibleEntries, btnCopyTable));
            }
            if (workloadGrid && typeof workloadGrid.addEventListener === 'function') {
                workloadGrid.addEventListener('click', ev => {
                    const card = ev.target && typeof ev.target.closest === 'function'
                        ? ev.target.closest('[data-tech-key]')
                        : null;
                    if (!card) return;
                    const techKey = card.getAttribute('data-tech-key') || '';
                    const sel = document.getElementById('selectContratistaTecnico');
                    if (sel) {
                        const curr = sel.value || '';
                        sel.value = (curr === techKey) ? '' : techKey;
                    }
                    renderContratistaView();
                });
            }
            if (btnToggleWorkload && typeof btnToggleWorkload.addEventListener === 'function') {
                btnToggleWorkload.addEventListener('click', () => {
                    setWorkloadCollapsedState(!readWorkloadCollapsedState());
                });
            }
            if (btnClearFilters && typeof btnClearFilters.addEventListener === 'function') {
                btnClearFilters.addEventListener('click', () => {
                    if (searchInput) searchInput.value = '';
                    if (estadoSelect) estadoSelect.value = '';
                    if (tecnicoSelect) tecnicoSelect.value = '';
                    if (empresaSelect) empresaSelect.value = '';
                    activePlazoFilter = '';
                    renderContratistaView();
                });
            }
            if (workloadChannelBar && typeof workloadChannelBar.addEventListener === 'function') {
                workloadChannelBar.addEventListener('click', ev => {
                    const pill = ev.target && typeof ev.target.closest === 'function'
                        ? ev.target.closest('[data-workload-channel]')
                        : null;
                    if (!pill) return;
                    const ch = pill.getAttribute('data-workload-channel') || 'all';
                    activeWorkloadChannelFilter = (ch === 'fsm' || ch === 'outside') ? ch : 'all';
                    if (readWorkloadCollapsedState()) {
                        setWorkloadCollapsedState(false);
                    }
                    renderContratistaView();
                });
            }
            if (btnToggleClosedOutside && typeof btnToggleClosedOutside.addEventListener === 'function') {
                btnToggleClosedOutside.addEventListener('click', () => {
                    isClosedOutsideExpanded = !isClosedOutsideExpanded;
                    const bodyEl = document.getElementById('contratistaClosedOutsideBody');
                    btnToggleClosedOutside.setAttribute('aria-expanded', isClosedOutsideExpanded ? 'true' : 'false');
                    const chevron = btnToggleClosedOutside.querySelector ? btnToggleClosedOutside.querySelector('.contr-closed-outside-chevron') : null;
                    if (chevron) chevron.textContent = isClosedOutsideExpanded ? '▾' : '▸';
                    if (bodyEl) {
                        bodyEl.hidden = !isClosedOutsideExpanded;
                        bodyEl.style.display = '';
                    }
                });
            }
            if (btnExportClosedOutside && typeof btnExportClosedOutside.addEventListener === 'function') {
                btnExportClosedOutside.addEventListener('click', () => {
                    exportClosedOutsideXlsx(lastClosedOutsideData.list, lastClosedOutsideData.targetDate);
                });
            }
            if (chartFilterBar && typeof chartFilterBar.addEventListener === 'function') {
                chartFilterBar.addEventListener('click', ev => {
                    const btn = ev.target && typeof ev.target.closest === 'function'
                        ? ev.target.closest('[data-clear-plazo]')
                        : null;
                    if (!btn) return;
                    activePlazoFilter = '';
                    renderContratistaView();
                });
            }
            if (pendingOmsAlert && typeof pendingOmsAlert.addEventListener === 'function') {
                pendingOmsAlert.addEventListener('click', ev => {
                    const btn = ev.target && typeof ev.target.closest === 'function'
                        ? ev.target.closest('[data-action="filter-pending-oms"]')
                        : null;
                    if (!btn) return;
                    const sel = document.getElementById('selectContratistaEstado');
                    if (sel) {
                        sel.value = (sel.value === CAT_PENDIENTE_OMS) ? '' : CAT_PENDIENTE_OMS;
                    }
                    renderContratistaView();
                });
            }
        }

        const tbody = document.getElementById('contratistaTableBody');
        if (tbody && boundTableBodyEl !== tbody && typeof tbody.addEventListener === 'function') {
            boundTableBodyEl = tbody;

            tbody.addEventListener('change', ev => {
                const input = ev && ev.target && typeof ev.target.closest === 'function'
                    ? ev.target.closest('input[data-route-ticket]')
                    : null;
                if (!input) return;
                const ticket = cleanVal(input.getAttribute('data-route-ticket'));
                if (!ticket) return;
                const rawVal = String(input.value === null || input.value === undefined ? '' : input.value).trim();
                const ordenRuta = rawVal === '' ? null : parseOrdenRuta(rawVal);
                if (rawVal !== '' && ordenRuta === null) {
                    input.value = '';
                }
                const svc = getContractorServiceSafe();
                if (svc && typeof svc.saveContractorRouteOrder === 'function') {
                    svc.saveContractorRouteOrder([{ ticket, ordenRuta }]);
                }
            });

            tbody.addEventListener('click', ev => {
                const target = ev && ev.target && typeof ev.target.closest === 'function' ? ev.target : null;
                if (!target) return;

                const moveBtn = target.closest('button[data-route-move]');
                if (moveBtn) {
                    const ticket = cleanVal(moveBtn.getAttribute('data-route-ticket'));
                    const dir = Number(moveBtn.getAttribute('data-route-move'));
                    const updates = reorderContractorRouteEntries(lastVisibleEntries, ticket, dir);
                    if (updates.length > 0) {
                        const svc = getContractorServiceSafe();
                        if (svc && typeof svc.saveContractorRouteOrder === 'function') {
                            svc.saveContractorRouteOrder(updates);
                        }
                    }
                    return;
                }

                const delBtn = target.closest('button[data-delete-contractor-ticket]');
                if (delBtn) {
                    const ticket = cleanVal(delBtn.getAttribute('data-delete-contractor-ticket'));
                    if (!ticket) return;
                    const askConfirm = typeof confirm === 'function'
                        ? confirm
                        : (typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm : null);
                    const ok = askConfirm ? askConfirm('¿Eliminar el registro de supervisión del ticket #' + ticket + '?') : true;
                    if (!ok) return;
                    const svc = getContractorServiceSafe();
                    if (svc && typeof svc.deleteContractorLog === 'function') {
                        svc.deleteContractorLog(ticket);
                    }
                    return;
                }

                const focusBtn = target.closest('button[data-focus-ticket]');
                if (focusBtn) {
                    const ticket = cleanVal(focusBtn.getAttribute('data-focus-ticket'));
                    if (!ticket) return;
                    const win = typeof window !== 'undefined' ? window : root;
                    if (win && typeof win.showMapView === 'function') win.showMapView();
                    if (win && typeof win.navigateToTicketOnMap === 'function') win.navigateToTicketOnMap(ticket);
                }
            });
        }
    }

    function renderContratistaView() {
        if (typeof document === 'undefined') return [];
        bindContratistaEventsOnce();

        const recordsMap = (typeof window !== 'undefined' && window.contractorRecordsMap instanceof Map)
            ? window.contractorRecordsMap
            : (root && root.contractorRecordsMap instanceof Map ? root.contractorRecordsMap : new Map());

        const storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
        const role = String(storage ? (storage.getItem('oms_user_role') || '') : '').trim().toLowerCase();
        const assignedContractor = String(storage ? (storage.getItem('oms_assigned_contractor') || '') : '').trim();
        const isAdmin = role === 'admin';

        const svc = (typeof window !== 'undefined' && window.ContractorSupervisionService)
            ? window.ContractorSupervisionService
            : (root && root.ContractorSupervisionService ? root.ContractorSupervisionService : null);
        const canEdit = Boolean(svc && typeof svc.canEditContractorSupervision === 'function' && svc.canEditContractorSupervision());

        const searchInput = document.getElementById('inputContratistaSearch');
        const estadoSelect = document.getElementById('selectContratistaEstado');
        const tecnicoSelect = document.getElementById('selectContratistaTecnico');
        const empresaSelect = document.getElementById('selectContratistaEmpresa');
        const empresaWrap = document.getElementById('contratistaEmpresaFilterWrap');
        const workloadGrid = document.getElementById('contratistaWorkloadGrid');
        const workloadSection = document.getElementById('contratistaWorkloadSection');

        if (empresaWrap) {
            empresaWrap.hidden = !isAdmin;
            empresaWrap.style.display = '';
        } else if (empresaSelect) {
            empresaSelect.hidden = !isAdmin;
            empresaSelect.style.display = '';
        }

        // Poblar filtros dinámicos con el universo permitido para el usuario
        const scopedAll = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor
        });

        syncEstadoSelectOptions(
            estadoSelect,
            scopedAll.map(r => cleanVal(r.estado).toUpperCase()),
            'Todos los estados',
            { hasPendingOms: scopedAll.some(isClosedPendingOmsSafe) }
        );

        syncTecnicoSelectOptions(tecnicoSelect, scopedAll, 'Todos los técnicos');

        if (isAdmin) {
            syncSelectOptions(
                empresaSelect,
                scopedAll.map(r => cleanVal(r.empresa).toUpperCase()),
                'Todas las empresas'
            );
        }

        const estadoFilter = estadoSelect ? estadoSelect.value : '';
        const tecnicoFilter = tecnicoSelect ? tecnicoSelect.value : '';
        const empresaFilter = (isAdmin && empresaSelect) ? empresaSelect.value : '';
        const query = searchInput ? searchInput.value : '';

        const btnClearFilters = document.getElementById('btnClearContratistaFilters');
        if (btnClearFilters) {
            const hasAnyActiveFilter = Boolean(cleanVal(query) || cleanVal(estadoFilter) || cleanVal(tecnicoFilter) || cleanVal(empresaFilter) || cleanVal(activePlazoFilter));
            btnClearFilters.hidden = !hasAnyActiveFilter;
            btnClearFilters.style.display = '';
        }
        syncWorkloadCollapseUi();

        const scopedAllFilteredByEmpresa = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor,
            empresaFilter
        });

        // Banner de alerta: cerrados en campo guardados sin enviar a Cerrar OMS
        const pendingOmsEntries = scopedAllFilteredByEmpresa.filter(isClosedPendingOmsSafe);
        const pendingAlertEl = document.getElementById('contratistaPendingOmsAlert');
        if (pendingAlertEl) {
            if (pendingOmsEntries.length > 0) {
                const isFilteringPending = estadoFilter === CAT_PENDIENTE_OMS;
                const btnLabel = isFilteringPending ? 'Quitar filtro' : 'Ver pendientes de Cerrar OMS';
                pendingAlertEl.innerHTML = `
                    <span class="contr-pending-oms-alert-text">⚠️ ${pendingOmsEntries.length} ticket(s) cerrados en campo guardados pero pendientes de enviar a Cerrar OMS.</span>
                    <button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-pending-oms-alert-btn" data-action="filter-pending-oms">${btnLabel}</button>
                `;
                pendingAlertEl.hidden = false;
                pendingAlertEl.style.display = 'flex';
            } else {
                pendingAlertEl.innerHTML = '';
                pendingAlertEl.hidden = true;
                pendingAlertEl.style.display = 'none';
            }
        }

        const scopedCompanyOms = getScopedCompanyOmsRecords({
            role,
            assignedContractor,
            empresaFilter
        });

        // Renderizar chip de filtro activo por plazo (si existe en el DOM)
        renderActiveChartFilterBar(document.getElementById('contratistaActiveChartFilterBar'));

        // Renderizar gráficos interactivos con cross-filtering (si el manager y el grid están disponibles)
        const chartsMgr = (typeof window !== 'undefined' && window.ContractorChartsManager)
            ? window.ContractorChartsManager
            : (root && root.ContractorChartsManager ? root.ContractorChartsManager : null);

        const cierreOmsRows = (typeof window !== 'undefined' && Array.isArray(window.contractorCierreOmsRecords))
            ? window.contractorCierreOmsRecords
            : (root && Array.isArray(root.contractorCierreOmsRecords) ? root.contractorCierreOmsRecords : []);
        const contractorClosedRows = (typeof window !== 'undefined' && Array.isArray(window.contractorClosedHistoryRecords))
            ? window.contractorClosedHistoryRecords
            : (root && Array.isArray(root.contractorClosedHistoryRecords) ? root.contractorClosedHistoryRecords : []);
        const ejecutadosRecords = (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords))
            ? window.ejecutadosRecords
            : (root && Array.isArray(root.ejecutadosRecords) ? root.ejecutadosRecords : []);
        const tecnicosRecords = (typeof window !== 'undefined' && Array.isArray(window.tecnicosRecords))
            ? window.tecnicosRecords
            : (root && Array.isArray(root.tecnicosRecords) ? root.tecnicosRecords : []);

        const fsmVsOutsideData = (chartsMgr && typeof chartsMgr.buildFsmVsOutsideClosureData === 'function')
            ? chartsMgr.buildFsmVsOutsideClosureData({
                ejecutadosRecords,
                tecnicosRecords,
                cierreOmsRows,
                contractorClosedRows,
                activeEntries: scopedAllFilteredByEmpresa,
                targetDate: selectedClosureDate,
                role,
                assignedContractor,
                empresaFilter
            })
            : null;

        syncContratistaFechaSelect(fsmVsOutsideData, chartsMgr);

        if (chartsMgr && typeof chartsMgr.renderContractorCharts === 'function') {
            const gridEl = document.getElementById('contratistaChartsGrid');
            if (gridEl && boundChartsGridEl !== gridEl && typeof chartsMgr.initChartsCollapseToggle === 'function') {
                boundChartsGridEl = gridEl;
                chartsMgr.initChartsCollapseToggle();
            }
            if (gridEl) {
                chartsMgr.renderContractorCharts({
                    gridEl,
                    entries: scopedAllFilteredByEmpresa,
                    allCompanyOmsRecords: scopedCompanyOms,
                    recordsMap,
                    cierreOmsRows,
                    contractorClosedRows,
                    ejecutadosRecords,
                    tecnicosRecords,
                    fsmVsOutsideData,
                    closureDate: selectedClosureDate,
                    role,
                    assignedContractor,
                    empresaFilter,
                    service: svc,
                    activeFilters: {
                        tecnico: tecnicoFilter,
                        estado: mapSelectEstadoToChartFilter(estadoFilter),
                        plazo: activePlazoFilter
                    },
                    onFilterSelect: handleChartFilterSelect,
                    onClosureDateChange: (nextDate) => {
                        selectedClosureDate = cleanVal(nextDate);
                        renderContratistaView();
                    }
                });
            }
        }

        // Base de carga por técnico: filtrada por empresa/estado/plazo/búsqueda, sin filtrar por técnico
        const workloadBaseEntries = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor,
            estadoFilter,
            plazoFilter: activePlazoFilter,
            empresaFilter,
            query
        });

        renderContractorWorkloadGrid(workloadGrid, workloadSection, workloadBaseEntries, tecnicoFilter, {
            cierreOmsRows,
            tecnicosRecords,
            targetDate: selectedClosureDate,
            role,
            assignedContractor,
            empresaFilter,
            service: svc
        });

        renderClosedOutsideHistorySection(fsmVsOutsideData);

        const rawEntries = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor,
            estadoFilter,
            tecnicoFilter,
            plazoFilter: activePlazoFilter,
            empresaFilter,
            query
        });

        const entries = currentSortCol
            ? sortContractorEntries(rawEntries, currentSortCol, currentSortDir)
            : rawEntries;

        updateContratistaSortHeaders();
        lastVisibleEntries = entries;

        // Actualizar KPIs
        const kpis = computeContractorKpis(entries);
        const elTotal = document.getElementById('contrKpiTotal');
        const elEnCurso = document.getElementById('contrKpiEnCurso');
        const elEjecutados = document.getElementById('contrKpiEjecutados');
        const elConDescargo = document.getElementById('contrKpiConDescargo');
        const elCount = document.getElementById('contratistaFilteredCount');

        if (elTotal) elTotal.textContent = String(kpis.total);
        if (elEnCurso) elEnCurso.textContent = String(kpis.enCurso);
        if (elEjecutados) elEjecutados.textContent = String(kpis.ejecutados);
        if (elConDescargo) elConDescargo.textContent = String(kpis.conDescargo);
        if (elCount) elCount.textContent = String(entries.length);

        const tbody = document.getElementById('contratistaTableBody');
        if (!tbody) return entries;

        if (entries.length === 0) {
            const emptyMsg = scopedAll.length === 0
                ? 'Aún no existen registros activos de supervisión del contratista.'
                : 'No se encontraron registros que coincidan con los filtros aplicados.';
            tbody.innerHTML = `
                <tr>
                    <td colspan="14" class="td-empty-cell">${escapeHtmlSafe(emptyMsg)}</td>
                </tr>
            `;
            return entries;
        }

        tbody.innerHTML = entries.map(row => {
            const ticket = cleanVal(row.ticket);
            const escTicket = escapeHtmlSafe(ticket);
            const estado = cleanVal(row.estado) || 'PENDIENTE';
            const badgeClass = getBadgeClassSafe(estado);
            const descargo = cleanVal(row.descargo);
            const ordenVal = parseOrdenRuta(row.ordenRuta);
            const isClosedRow = Boolean(
                svc && typeof svc.isTicketClosedForContractor === 'function'
                    ? svc.isTicketClosedForContractor(ticket)
                    : (row.closedOms === true)
            );
            const isPendingOmsRow = isClosedPendingOmsSafe(row);

            const ticketCellHtml = `<button type="button" class="td-ticket-link contr-ticket-map-btn" data-focus-ticket="${escTicket}" title="Ubicar ticket ${escTicket} en el mapa"><strong>${escTicket || '--'}</strong></button>`;

            const rutaCellHtml = (canEdit && !isClosedRow)
                ? `<div class="contr-route-controls"><input type="number" min="1" max="999" class="contr-route-input" data-route-ticket="${escTicket}" value="${ordenVal !== null ? ordenVal : ''}" placeholder="—" aria-label="Orden de ruta para ticket ${escTicket}"><div class="contr-route-arrows"><button type="button" class="contr-route-arrow" data-route-move="-1" data-route-ticket="${escTicket}" title="Subir en ruta">▲</button><button type="button" class="contr-route-arrow" data-route-move="1" data-route-ticket="${escTicket}" title="Bajar en ruta">▼</button></div></div>`
                : (ordenVal !== null ? `<span class="contr-route-badge">#${ordenVal}</span>` : '<span class="sup-cell-muted">--</span>');

            const actionButtons = [];
            if (canEdit) {
                actionButtons.push(
                    isClosedRow
                        ? `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn is-locked" onclick="openContractorSupModal('${escTicket}')" title="Ticket cerrado (${escapeHtmlSafe(estado)}) — Solo lectura">🔒 Ver</button>`
                        : `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn" onclick="openContractorSupModal('${escTicket}')" title="Editar seguimiento y descargo del ticket ${escTicket}">✏️ Editar</button>`
                );
            } else if (isAdmin) {
                actionButtons.push(
                    `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn" onclick="openSupervisorModal('${escTicket}')" title="Abrir ticket ${escTicket} en Supervisión PLUZ">🛡️ Ver en PLUZ</button>`
                );
            }

            if (ticket && row.source !== 'fsm' && ((canEdit && !isClosedRow) || isAdmin)) {
                actionButtons.push(
                    `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn contr-delete-btn" data-delete-contractor-ticket="${escTicket}" title="Eliminar registro de supervisión del ticket ${escTicket}" aria-label="Eliminar registro ${escTicket}">🗑️</button>`
                );
            }

            const actionHtml = actionButtons.length > 0
                ? `<div class="contr-action-group">${actionButtons.join('')}</div>`
                : '<span class="sup-cell-muted">—</span>';

            const tecnicoName = cleanVal(row.tecnico);
            const tecnicoTel = cleanVal(row.tecnicoTelefono);
            const tecnicoInfo = cleanVal(row.tecnicoInfo);
            const telDigits = tecnicoTel.replace(/\D+/g, '');
            const fsmTecnicoLabel = cleanVal(row.fsmTecnico);
            const fsmMismatchNoteHtml = (row.fsmMismatch && fsmTecnicoLabel)
                ? `<div class="contr-fsm-mismatch-note">⚠️ Distinto en FSM: ${escapeHtmlSafe(fsmTecnicoLabel)}</div>`
                : '';
            const tecnicoCellHtml = tecnicoName
                ? `
                    <div class="sup-cell-jc">${escapeHtmlSafe(tecnicoName)}</div>
                    ${tecnicoTel ? `<div class="sup-cell-jc-phone"><span>📞 ${escapeHtmlSafe(tecnicoTel)}</span>${telDigits ? `<button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${escapeHtmlSafe(telDigits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button>` : ''}</div>` : ''}
                    ${tecnicoInfo ? `<div class="contractor-sup-meta">${escapeHtmlSafe(tecnicoInfo)}</div>` : ''}
                    ${fsmMismatchNoteHtml}
                `
                : `<span class="sup-cell-muted">--</span>${fsmMismatchNoteHtml}`;

            const fsmOriginBadgeHtml = row.source === 'fsm'
                ? ' <span class="contr-fsm-origin-badge" title="Asignado en SAP/FSM">FSM</span>'
                : '';
            const pendingOmsBadgeHtml = isPendingOmsRow
                ? ' <span class="contr-pending-oms-badge" title="Guardado como cerrado pero pendiente de presionar Cerrar OMS">⏳ Falta Cerrar OMS</span>'
                : '';
            const rowClasses = [];
            if (row.fsmMismatch) rowClasses.push('contr-row-fsm-mismatch');
            if (isPendingOmsRow) rowClasses.push('contr-row-pending-oms');
            const trClassAttr = rowClasses.length > 0 ? ` class="${rowClasses.join(' ')}"` : '';

            return `
                <tr${trClassAttr}>
                    <td class="td-cell-mono">${ticketCellHtml}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.odm) || '--')}</td>
                    <td><span class="tech-tag-badge tech-tag-empresa">${escapeHtmlSafe(cleanVal(row.empresa) || '--')}</span></td>
                    <td><span class="sup-status-badge ${badgeClass}">${escapeHtmlSafe(estado)}</span>${fsmOriginBadgeHtml}${pendingOmsBadgeHtml}</td>
                    <td>${tecnicoCellHtml}</td>
                    <td class="td-cell-center contr-route-cell">${rutaCellHtml}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.codigo) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.horaRestauracion) || '--')}</td>
                    <td class="contratista-descargo-cell" title="${escapeHtmlSafe(descargo)}">${descargo ? escapeHtmlSafe(descargo) : '<span class="sup-cell-muted">Sin descargo</span>'}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.sed) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.suministro) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.intervalo) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.fecha) || '--')}</td>
                    <td class="td-cell-center">${actionHtml}</td>
                </tr>
            `;
        }).join('');

        return entries;
    }

    return {
        CAT_EN_CURSO,
        CAT_CERRADO,
        CAT_PENDIENTE_OMS,
        isClosedPendingOmsSafe,
        parseOrdenRuta,
        sortContractorEntries,
        sortContratistaTable,
        reorderContractorRouteEntries,
        syncEstadoSelectOptions,
        handleChartFilterSelect,
        buildUnifiedContractorEntries,
        getVisibleContractorEntries,
        resolveDeadlineBucketForTicket,
        getScopedCompanyOmsRecords,
        getActivePlazoFilter,
        setActivePlazoFilter,
        computeContractorKpis,
        computeContractorTechWorkload,
        renderClosedOutsideHistorySection,
        normalizeDateToYmd,
        getTodayLimaDateStr,
        resolveOmsGeoForTicket,
        buildContratistaMultiStopMapsUrl,
        buildContratistaWhatsappDispatch,
        buildContratistaTsvTable,
        copyContratistaWhatsapp,
        copyContratistaTable,
        buildContratistaCsvContent,
        buildContratistaExcelRows,
        exportContratistaXlsx,
        exportContratistaCsv,
        buildClosedOutsideExcelRows,
        buildClosedOutsideCsvContent,
        exportClosedOutsideCsv,
        exportClosedOutsideXlsx,
        renderContratistaView
    };
}));
