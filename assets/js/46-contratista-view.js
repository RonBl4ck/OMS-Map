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
        if (typeof window !== 'undefined' && window !== root) {
            window.ContratistaView = api;
            window.renderContratistaView = api.renderContratistaView;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    let contratistaEventsBound = false;
    let chartsCollapseBound = false;
    let lastVisibleEntries = [];
    let activePlazoFilter = '';
    const SIN_TECNICO_KEY = '__SIN_TECNICO__';
    const SIN_TECNICO_LABEL = 'Sin técnico asignado';

    const VALID_PLAZO_FILTERS = new Set(['overdue', 'warning', 'within']);
    const PLAZO_FILTER_LABELS = {
        overdue: 'Fuera de plazo',
        warning: 'Por vencer (75–99%)',
        within: 'En plazo (<75%)'
    };

    const EN_CURSO_STATES = new Set([
        'EN CAMINO',
        'EN EJECUCION',
        'PENDIENTE',
        'IMPEDIDO'
    ]);

    const EJECUTADO_STATES = new Set([
        'EJECUTADO',
        'C. CAMPO',
        'C.CAMPO'
    ]);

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

    function getActivePlazoFilter() {
        return activePlazoFilter;
    }

    function setActivePlazoFilter(val) {
        const norm = String(val === null || val === undefined ? '' : val).trim().toLowerCase();
        activePlazoFilter = VALID_PLAZO_FILTERS.has(norm) ? norm : '';
        return activePlazoFilter;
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

    /**
     * Extrae y filtra los registros activos visibles desde `recordsMap`.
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
        tdOmsRecordsRef,
        mapLocationsRef
    } = {}) {
        if (!recordsMap || typeof recordsMap.values !== 'function') return [];

        const normRole = String(role || '').trim().toLowerCase();
        const isAdmin = normRole === 'admin';
        const normAssigned = String(assignedContractor || '').trim().toUpperCase();
        const normEstado = normalizeText(estadoFilter);
        const rawTecnicoFilter = String(tecnicoFilter === null || tecnicoFilter === undefined ? '' : tecnicoFilter).trim();
        const isSinTecnicoFilter = rawTecnicoFilter === SIN_TECNICO_KEY;
        const normTecnico = isSinTecnicoFilter ? '' : normalizeText(rawTecnicoFilter);
        const normPlazo = String(plazoFilter === null || plazoFilter === undefined ? '' : plazoFilter).trim().toLowerCase();
        const hasPlazoFilter = VALID_PLAZO_FILTERS.has(normPlazo);
        const normEmpresa = String(empresaFilter || '').trim().toUpperCase();
        const normQuery = normalizeText(query);

        const entries = [];
        for (const rec of recordsMap.values()) {
            const latest = rec && rec.latest ? rec.latest : null;
            if (!latest || typeof latest !== 'object') continue;

            const rowEmpresa = String(latest.empresa || '').trim().toUpperCase();

            // Seguridad / aislamiento estricto por contratista
            if (!isAdmin) {
                if (!normAssigned || normAssigned === '*') continue;
                if (rowEmpresa !== normAssigned) continue;
            } else if (normEmpresa && normEmpresa !== 'ALL') {
                if (rowEmpresa !== normEmpresa) continue;
            }

            if (normEstado && normEstado !== 'ALL') {
                if (normalizeText(latest.estado) !== normEstado) continue;
            }

            if (isSinTecnicoFilter) {
                if (cleanVal(latest.tecnico) !== '') continue;
            } else if (normTecnico && normTecnico !== 'ALL') {
                if (normalizeText(cleanVal(latest.tecnico)) !== normTecnico) continue;
            }

            if (hasPlazoFilter) {
                if (resolveDeadlineBucketForTicket(latest.ticket, tdOmsRecordsRef, mapLocationsRef) !== normPlazo) continue;
            }

            if (normQuery) {
                const haystack = normalizeText([
                    latest.ticket,
                    latest.odm,
                    latest.tecnico,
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
     * Agrupa la carga de tickets por técnico (JC) con desglose operativo.
     */
    function computeContractorTechWorkload(entries) {
        const list = Array.isArray(entries) ? entries : [];
        const groups = new Map();

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row || typeof row !== 'object') continue;

            const rawName = cleanVal(row.tecnico);
            const key = rawName ? rawName.toUpperCase() : SIN_TECNICO_KEY;
            const displayName = rawName ? rawName : SIN_TECNICO_LABEL;

            let bucket = groups.get(key);
            if (!bucket) {
                bucket = {
                    key,
                    tecnico: displayName,
                    total: 0,
                    pendiente: 0,
                    enCurso: 0,
                    alerta: 0,
                    cerrado: 0,
                    telefono: '',
                    info: ''
                };
                groups.set(key, bucket);
            }

            bucket.total++;

            const st = normalizeText(row.estado);
            if (st === 'PENDIENTE') {
                bucket.pendiente++;
            } else if (st === 'EN CAMINO' || st === 'EN EJECUCION') {
                bucket.enCurso++;
            } else if (st === 'IMPEDIDO' || st === 'DERIVADO') {
                bucket.alerta++;
            } else if (st === 'C. CAMPO' || st === 'C.CAMPO' || st === 'EJECUTADO') {
                bucket.cerrado++;
            }

            if (!bucket.telefono) {
                const tel = cleanVal(row.tecnicoTelefono);
                if (tel) bucket.telefono = tel;
            }
            if (!bucket.info) {
                const inf = cleanVal(row.tecnicoInfo);
                if (inf) bucket.info = inf;
            }
        }

        return Array.from(groups.values()).sort((a, b) => {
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
        return cleanVal(item.ticket || item.incidencia || item.nro_incidencia || item.codigo_incidencia || '');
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
     * Genera mensaje estructurado para despacho rápido por WhatsApp.
     */
    function buildContratistaWhatsappDispatch(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        if (list.length === 0) return '';

        const opts = options && typeof options === 'object' ? options : {};
        const rawTecFilter = cleanVal(opts.tecnicoFilter);
        const rawEstFilter = cleanVal(opts.estadoFilter);
        const hasExplicitTec = Boolean(rawTecFilter && rawTecFilter !== SIN_TECNICO_KEY && rawTecFilter.toUpperCase() !== 'ALL');
        const hasEstadoFilter = Boolean(rawEstFilter && rawEstFilter.toUpperCase() !== 'ALL');

        const uniqueTecs = new Map();
        let hasMissingTec = false;
        for (let i = 0; i < list.length; i++) {
            const tec = cleanVal(list[i] && list[i].tecnico);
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
        const estadoLabel = hasEstadoFilter ? rawEstFilter.toUpperCase() : 'TODOS';
        const ticketWord = list.length === 1 ? 'ticket' : 'tickets';

        const header = [
            `📋 *CARGA ASIGNADA — ${tecnicoLabel}*`,
            `Estado: *${estadoLabel}* | Total: *${list.length} ${ticketWord}*`,
            '────────────────────'
        ].join('\n');

        const blocks = list.map((row, idx) => {
            const ticket = cleanVal(row.ticket) || '--';
            const odm = cleanVal(row.odm);
            const tecnico = cleanVal(row.tecnico);
            const estado = cleanVal(row.estado) || 'PENDIENTE';
            const suministro = cleanVal(row.suministro) || '--';
            const sed = cleanVal(row.sed) || '--';
            const geo = resolveOmsGeoForTicket(ticket, opts.mapLocations, opts.tdOmsRecords);
            const falla = cleanVal(geo.falla || row.falla);
            const direccionCompleta = geo.direccionCompleta || 'Sin dirección';

            const lines = [
                `*${idx + 1}. OMS ${ticket}*${odm ? ` | ODM: ${odm}` : ''}`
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

        return `${header}\n\n${blocks.join('\n\n')}`;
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
            'Código',
            'Hora Restauración',
            'Descargo',
            'SED',
            'Suministro',
            'Intervalo',
            'Actualización',
            'Usuario'
        ];
        const rows = (Array.isArray(entries) ? entries : []).map(r => [
            cleanVal(r.ticket),
            cleanVal(r.odm),
            cleanVal(r.empresa),
            cleanVal(r.estado),
            cleanVal(r.tecnico),
            cleanVal(r.tecnicoTelefono),
            cleanVal(r.tecnicoInfo),
            cleanVal(r.codigo),
            cleanVal(r.horaRestauracion),
            cleanVal(r.descargo),
            cleanVal(r.sed),
            cleanVal(r.suministro),
            cleanVal(r.intervalo),
            cleanVal(r.fecha),
            cleanVal(r.usuario)
        ].map(escapeCsvCell).join(','));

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
            return {
                'Ticket': cleanVal(r.ticket),
                'ODM': cleanVal(r.odm),
                'Empresa': cleanVal(r.empresa),
                'Estado': cleanVal(r.estado),
                'Técnico (JC)': cleanVal(r.tecnico),
                'Teléfono Técnico': cleanVal(r.tecnicoTelefono),
                'Info Técnico': cleanVal(r.tecnicoInfo),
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

    function renderContractorWorkloadGrid(workloadGrid, workloadSection, workloadBaseEntries, activeTecnicoFilter) {
        if (!workloadGrid) return;
        const workload = computeContractorTechWorkload(workloadBaseEntries);

        if (workloadSection) {
            workloadSection.style.display = workload.length > 0 ? '' : 'none';
        }

        if (workload.length === 0) {
            workloadGrid.innerHTML = '';
            return;
        }

        const activeKey = activeTecnicoFilter === SIN_TECNICO_KEY
            ? SIN_TECNICO_KEY
            : cleanVal(activeTecnicoFilter).toUpperCase();

        workloadGrid.innerHTML = workload.map(item => {
            const isActive = Boolean(activeKey && item.key === activeKey);
            const metaParts = [item.telefono ? `📞 ${item.telefono}` : '', item.info || ''].filter(Boolean);
            return `
                <button type="button" class="contr-workload-card${isActive ? ' active' : ''}" data-tech-key="${escapeHtmlSafe(item.key)}" aria-pressed="${isActive ? 'true' : 'false'}">
                    <div class="contr-workload-card-head">
                        <span class="contr-workload-tech">${escapeHtmlSafe(item.tecnico)}</span>
                        <span class="contr-workload-total">${item.total}</span>
                    </div>
                    ${metaParts.length > 0 ? `<div class="contr-workload-meta">${escapeHtmlSafe(metaParts.join(' · '))}</div>` : ''}
                    <div class="contr-workload-pills">
                        <span class="contr-wl-pill contr-wl-pendiente" title="Pendientes">Pend: ${item.pendiente}</span>
                        <span class="contr-wl-pill contr-wl-encurso" title="En camino / En ejecución">Curso: ${item.enCurso}</span>
                        ${item.alerta > 0 ? `<span class="contr-wl-pill contr-wl-alerta" title="Impedido / Derivado">Alerta: ${item.alerta}</span>` : ''}
                        <span class="contr-wl-pill contr-wl-cerrado" title="Ejecutado / C. Campo">Cerr: ${item.cerrado}</span>
                    </div>
                </button>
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
            filterBarEl.style.display = 'none';
            filterBarEl.innerHTML = '';
            return;
        }
        const label = PLAZO_FILTER_LABELS[activePlazoFilter];
        filterBarEl.style.display = '';
        filterBarEl.innerHTML = `
            <span class="contr-chart-filter-chip contr-chart-filter-chip--${escapeHtmlSafe(activePlazoFilter)}">
                <span>Filtro Plazo: <strong>${escapeHtmlSafe(label)}</strong></span>
                <button type="button" class="contr-chart-filter-chip-clear" data-clear-plazo="1" aria-label="Quitar filtro de plazo" title="Quitar filtro de plazo">×</button>
            </span>
        `;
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
            const rawEst = String(evt.value === null || evt.value === undefined ? '' : evt.value).trim();
            const normEst = normalizeText(rawEst);
            if (normEst === 'SIN_TOMAR' || normEst === 'SIN TOMAR') {
                if (estSel) estSel.value = '';
            } else if (estSel) {
                const nextEst = findMatchingOptionValue(estSel, rawEst);
                const currEst = estSel.value || '';
                estSel.value = (normalizeText(currEst) === normEst) ? '' : nextEst;
            }
        } else if (type === 'tecnico_estado') {
            const nextTec = findMatchingOptionValue(tecSel, evt.value);
            const rawEst = String(evt.estado === null || evt.estado === undefined ? '' : evt.estado).trim();
            const normEst = normalizeText(rawEst);
            const isSinTomar = normEst === 'SIN_TOMAR' || normEst === 'SIN TOMAR';
            const nextEst = isSinTomar ? '' : findMatchingOptionValue(estSel, rawEst);
            const currTec = tecSel ? (tecSel.value || '') : '';
            const currEst = estSel ? (estSel.value || '') : '';
            const bothMatch = (currTec === nextTec) && (normalizeText(currEst) === normalizeText(nextEst));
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

    function bindContratistaEventsOnce() {
        if (contratistaEventsBound || typeof document === 'undefined') return;
        const overlay = document.getElementById('contratistaOverlay');
        if (!overlay) return;
        contratistaEventsBound = true;

        const searchInput = document.getElementById('inputContratistaSearch');
        const estadoSelect = document.getElementById('selectContratistaEstado');
        const tecnicoSelect = document.getElementById('selectContratistaTecnico');
        const empresaSelect = document.getElementById('selectContratistaEmpresa');
        const btnExport = document.getElementById('btnExportContratistaCsv');
        const btnCopyWhatsapp = document.getElementById('btnCopyContratistaWhatsapp');
        const btnCopyTable = document.getElementById('btnCopyContratistaTable');
        const workloadGrid = document.getElementById('contratistaWorkloadGrid');
        const chartFilterBar = document.getElementById('contratistaActiveChartFilterBar');

        if (searchInput) {
            const onSearch = typeof debounceUi === 'function'
                ? debounceUi(() => renderContratistaView(), 120)
                : () => renderContratistaView();
            searchInput.addEventListener('input', onSearch);
        }
        if (estadoSelect) {
            estadoSelect.addEventListener('change', () => renderContratistaView());
        }
        if (tecnicoSelect) {
            tecnicoSelect.addEventListener('change', () => renderContratistaView());
        }
        if (empresaSelect) {
            empresaSelect.addEventListener('change', () => renderContratistaView());
        }
        if (btnExport) {
            btnExport.addEventListener('click', () => exportContratistaXlsx(lastVisibleEntries));
        }
        if (btnCopyWhatsapp) {
            btnCopyWhatsapp.addEventListener('click', () => copyContratistaWhatsapp(lastVisibleEntries, btnCopyWhatsapp));
        }
        if (btnCopyTable) {
            btnCopyTable.addEventListener('click', () => copyContratistaTable(lastVisibleEntries, btnCopyTable));
        }
        if (workloadGrid) {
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
        if (chartFilterBar) {
            chartFilterBar.addEventListener('click', ev => {
                const btn = ev.target && typeof ev.target.closest === 'function'
                    ? ev.target.closest('[data-clear-plazo]')
                    : null;
                if (!btn) return;
                activePlazoFilter = '';
                renderContratistaView();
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
            empresaWrap.style.display = isAdmin ? '' : 'none';
        } else if (empresaSelect) {
            empresaSelect.style.display = isAdmin ? '' : 'none';
        }

        // Poblar filtros dinámicos con el universo permitido para el usuario
        const scopedAll = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor
        });

        syncSelectOptions(
            estadoSelect,
            scopedAll.map(r => cleanVal(r.estado).toUpperCase()),
            'Todos los estados'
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

        const scopedAllFilteredByEmpresa = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor,
            empresaFilter
        });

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

        if (chartsMgr && typeof chartsMgr.renderContractorCharts === 'function') {
            if (!chartsCollapseBound && typeof chartsMgr.initChartsCollapseToggle === 'function') {
                chartsCollapseBound = true;
                chartsMgr.initChartsCollapseToggle();
            }
            const gridEl = document.getElementById('contratistaChartsGrid');
            if (gridEl) {
                chartsMgr.renderContractorCharts({
                    gridEl,
                    entries: scopedAllFilteredByEmpresa,
                    allCompanyOmsRecords: scopedCompanyOms,
                    recordsMap,
                    activeFilters: {
                        tecnico: tecnicoFilter,
                        estado: estadoFilter,
                        plazo: activePlazoFilter
                    },
                    onFilterSelect: handleChartFilterSelect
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

        renderContractorWorkloadGrid(workloadGrid, workloadSection, workloadBaseEntries, tecnicoFilter);

        const entries = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor,
            estadoFilter,
            tecnicoFilter,
            plazoFilter: activePlazoFilter,
            empresaFilter,
            query
        });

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
                    <td colspan="13" class="td-empty-cell">${escapeHtmlSafe(emptyMsg)}</td>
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

            let actionHtml = '<span class="sup-cell-muted">—</span>';
            if (canEdit) {
                const isClosedRow = Boolean(
                    svc && typeof svc.isTicketClosedForContractor === 'function'
                        ? svc.isTicketClosedForContractor(ticket)
                        : false
                );
                actionHtml = isClosedRow
                    ? `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn is-locked" onclick="openContractorSupModal('${escTicket}')" title="Ticket cerrado (${escapeHtmlSafe(estado)}) — Solo lectura">🔒 Ver</button>`
                    : `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn" onclick="openContractorSupModal('${escTicket}')" title="Editar seguimiento y descargo del ticket ${escTicket}">✏️ Editar</button>`;
            } else if (isAdmin) {
                actionHtml = `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn" onclick="openSupervisorModal('${escTicket}')" title="Abrir ticket ${escTicket} en Supervisión PLUZ">🛡️ Ver en PLUZ</button>`;
            }

            const tecnicoName = cleanVal(row.tecnico);
            const tecnicoTel = cleanVal(row.tecnicoTelefono);
            const tecnicoInfo = cleanVal(row.tecnicoInfo);
            const telDigits = tecnicoTel.replace(/\D+/g, '');
            const tecnicoCellHtml = tecnicoName
                ? `
                    <div class="sup-cell-jc">${escapeHtmlSafe(tecnicoName)}</div>
                    ${tecnicoTel ? `<div class="sup-cell-jc-phone"><span>📞 ${escapeHtmlSafe(tecnicoTel)}</span>${telDigits ? `<button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${escapeHtmlSafe(telDigits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button>` : ''}</div>` : ''}
                    ${tecnicoInfo ? `<div class="contractor-sup-meta">${escapeHtmlSafe(tecnicoInfo)}</div>` : ''}
                `
                : '<span class="sup-cell-muted">--</span>';

            return `
                <tr>
                    <td class="td-cell-mono"><strong>${escTicket || '--'}</strong></td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.odm) || '--')}</td>
                    <td><span class="tech-tag-badge tech-tag-empresa">${escapeHtmlSafe(cleanVal(row.empresa) || '--')}</span></td>
                    <td><span class="sup-status-badge ${badgeClass}">${escapeHtmlSafe(estado)}</span></td>
                    <td>${tecnicoCellHtml}</td>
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
        getVisibleContractorEntries,
        resolveDeadlineBucketForTicket,
        getScopedCompanyOmsRecords,
        getActivePlazoFilter,
        setActivePlazoFilter,
        computeContractorKpis,
        computeContractorTechWorkload,
        resolveOmsGeoForTicket,
        buildContratistaWhatsappDispatch,
        buildContratistaTsvTable,
        copyContratistaWhatsapp,
        copyContratistaTable,
        buildContratistaCsvContent,
        buildContratistaExcelRows,
        exportContratistaXlsx,
        exportContratistaCsv,
        renderContratistaView
    };
}));
