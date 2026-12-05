/**
 * Contractor Charts Manager - 4 Gráficos Operativos Interactivos para la Vista Contratista
 * Pure SVG + Semantic HTML (cero librerías externas), agregaciones O(n) y cross-filtering.
 * UMD / Browser friendly (exporta `window.ContractorChartsManager`).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ContractorChartsManager = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.ContractorChartsManager = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    const SIN_TECNICO_KEY = '__SIN_TECNICO__';
    const SIN_TECNICO_LABEL = 'Sin técnico';
    const COLLAPSE_STORAGE_KEY = 'oms_contractor_charts_collapsed';

    const STATE_PALETTE = Object.freeze({
        sinTomar: '#f97316',
        pendiente: '#22c55e',
        enCurso: '#2563eb',
        impedido: '#9333ea',
        derivado: '#d97706',
        cerrado: '#64748b'
    });

    const STATE_META = Object.freeze([
        { key: 'sinTomar', label: 'Sin tomar', color: STATE_PALETTE.sinTomar, filterEstado: 'SIN_TOMAR' },
        { key: 'pendiente', label: 'Pendiente', color: STATE_PALETTE.pendiente, filterEstado: 'PENDIENTE' },
        { key: 'enCurso', label: 'En curso', color: STATE_PALETTE.enCurso, filterEstado: 'EN_CURSO' },
        { key: 'impedido', label: 'Impedido', color: STATE_PALETTE.impedido, filterEstado: 'IMPEDIDO' },
        { key: 'derivado', label: 'Derivado', color: STATE_PALETTE.derivado, filterEstado: 'DERIVADO' },
        { key: 'cerrado', label: 'Cerrado', color: STATE_PALETTE.cerrado, filterEstado: 'CERRADO' }
    ]);

    const WORKLOAD_SEGMENTS = Object.freeze([
        { key: 'pendiente', label: 'Pendiente', color: STATE_PALETTE.pendiente, filterEstado: 'PENDIENTE' },
        { key: 'enCurso', label: 'En curso', color: STATE_PALETTE.enCurso, filterEstado: 'EN_CURSO' },
        { key: 'impedido', label: 'Impedido', color: STATE_PALETTE.impedido, filterEstado: 'IMPEDIDO' },
        { key: 'derivado', label: 'Derivado', color: STATE_PALETTE.derivado, filterEstado: 'DERIVADO' },
        { key: 'cerrado', label: 'Cerrado', color: STATE_PALETTE.cerrado, filterEstado: 'CERRADO' }
    ]);

    const WORKLOAD_CLOSURE_SEGMENTS = Object.freeze([
        { key: 'cerradosOmsHoy', label: 'Cerr. OMS hoy', color: '#10b981', filterEstado: 'CERRADO' },
        { key: 'cerradosFsmHoy', label: 'Cerr. FSM hoy', color: '#0ea5e9', filterEstado: 'CERRADO' }
    ]);

    const _gridStateMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    let _tooltipEl = null;
    let _tooltipHideTimer = null;
    let _tooltipWasVisible = false;
    let _collapseBoundBtn = null;

    function cleanVal(raw) {
        if (raw === null || raw === undefined || raw === '') return '';
        const s = String(raw).trim();
        return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
    }

    function normalizeText(val) {
        return String(val === null || val === undefined ? '' : val)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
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
        return String(val === null || val === undefined ? '' : val).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function extractTicketId(rec) {
        if (!rec || typeof rec !== 'object') return '';
        return cleanVal(
            rec.ticket ||
            rec.Ticket ||
            rec.TICKET ||
            rec.incidencia ||
            rec.Incidencia ||
            rec.INCIDENCIA ||
            rec.nro_incidencia ||
            rec.codigo_incidencia ||
            rec.id ||
            ''
        );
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
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    function normalizeDateToYmd(raw) {
        if (!raw) return '';
        if (raw instanceof Date) {
            if (Number.isNaN(raw.getTime())) return '';
            const pad = (n) => String(n).padStart(2, '0');
            return `${raw.getFullYear()}-${pad(raw.getMonth() + 1)}-${pad(raw.getDate())}`;
        }
        const s = cleanVal(raw);
        if (!s) return '';
        const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (isoMatch) {
            return `${isoMatch[1]}-${String(Number(isoMatch[2])).padStart(2, '0')}-${String(Number(isoMatch[3])).padStart(2, '0')}`;
        }
        const latMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
        if (latMatch) {
            return `${latMatch[3]}-${String(Number(latMatch[2])).padStart(2, '0')}-${String(Number(latMatch[1])).padStart(2, '0')}`;
        }
        return '';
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
        if (tokensA.join(' ') === tokensB.join(' ')) return true;

        const setA = new Set(tokensA);
        const setB = new Set(tokensB);
        const smaller = setA.size <= setB.size ? setA : setB;
        const larger = setA.size <= setB.size ? setB : setA;

        if (smaller.size >= 2) {
            let allExact = true;
            for (const tok of smaller) {
                if (!larger.has(tok)) {
                    allExact = false;
                    break;
                }
            }
            if (allExact) return true;

            const matchesWithInitials = (shortArr, longArr) => {
                const used = new Set();
                let fullMatches = 0;
                for (let i = 0; i < shortArr.length; i++) {
                    const tok = shortArr[i];
                    if (tok.length >= 2) {
                        const idx = longArr.findIndex((lt, li) => !used.has(li) && lt === tok);
                        if (idx === -1) return false;
                        used.add(idx);
                        fullMatches += 1;
                    }
                }
                if (fullMatches < 1) return false;
                for (let i = 0; i < shortArr.length; i++) {
                    const tok = shortArr[i];
                    if (tok.length === 1) {
                        const idx = longArr.findIndex((lt, li) => !used.has(li) && lt.startsWith(tok));
                        if (idx === -1) return false;
                        used.add(idx);
                    }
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

    function resolveCanonicalTechName(rawName, candidatesOverride, svcOverride) {
        const cleaned = cleanVal(rawName);
        if (!cleaned) return { matched: false, canonicalName: '' };
        const upper = cleaned.toUpperCase();
        const svc = svcOverride
            || (typeof window !== 'undefined' && window.ContractorSupervisionService)
            || (root && root.ContractorSupervisionService)
            || null;
        if (svc && typeof svc.resolveCanonicalOperaLogName === 'function') {
            const res = svc.resolveCanonicalOperaLogName(upper, candidatesOverride);
            if (res && res.matched && cleanVal(res.canonicalName)) {
                return { matched: true, canonicalName: cleanVal(res.canonicalName).toUpperCase() };
            }
        }
        if (Array.isArray(candidatesOverride)) {
            const match = candidatesOverride.find(c => {
                if (!c || typeof c !== 'object') return false;
                const cName = cleanVal(c.nombres || c.nombre || c.tecnico || '');
                return cName && matchTechnicianNames(upper, cName);
            });
            if (match) {
                return { matched: true, canonicalName: cleanVal(match.nombres || match.nombre || match.tecnico).toUpperCase() };
            }
        }
        return { matched: false, canonicalName: upper };
    }

    function matchesCompanyIsolation(row, role, assignedContractor, empresaFilter) {
        if (!row || typeof row !== 'object') return false;
        const normRole = String(role || '').trim().toLowerCase();
        const normAssigned = normalizeText(assignedContractor);
        const normEmpresa = normalizeText(empresaFilter);
        if (!normRole && (!normEmpresa || normEmpresa === 'ALL')) return true;

        const emp = extractRowField(row, [
            'Empresa', 'empresa', 'Contratista', 'CONTRATISTA', 'contratista', 'Pto.tbjo.responsable'
        ]);
        const rowEmp = normalizeText(emp);

        if (normRole && normRole !== 'admin') {
            if (!normAssigned || normAssigned === '*') return false;
            return rowEmp === normAssigned;
        }
        if (normEmpresa && normEmpresa !== 'ALL') {
            return rowEmp === normEmpresa;
        }
        return true;
    }

    function extractCierreOmsDateYmd(row) {
        if (!row || typeof row !== 'object') return '';
        const candidates = [
            row.Fecha_Registro, row.fecha_registro,
            row.Fecha_Hora, row.fecha_hora,
            row.Fecha, row.fecha,
            row.Hora_Restauracion, row.horaRestauracion, row.hora_restauracion
        ];
        for (let i = 0; i < candidates.length; i++) {
            const ymd = normalizeDateToYmd(candidates[i]);
            if (ymd) return ymd;
        }
        return '';
    }

    function extractContractorClosedDateYmd(row) {
        if (!row || typeof row !== 'object') return '';
        const candidates = [
            row.Fecha_Cierre, row.fecha_cierre, row.Hora_Restauracion, row.horaRestauracion,
            row.Fecha_Registro, row.Fecha_Hora, row.Fecha, row.fecha
        ];
        for (let i = 0; i < candidates.length; i++) {
            const ymd = normalizeDateToYmd(candidates[i]);
            if (ymd) return ymd;
        }
        return '';
    }

    function extractEjecutadoRestauracionRaw(row) {
        return extractRowField(row, [
            'Hora de restauración', 'Hora de restauracion', 'Hora de restauracin',
            'Fecha de restauración', 'Fecha de restauracion', 'Fecha Cierre',
            'Hora_Restauracion', 'horaRestauracion', 'fecha_cierre', 'Fecha', 'fecha'
        ]);
    }

    function extractEjecutadoDateYmd(row) {
        if (!row || typeof row !== 'object') return '';
        const rest = extractEjecutadoRestauracionRaw(row);
        const ymd = normalizeDateToYmd(rest);
        if (ymd) return ymd;
        return normalizeDateToYmd(extractRowField(row, ['día', 'dia', 'Dia', 'Fecha', 'fecha']));
    }

    function extractTecnicosRowDateYmd(row) {
        if (!row || typeof row !== 'object') return '';
        const candidates = [
            row['día'], row.dia, row.Dia, row.Fecha, row.fecha,
            row['Último trabajo'], row['Primer trabajo'],
            row.Hora_Restauracion, row.horaRestauracion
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
            return rawDetail.map(item => (typeof item === 'string' ? cleanVal(item) : extractTicketId(item)).toUpperCase()).filter(Boolean);
        }
        if (typeof rawDetail === 'string' && rawDetail.trim()) {
            try {
                const parsed = JSON.parse(rawDetail);
                if (Array.isArray(parsed)) {
                    return parsed.map(item => (typeof item === 'string' ? cleanVal(item) : extractTicketId(item)).toUpperCase()).filter(Boolean);
                }
            } catch (_) {
                // ignore malformed JSON
            }
        }
        const single = extractTicketId(row).toUpperCase();
        return single ? [single] : [];
    }

    function lookupRecordInMap(recordsMap, rawTicket) {
        if (!recordsMap) return null;
        const raw = cleanVal(rawTicket);
        if (!raw) return null;
        const lower = raw.toLowerCase();
        const upper = raw.toUpperCase();

        if (typeof recordsMap.get === 'function') {
            return recordsMap.get(lower) || recordsMap.get(upper) || recordsMap.get(raw) || null;
        }
        if (typeof recordsMap === 'object') {
            return recordsMap[lower] || recordsMap[upper] || recordsMap[raw] || null;
        }
        return null;
    }

    function unwrapLatest(record) {
        if (!record || typeof record !== 'object') return null;
        if (record.latest && typeof record.latest === 'object') return record.latest;
        if ('estado' in record || 'ticket' in record || 'tecnico' in record) return record;
        return null;
    }

    function classifyState(estadoRaw, fallbackForTracked) {
        const st = normalizeText(estadoRaw);
        if (st === 'PENDIENTE' || st === 'ASIGNADO (FSM)') return 'pendiente';
        if (st === 'EN CAMINO' || st === 'EN EJECUCION' || st === 'EN EJECUCION (FSM)' || st === 'EN SITIO') return 'enCurso';
        if (st === 'IMPEDIDO') return 'impedido';
        if (st === 'DERIVADO') return 'derivado';
        if (st === 'C. CAMPO' || st === 'C.CAMPO' || st === 'EJECUTADO') return 'cerrado';
        return fallbackForTracked || null;
    }

    function isClosureState(estadoRaw) {
        const st = normalizeText(estadoRaw);
        return st === 'C. CAMPO' || st === 'C.CAMPO' || st === 'EJECUTADO';
    }

    function extractHourFromRestauracion(raw) {
        const s = cleanVal(raw);
        if (!s) return null;

        // Matches YYYY-MM-DD HH:mm(:ss), YYYY-MM-DDTHH:mm, DD/MM/YYYY HH:mm, or plain HH:mm(:ss)
        const match = s.match(/(?:^|\s|T)(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*$|\s)/);
        if (!match) return null;

        const hour = Number(match[1]);
        const minute = Number(match[2]);
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
        if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
        return hour;
    }

    function formatHourLabel(hour) {
        return `${String(hour).padStart(2, '0')}h`;
    }

    function formatYmdToPe(ymd) {
        const s = cleanVal(ymd);
        const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return s;
        return `${m[3]}/${m[2]}/${m[1]}`;
    }

    /**
     * 1. Carga por Técnico (JC) — O(n), soporta cierres diarios (CIERRE_OMS / SEGUIMIENTO_TECNICOS)
     * y filtro por canal ('all' | 'fsm' | 'outside').
     */
    function buildTechWorkloadChartData(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        const opts = options && typeof options === 'object' ? options : {};
        const showAll = Boolean(opts.showAll);
        const rawLimit = Number(opts.limit);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 8;

        const hasClosureInput = Array.isArray(opts.cierreOmsRows) || Array.isArray(opts.tecnicosRecords);
        const hasChannelOpt = opts.channelFilter !== undefined && opts.channelFilter !== null;
        const channelFilter = (opts.channelFilter === 'fsm' || opts.channelFilter === 'outside')
            ? opts.channelFilter
            : 'all';

        const svc = opts.service || null;
        const candidatesOverride = Array.isArray(opts.operaLogCandidates) ? opts.operaLogCandidates : undefined;
        const role = opts.role !== undefined ? String(opts.role || '').trim().toLowerCase() : '';
        const assignedContractor = opts.assignedContractor !== undefined ? String(opts.assignedContractor || '').trim() : '';
        const empresaFilter = opts.empresaFilter !== undefined ? String(opts.empresaFilter || '').trim() : '';

        const scopedCierreOms = Array.isArray(opts.cierreOmsRows)
            ? opts.cierreOmsRows.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter))
            : [];
        const scopedTecnicos = Array.isArray(opts.tecnicosRecords)
            ? opts.tecnicosRecords.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter))
            : [];

        const todayLima = getTodayLimaDateStr();
        const explicitDate = normalizeDateToYmd(opts.targetDate);
        const availDateSet = new Set();
        for (let i = 0; i < scopedCierreOms.length; i++) {
            const d = extractCierreOmsDateYmd(scopedCierreOms[i]);
            if (d && (d <= todayLima || (explicitDate && d === explicitDate))) availDateSet.add(d);
        }
        for (let i = 0; i < scopedTecnicos.length; i++) {
            const d = extractTecnicosRowDateYmd(scopedTecnicos[i]);
            if (d && (d <= todayLima || (explicitDate && d === explicitDate))) availDateSet.add(d);
        }
        const availDates = Array.from(availDateSet).sort((a, b) => b.localeCompare(a));
        const targetDate = explicitDate
            || (availDates.includes(todayLima) ? todayLima : (availDates[0] || todayLima));

        const groups = new Map();

        const createBucket = (key, label) => ({
            key,
            label,
            channel: 'outside',
            pendiente: 0,
            enCurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0,
            cerradosOmsHoy: 0,
            cerradosFsmHoy: 0,
            total: 0,
            _seenActive: new Set(),
            _seenCierreOms: new Set(),
            _seenFsmClosed: new Set()
        });

        const getOrMergeBucket = (rawName) => {
            const cleaned = cleanVal(rawName);
            if (!cleaned) {
                let sinBucket = groups.get(SIN_TECNICO_KEY);
                if (!sinBucket) {
                    sinBucket = createBucket(SIN_TECNICO_KEY, SIN_TECNICO_LABEL);
                    groups.set(SIN_TECNICO_KEY, sinBucket);
                }
                return sinBucket;
            }

            const resolved = (hasClosureInput || candidatesOverride || svc)
                ? resolveCanonicalTechName(cleaned, candidatesOverride, svc)
                : { matched: false, canonicalName: cleaned.toUpperCase() };
            const canonicalKey = cleanVal(resolved.canonicalName || cleaned).toUpperCase();
            const label = resolved.matched ? canonicalKey : cleaned;

            let bucket = groups.get(canonicalKey);
            if (!bucket) {
                for (const [existingKey, existingBucket] of groups.entries()) {
                    if (existingKey === SIN_TECNICO_KEY) continue;
                    if (matchTechnicianNames(canonicalKey, existingKey)) {
                        bucket = existingBucket;
                        if (resolved.matched || canonicalKey.length > existingKey.length) {
                            groups.delete(existingKey);
                            bucket.key = canonicalKey;
                            bucket.label = resolved.matched ? canonicalKey : (canonicalKey.length > existingBucket.label.length ? label : existingBucket.label);
                            groups.set(canonicalKey, bucket);
                        }
                        break;
                    }
                }
            }
            if (!bucket) {
                bucket = createBucket(canonicalKey, label);
                groups.set(canonicalKey, bucket);
            }
            return bucket;
        };

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row || typeof row !== 'object') continue;

            const bucket = getOrMergeBucket(row.tecnico);
            const tkKey = extractTicketId(row).toUpperCase();
            if (tkKey) bucket._seenActive.add(tkKey);

            bucket.total += 1;
            const stateKey = classifyState(row.estado, null);
            if (stateKey && stateKey !== 'sinTomar') {
                bucket[stateKey] += 1;
            }

            const fsmTech = cleanVal(row.fsmTecnico);
            if (row.source === 'fsm') {
                bucket.channel = 'fsm';
            } else if (fsmTech && bucket.key !== SIN_TECNICO_KEY && matchTechnicianNames(fsmTech, bucket.key)) {
                bucket.channel = 'fsm';
            }
        }

        for (let i = 0; i < scopedCierreOms.length; i++) {
            const row = scopedCierreOms[i];
            const rowDate = extractCierreOmsDateYmd(row);
            if (rowDate && rowDate !== targetDate) continue;
            if (!rowDate && opts.targetDate) continue;

            const rawTech = extractRowField(row, ['Tecnico', 'tecnico', 'Técnico', 'Tecnico (JC)', 'TECNICO']);
            const bucket = getOrMergeBucket(rawTech);
            const tkKey = extractTicketId(row).toUpperCase();
            if (tkKey && bucket._seenCierreOms.has(tkKey)) continue;
            if (tkKey) bucket._seenCierreOms.add(tkKey);

            bucket.cerradosOmsHoy += 1;
            if (!tkKey || !bucket._seenActive.has(tkKey)) {
                bucket.total += 1;
            }
        }

        for (let i = 0; i < scopedTecnicos.length; i++) {
            const row = scopedTecnicos[i];
            if (!row || row.__isSynthetic) continue;

            const rowDate = extractTecnicosRowDateYmd(row);
            if (rowDate && rowDate !== targetDate) continue;
            if (!rowDate && opts.targetDate) continue;

            const rawTech = extractRowField(row, ['Tecnico visible', 'Tecnico', 'Técnico', 'tecnico', 'nombre']);
            if (!rawTech || normalizeText(rawTech) === 'SIN ASIGNAR') continue;

            const bucket = getOrMergeBucket(rawTech);
            bucket.channel = 'fsm';

            const tickets = parseTecnicosRowTickets(row);
            if (tickets.length > 0) {
                for (let j = 0; j < tickets.length; j++) {
                    const tkKey = tickets[j];
                    if (bucket._seenFsmClosed.has(tkKey)) continue;
                    bucket._seenFsmClosed.add(tkKey);
                    bucket.cerradosFsmHoy += 1;
                    if (!bucket._seenActive.has(tkKey) && !bucket._seenCierreOms.has(tkKey)) {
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

        const allUnfiltered = Array.from(groups.values()).map((b) => {
            delete b._seenActive;
            delete b._seenCierreOms;
            delete b._seenFsmClosed;
            return b;
        }).sort((a, b) => {
            if (a.key === SIN_TECNICO_KEY && b.key !== SIN_TECNICO_KEY) return 1;
            if (b.key === SIN_TECNICO_KEY && a.key !== SIN_TECNICO_KEY) return -1;
            if (b.total !== a.total) return b.total - a.total;
            return a.label.localeCompare(b.label);
        });

        const channelCounts = {
            all: allUnfiltered.length,
            fsm: allUnfiltered.filter(r => r.channel === 'fsm').length,
            outside: allUnfiltered.filter(r => r.channel === 'outside').length
        };

        const allRows = channelFilter === 'all'
            ? allUnfiltered
            : allUnfiltered.filter(r => r.channel === channelFilter);

        let maxTotal = 0;
        let hasDailyClosures = false;
        for (let i = 0; i < allRows.length; i++) {
            if (allRows[i].total > maxTotal) maxTotal = allRows[i].total;
            if (allRows[i].cerradosOmsHoy > 0 || allRows[i].cerradosFsmHoy > 0) {
                hasDailyClosures = true;
            }
        }

        const rows = showAll ? allRows : allRows.slice(0, limit);

        const result = {
            rows,
            totalTechnicians: allRows.length,
            hasMore: allRows.length > limit && !showAll,
            maxTotal
        };

        if (hasClosureInput || hasChannelOpt || (channelCounts.fsm > 0 && channelCounts.outside > 0)) {
            result.channelCounts = channelCounts;
            result.channelFilter = channelFilter;
            result.hasDailyClosures = hasDailyClosures || hasClosureInput;
        }

        return result;
    }

    /**
     * 2. Avance del Turno (Donut de Cobertura) — O(n)
     */
    function buildCoverageDonutData(allCompanyOmsRecords, recordsMap) {
        const omsList = Array.isArray(allCompanyOmsRecords) ? allCompanyOmsRecords : [];
        const counts = {
            sinTomar: 0,
            pendiente: 0,
            enCurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0
        };

        const seenTickets = new Set();

        for (let i = 0; i < omsList.length; i++) {
            const rec = omsList[i];
            if (!rec || typeof rec !== 'object') continue;

            const rawTicket = extractTicketId(rec);
            const normKey = rawTicket ? rawTicket.toLowerCase() : `__oms_idx_${i}`;
            if (seenTickets.has(normKey)) continue;
            seenTickets.add(normKey);

            const tracked = rawTicket ? lookupRecordInMap(recordsMap, rawTicket) : null;
            const latest = unwrapLatest(tracked);
            if (!latest) {
                counts.sinTomar += 1;
            } else {
                const stateKey = classifyState(latest.estado, 'pendiente');
                counts[stateKey] += 1;
            }
        }

        // Si allCompanyOmsRecords está vacío, contabilizar registros seguidos en recordsMap
        if (seenTickets.size === 0 && recordsMap) {
            const iter = typeof recordsMap.values === 'function'
                ? recordsMap.values()
                : (typeof recordsMap === 'object' ? Object.values(recordsMap) : []);

            let idx = 0;
            for (const tracked of iter) {
                const latest = unwrapLatest(tracked);
                if (!latest) continue;
                const rawTicket = extractTicketId(latest);
                const normKey = rawTicket ? rawTicket.toLowerCase() : `__map_idx_${idx++}`;
                if (seenTickets.has(normKey)) continue;
                seenTickets.add(normKey);

                const stateKey = classifyState(latest.estado, 'pendiente');
                counts[stateKey] += 1;
            }
        }

        const total = counts.sinTomar + counts.pendiente + counts.enCurso + counts.impedido + counts.derivado + counts.cerrado;
        const managed = total - counts.sinTomar;
        const managedPct = total ? Math.round((managed / total) * 100) : 0;
        const closedPct = total ? Math.round((counts.cerrado / total) * 100) : 0;

        const segments = STATE_META.map((meta) => {
            const count = counts[meta.key];
            return {
                key: meta.key,
                label: meta.label,
                color: meta.color,
                count,
                pct: total ? Math.round((count / total) * 100) : 0,
                filterEstado: meta.filterEstado
            };
        });

        return {
            total,
            managed,
            managedPct,
            closedPct,
            segments
        };
    }

    /**
     * 3. Urgencia de Plazo vs. Estado — O(n)
     */
    function buildDeadlineUrgencyMatrix(allCompanyOmsRecords, recordsMap) {
        const omsList = Array.isArray(allCompanyOmsRecords) ? allCompanyOmsRecords : [];

        const overdueRow = {
            key: 'overdue',
            label: 'Fuera de plazo',
            sinTomar: 0,
            pendiente: 0,
            enCurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0,
            total: 0,
            unattended: 0
        };
        const warningRow = {
            key: 'warning',
            label: 'Por vencer (≥75%)',
            sinTomar: 0,
            pendiente: 0,
            enCurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0,
            total: 0,
            unattended: 0
        };
        const withinRow = {
            key: 'within',
            label: 'Dentro de tiempo',
            sinTomar: 0,
            pendiente: 0,
            enCurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0,
            total: 0,
            unattended: 0
        };

        const seenTickets = new Set();

        for (let i = 0; i < omsList.length; i++) {
            const rec = omsList[i];
            if (!rec || typeof rec !== 'object') continue;

            const rawTicket = extractTicketId(rec);
            const normKey = rawTicket ? rawTicket.toLowerCase() : `__oms_idx_${i}`;
            if (seenTickets.has(normKey)) continue;
            seenTickets.add(normKey);

            const pct = Number(rec && rec.sla && rec.sla.pct);
            let targetRow;
            if (pct >= 100) {
                targetRow = overdueRow;
            } else if (pct >= 75) {
                targetRow = warningRow;
            } else {
                targetRow = withinRow;
            }

            const tracked = rawTicket ? lookupRecordInMap(recordsMap, rawTicket) : null;
            const latest = unwrapLatest(tracked);
            const stateKey = latest ? classifyState(latest.estado, 'pendiente') : 'sinTomar';

            targetRow[stateKey] += 1;
            targetRow.total += 1;
            if (stateKey === 'sinTomar') {
                targetRow.unattended += 1;
            }
        }

        const rows = [overdueRow, warningRow, withinRow];
        const maxTotal = Math.max(overdueRow.total, warningRow.total, withinRow.total);
        const criticalUnattended = overdueRow.sinTomar + warningRow.sinTomar;

        return {
            rows,
            maxTotal,
            criticalUnattended
        };
    }

    /**
     * 4. Ritmo de Cierres por Hora — O(n)
     */
    function buildHourlyClosureData(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        const currentHour = Number.isInteger(options && options.currentHour)
            ? options.currentHour
            : new Date().getHours();

        const hourCounts = new Array(24).fill(0);
        let totalClosures = 0;
        let minHour = 24;
        let maxHour = -1;

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row || typeof row !== 'object') continue;
            if (!isClosureState(row.estado)) continue;

            const h = extractHourFromRestauracion(row.horaRestauracion);
            if (h === null) continue;

            hourCounts[h] += 1;
            totalClosures += 1;
            if (h < minHour) minHour = h;
            if (h > maxHour) maxHour = h;
        }

        if (totalClosures === 0) {
            return {
                totalClosures: 0,
                peakHour: null,
                peakCount: 0,
                currentHour,
                bars: []
            };
        }

        let peakHour = minHour;
        let peakCount = 0;
        for (let h = minHour; h <= maxHour; h++) {
            if (hourCounts[h] > peakCount) {
                peakCount = hourCounts[h];
                peakHour = h;
            }
        }

        let startHour = Math.max(0, minHour - 1);
        let endHour = Math.min(23, maxHour + 1);

        // Asegurar al menos 6 barras de ancho si el rango 0..23 lo permite
        while ((endHour - startHour + 1) < 6 && (startHour > 0 || endHour < 23)) {
            if (endHour < 23) endHour += 1;
            if ((endHour - startHour + 1) < 6 && startHour > 0) startHour -= 1;
        }

        const bars = [];
        for (let h = startHour; h <= endHour; h++) {
            bars.push({
                hour: h,
                label: formatHourLabel(h),
                count: hourCounts[h],
                isPeak: h === peakHour,
                isCurrent: h === currentHour
            });
        }

        return {
            totalClosures,
            peakHour,
            peakCount,
            currentHour,
            bars
        };
    }

    /**
     * 5. Cierres del Día: FSM vs. Fuera de Campo (Reconciliación 1:1 contra BASE_EJECUTADOS)
     */
    function buildFsmVsOutsideClosureData(options = {}) {
        const opts = options && typeof options === 'object' ? options : {};
        const role = opts.role !== undefined ? String(opts.role || '').trim().toLowerCase() : '';
        const assignedContractor = opts.assignedContractor !== undefined ? String(opts.assignedContractor || '').trim() : '';
        const empresaFilter = opts.empresaFilter !== undefined ? String(opts.empresaFilter || '').trim() : '';

        const rawEjecutados = Array.isArray(opts.ejecutadosRecords) ? opts.ejecutadosRecords : [];
        const rawTecnicos = Array.isArray(opts.tecnicosRecords) ? opts.tecnicosRecords : [];
        const rawCierreOms = Array.isArray(opts.cierreOmsRows) ? opts.cierreOmsRows : [];
        const rawContractorClosed = Array.isArray(opts.contractorClosedRows) ? opts.contractorClosedRows : [];
        const rawActiveEntries = Array.isArray(opts.activeEntries) ? opts.activeEntries : [];

        const scopedEjecutados = rawEjecutados.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter));
        const scopedTecnicos = rawTecnicos.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter));
        const scopedCierreOms = rawCierreOms.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter));
        const scopedContractorClosed = rawContractorClosed.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter));
        const scopedActive = rawActiveEntries.filter(r => matchesCompanyIsolation(r, role, assignedContractor, empresaFilter));

        const todayLima = getTodayLimaDateStr();
        const explicitDate = normalizeDateToYmd(opts.targetDate);

        // Fechas disponibles (descendente YYYY-MM-DD) desde ejecutadosRecords y cierreOmsRows
        // Excluye fechas futuras (d > todayLima) salvo que coincidan con targetDate explícito
        const dateSet = new Set();
        for (let i = 0; i < scopedEjecutados.length; i++) {
            const d = extractEjecutadoDateYmd(scopedEjecutados[i]);
            if (d && (d <= todayLima || (explicitDate && d === explicitDate))) dateSet.add(d);
        }
        for (let i = 0; i < scopedCierreOms.length; i++) {
            const d = extractCierreOmsDateYmd(scopedCierreOms[i]);
            if (d && (d <= todayLima || (explicitDate && d === explicitDate))) dateSet.add(d);
        }
        const availableDates = Array.from(dateSet).sort((a, b) => b.localeCompare(a));

        const targetDate = explicitDate
            || (availableDates.includes(todayLima) ? todayLima : (availableDates[0] || todayLima));

        // 1) Tickets FSM cerrados en targetDate desde SEGUIMIENTO_TECNICOS
        const fsmTicketsSet = new Set();
        for (let i = 0; i < scopedTecnicos.length; i++) {
            const row = scopedTecnicos[i];
            if (!row || row.__isSynthetic) continue;
            const rawTech = extractRowField(row, ['Tecnico visible', 'Tecnico', 'Técnico', 'tecnico', 'nombre']);
            if (!rawTech || normalizeText(rawTech) === 'SIN ASIGNAR') continue;
            const d = extractTecnicosRowDateYmd(row);
            if (d && d !== targetDate) continue;
            if (!d && explicitDate) continue;
            const tickets = parseTecnicosRowTickets(row);
            for (let j = 0; j < tickets.length; j++) {
                fsmTicketsSet.add(tickets[j]);
            }
        }

        // 2) Tickets en CIERRE_OMS para targetDate (deduplicados por Ticket)
        const cierreOmsMap = new Map();
        for (let i = 0; i < scopedCierreOms.length; i++) {
            const row = scopedCierreOms[i];
            const d = extractCierreOmsDateYmd(row);
            if (d && d !== targetDate) continue;
            if (!d && explicitDate) continue;
            const tkKey = extractTicketId(row).toUpperCase();
            if (!tkKey || cierreOmsMap.has(tkKey)) continue;
            cierreOmsMap.set(tkKey, row);
        }

        // 3) Tickets en SEGUIMIENTO_CONTRATISTA_CERRADOS para targetDate
        const contractorClosedSet = new Set();
        for (let i = 0; i < scopedContractorClosed.length; i++) {
            const row = scopedContractorClosed[i];
            const d = extractContractorClosedDateYmd(row);
            if (d && d !== targetDate) continue;
            if (!d && explicitDate) continue;
            const tkKey = extractTicketId(row).toUpperCase();
            if (tkKey) contractorClosedSet.add(tkKey);
        }

        // 4) Reconciliación 1:1 sobre BASE_EJECUTADOS para targetDate
        const ejecutadosTicketSet = new Set();
        const seenExecKeys = new Set();
        let totalEjecutados = 0;
        let fsmCount = 0;
        let fsmAlsoInCierreOms = 0;
        let outsideConfirmedCount = 0;
        let outsideFollowedOnlyCount = 0;
        let soloOmsCount = 0;

        const hourBuckets = new Array(24).fill(null).map((_, hour) => ({
            hour,
            label: formatHourLabel(hour),
            fsm: 0,
            outside: 0,
            soloOms: 0,
            total: 0
        }));
        let minHour = 24;
        let maxHour = -1;

        for (let i = 0; i < scopedEjecutados.length; i++) {
            const row = scopedEjecutados[i];
            const d = extractEjecutadoDateYmd(row);
            if (d !== targetDate) continue;

            const tkKey = extractTicketId(row).toUpperCase();
            const dedupKey = tkKey || `__exec_${i}`;
            if (seenExecKeys.has(dedupKey)) continue;
            seenExecKeys.add(dedupKey);
            if (tkKey) ejecutadosTicketSet.add(tkKey);

            totalEjecutados += 1;

            const execTech = extractRowField(row, ['Tecnico', 'Técnico', 'tecnico', 'TECNICO', 'tecnico_fsm', 'tecnicoFsm']);
            const hasExecFsmTech = Boolean(execTech && normalizeText(execTech) !== 'SIN ASIGNAR' && execTech !== '--');
            const isFsm = Boolean((tkKey && fsmTicketsSet.has(tkKey)) || hasExecFsmTech);
            const inCierreOms = Boolean(tkKey && cierreOmsMap.has(tkKey));
            const inContractorClosed = Boolean(tkKey && contractorClosedSet.has(tkKey));

            let hourCategory = 'soloOms';
            if (isFsm) {
                fsmCount += 1;
                if (inCierreOms) fsmAlsoInCierreOms += 1;
                hourCategory = 'fsm';
            } else if (inCierreOms) {
                outsideConfirmedCount += 1;
                hourCategory = 'outside';
            } else if (inContractorClosed) {
                outsideFollowedOnlyCount += 1;
                hourCategory = 'outside';
            } else {
                soloOmsCount += 1;
                hourCategory = 'soloOms';
            }

            let h = extractHourFromRestauracion(extractEjecutadoRestauracionRaw(row));
            if (h === null && inCierreOms) {
                const cRow = cierreOmsMap.get(tkKey);
                h = extractHourFromRestauracion(extractRowField(cRow, ['Hora_Restauracion', 'horaRestauracion', 'Fecha_Registro', 'Fecha_Hora']));
            }
            if (h !== null) {
                hourBuckets[h][hourCategory] += 1;
                hourBuckets[h].total += 1;
                if (h < minHour) minHour = h;
                if (h > maxHour) maxHour = h;
            }
        }

        // 5) Contadores de cola en vivo desde activeEntries
        let activeQueuePluzCount = 0;
        let activePendingOmsCount = 0;
        for (let i = 0; i < scopedActive.length; i++) {
            const row = scopedActive[i];
            if (!row || typeof row !== 'object') continue;
            if (row.closedOms === true) {
                activeQueuePluzCount += 1;
            } else if (isClosureState(row.estado)) {
                activePendingOmsCount += 1;
            }
        }

        // 6) Serie horaria compacta
        const hourlySeries = [];
        if (maxHour >= minHour) {
            let startH = Math.max(0, minHour);
            let endH = Math.min(23, maxHour);
            while ((endH - startH + 1) < 6 && (startH > 0 || endH < 23)) {
                if (endH < 23) endH += 1;
                if ((endH - startH + 1) < 6 && startH > 0) startH -= 1;
            }
            for (let h = startH; h <= endH; h++) {
                hourlySeries.push(hourBuckets[h]);
            }
        }

        // 7) Lista de tickets Fuera de Campo (CIERRE_OMS del día enriquecidos con estado OMS)
        const outsideTicketsList = [];
        for (const [tkKey, row] of cierreOmsMap.entries()) {
            const isConfirmed = ejecutadosTicketSet.has(tkKey);
            outsideTicketsList.push({
                ticket: extractTicketId(row) || tkKey,
                odm: extractRowField(row, ['ODM', 'odm', 'nro_odm']),
                empresa: extractRowField(row, ['Empresa', 'empresa', 'Contratista', 'contratista']).toUpperCase(),
                estado: extractRowField(row, ['Estado', 'estado']).toUpperCase(),
                tecnico: extractRowField(row, ['Tecnico', 'tecnico', 'Técnico', 'Tecnico (JC)', 'TECNICO']),
                horaRestauracion: extractRowField(row, ['Hora_Restauracion', 'horaRestauracion', 'hora_restauracion', 'Hora de restauración']),
                fechaRegistro: extractRowField(row, ['Fecha_Registro', 'Fecha_Hora', 'fecha_registro', 'fecha_hora', 'Fecha', 'fecha']),
                codigo: extractRowField(row, ['Codigo', 'codigo', 'Código']),
                descargo: extractRowField(row, ['Descargo', 'descargo']),
                omsStatus: isConfirmed ? 'Confirmado OMS' : 'En cola PLUZ',
                isConfirmedOms: isConfirmed,
                isAlsoFsm: fsmTicketsSet.has(tkKey)
            });
        }
        outsideTicketsList.sort((a, b) => {
            const ta = a.horaRestauracion || a.fechaRegistro || '';
            const tb = b.horaRestauracion || b.fechaRegistro || '';
            return tb.localeCompare(ta);
        });

        return {
            targetDate,
            availableDates,
            totalEjecutados,
            fsmCount,
            fsmAlsoInCierreOms,
            outsideConfirmedCount,
            outsideFollowedOnlyCount,
            outsideTotalCount: outsideConfirmedCount + outsideFollowedOnlyCount,
            soloOmsCount,
            activeQueuePluzCount,
            activePendingOmsCount,
            hourlySeries,
            outsideTicketsList
        };
    }

    // -------------------------------------------------------------------------
    // Renderizado HTML / SVG
    // -------------------------------------------------------------------------

    function renderWorkloadCardHtml(workload, activeFilters, showAllTechs, limit) {
        const activeTech = activeFilters && activeFilters.tecnico ? String(activeFilters.tecnico) : '';
        const activeEstado = activeFilters && activeFilters.estado ? String(activeFilters.estado) : '';

        const hasDailyClosures = Boolean(
            workload.hasDailyClosures
            || workload.rows.some(r => (r.cerradosOmsHoy || 0) > 0 || (r.cerradosFsmHoy || 0) > 0)
        );
        const segments = hasDailyClosures
            ? WORKLOAD_SEGMENTS.concat(WORKLOAD_CLOSURE_SEGMENTS)
            : WORKLOAD_SEGMENTS;

        let bodyHtml = '';
        if (!workload.rows.length) {
            bodyHtml = `<div class="contr-chart-empty" role="status">Sin registros asignados a técnicos en esta vista</div>`;
        } else {
            const rowsHtml = workload.rows.map((row) => {
                const isRowActive = activeTech && activeTech === row.key;
                const closureHint = hasDailyClosures
                    ? ` · ${row.cerradosOmsHoy || 0} cerr. OMS · ${row.cerradosFsmHoy || 0} cerr. FSM`
                    : '';
                const techTooltip = `${row.label}: ${row.total} total (${row.pendiente} pend · ${row.enCurso} en curso · ${row.impedido} imp · ${row.derivado} der · ${row.cerrado} cerrado${closureHint})`;

                const segsHtml = segments.map((seg) => {
                    const count = row[seg.key] || 0;
                    if (!count) return '';
                    const widthPct = workload.maxTotal ? ((count / workload.maxTotal) * 100).toFixed(2) : '0';
                    const isSegActive = isRowActive && activeEstado === seg.filterEstado;
                    const tooltip = `${row.label} — ${seg.label}: ${count} de ${row.total}`;
                    return `<button type="button" class="contr-bar-seg${isSegActive ? ' is-active' : ''}" style="width:${widthPct}%;background:${seg.color};" data-filter-type="tecnico_estado" data-filter-value="${escapeHtmlSafe(row.key)}" data-filter-estado="${seg.filterEstado}" tabindex="0" role="button" aria-label="${escapeHtmlSafe(tooltip)}" data-tooltip="${escapeHtmlSafe(tooltip)}"></button>`;
                }).join('');

                return `
                    <div class="contr-workload-row${isRowActive ? ' is-active' : ''}">
                        <button type="button" class="contr-workload-label" data-filter-type="tecnico" data-filter-value="${escapeHtmlSafe(row.key)}" tabindex="0" role="button" aria-label="Filtrar por ${escapeHtmlSafe(row.label)} (${row.total})" data-tooltip="${escapeHtmlSafe(techTooltip)}">
                            <span class="contr-workload-name">${escapeHtmlSafe(row.label)}</span>
                        </button>
                        <div class="contr-stacked-track" role="group" aria-label="Distribución de ${escapeHtmlSafe(row.label)}">
                            ${segsHtml}
                        </div>
                        <span class="contr-workload-total">${row.total}</span>
                    </div>
                `;
            }).join('');

            bodyHtml = `<div class="contr-workload-list">${rowsHtml}</div>`;
        }

        let footerHtml = '';
        if (workload.hasMore) {
            footerHtml = `
                <div class="contr-chart-footer">
                    <button type="button" class="contr-chart-toggle-more" data-action="toggle-all-techs" tabindex="0">Ver todos (${workload.totalTechnicians})</button>
                </div>
            `;
        } else if (showAllTechs && workload.totalTechnicians > limit) {
            footerHtml = `
                <div class="contr-chart-footer">
                    <button type="button" class="contr-chart-toggle-more" data-action="toggle-all-techs" tabindex="0">Mostrar top ${limit}</button>
                </div>
            `;
        }

        const miniLegendHtml = segments.map((seg) =>
            `<span class="contr-mini-legend-item"><span class="contr-legend-dot" style="background:${seg.color};"></span>${seg.label}</span>`
        ).join('');

        const chCounts = workload.channelCounts;
        const activeCh = workload.channelFilter || 'all';
        const channelToggleHtml = (chCounts && chCounts.fsm > 0 && chCounts.outside > 0)
            ? `
                <div class="contr-chart-channel-toggle" role="group" aria-label="Filtrar carga por canal">
                    <button type="button" class="contr-chart-ch-btn${activeCh === 'all' ? ' is-active' : ''}" data-action="set-workload-channel" data-channel="all">Todos</button>
                    <button type="button" class="contr-chart-ch-btn${activeCh === 'fsm' ? ' is-active' : ''}" data-action="set-workload-channel" data-channel="fsm">FSM</button>
                    <button type="button" class="contr-chart-ch-btn${activeCh === 'outside' ? ' is-active' : ''}" data-action="set-workload-channel" data-channel="outside">Fuera</button>
                </div>
            `
            : '';

        return `
            <section class="contr-chart-card contr-chart-card--workload" aria-label="Carga por Técnico (JC)">
                <header class="contr-chart-header">
                    <div class="contr-chart-title-group">
                        <h3 class="contr-chart-title">Carga por Técnico (JC)</h3>
                        <span class="contr-chart-subtitle">${workload.totalTechnicians} ${workload.totalTechnicians === 1 ? 'técnico' : 'técnicos'}</span>
                    </div>
                    <div class="contr-chart-header-right">
                        ${channelToggleHtml}
                        <div class="contr-mini-legend" aria-hidden="true">${miniLegendHtml}</div>
                    </div>
                </header>
                <div class="contr-chart-body">
                    ${bodyHtml}
                </div>
                ${footerHtml}
            </section>
        `;
    }

    function renderCoverageCardHtml(coverage, activeFilters) {
        const activeEstado = activeFilters && activeFilters.estado ? String(activeFilters.estado) : '';
        const radius = 52;
        const circumference = 2 * Math.PI * radius;

        let offset = 0;
        const ringsHtml = coverage.total > 0
            ? coverage.segments.map((seg) => {
                if (!seg.count) return '';
                const segLen = (seg.count / coverage.total) * circumference;
                const dashArray = `${segLen.toFixed(2)} ${circumference.toFixed(2)}`;
                const dashOffset = (-offset).toFixed(2);
                offset += segLen;
                const isActive = activeEstado === seg.filterEstado;
                const tooltip = `${seg.label}: ${seg.count} (${seg.pct}%)`;
                return `<circle class="contr-donut-seg${isActive ? ' is-active' : ''}" cx="70" cy="70" r="${radius}" fill="none" stroke="${seg.color}" stroke-width="16" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 70 70)" data-filter-type="estado" data-filter-value="${seg.filterEstado}" data-filter-estado="${seg.filterEstado}" tabindex="0" role="button" aria-label="${escapeHtmlSafe(tooltip)}" data-tooltip="${escapeHtmlSafe(tooltip)}" />`;
            }).join('')
            : '';

        const legendHtml = coverage.segments.map((seg) => {
            const isActive = activeEstado === seg.filterEstado;
            const tooltip = `Filtrar ${seg.label}: ${seg.count} tickets (${seg.pct}%)`;
            return `
                <button type="button" class="contr-legend-row${isActive ? ' is-active' : ''}" data-filter-type="estado" data-filter-value="${seg.filterEstado}" data-filter-estado="${seg.filterEstado}" tabindex="0" role="button" aria-label="${escapeHtmlSafe(tooltip)}" data-tooltip="${escapeHtmlSafe(tooltip)}">
                    <span class="contr-legend-dot" style="background:${seg.color};"></span>
                    <span class="contr-legend-label">${escapeHtmlSafe(seg.label)}</span>
                    <span class="contr-legend-count">${seg.count}</span>
                    <span class="contr-legend-pct">${seg.pct}%</span>
                </button>
            `;
        }).join('');

        return `
            <section class="contr-chart-card contr-chart-card--coverage" aria-label="Avance del Turno">
                <header class="contr-chart-header">
                    <div class="contr-chart-title-group">
                        <h3 class="contr-chart-title">Avance del Turno</h3>
                        <span class="contr-chart-subtitle">${coverage.closedPct}% cerrado</span>
                    </div>
                </header>
                <div class="contr-chart-body contr-coverage-body">
                    <div class="contr-donut-wrap">
                        <svg class="contr-donut-svg" viewBox="0 0 140 140" role="img" aria-label="Avance del turno: ${coverage.managedPct}% gestionado (${coverage.managed} de ${coverage.total})">
                            <circle class="contr-donut-track" cx="70" cy="70" r="${radius}" fill="none" stroke="var(--border-default, #dfe5ef)" stroke-width="16" />
                            ${ringsHtml}
                            <text x="70" y="66" text-anchor="middle" class="contr-donut-pct">${coverage.managedPct}%</text>
                            <text x="70" y="84" text-anchor="middle" class="contr-donut-sub">${coverage.managed} / ${coverage.total}</text>
                        </svg>
                    </div>
                    <div class="contr-donut-legend" role="list">
                        ${legendHtml}
                    </div>
                </div>
            </section>
        `;
    }

    function renderPlazoCardHtml(matrix, activeFilters) {
        const activePlazo = activeFilters && activeFilters.plazo ? String(activeFilters.plazo) : '';
        const activeEstado = activeFilters && activeFilters.estado ? String(activeFilters.estado) : '';

        const alertPillHtml = matrix.criticalUnattended > 0
            ? `<span class="contr-plazo-alert-pill" role="status">⚠️ ${matrix.criticalUnattended} sin tomar en riesgo</span>`
            : '';

        let bodyHtml = '';
        if (matrix.maxTotal === 0) {
            bodyHtml = `<div class="contr-chart-empty" role="status">Sin incidencias activas para evaluar plazo</div>`;
        } else {
            const rowsHtml = matrix.rows.map((row) => {
                const isRowActive = activePlazo === row.key;
                const rowTooltip = `${row.label}: ${row.total} total (${row.sinTomar} sin tomar · ${row.pendiente} pend · ${row.enCurso} en curso · ${row.impedido} imp · ${row.derivado} der · ${row.cerrado} cerrado)`;

                const segsHtml = STATE_META.map((seg) => {
                    const count = row[seg.key];
                    if (!count) return '';
                    const widthPct = matrix.maxTotal ? ((count / matrix.maxTotal) * 100).toFixed(2) : '0';
                    const isSegActive = isRowActive && activeEstado === seg.filterEstado;
                    const tooltip = `${row.label} — ${seg.label}: ${count} de ${row.total}`;
                    return `<button type="button" class="contr-bar-seg${isSegActive ? ' is-active' : ''}" style="width:${widthPct}%;background:${seg.color};" data-filter-type="plazo" data-filter-value="${row.key}" data-filter-estado="${seg.filterEstado}" tabindex="0" role="button" aria-label="${escapeHtmlSafe(tooltip)}" data-tooltip="${escapeHtmlSafe(tooltip)}"></button>`;
                }).join('');

                return `
                    <div class="contr-plazo-row contr-plazo-row--${row.key}${isRowActive ? ' is-active' : ''}">
                        <button type="button" class="contr-plazo-label" data-filter-type="plazo" data-filter-value="${row.key}" tabindex="0" role="button" aria-label="Filtrar ${escapeHtmlSafe(row.label)} (${row.total})" data-tooltip="${escapeHtmlSafe(rowTooltip)}">
                            <span class="contr-plazo-dot contr-plazo-dot--${row.key}"></span>
                            <span class="contr-plazo-name">${escapeHtmlSafe(row.label)}</span>
                        </button>
                        <div class="contr-stacked-track" role="group" aria-label="Estados en ${escapeHtmlSafe(row.label)}">
                            ${segsHtml}
                        </div>
                        <span class="contr-plazo-total">${row.total}</span>
                    </div>
                `;
            }).join('');

            bodyHtml = `<div class="contr-plazo-list">${rowsHtml}</div>`;
        }

        return `
            <section class="contr-chart-card contr-chart-card--plazo" aria-label="Urgencia de Plazo vs. Estado">
                <header class="contr-chart-header">
                    <div class="contr-chart-title-group">
                        <h3 class="contr-chart-title">Urgencia de Plazo vs. Estado</h3>
                    </div>
                    ${alertPillHtml}
                </header>
                <div class="contr-chart-body">
                    ${bodyHtml}
                </div>
            </section>
        `;
    }

    function renderHourlyCardHtml(hourly) {
        const subtitleHtml = hourly.totalClosures > 0 && hourly.peakHour !== null
            ? `<span class="contr-chart-subtitle">${hourly.totalClosures} ${hourly.totalClosures === 1 ? 'cierre' : 'cierres'} · Pico ${formatHourLabel(hourly.peakHour)} (${hourly.peakCount})</span>`
            : `<span class="contr-chart-subtitle">0 cierres</span>`;

        let bodyHtml = '';
        if (hourly.totalClosures === 0 || !hourly.bars.length) {
            bodyHtml = `<div class="contr-chart-empty" role="status">Sin cierres registrados aún en el turno</div>`;
        } else {
            const svgWidth = 520;
            const svgHeight = 148;
            const padLeft = 18;
            const padRight = 18;
            const padTop = 24;
            const padBottom = 26;
            const plotW = svgWidth - padLeft - padRight;
            const plotH = svgHeight - padTop - padBottom;
            const baselineY = padTop + plotH;
            const slotW = plotW / hourly.bars.length;
            const barW = Math.max(12, Math.min(34, slotW * 0.62));
            const maxVal = hourly.peakCount || 1;

            const barsSvg = hourly.bars.map((bar, idx) => {
                const centerX = padLeft + slotW * idx + slotW / 2;
                const x = (centerX - barW / 2).toFixed(1);
                const h = bar.count > 0 ? Math.max(4, (bar.count / maxVal) * plotH) : 2;
                const y = (baselineY - h).toFixed(1);
                const fill = bar.count === 0
                    ? 'var(--border-default, #dfe5ef)'
                    : (bar.isPeak ? '#3c5a9f' : '#94a3b8');
                const tooltip = `${bar.label}: ${bar.count} ${bar.count === 1 ? 'cierre' : 'cierres'}${bar.isPeak ? ' (hora pico)' : ''}`;
                const valLabel = bar.count > 0
                    ? `<text x="${centerX.toFixed(1)}" y="${(baselineY - h - 5).toFixed(1)}" text-anchor="middle" class="contr-hourly-val${bar.isPeak ? ' is-peak' : ''}">${bar.count}</text>`
                    : '';

                return `
                    <g class="contr-hourly-bar-group${bar.isPeak ? ' is-peak' : ''}${bar.isCurrent ? ' is-current' : ''}" tabindex="0" role="button" aria-label="${escapeHtmlSafe(tooltip)}" data-tooltip="${escapeHtmlSafe(tooltip)}">
                        <rect class="contr-hourly-bar" x="${x}" y="${y}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${fill}" />
                        ${valLabel}
                        <text x="${centerX.toFixed(1)}" y="${(baselineY + 15).toFixed(1)}" text-anchor="middle" class="contr-hourly-axis${bar.isCurrent ? ' is-current' : ''}">${bar.label}</text>
                    </g>
                `;
            }).join('');

            bodyHtml = `
                <div class="contr-hourly-wrap">
                    <svg class="contr-hourly-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" role="img" aria-label="Ritmo de cierres por hora: ${hourly.totalClosures} cierres en total">
                        <line x1="${padLeft}" y1="${baselineY}" x2="${svgWidth - padRight}" y2="${baselineY}" stroke="var(--border-default, #dfe5ef)" stroke-width="1" />
                        ${barsSvg}
                    </svg>
                </div>
            `;
        }

        return `
            <section class="contr-chart-card contr-chart-card--hourly" aria-label="Ritmo de Cierres por Hora">
                <header class="contr-chart-header">
                    <div class="contr-chart-title-group">
                        <h3 class="contr-chart-title">Ritmo de Cierres por Hora</h3>
                        ${subtitleHtml}
                    </div>
                </header>
                <div class="contr-chart-body contr-hourly-body">
                    ${bodyHtml}
                </div>
            </section>
        `;
    }

    function renderFsmVsOutsideCardHtml(data) {
        const d = data && typeof data === 'object' ? data : buildFsmVsOutsideClosureData({});
        const total = d.totalEjecutados || 0;
        const outsideTotal = (d.outsideConfirmedCount || 0) + (d.outsideFollowedOnlyCount || 0);
        const fsmPct = total ? Math.round((d.fsmCount / total) * 100) : 0;
        const outsidePct = total ? Math.round((outsideTotal / total) * 100) : 0;
        const soloPct = total ? Math.max(0, 100 - fsmPct - outsidePct) : 0;

        const dateOptionsList = (Array.isArray(d.availableDates) && d.availableDates.length > 0)
            ? (d.targetDate && !d.availableDates.includes(d.targetDate) ? [d.targetDate, ...d.availableDates] : d.availableDates)
            : (d.targetDate ? [d.targetDate] : []);

        const todayLima = getTodayLimaDateStr();
        const dateOptionsHtml = dateOptionsList.map((dt, idx) => {
            const sel = dt === d.targetDate ? ' selected' : '';
            const peDate = formatYmdToPe(dt);
            let label = peDate;
            if (dt === todayLima) {
                label = `${peDate} · Hoy`;
            } else if (idx === 0) {
                label = `${peDate} · Último corte`;
            }
            return `<option value="${escapeHtmlSafe(dt)}"${sel}>${escapeHtmlSafe(label)}</option>`;
        }).join('');

        const propBarHtml = total > 0
            ? `
                <div class="contr-closure-prop-bar" role="img" aria-label="Distribución de cierres: FSM ${d.fsmCount} (${fsmPct}%), Fuera de Campo ${outsideTotal} (${outsidePct}%), Solo OMS ${d.soloOmsCount} (${soloPct}%)">
                    ${d.fsmCount > 0 ? `<div class="contr-closure-prop-seg contr-closure-prop-seg--fsm" style="width:${((d.fsmCount / total) * 100).toFixed(2)}%;" data-tooltip="FSM: ${d.fsmCount} (${fsmPct}%)"></div>` : ''}
                    ${outsideTotal > 0 ? `<div class="contr-closure-prop-seg contr-closure-prop-seg--outside" style="width:${((outsideTotal / total) * 100).toFixed(2)}%;" data-tooltip="Fuera de Campo: ${outsideTotal} (${outsidePct}%)"></div>` : ''}
                    ${d.soloOmsCount > 0 ? `<div class="contr-closure-prop-seg contr-closure-prop-seg--solo" style="width:${((d.soloOmsCount / total) * 100).toFixed(2)}%;" data-tooltip="Solo OMS: ${d.soloOmsCount} (${soloPct}%)"></div>` : ''}
                </div>
            `
            : `<div class="contr-closure-prop-bar contr-closure-prop-bar--empty"></div>`;

        const kpiPillsHtml = `
            <div class="contr-closure-kpis">
                <span class="contr-closure-kpi contr-closure-kpi--fsm" title="Cerrados con técnico SAP/FSM${d.fsmAlsoInCierreOms > 0 ? ` (${d.fsmAlsoInCierreOms} también en CIERRE_OMS)` : ''}"><span class="contr-kpi-dot contr-kpi-dot--fsm" aria-hidden="true"></span>FSM: <strong>${d.fsmCount}</strong>${total ? ` (${fsmPct}%)` : ''}</span>
                <span class="contr-closure-kpi contr-closure-kpi--outside" title="Confirmados en CIERRE_OMS: ${d.outsideConfirmedCount} · Solo seguimiento: ${d.outsideFollowedOnlyCount}"><span class="contr-kpi-dot contr-kpi-dot--outside" aria-hidden="true"></span>Fuera de Campo: <strong>${outsideTotal}</strong>${total ? ` (${outsidePct}%)` : ''}</span>
                <span class="contr-closure-kpi contr-closure-kpi--solo" title="Cerrados en OMS sin traza FSM ni ALFACO"><span class="contr-kpi-dot contr-kpi-dot--solo" aria-hidden="true"></span>Solo OMS: <strong>${d.soloOmsCount}</strong></span>
                <span class="contr-closure-kpi contr-closure-kpi--queue" title="Activos enviados a Cerrar OMS esperando confirmación PLUZ"><span class="contr-kpi-dot contr-kpi-dot--queue" aria-hidden="true"></span>En cola PLUZ: <strong>${d.activeQueuePluzCount}</strong></span>
                <span class="contr-closure-kpi contr-closure-kpi--pending" title="Activos cerrados en campo pendientes de enviar a OMS"><span class="contr-kpi-dot contr-kpi-dot--pending" aria-hidden="true"></span>Sin enviar a OMS: <strong>${d.activePendingOmsCount}</strong></span>
            </div>
        `;

        let hourlySvgHtml = '';
        const series = Array.isArray(d.hourlySeries) ? d.hourlySeries : [];
        if (series.length === 0 || total === 0) {
            hourlySvgHtml = `<div class="contr-chart-empty" role="status">Sin cierres consolidados en BASE_EJECUTADOS para ${escapeHtmlSafe(d.targetDate ? formatYmdToPe(d.targetDate) : 'esta fecha')}</div>`;
        } else {
            const svgWidth = 960;
            const svgHeight = 170;
            const padLeft = 24;
            const padRight = 24;
            const padTop = 24;
            const padBottom = 28;
            const plotW = svgWidth - padLeft - padRight;
            const plotH = svgHeight - padTop - padBottom;
            const baselineY = padTop + plotH;
            const slotW = plotW / series.length;
            const barW = Math.max(14, Math.min(36, slotW * 0.56));
            const maxVal = Math.max(1, ...series.map(s => s.total || 0));

            const barsSvg = series.map((item, idx) => {
                const centerX = padLeft + slotW * idx + slotW / 2;
                const x = (centerX - barW / 2).toFixed(1);
                const fsmH = item.fsm > 0 ? Math.max(2, (item.fsm / maxVal) * plotH) : 0;
                const outH = item.outside > 0 ? Math.max(2, (item.outside / maxVal) * plotH) : 0;
                const soloH = item.soloOms > 0 ? Math.max(2, (item.soloOms / maxVal) * plotH) : 0;

                const yFsm = baselineY - fsmH;
                const yOut = yFsm - outH;
                const ySolo = yOut - soloH;
                const topY = item.total > 0 ? Math.min(yFsm, yOut, ySolo) : baselineY - 2;

                const tooltip = `${item.label}: ${item.total} cierres (FSM: ${item.fsm} · Fuera: ${item.outside}${item.soloOms ? ` · Solo OMS: ${item.soloOms}` : ''})`;
                const valLabel = item.total > 0
                    ? `<text x="${centerX.toFixed(1)}" y="${(topY - 6).toFixed(1)}" text-anchor="middle" class="contr-hourly-val">${item.total}</text>`
                    : '';

                return `
                    <g class="contr-hourly-bar-group" tabindex="0" role="button" aria-label="${escapeHtmlSafe(tooltip)}" data-tooltip="${escapeHtmlSafe(tooltip)}">
                        ${item.total === 0 ? `<rect x="${x}" y="${(baselineY - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="var(--border-default, #dfe5ef)" />` : ''}
                        ${fsmH > 0 ? `<rect class="contr-closure-bar contr-closure-bar--fsm" x="${x}" y="${yFsm.toFixed(1)}" width="${barW.toFixed(1)}" height="${fsmH.toFixed(1)}" rx="3" fill="#3c5a9f" />` : ''}
                        ${outH > 0 ? `<rect class="contr-closure-bar contr-closure-bar--outside" x="${x}" y="${yOut.toFixed(1)}" width="${barW.toFixed(1)}" height="${outH.toFixed(1)}" rx="3" fill="#6cab5e" />` : ''}
                        ${soloH > 0 ? `<rect class="contr-closure-bar contr-closure-bar--solo" x="${x}" y="${ySolo.toFixed(1)}" width="${barW.toFixed(1)}" height="${soloH.toFixed(1)}" rx="3" fill="#94a3b8" />` : ''}
                        ${valLabel}
                        <text x="${centerX.toFixed(1)}" y="${(baselineY + 16).toFixed(1)}" text-anchor="middle" class="contr-hourly-axis">${item.label}</text>
                    </g>
                `;
            }).join('');

            hourlySvgHtml = `
                <div class="contr-closure-hourly-wrap">
                    <svg class="contr-closure-hourly-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Cierres por hora FSM vs Fuera de Campo: ${total} cierres en ${escapeHtmlSafe(d.targetDate ? formatYmdToPe(d.targetDate) : '')}">
                        <line x1="${padLeft}" y1="${baselineY}" x2="${svgWidth - padRight}" y2="${baselineY}" stroke="var(--border-default, #dfe5ef)" stroke-width="1" />
                        ${barsSvg}
                    </svg>
                </div>
            `;
        }

        return `
            <section class="contr-chart-card contr-chart-card--closures" aria-label="Cierres del Día: FSM vs. Fuera de Campo">
                <header class="contr-chart-header contr-closure-header">
                    <div class="contr-chart-title-group">
                        <div class="contr-closure-title-row">
                            <h3 class="contr-chart-title">Cierres del Día: FSM vs. Fuera de Campo</h3>
                            <span class="contr-closure-total-badge">${total} ${total === 1 ? 'cierre OMS' : 'cierres OMS'}</span>
                        </div>
                    </div>
                    <div class="contr-closure-controls">
                        <label class="contr-closure-date-label">
                            <span>Fecha:</span>
                            <select class="contr-closure-date-select" data-action="select-closure-date" aria-label="Seleccionar fecha de cierres">
                                ${dateOptionsHtml}
                            </select>
                        </label>
                    </div>
                </header>
                <div class="contr-chart-body contr-closure-body">
                    ${propBarHtml}
                    ${kpiPillsHtml}
                    ${hourlySvgHtml}
                </div>
            </section>
        `;
    }

    /**
     * Genera el HTML completo de los gráficos (función pura útil para pruebas y render).
     */
    function buildContractorChartsHtml({
        entries = [],
        allCompanyOmsRecords = [],
        recordsMap = null,
        activeFilters = {},
        showAllTechs = false,
        techLimit = 8,
        currentHour,
        cierreOmsRows,
        contractorClosedRows,
        ejecutadosRecords,
        tecnicosRecords,
        fsmVsOutsideData,
        closureDate,
        workloadChannelFilter,
        role,
        assignedContractor,
        empresaFilter,
        service,
        operaLogCandidates
    } = {}) {
        const workloadOpts = { showAll: showAllTechs, limit: techLimit };
        if (Array.isArray(cierreOmsRows)) workloadOpts.cierreOmsRows = cierreOmsRows;
        if (Array.isArray(tecnicosRecords)) workloadOpts.tecnicosRecords = tecnicosRecords;
        if (closureDate) workloadOpts.targetDate = closureDate;
        if (workloadChannelFilter) workloadOpts.channelFilter = workloadChannelFilter;
        if (role !== undefined) workloadOpts.role = role;
        if (assignedContractor !== undefined) workloadOpts.assignedContractor = assignedContractor;
        if (empresaFilter !== undefined) workloadOpts.empresaFilter = empresaFilter;
        if (service) workloadOpts.service = service;
        if (Array.isArray(operaLogCandidates)) workloadOpts.operaLogCandidates = operaLogCandidates;

        const workload = buildTechWorkloadChartData(entries, workloadOpts);
        const coverage = buildCoverageDonutData(allCompanyOmsRecords, recordsMap);
        const plazoMatrix = buildDeadlineUrgencyMatrix(allCompanyOmsRecords, recordsMap);
        const hourly = buildHourlyClosureData(entries, { currentHour });

        const hasClosureSources = Boolean(
            fsmVsOutsideData
            || (Array.isArray(ejecutadosRecords) && ejecutadosRecords.length > 0)
            || (Array.isArray(cierreOmsRows) && cierreOmsRows.length > 0)
            || (Array.isArray(contractorClosedRows) && contractorClosedRows.length > 0)
            || (Array.isArray(tecnicosRecords) && tecnicosRecords.length > 0)
        );

        let closuresRowHtml = '';
        if (hasClosureSources) {
            const closureData = fsmVsOutsideData || buildFsmVsOutsideClosureData({
                ejecutadosRecords: Array.isArray(ejecutadosRecords) ? ejecutadosRecords : [],
                tecnicosRecords: Array.isArray(tecnicosRecords) ? tecnicosRecords : [],
                cierreOmsRows: Array.isArray(cierreOmsRows) ? cierreOmsRows : [],
                contractorClosedRows: Array.isArray(contractorClosedRows) ? contractorClosedRows : [],
                activeEntries: entries,
                targetDate: closureDate,
                role,
                assignedContractor,
                empresaFilter
            });
            closuresRowHtml = `
            <div class="contr-charts-row contr-charts-row--closures">
                ${renderFsmVsOutsideCardHtml(closureData)}
            </div>`;
        }

        return `
            <div class="contr-charts-row contr-charts-row--primary">
                ${renderWorkloadCardHtml(workload, activeFilters, showAllTechs, techLimit)}
                ${renderCoverageCardHtml(coverage, activeFilters)}
            </div>
            <div class="contr-charts-row contr-charts-row--secondary">
                ${renderPlazoCardHtml(plazoMatrix, activeFilters)}
                ${renderHourlyCardHtml(hourly)}
            </div>${closuresRowHtml}
        `;
    }

    // -------------------------------------------------------------------------
    // Tooltip instantáneo y Spotlight Hover
    // -------------------------------------------------------------------------

    function ensureTooltipEl() {
        if (typeof document === 'undefined' || !document.body) return null;
        if (_tooltipEl && document.body.contains(_tooltipEl)) return _tooltipEl;
        const existing = document.getElementById('contractorChartTooltip');
        if (existing) {
            _tooltipEl = existing;
            return _tooltipEl;
        }
        const el = document.createElement('div');
        el.id = 'contractorChartTooltip';
        el.className = 'contr-chart-tooltip';
        el.setAttribute('role', 'tooltip');
        document.body.appendChild(el);
        _tooltipEl = el;
        return _tooltipEl;
    }

    function positionTooltip(el, clientX, clientY, anchorEl) {
        if (!el || typeof window === 'undefined') return;
        let x = clientX;
        let y = clientY;
        if ((!Number.isFinite(x) || !Number.isFinite(y)) && anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
            const rect = anchorEl.getBoundingClientRect();
            x = rect.left + rect.width / 2;
            y = rect.top;
        }
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;

        const pad = 10;
        const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 160, height: 32 };
        const vw = window.innerWidth || 1280;
        const left = Math.max(pad, Math.min(vw - (rect.width || 160) - pad, x - (rect.width || 160) / 2));
        const top = Math.max(pad, y - (rect.height || 32) - 10);

        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
    }

    function showTooltip(text, clientX, clientY, anchorEl) {
        const el = ensureTooltipEl();
        if (!el || !text) return;
        if (_tooltipHideTimer) {
            clearTimeout(_tooltipHideTimer);
            _tooltipHideTimer = null;
        }
        el.textContent = text;
        if (_tooltipWasVisible) {
            el.classList.add('is-instant');
        } else {
            el.classList.remove('is-instant');
        }
        el.classList.add('is-visible');
        _tooltipWasVisible = true;
        positionTooltip(el, clientX, clientY, anchorEl);
    }

    function hideTooltip() {
        if (!_tooltipEl) return;
        _tooltipEl.classList.remove('is-visible');
        if (_tooltipHideTimer) clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = setTimeout(() => {
            _tooltipWasVisible = false;
            if (_tooltipEl) _tooltipEl.classList.remove('is-instant');
            _tooltipHideTimer = null;
        }, 180);
    }

    function setSpotlight(target, active) {
        if (!target || typeof target.closest !== 'function') return;
        const container = target.closest('.contr-stacked-track, .contr-donut-svg, .contr-hourly-svg, .contr-closure-hourly-svg');
        if (!container) return;
        if (active) {
            container.classList.add('has-hover');
            target.classList.add('is-hovered');
        } else {
            target.classList.remove('is-hovered');
            if (!container.querySelector('.is-hovered')) {
                container.classList.remove('has-hover');
            }
        }
    }

    function bindGridEventsOnce(gridEl) {
        if (!gridEl || typeof gridEl.addEventListener !== 'function') return;
        if (gridEl.__contrChartsBound) return;
        gridEl.__contrChartsBound = true;

        const handleActivation = (target) => {
            if (!target || typeof target.closest !== 'function') return;
            const state = _gridStateMap ? _gridStateMap.get(gridEl) : null;
            if (!state) return;

            const toggleMoreBtn = target.closest('[data-action="toggle-all-techs"]');
            if (toggleMoreBtn) {
                state.showAllTechs = !state.showAllTechs;
                renderContractorCharts({
                    ...state.lastParams,
                    showAllTechs: state.showAllTechs,
                    workloadChannelFilter: state.workloadChannelFilter
                });
                return;
            }

            const channelBtn = target.closest('[data-action="set-workload-channel"]');
            if (channelBtn) {
                const nextCh = channelBtn.getAttribute('data-channel') || 'all';
                state.workloadChannelFilter = (nextCh === 'fsm' || nextCh === 'outside') ? nextCh : 'all';
                renderContractorCharts({
                    ...state.lastParams,
                    showAllTechs: state.showAllTechs,
                    workloadChannelFilter: state.workloadChannelFilter
                });
                return;
            }

            const filterTarget = target.closest('[data-filter-type]');
            if (filterTarget && typeof state.onFilterSelect === 'function') {
                const type = filterTarget.getAttribute('data-filter-type') || '';
                const value = filterTarget.getAttribute('data-filter-value') || '';
                const estado = filterTarget.getAttribute('data-filter-estado') || '';
                state.onFilterSelect({ type, value, estado });
            }
        };

        gridEl.addEventListener('click', (evt) => {
            handleActivation(evt.target);
        });

        gridEl.addEventListener('change', (evt) => {
            const selectEl = evt && evt.target && typeof evt.target.closest === 'function'
                ? evt.target.closest('select[data-action="select-closure-date"]')
                : null;
            if (!selectEl) return;
            const state = _gridStateMap ? _gridStateMap.get(gridEl) : null;
            if (!state) return;
            const nextDate = selectEl.value || '';
            if (typeof state.onClosureDateChange === 'function') {
                state.onClosureDateChange(nextDate);
            } else {
                renderContractorCharts({
                    ...state.lastParams,
                    closureDate: nextDate,
                    fsmVsOutsideData: null,
                    showAllTechs: state.showAllTechs,
                    workloadChannelFilter: state.workloadChannelFilter
                });
            }
        });

        gridEl.addEventListener('keydown', (evt) => {
            if (evt.key === 'Enter' || evt.key === ' ') {
                const interactive = evt.target && typeof evt.target.closest === 'function'
                    ? evt.target.closest('[data-filter-type], [data-action="toggle-all-techs"], [data-action="set-workload-channel"]')
                    : null;
                if (interactive) {
                    evt.preventDefault();
                    handleActivation(interactive);
                }
            }
        });

        gridEl.addEventListener('pointerover', (evt) => {
            const tipTarget = evt.target && typeof evt.target.closest === 'function'
                ? evt.target.closest('[data-tooltip]')
                : null;
            if (!tipTarget) return;
            setSpotlight(tipTarget, true);
            showTooltip(tipTarget.getAttribute('data-tooltip'), evt.clientX, evt.clientY, tipTarget);
        });

        gridEl.addEventListener('pointermove', (evt) => {
            if (!_tooltipEl || !_tooltipEl.classList.contains('is-visible')) return;
            const tipTarget = evt.target && typeof evt.target.closest === 'function'
                ? evt.target.closest('[data-tooltip]')
                : null;
            if (tipTarget) {
                positionTooltip(_tooltipEl, evt.clientX, evt.clientY, tipTarget);
            }
        });

        gridEl.addEventListener('pointerout', (evt) => {
            const tipTarget = evt.target && typeof evt.target.closest === 'function'
                ? evt.target.closest('[data-tooltip]')
                : null;
            if (!tipTarget) return;
            const nextTip = evt.relatedTarget && typeof evt.relatedTarget.closest === 'function'
                ? evt.relatedTarget.closest('[data-tooltip]')
                : null;
            setSpotlight(tipTarget, false);
            if (!nextTip || !gridEl.contains(nextTip)) {
                hideTooltip();
            }
        });

        gridEl.addEventListener('focusin', (evt) => {
            const tipTarget = evt.target && typeof evt.target.closest === 'function'
                ? evt.target.closest('[data-tooltip]')
                : null;
            if (!tipTarget) return;
            setSpotlight(tipTarget, true);
            showTooltip(tipTarget.getAttribute('data-tooltip'), NaN, NaN, tipTarget);
        });

        gridEl.addEventListener('focusout', (evt) => {
            const tipTarget = evt.target && typeof evt.target.closest === 'function'
                ? evt.target.closest('[data-tooltip]')
                : null;
            if (!tipTarget) return;
            setSpotlight(tipTarget, false);
            hideTooltip();
        });
    }

    /**
     * Renderiza los gráficos interactivos dentro de `gridEl` (`#contratistaChartsGrid`).
     */
    function renderContractorCharts({
        gridEl,
        entries = [],
        allCompanyOmsRecords = [],
        recordsMap = null,
        activeFilters = {},
        onFilterSelect = null,
        onClosureDateChange = null,
        showAllTechs,
        techLimit = 8,
        currentHour,
        cierreOmsRows,
        contractorClosedRows,
        ejecutadosRecords,
        tecnicosRecords,
        fsmVsOutsideData,
        closureDate,
        workloadChannelFilter,
        role,
        assignedContractor,
        empresaFilter,
        service,
        operaLogCandidates
    } = {}) {
        if (!gridEl) return '';

        const prevState = _gridStateMap ? _gridStateMap.get(gridEl) : null;
        const resolvedShowAll = typeof showAllTechs === 'boolean'
            ? showAllTechs
            : Boolean(prevState && prevState.showAllTechs);
        const resolvedChannel = workloadChannelFilter !== undefined
            ? workloadChannelFilter
            : ((prevState && prevState.workloadChannelFilter) || 'all');

        const html = buildContractorChartsHtml({
            entries,
            allCompanyOmsRecords,
            recordsMap,
            activeFilters,
            showAllTechs: resolvedShowAll,
            techLimit,
            currentHour,
            cierreOmsRows,
            contractorClosedRows,
            ejecutadosRecords,
            tecnicosRecords,
            fsmVsOutsideData,
            closureDate,
            workloadChannelFilter: resolvedChannel,
            role,
            assignedContractor,
            empresaFilter,
            service,
            operaLogCandidates
        });

        gridEl.innerHTML = html;

        if (_gridStateMap) {
            _gridStateMap.set(gridEl, {
                showAllTechs: resolvedShowAll,
                workloadChannelFilter: resolvedChannel,
                onFilterSelect,
                onClosureDateChange,
                lastParams: {
                    gridEl,
                    entries,
                    allCompanyOmsRecords,
                    recordsMap,
                    activeFilters,
                    onFilterSelect,
                    onClosureDateChange,
                    techLimit,
                    currentHour,
                    cierreOmsRows,
                    contractorClosedRows,
                    ejecutadosRecords,
                    tecnicosRecords,
                    fsmVsOutsideData,
                    closureDate,
                    role,
                    assignedContractor,
                    empresaFilter,
                    service,
                    operaLogCandidates
                }
            });
        }

        bindGridEventsOnce(gridEl);
        return html;
    }

    /**
     * Conecta `#btnToggleContratistaCharts` para colapsar/expandir `#contratistaChartsGrid`
     * persistiendo el estado en `sessionStorage['oms_contractor_charts_collapsed']`.
     */
    function initChartsCollapseToggle() {
        if (typeof document === 'undefined') return false;
        const btn = document.getElementById('btnToggleContratistaCharts');
        const grid = document.getElementById('contratistaChartsGrid');
        if (!btn || !grid) return false;

        const applyState = (collapsed) => {
            grid.classList.toggle('is-collapsed', collapsed);
            grid.hidden = collapsed;
            grid.style.display = collapsed ? 'none' : '';
            btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            btn.classList.toggle('is-collapsed', collapsed);
            btn.textContent = collapsed ? '📊 Mostrar gráficos' : '📊 Ocultar gráficos';
        };

        let initialCollapsed = true;
        try {
            if (typeof sessionStorage !== 'undefined') {
                const stored = sessionStorage.getItem(COLLAPSE_STORAGE_KEY);
                initialCollapsed = stored === null ? true : stored === '1';
            }
        } catch (_) {
            initialCollapsed = true;
        }
        applyState(initialCollapsed);

        if (_collapseBoundBtn === btn) return true;
        _collapseBoundBtn = btn;

        btn.addEventListener('click', () => {
            const nextCollapsed = !grid.classList.contains('is-collapsed');
            applyState(nextCollapsed);
            try {
                if (typeof sessionStorage !== 'undefined') {
                    sessionStorage.setItem(COLLAPSE_STORAGE_KEY, nextCollapsed ? '1' : '0');
                }
            } catch (_) {
                // ignore storage errors in restricted environments
            }
        });

        return true;
    }

    return {
        SIN_TECNICO_KEY,
        SIN_TECNICO_LABEL,
        STATE_PALETTE,
        COLLAPSE_STORAGE_KEY,
        buildTechWorkloadChartData,
        buildCoverageDonutData,
        buildDeadlineUrgencyMatrix,
        buildHourlyClosureData,
        buildFsmVsOutsideClosureData,
        renderFsmVsOutsideCardHtml,
        buildContractorChartsHtml,
        renderContractorCharts,
        initChartsCollapseToggle
    };
}));
