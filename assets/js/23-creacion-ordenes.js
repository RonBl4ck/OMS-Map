/**
 * assets/js/23-creacion-ordenes.js
 * Módulo analítico de "Seguimiento de Creación de Órdenes (ODM)" para OMS Map.
 *
 * - Consume SEGUIMIENTO_CREACION_ODM vía CSV publicado (PapaParse) con fallback local a data_creacion_odm.json.
 * - Usa tokens oficiales de 00-tokens.css para soporte automático de tema claro y oscuro ([data-theme="dark"]).
 * - Terminología operativa PLUZ: siempre "plazo" (En plazo <= 5 min).
 */
(function (global) {
    'use strict';

    const CONTAINER_ID = 'creacionOrdenesContainer';
    const STATUS_ID = 'creacionOrdenesStatus';
    const LOCAL_FALLBACK_URL = 'data_creacion_odm.json';

    const CONTRACTOR_COLORS = {
        COBRA: 'var(--contractor-cobra)',
        LARI: 'var(--contractor-lari)',
        ALFACO: 'var(--contractor-inmel)',
        INMEL: 'var(--contractor-inmel)',
        PA: 'var(--contractor-dominion)',
        DOMINION: 'var(--contractor-dominion)',
        'SIN ODM': 'var(--ink-muted)'
    };

    const state = {
        rows: [],
        loaded: false,
        loading: false,
        inFlightPromise: null,
        error: null,
        latestUpdate: '',
        latestDate: '',
        prevDate: '',
        minDate: '',
        sevenDaysStart: '',
        dateFrom: '',
        dateTo: '',
        datePreset: 'HOY',
        distMode: '1RA',
        bucket: 'ALL',
        falla: 'ALL',
        estado: 'ALL',
        contrata: 'ALL',
        escala: 'ALL',
        orden: 'demora_desc',
        search: '',
        page: 1,
        pageSize: 20,
        expanded: new Set(),
        shellMounted: false
    };

    /* =========================================================================
       UTILIDADES PURAS DE PARSEO, NORMALIZACIÓN Y ESTADÍSTICA
       ========================================================================= */

    function cleanStr(value) {
        if (value == null) return '';
        const s = String(value).trim();
        const low = s.toLowerCase();
        if (low === 'nan' || low === 'none' || low === 'null' || low === 'undefined') return '';
        return s;
    }

    function parseNum(value) {
        if (value == null || value === '') return null;
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        const s = cleanStr(value).replace(',', '.');
        if (!s) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
    }

    function parseIntSafe(value) {
        const n = parseNum(value);
        if (n == null) return null;
        return Math.trunc(n);
    }

    function parseOrdenesJson(raw) {
        let parsed = null;
        if (Array.isArray(raw)) {
            parsed = raw;
        } else if (typeof raw === 'string') {
            const trimmed = raw.trim();
            if (!trimmed) return [];
            try {
                parsed = JSON.parse(trimmed);
            } catch (_err) {
                return [];
            }
        } else {
            return [];
        }

        if (!Array.isArray(parsed)) return [];

        return parsed.map((item, idx) => {
            const obj = item && typeof item === 'object' ? item : {};
            const nVal = parseIntSafe(obj.n);
            return {
                n: nVal != null ? nVal : idx + 1,
                o: cleanStr(obj.o),
                c: cleanStr(obj.c) || 'SIN CONTRATA',
                ea: cleanStr(obj.ea),
                eo: cleanStr(obj.eo),
                tp: cleanStr(obj.tp),
                hr: cleanStr(obj.hr),
                tc: cleanStr(obj.tc),
                cr: cleanStr(obj.cr),
                ma: parseNum(obj.ma),
                ms: parseNum(obj.ms)
            };
        });
    }

    function extractHour(inicioStr, fallbackHour) {
        if (inicioStr && inicioStr.length >= 13) {
            const hh = Number(inicioStr.slice(11, 13));
            if (Number.isInteger(hh) && hh >= 0 && hh <= 23) return hh;
        }
        const fb = parseIntSafe(fallbackHour);
        if (fb != null && fb >= 0 && fb <= 23) return fb;
        return null;
    }

    function normalizeOrderRow(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const inicio = cleanStr(src.OMS_Inicio != null ? src.OMS_Inicio : src.i);
        const odms = parseOrdenesJson(src.ordenes_json != null ? src.ordenes_json : src.odms);

        const cantParsed = parseIntSafe(src.Cant_ODMs != null ? src.Cant_ODMs : src.k);
        const cantOdms = cantParsed != null && cantParsed >= 0 ? cantParsed : odms.length;

        const contrataRaw = cleanStr(src.Contrata_1ra_ODM != null ? src.Contrata_1ra_ODM : src.c);
        const contrata = contrataRaw || (cantOdms === 0 ? 'SIN ODM' : 'SIN CONTRATA');

        const cambioRaw = src.Cambio_Contrata != null ? src.Cambio_Contrata : src.cc;
        const cambioNorm = cleanStr(cambioRaw).toUpperCase();
        const cambioContrata = cambioRaw === true ||
            cambioRaw === 1 ||
            cambioNorm === 'SI' ||
            cambioNorm === 'SÍ' ||
            cambioNorm === '1';

        const grupoRaw = cleanStr(src.Grupo_OMS != null ? src.Grupo_OMS : src.g);

        return {
            ticket: cleanStr(src.Ticket != null ? src.Ticket : src.t),
            grupo: grupoRaw || 'Pendiente',
            estado: cleanStr(src.Estado_OMS != null ? src.Estado_OMS : src.e),
            falla: cleanStr(src.Tipo_Falla_Reportada != null ? src.Tipo_Falla_Reportada : src.f) || 'SIN CLASIFICAR',
            prioridad: cleanStr(src.Prioridad != null ? src.Prioridad : src.p) || 'Sin Prioridad',
            alimentador: cleanStr(src.Alimentador != null ? src.Alimentador : src.a),
            distrito: cleanStr(src.Distrito != null ? src.Distrito : src.d),
            inicio,
            fecha: inicio.length >= 10 ? inicio.slice(0, 10) : '',
            hora: extractHour(inicio, src.h),
            cantOdms,
            contrata,
            odm1: cleanStr(src['1ra_ODM'] != null ? src['1ra_ODM'] : src.o1),
            min1: parseNum(src.Min_1ra_ODM != null ? src.Min_1ra_ODM : src.m1),
            odm2: cleanStr(src['2da_ODM'] != null ? src['2da_ODM'] : src.o2),
            min2: parseNum(src.Min_2da_ODM != null ? src.Min_2da_ODM : src.m2),
            odmUlt: cleanStr(src.Ultima_ODM != null ? src.Ultima_ODM : src.ou),
            minUlt: parseNum(src.Min_Ultima_ODM != null ? src.Min_Ultima_ODM : src.mu),
            cambioContrata,
            odms,
            fechaActualizacion: cleanStr(src.FECHA_ACTUALIZACION_SISTEMA != null ? src.FECHA_ACTUALIZACION_SISTEMA : src.fechaActualizacion)
        };
    }

    function calcMedian(arr) {
        if (!arr || !arr.length) return null;
        const sorted = [...arr].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function calcQuantile(arr, q) {
        if (!arr || !arr.length) return null;
        const sorted = [...arr].sort((a, b) => a - b);
        const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
        return sorted[idx];
    }

    function computeOrderCreationStats(rows) {
        const list = Array.isArray(rows) ? rows : [];
        const total = list.length;
        const withOdm = list.filter((r) => {
            const k = r.cantOdms != null ? r.cantOdms : r.k;
            return Number(k) > 0;
        });
        const sinOdm = total - withOdm.length;

        const m1Values = withOdm
            .map((r) => (r.min1 !== undefined ? r.min1 : r.m1))
            .filter((v) => v != null && Number.isFinite(v) && v >= 0);

        const multiRows = withOdm.filter((r) => {
            const k = r.cantOdms != null ? r.cantOdms : r.k;
            return Number(k) >= 2;
        });

        const mUltValues = multiRows
            .map((r) => (r.minUlt !== undefined ? r.minUlt : r.mu))
            .filter((v) => v != null && Number.isFinite(v) && v >= 0);

        const medianFirst = calcMedian(m1Values);
        const meanFirst = m1Values.length
            ? m1Values.reduce((acc, v) => acc + v, 0) / m1Values.length
            : null;
        const p90First = calcQuantile(m1Values, 0.9);
        const enPlazoCount = m1Values.filter((v) => v <= 5).length;
        const enPlazoPct = m1Values.length ? (enPlazoCount / m1Values.length) * 100 : 0;
        const over30Count = m1Values.filter((v) => v > 30).length;
        const multiCount = multiRows.length;
        const multiPct = withOdm.length ? (multiCount / withOdm.length) * 100 : 0;
        const medianLast = calcMedian(mUltValues);

        return {
            total,
            withOdmCount: withOdm.length,
            sinOdm,
            validFirstCount: m1Values.length,
            medianFirst,
            meanFirst,
            p90First,
            enPlazoCount,
            enPlazoPct,
            over30Count,
            multiCount,
            multiPct,
            medianLast
        };
    }

    function matchDelayBucket(row, bucket, mode) {
        const activeMode = mode || '1RA';
        if (!bucket || bucket === 'ALL') return true;
        if (!row) return false;

        const k = row.cantOdms != null ? row.cantOdms : (row.k != null ? row.k : 0);
        const m1 = row.min1 !== undefined ? row.min1 : row.m1;
        const mu = row.minUlt !== undefined ? row.minUlt : row.mu;

        if (activeMode === 'ULT') {
            if (k < 2 || mu == null || !Number.isFinite(mu)) return false;
            if (bucket === 'U30') return mu <= 30;
            if (bucket === 'U60') return mu > 30 && mu <= 60;
            if (bucket === 'U180') return mu > 60 && mu <= 180;
            if (bucket === 'U360') return mu > 180 && mu <= 360;
            if (bucket === 'U360P') return mu > 360;
            return true;
        }

        if (bucket === 'SIN') return k === 0 || m1 == null || !Number.isFinite(m1);
        if (m1 == null || !Number.isFinite(m1)) return false;
        if (bucket === 'B2') return m1 <= 2;
        if (bucket === 'B5') return m1 > 2 && m1 <= 5;
        if (bucket === 'B15') return m1 > 5 && m1 <= 15;
        if (bucket === 'B30') return m1 > 15 && m1 <= 30;
        if (bucket === 'B30P') return m1 > 30;
        return true;
    }

    /* =========================================================================
       HELPERS DE FECHA, FORMATO Y ESCAPE HTML
       ========================================================================= */

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function fmtMin(v) {
        if (v == null || !Number.isFinite(v)) return '—';
        if (v >= 60) return `${v.toFixed(1)}m (${(v / 60).toFixed(1)}h)`;
        return `${v.toFixed(1)}m`;
    }

    function shiftIsoDate(isoDate, deltaDays) {
        if (!isoDate || isoDate.length < 10) return '';
        const parts = isoDate.slice(0, 10).split('-').map(Number);
        if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
        const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
        return dt.toISOString().slice(0, 10);
    }

    function formatShortDay(isoDate) {
        if (!isoDate || isoDate.length < 10) return '';
        return `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}`;
    }

    function computeDateBounds(rows) {
        const dates = Array.from(new Set(rows.map((r) => r.fecha).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
        if (!dates.length) {
            state.latestDate = '';
            state.prevDate = '';
            state.minDate = '';
            state.sevenDaysStart = '';
            state.dateFrom = '';
            state.dateTo = '';
            return;
        }
        const latest = dates[dates.length - 1];
        const minDate = dates[0];
        const calendarPrev = shiftIsoDate(latest, -1);
        const prev = dates.includes(calendarPrev)
            ? calendarPrev
            : (dates.length >= 2 ? dates[dates.length - 2] : calendarPrev);
        const sevenAgo = shiftIsoDate(latest, -6);
        const sevenStart = sevenAgo < minDate ? minDate : sevenAgo;

        state.latestDate = latest;
        state.prevDate = prev;
        state.minDate = minDate;
        state.sevenDaysStart = sevenStart;

        if (!state.dateFrom || !state.dateTo || state.datePreset === 'HOY') {
            state.dateFrom = latest;
            state.dateTo = latest;
            state.datePreset = 'HOY';
        }
    }

    function setStatusText(text) {
        if (typeof document === 'undefined') return;
        const el = document.getElementById(STATUS_ID);
        if (el) el.textContent = text;
    }

    /* =========================================================================
       CARGA DE DATOS (GOOGLE SHEETS CSV + FALLBACK LOCAL JSON)
       ========================================================================= */

    async function fetchFromCsv(url) {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text || !text.trim()) return [];
        if (typeof global.Papa !== 'undefined' && typeof global.Papa.parse === 'function') {
            const parsed = global.Papa.parse(text, { header: true, skipEmptyLines: true });
            return Array.isArray(parsed.data) ? parsed.data : [];
        }
        throw new Error('PapaParse no disponible');
    }

    async function fetchFromFallbackJson() {
        const res = await fetch(LOCAL_FALLBACK_URL, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Fallback HTTP ${res.status}`);
        const payload = await res.json();
        if (Array.isArray(payload)) return payload;
        if (payload && Array.isArray(payload.rows)) return payload.rows;
        if (payload && Array.isArray(payload.data)) return payload.data;
        return [];
    }

    async function loadCreacionOrdenes(forceReload) {
        if (state.loaded && !forceReload) {
            renderCreacionOrdenes();
            return state.rows;
        }
        if (state.inFlightPromise && !forceReload) {
            return state.inFlightPromise;
        }

        state.loading = true;
        state.error = null;
        setStatusText('Cargando seguimiento de creación de órdenes...');
        if (!state.loaded) renderCreacionOrdenes();

        const run = async () => {
            let rawRows = [];
            let sourceLabel = '';
            const csvUrl = cleanStr(global.GOOGLE_SHEET_CREACION_ODM_URL);

            if (csvUrl) {
                try {
                    rawRows = await fetchFromCsv(csvUrl);
                    sourceLabel = 'Google Sheets';
                } catch (_csvErr) {
                    rawRows = [];
                }
            }

            if (!rawRows.length) {
                try {
                    rawRows = await fetchFromFallbackJson();
                    sourceLabel = 'Local JSON';
                } catch (jsonErr) {
                    if (!csvUrl) {
                        state.error = 'No hay fuente configurada ni archivo local data_creacion_odm.json disponible.';
                    } else {
                        state.error = `No se pudo cargar el reporte de creación de órdenes (${jsonErr.message}).`;
                    }
                    state.loading = false;
                    state.inFlightPromise = null;
                    setStatusText('Error al cargar creación de órdenes');
                    renderCreacionOrdenes();
                    return [];
                }
            }

            const normalized = rawRows
                .map(normalizeOrderRow)
                .filter((r) => r.ticket);

            state.rows = normalized;
            state.loaded = true;
            state.loading = false;
            state.error = null;
            state.inFlightPromise = null;

            const updates = normalized.map((r) => r.fechaActualizacion).filter(Boolean).sort();
            state.latestUpdate = updates.length ? updates[updates.length - 1] : '';

            computeDateBounds(normalized);

            const statusParts = [];
            if (state.latestUpdate) statusParts.push(`Act: ${state.latestUpdate}`);
            statusParts.push(`${normalized.length.toLocaleString()} tickets`);
            if (sourceLabel === 'Local JSON') statusParts.push('(local)');
            setStatusText(statusParts.join(' · '));

            renderCreacionOrdenes();
            return normalized;
        };

        state.inFlightPromise = run();
        return state.inFlightPromise;
    }

    /* =========================================================================
       FILTRADO, ORDENAMIENTO Y EXPORTACIÓN CSV
       ========================================================================= */

    function getDateFilteredRows() {
        return state.rows.filter((r) => {
            if (!r.fecha) return false;
            if (state.dateFrom && r.fecha < state.dateFrom) return false;
            if (state.dateTo && r.fecha > state.dateTo) return false;
            return true;
        });
    }

    function getFilteredRows(dateRows, ignoreBucket) {
        const q = state.search.trim().toLowerCase();
        return dateRows.filter((r) => {
            if (!ignoreBucket && !matchDelayBucket(r, state.bucket, state.distMode)) return false;
            if (state.falla !== 'ALL' && r.falla !== state.falla) return false;
            if (state.estado !== 'ALL' && r.grupo !== state.estado) return false;
            if (state.contrata !== 'ALL' && r.contrata !== state.contrata) return false;
            if (state.escala === '1' && r.cantOdms !== 1) return false;
            if (state.escala === 'MULTI' && r.cantOdms < 2) return false;
            if (state.escala === 'CAMBIO' && !r.cambioContrata) return false;
            if (state.escala === 'DEMORA' && !(r.min1 != null && r.min1 > 30)) return false;
            if (state.escala === 'SIN' && r.cantOdms !== 0) return false;
            if (q) {
                const hay = `${r.ticket} ${r.odm1} ${r.odm2} ${r.odmUlt} ${r.alimentador} ${r.distrito}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function sortRows(rows) {
        return [...rows].sort((a, b) => {
            if (state.orden === 'demora_desc') return (b.min1 != null ? b.min1 : -1) - (a.min1 != null ? a.min1 : -1);
            if (state.orden === 'ultima_desc') return (b.minUlt != null ? b.minUlt : -1) - (a.minUlt != null ? a.minUlt : -1);
            if (state.orden === 'odms_desc') {
                return (b.cantOdms - a.cantOdms) || ((b.minUlt != null ? b.minUlt : -1) - (a.minUlt != null ? a.minUlt : -1));
            }
            return (b.inicio || '').localeCompare(a.inicio || '');
        });
    }

    function csvEscape(val) {
        const s = val == null ? '' : String(val);
        if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
    }

    function exportFilteredCsv(rows) {
        if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
        const headers = [
            'Ticket', 'Grupo_OMS', 'Estado_OMS', 'Tipo_Falla_Reportada', 'Prioridad',
            'Alimentador', 'Distrito', 'OMS_Inicio', 'Cant_ODMs', 'Contrata_1ra_ODM',
            '1ra_ODM', 'Min_1ra_ODM', '2da_ODM', 'Min_2da_ODM', 'Ultima_ODM',
            'Min_Ultima_ODM', 'Cambio_Contrata'
        ];
        const sorted = sortRows(rows);
        const lines = [headers.join(',')];
        sorted.forEach((r) => {
            lines.push([
                r.ticket, r.grupo, r.estado, r.falla, r.prioridad,
                r.alimentador, r.distrito, r.inicio, r.cantOdms, r.contrata,
                r.odm1, r.min1 != null ? r.min1 : '', r.odm2, r.min2 != null ? r.min2 : '',
                r.odmUlt, r.minUlt != null ? r.minUlt : '', r.cambioContrata ? 'SI' : 'NO'
            ].map(csvEscape).join(','));
        });

        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const suffix = state.dateFrom && state.dateTo ? `${state.dateFrom}_${state.dateTo}` : 'export';
        a.download = `seguimiento_creacion_odm_${suffix}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /* =========================================================================
       RENDERIZADO DEL MÓDULO
       ========================================================================= */

    function mountShell(container) {
        container.innerHTML = `
            <div class="co-root">
                <section class="co-filter-card">
                    <div class="co-filter-row">
                        <span class="co-filter-label">Fecha:</span>
                        <button type="button" class="co-date-pill active" id="coDateHoy">Hoy</button>
                        <button type="button" class="co-date-pill" id="coDateAyer">Ayer</button>
                        <button type="button" class="co-date-pill" id="coDate7d">Últimos 7 días</button>
                        <input type="date" class="co-input" id="coDesde" aria-label="Fecha desde" />
                        <span class="co-date-sep">a</span>
                        <input type="date" class="co-input" id="coHasta" aria-label="Fecha hasta" />
                        <span class="co-date-window co-tabular" id="coDateWindow"></span>
                    </div>
                    <div class="co-filter-row" id="coFallaPills">
                        <span class="co-filter-label">Tipo de falla reportada:</span>
                    </div>
                    <div class="co-filter-row">
                        <span class="co-filter-label">Filtros:</span>
                        <select class="co-select" id="coEstado" aria-label="Estado OMS">
                            <option value="ALL">Estado OMS: Todos</option>
                            <option value="Pendiente">Pendiente</option>
                            <option value="Ejecutado">Ejecutado</option>
                        </select>
                        <select class="co-select" id="coContrata" aria-label="Contrata">
                            <option value="ALL">Contrata: Todas</option>
                        </select>
                        <select class="co-select" id="coEscala" aria-label="Escalamiento">
                            <option value="ALL">Escalamiento: Todos</option>
                            <option value="1">1 ODM</option>
                            <option value="MULTI">Multi-ODM (≥ 2)</option>
                            <option value="CAMBIO">Con cambio de contrata</option>
                            <option value="DEMORA">Demora &gt; 30 min</option>
                            <option value="SIN">Sin ODM en FSM</option>
                        </select>
                        <select class="co-select" id="coOrden" aria-label="Ordenar por">
                            <option value="demora_desc">Orden: Mayor demora 1.ª ODM</option>
                            <option value="ultima_desc">Orden: Mayor tiempo Última ODM</option>
                            <option value="odms_desc">Orden: Más ODMs</option>
                            <option value="fecha_desc">Orden: Más recientes</option>
                        </select>
                        <input type="search" class="co-input co-search" id="coSearch" aria-label="Buscar Ticket, ODM, Alimentador o Distrito" placeholder="Buscar Ticket, ODM, Alimentador o Distrito..." />
                        <div class="co-actions-right">
                            <button type="button" class="co-btn" id="coReset">Limpiar</button>
                            <button type="button" class="co-btn co-btn-export" id="coExportCsv">Exportar CSV</button>
                        </div>
                    </div>
                </section>

                <section class="co-kpi-grid">
                    <div class="co-kpi-card">
                        <div class="co-kpi-title">Típico 1.ª ODM</div>
                        <div class="co-kpi-val co-tabular" id="coKpiMediana">—</div>
                        <div class="co-kpi-sub co-tabular" id="coKpiBase">—</div>
                    </div>
                    <div class="co-kpi-card co-warn">
                        <div class="co-kpi-title">Promedio / P90 (1.ª ODM)</div>
                        <div class="co-kpi-val co-tabular" id="coKpiProm">—</div>
                        <div class="co-kpi-sub co-tabular" id="coKpiP90">—</div>
                    </div>
                    <div class="co-kpi-card co-ok">
                        <div class="co-kpi-title">En plazo (≤ 5 min)</div>
                        <div class="co-kpi-val co-tabular" id="coKpiEnPlazo">—</div>
                        <div class="co-kpi-sub co-tabular" id="coKpiEnPlazoSub">—</div>
                    </div>
                    <div class="co-kpi-card co-danger">
                        <div class="co-kpi-title">Demoras críticas (&gt; 30 min)</div>
                        <div class="co-kpi-val co-tabular" id="coKpiCrit">—</div>
                        <div class="co-kpi-sub co-tabular" id="coKpiSinOdm">—</div>
                    </div>
                    <div class="co-kpi-card co-purple">
                        <div class="co-kpi-title">Escalamiento (≥ 2 ODMs)</div>
                        <div class="co-kpi-val co-tabular" id="coKpiMulti">—</div>
                        <div class="co-kpi-sub co-tabular" id="coKpiMedUlt">—</div>
                    </div>
                </section>

                <section class="co-two-col">
                    <div class="co-panel">
                        <div class="co-panel-header">
                            <span class="co-panel-title">Tiempos por Tipo de Falla Reportada</span>
                            <span class="co-panel-hint">Clic en una fila para filtrar</span>
                        </div>
                        <div class="co-table-wrap" tabindex="0" role="region" aria-label="Tiempos por Tipo de Falla Reportada; tabla desplazable">
                            <table class="co-table">
                                <thead>
                                    <tr>
                                        <th>Tipo de falla</th>
                                        <th class="co-num">Tickets</th>
                                        <th class="co-num"><span class="co-tip" title="Tiempo típico (mediana: 50% se crea antes de este valor; no se altera por extremos)">Típico 1.ª</span></th>
                                        <th class="co-num"><span class="co-tip" title="Promedio simple de creación de 1.ª ODM; sensible a demoras altas">Prom. 1.ª</span></th>
                                        <th class="co-num"><span class="co-tip" title="Porcentaje de tickets cuya 1.ª ODM se creó dentro del plazo de 5 minutos">En plazo ≤5m</span></th>
                                        <th class="co-num">&gt; 30m</th>
                                        <th class="co-num"><span class="co-tip" title="Porcentaje de tickets con ODM que generaron 2 o más ODMs"> % Multi-ODM</span></th>
                                        <th class="co-num"><span class="co-tip" title="En tickets Multi-ODM, tiempo típico acumulado desde el ticket hasta su última ODM">Típico Última</span></th>
                                    </tr>
                                </thead>
                                <tbody id="coTblFallas"></tbody>
                            </table>
                        </div>
                    </div>

                    <div class="co-panel co-panel-stack">
                        <div>
                            <div class="co-panel-header">
                                <span class="co-panel-title">Por Contrata (1.ª ODM)</span>
                                <span class="co-panel-hint">Clic para filtrar</span>
                            </div>
                            <div class="co-table-wrap" tabindex="0" role="region" aria-label="Por Contrata; tabla desplazable">
                                <table class="co-table">
                                    <thead>
                                        <tr>
                                            <th>Contrata</th>
                                            <th class="co-num">Con ODM</th>
                                            <th class="co-num">Típico 1.ª</th>
                                            <th class="co-num">Prom.</th>
                                            <th class="co-num">&gt; 30m</th>
                                            <th class="co-num">% Multi</th>
                                        </tr>
                                    </thead>
                                    <tbody id="coTblContratas"></tbody>
                                </table>
                            </div>
                        </div>

                        <div>
                            <div class="co-panel-header co-panel-header--compact">
                                <span class="co-panel-title" id="coDistTitle">Distribución de demora (1.ª ODM)</span>
                                <div class="co-seg-toggle">
                                    <button type="button" class="co-seg-btn active" id="coMode1ra">1.ª ODM</button>
                                    <button type="button" class="co-seg-btn" id="coModeUlt">Última ODM (Multi)</button>
                                </div>
                            </div>
                            <div class="co-dist-list" id="coDistChart"></div>
                            <div class="co-turno-grid" id="coTurnoGrid"></div>
                        </div>
                    </div>
                </section>

                <section class="co-panel">
                    <div class="co-panel-header">
                        <span class="co-panel-title">Detalle por Ticket (clic en cualquier fila para ver línea de tiempo)</span>
                        <span class="co-panel-hint co-tabular" id="coTblCount">—</span>
                    </div>
                    <div class="co-table-wrap" tabindex="0" role="region" aria-label="Detalle por Ticket; tabla desplazable">
                        <table class="co-table">
                            <thead>
                                <tr>
                                    <th>Ticket</th>
                                    <th>Estado OMS</th>
                                    <th>Tipo de falla</th>
                                    <th>Contrata</th>
                                    <th>OMS Inicio</th>
                                    <th class="co-num">ODMs</th>
                                    <th class="co-num">1.ª ODM (min)</th>
                                    <th class="co-num">2.ª ODM (min)</th>
                                    <th class="co-num">Última ODM (min)</th>
                                    <th>Plazo 1.ª</th>
                                </tr>
                            </thead>
                            <tbody id="coTblTickets"></tbody>
                        </table>
                    </div>
                    <div class="co-pager">
                        <span id="coPagerInfo" class="co-tabular">—</span>
                        <div class="co-pager-btns">
                            <button type="button" class="co-pager-btn" id="coBtnPrev">← Anterior</button>
                            <button type="button" class="co-pager-btn" id="coBtnNext">Siguiente →</button>
                        </div>
                    </div>
                </section>
            </div>
        `;

        // Wire static controls once
        container.querySelector('#coDateHoy').onclick = () => {
            state.dateFrom = state.latestDate;
            state.dateTo = state.latestDate;
            state.datePreset = 'HOY';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coDateAyer').onclick = () => {
            state.dateFrom = state.prevDate;
            state.dateTo = state.prevDate;
            state.datePreset = 'AYER';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coDate7d').onclick = () => {
            state.dateFrom = state.sevenDaysStart || state.minDate;
            state.dateTo = state.latestDate;
            state.datePreset = '7D';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coDesde').onchange = (e) => {
            state.dateFrom = e.target.value;
            state.datePreset = 'CUSTOM';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coHasta').onchange = (e) => {
            state.dateTo = e.target.value;
            state.datePreset = 'CUSTOM';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coEstado').onchange = (e) => {
            state.estado = e.target.value;
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coContrata').onchange = (e) => {
            state.contrata = e.target.value;
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coEscala').onchange = (e) => {
            state.escala = e.target.value;
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coOrden').onchange = (e) => {
            state.orden = e.target.value;
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coSearch').oninput = (e) => {
            state.search = e.target.value;
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coMode1ra').onclick = () => {
            state.distMode = '1RA';
            state.bucket = 'ALL';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coModeUlt').onclick = () => {
            state.distMode = 'ULT';
            state.bucket = 'ALL';
            state.page = 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coBtnPrev').onclick = () => {
            if (state.page > 1) {
                state.page -= 1;
                renderCreacionOrdenes();
            }
        };
        container.querySelector('#coBtnNext').onclick = () => {
            state.page += 1;
            renderCreacionOrdenes();
        };
        container.querySelector('#coReset').onclick = () => {
            state.dateFrom = state.latestDate;
            state.dateTo = state.latestDate;
            state.datePreset = 'HOY';
            state.bucket = 'ALL';
            state.falla = 'ALL';
            state.estado = 'ALL';
            state.contrata = 'ALL';
            state.escala = 'ALL';
            state.orden = 'demora_desc';
            state.search = '';
            state.page = 1;
            state.expanded.clear();
            renderCreacionOrdenes();
        };
        container.querySelector('#coExportCsv').onclick = () => {
            const dateRows = getDateFilteredRows();
            const filtered = getFilteredRows(dateRows, false);
            exportFilteredCsv(filtered);
        };

        state.shellMounted = true;
    }

    function syncFilterControls(container) {
        const btnHoy = container.querySelector('#coDateHoy');
        const btnAyer = container.querySelector('#coDateAyer');
        const btn7d = container.querySelector('#coDate7d');
        const elDesde = container.querySelector('#coDesde');
        const elHasta = container.querySelector('#coHasta');
        const elWin = container.querySelector('#coDateWindow');

        btnHoy.textContent = state.latestDate ? `Hoy (${formatShortDay(state.latestDate)})` : 'Hoy';
        btnAyer.textContent = state.prevDate ? `Ayer (${formatShortDay(state.prevDate)})` : 'Ayer';

        btnHoy.classList.toggle('active', state.datePreset === 'HOY');
        btnHoy.setAttribute('aria-pressed', String(state.datePreset === 'HOY'));
        btnAyer.classList.toggle('active', state.datePreset === 'AYER');
        btnAyer.setAttribute('aria-pressed', String(state.datePreset === 'AYER'));
        btn7d.classList.toggle('active', state.datePreset === '7D');
        btn7d.setAttribute('aria-pressed', String(state.datePreset === '7D'));

        if (state.minDate) {
            elDesde.min = state.minDate;
            elHasta.min = state.minDate;
        }
        if (state.latestDate) {
            elDesde.max = state.latestDate;
            elHasta.max = state.latestDate;
        }
        elDesde.value = state.dateFrom;
        elHasta.value = state.dateTo;

        if (state.dateFrom && state.dateTo) {
            elWin.textContent = state.dateFrom === state.dateTo
                ? `Fecha: ${state.dateFrom}`
                : `Rango: ${state.dateFrom} a ${state.dateTo}`;
        } else {
            elWin.textContent = '';
        }

        // Sync contrata options dynamically
        const elContrata = container.querySelector('#coContrata');
        const contratas = Array.from(new Set(state.rows.map((r) => r.contrata).filter(Boolean))).sort();
        const existingValues = Array.from(elContrata.options).map((o) => o.value);
        const desiredValues = ['ALL', ...contratas];
        if (existingValues.join('|') !== desiredValues.join('|')) {
            elContrata.innerHTML = `<option value="ALL">Contrata: Todas</option>` +
                contratas.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
        }
        elContrata.value = desiredValues.includes(state.contrata) ? state.contrata : 'ALL';

        container.querySelector('#coEstado').value = state.estado;
        container.querySelector('#coEscala').value = state.escala;
        container.querySelector('#coOrden').value = state.orden;
        const searchEl = container.querySelector('#coSearch');
        if (searchEl.value !== state.search) searchEl.value = state.search;
    }

    function renderFallaPills(container, dateRows) {
        const counts = {};
        dateRows.forEach((r) => {
            counts[r.falla] = (counts[r.falla] || 0) + 1;
        });
        const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        const wrap = container.querySelector('#coFallaPills');
        wrap.innerHTML = '<span class="co-filter-label">Tipo de falla reportada:</span>';

        const addPill = (key, label, cnt) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            const isActive = state.falla === key;
            btn.className = 'co-pill' + (isActive ? ' active' : '');
            btn.setAttribute('aria-pressed', String(isActive));
            btn.innerHTML = `${escapeHtml(label)} <span class="co-pill-cnt">${cnt.toLocaleString()}</span>`;
            btn.onclick = () => {
                state.falla = key;
                state.page = 1;
                renderCreacionOrdenes();
            };
            wrap.appendChild(btn);
        };

        addPill('ALL', 'Todas', dateRows.length);
        sorted.forEach(([falla, cnt]) => addPill(falla, falla, cnt));
    }

    function renderKpis(container, rows) {
        const s = computeOrderCreationStats(rows);
        container.querySelector('#coKpiMediana').textContent = s.medianFirst == null ? '—' : `${s.medianFirst.toFixed(1)} min`;
        container.querySelector('#coKpiBase').textContent = `${s.total.toLocaleString()} tickets (${s.withOdmCount.toLocaleString()} con ODM)`;

        container.querySelector('#coKpiProm').textContent = s.meanFirst == null ? '—' : `${s.meanFirst.toFixed(1)} min`;
        container.querySelector('#coKpiP90').textContent = s.p90First == null ? 'P90: —' : `P90: ${s.p90First.toFixed(1)} min`;

        container.querySelector('#coKpiEnPlazo').textContent = s.validFirstCount ? `${s.enPlazoPct.toFixed(1)}%` : '—';
        container.querySelector('#coKpiEnPlazoSub').textContent = `${s.enPlazoCount.toLocaleString()} de ${s.validFirstCount.toLocaleString()} en ≤ 5 min`;

        container.querySelector('#coKpiCrit').textContent = s.over30Count.toLocaleString();
        container.querySelector('#coKpiSinOdm').textContent = `${s.sinOdm.toLocaleString()} sin ODM en FSM`;

        container.querySelector('#coKpiMulti').textContent = s.withOdmCount ? `${s.multiPct.toFixed(1)}%` : '—';
        container.querySelector('#coKpiMedUlt').textContent = s.medianLast == null
            ? 'Típico última ODM: —'
            : `Típico última ODM: ${s.medianLast.toFixed(1)} min`;
    }

    function renderFallasTable(container, rows) {
        const groups = {};
        rows.forEach((r) => {
            if (!groups[r.falla]) groups[r.falla] = [];
            groups[r.falla].push(r);
        });
        const entries = Object.entries(groups).sort((a, b) => b[1].length - a[1].length);
        const tbody = container.querySelector('#coTblFallas');

        if (!entries.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="co-empty-cell">Sin registros para los filtros seleccionados.</td></tr>';
            return;
        }

        tbody.innerHTML = entries.map(([falla, list]) => {
            const st = computeOrderCreationStats(list);
            const activeCls = state.falla === falla ? ' co-row-active' : '';
            return `<tr class="co-clickable${activeCls}" data-falla="${escapeHtml(falla)}" tabindex="0" role="button">
                <td><strong>${escapeHtml(falla)}</strong></td>
                <td class="co-num">${st.total.toLocaleString()}</td>
                <td class="co-num">${st.medianFirst == null ? '—' : st.medianFirst.toFixed(1) + 'm'}</td>
                <td class="co-num">${st.meanFirst == null ? '—' : st.meanFirst.toFixed(1) + 'm'}</td>
                <td class="co-num">
                    <span class="co-bar-wrap"><span class="co-bar-fill" style="width:${st.enPlazoPct.toFixed(0)}%"></span></span>${st.enPlazoPct.toFixed(1)}%
                </td>
                <td class="co-num">${st.over30Count > 0 ? `<span class="co-badge co-b-danger">${st.over30Count}</span>` : '0'}</td>
                <td class="co-num">${st.multiPct.toFixed(1)}%</td>
                <td class="co-num">${st.medianLast == null ? '—' : st.medianLast.toFixed(1) + 'm'}</td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('tr.co-clickable').forEach((tr) => {
            const toggleFalla = () => {
                const f = tr.dataset.falla;
                state.falla = state.falla === f ? 'ALL' : f;
                state.page = 1;
                renderCreacionOrdenes();
            };
            tr.onclick = toggleFalla;
            tr.onkeydown = (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleFalla();
                }
            };
        });
    }

    function renderRightAnalytics(container, rows, rowsNoBucket) {
        // 1. Por Contrata (1.ª ODM)
        const groups = {};
        rows.filter((r) => r.cantOdms > 0).forEach((r) => {
            if (!groups[r.contrata]) groups[r.contrata] = [];
            groups[r.contrata].push(r);
        });
        const entries = Object.entries(groups).sort((a, b) => b[1].length - a[1].length);
        const tblContratas = container.querySelector('#coTblContratas');

        if (!entries.length) {
            tblContratas.innerHTML = '<tr><td colspan="6" class="co-empty-cell">Sin órdenes asociadas en este filtro.</td></tr>';
        } else {
            tblContratas.innerHTML = entries.map(([c, list]) => {
                const st = computeOrderCreationStats(list);
                const dot = CONTRACTOR_COLORS[c.toUpperCase()] || 'var(--ink-muted)';
                const activeCls = state.contrata === c ? ' co-row-active' : '';
                return `<tr class="co-clickable${activeCls}" data-contrata="${escapeHtml(c)}" tabindex="0" role="button">
                    <td><span class="co-dot" style="background:${dot}"></span><strong>${escapeHtml(c)}</strong></td>
                    <td class="co-num">${list.length.toLocaleString()}</td>
                    <td class="co-num">${st.medianFirst == null ? '—' : st.medianFirst.toFixed(1) + 'm'}</td>
                    <td class="co-num">${st.meanFirst == null ? '—' : st.meanFirst.toFixed(1) + 'm'}</td>
                    <td class="co-num">${st.over30Count}</td>
                    <td class="co-num">${st.multiPct.toFixed(1)}%</td>
                </tr>`;
            }).join('');

            tblContratas.querySelectorAll('tr.co-clickable').forEach((tr) => {
                const toggleContrata = () => {
                    const c = tr.dataset.contrata;
                    state.contrata = state.contrata === c ? 'ALL' : c;
                    state.page = 1;
                    renderCreacionOrdenes();
                };
                tr.onclick = toggleContrata;
                tr.onkeydown = (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleContrata();
                    }
                };
            });
        }

        // 2. Distribución horizontal clickable
        const btnMode1ra = container.querySelector('#coMode1ra');
        const btnModeUlt = container.querySelector('#coModeUlt');
        btnMode1ra.classList.toggle('active', state.distMode === '1RA');
        btnMode1ra.setAttribute('aria-pressed', String(state.distMode === '1RA'));
        btnModeUlt.classList.toggle('active', state.distMode === 'ULT');
        btnModeUlt.setAttribute('aria-pressed', String(state.distMode === 'ULT'));
        container.querySelector('#coDistTitle').textContent = state.distMode === '1RA'
            ? 'Distribución de demora (1.ª ODM)'
            : 'Distribución a Última ODM (solo Multi-ODM ≥ 2)';

        let buckets = [];
        let denom = 1;

        if (state.distMode === '1RA') {
            denom = Math.max(1, rowsNoBucket.length);
            buckets = [
                { key: 'B2', lbl: '≤ 2 min', color: 'var(--plazo-ok)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B2', '1RA')).length },
                { key: 'B5', lbl: '2 – 5 min', color: 'var(--pluz-blue)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B5', '1RA')).length },
                { key: 'B15', lbl: '5 – 15 min', color: 'var(--pluz-yellow)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B15', '1RA')).length },
                { key: 'B30', lbl: '15 – 30 min', color: 'var(--plazo-warning)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B30', '1RA')).length },
                { key: 'B30P', lbl: '> 30 min', color: 'var(--plazo-overdue)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B30P', '1RA')).length },
                { key: 'SIN', lbl: 'Sin ODM', color: 'var(--ink-muted)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'SIN', '1RA')).length }
            ];
        } else {
            const multiBase = rowsNoBucket.filter((r) => r.cantOdms >= 2 && r.minUlt != null);
            denom = Math.max(1, multiBase.length);
            buckets = [
                { key: 'U30', lbl: '≤ 30 min', color: 'var(--plazo-ok)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U30', 'ULT')).length },
                { key: 'U60', lbl: '30 – 60 min', color: 'var(--pluz-blue)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U60', 'ULT')).length },
                { key: 'U180', lbl: '1 – 3 h', color: 'var(--pluz-yellow)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U180', 'ULT')).length },
                { key: 'U360', lbl: '3 – 6 h', color: 'var(--plazo-warning)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U360', 'ULT')).length },
                { key: 'U360P', lbl: '> 6 h', color: 'var(--plazo-overdue)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U360P', 'ULT')).length }
            ];
        }

        const distEl = container.querySelector('#coDistChart');
        distEl.innerHTML = buckets.map((b) => {
            const pct = (b.cnt / denom) * 100;
            const isActive = state.bucket === b.key;
            const act = isActive ? ' active' : '';
            return `<div class="co-dist-row${act}" data-bucket="${b.key}" tabindex="0" role="button" aria-pressed="${isActive ? 'true' : 'false'}" title="Clic para filtrar rango ${escapeHtml(b.lbl)}">
                <span class="co-dist-lbl">${escapeHtml(b.lbl)}</span>
                <div class="co-dist-track"><div class="co-dist-fill" style="width:${pct.toFixed(1)}%;background:${b.color}"></div></div>
                <span class="co-dist-val">${b.cnt.toLocaleString()} (${pct.toFixed(1)}%)</span>
            </div>`;
        }).join('');

        distEl.querySelectorAll('.co-dist-row').forEach((el) => {
            const toggleBucket = () => {
                const b = el.dataset.bucket;
                state.bucket = state.bucket === b ? 'ALL' : b;
                state.page = 1;
                renderCreacionOrdenes();
            };
            el.onclick = toggleBucket;
            el.onkeydown = (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleBucket();
                }
            };
        });

        // 3. Tarjetas de turno (3 turnos de 8h)
        const turnos = [
            { name: 'Madrugada (00–07h)', list: rows.filter((r) => r.hora != null && r.hora >= 0 && r.hora < 7) },
            { name: 'Mañana (07–15h)', list: rows.filter((r) => r.hora != null && r.hora >= 7 && r.hora < 15) },
            { name: 'Tarde/Noche (15–23h)', list: rows.filter((r) => r.hora != null && r.hora >= 15 && r.hora <= 23) }
        ];

        container.querySelector('#coTurnoGrid').innerHTML = turnos.map((t) => {
            const st = computeOrderCreationStats(t.list);
            const critCls = st.over30Count > 0 ? ' class="co-turno-crit"' : '';
            return `<div class="co-turno-box">
                <div class="co-turno-name">${escapeHtml(t.name)}</div>
                <div class="co-turno-stat co-tabular">${t.list.length.toLocaleString()} <span class="co-turno-unit">tickets</span></div>
                <div class="co-turno-sub co-tabular">Típico: ${st.medianFirst == null ? '—' : st.medianFirst.toFixed(1) + 'm'} · &gt;30m: <strong${critCls}>${st.over30Count}</strong></div>
            </div>`;
        }).join('');
    }

    function renderTicketsTable(container, rows) {
        const sorted = sortRows(rows);
        const totalPages = Math.max(1, Math.ceil(sorted.length / state.pageSize));
        if (state.page > totalPages) state.page = totalPages;
        const start = (state.page - 1) * state.pageSize;
        const slice = sorted.slice(start, start + state.pageSize);

        container.querySelector('#coTblCount').textContent = `${sorted.length.toLocaleString()} tickets`;
        container.querySelector('#coPagerInfo').textContent =
            `Mostrando ${sorted.length ? start + 1 : 0}–${Math.min(start + state.pageSize, sorted.length)} de ${sorted.length.toLocaleString()} (Pág. ${state.page}/${totalPages})`;
        container.querySelector('#coBtnPrev').disabled = state.page <= 1;
        container.querySelector('#coBtnNext').disabled = state.page >= totalPages;

        const tbody = container.querySelector('#coTblTickets');
        if (!slice.length) {
            tbody.innerHTML = '<tr><td colspan="10" class="co-empty-cell">No hay tickets que coincidan con los filtros actuales.</td></tr>';
            return;
        }

        let html = '';
        slice.forEach((r) => {
            const isExp = state.expanded.has(r.ticket);
            let plazoBadge = '<span class="co-badge co-b-danger">Sin ODM</span>';
            if (r.min1 != null) {
                if (r.min1 <= 5) plazoBadge = '<span class="co-badge co-b-ok">≤ 5m</span>';
                else if (r.min1 <= 30) plazoBadge = '<span class="co-badge co-b-warn">5–30m</span>';
                else plazoBadge = '<span class="co-badge co-b-danger">&gt; 30m</span>';
            }

            const estBadge = r.grupo === 'Pendiente'
                ? `<span class="co-badge co-b-pend">${escapeHtml(r.estado || 'Pendiente')}</span>`
                : `<span class="co-badge co-b-ejec">${escapeHtml(r.grupo)}</span>`;

            const dot = CONTRACTOR_COLORS[r.contrata.toUpperCase()] || 'var(--ink-muted)';
            const cambioBadge = r.cambioContrata
                ? ' <span class="co-badge co-b-warn" title="Cambió de contrata al escalar">⇄</span>'
                : '';

            html += `<tr class="co-clickable" data-ticket="${escapeHtml(r.ticket)}" tabindex="0" role="button" aria-expanded="${isExp ? 'true' : 'false'}">
                <td class="co-mono"><strong>${isExp ? '▾' : '▸'} ${escapeHtml(r.ticket)}</strong></td>
                <td>${estBadge}</td>
                <td>${escapeHtml(r.falla)}</td>
                <td><span class="co-dot" style="background:${dot}"></span>${escapeHtml(r.contrata)}${cambioBadge}</td>
                <td class="co-mono">${r.inicio ? escapeHtml(r.inicio.slice(5, 16)) : '—'}</td>
                <td class="co-num"><strong>${r.cantOdms}</strong></td>
                <td class="co-num">${fmtMin(r.min1)}</td>
                <td class="co-num">${fmtMin(r.min2)}</td>
                <td class="co-num">${fmtMin(r.minUlt)}</td>
                <td>${plazoBadge}</td>
            </tr>`;

            if (isExp) {
                const nodes = [`<div class="co-tl-node co-origin">
                    <div class="co-tl-head"><span>Inicio Ticket OMS</span><span class="co-mono">0.0m</span></div>
                    <div class="co-tl-meta">${escapeHtml(r.inicio || '—')} · ${escapeHtml(r.alimentador || '—')} · ${escapeHtml(r.distrito || '—')}</div>
                    <div class="co-tl-meta">Falla: <strong>${escapeHtml(r.falla)}</strong> · ${escapeHtml(r.prioridad)}</div>
                </div>`];

                if (!r.odms.length) {
                    nodes.push(`<div class="co-tl-arrow">→</div>
                        <div class="co-tl-node co-late">
                            <div class="co-tl-head"><span>Sin ODM registrada en FSM</span></div>
                            <div class="co-tl-meta">El ticket aún no cuenta con orden asociada en la ventana FSM.</div>
                        </div>`);
                } else {
                    r.odms.forEach((o) => {
                        const late = o.ma != null && o.ma > 30 ? ' co-late' : '';
                        const jump = o.ms != null ? ` · salto +${o.ms.toFixed(1)} min` : '';
                        const estadoStr = [o.ea, o.eo].filter(Boolean).join(' / ');
                        const detalle = [o.hr, o.tp].filter(Boolean).join(' · ');
                        nodes.push(`<div class="co-tl-arrow">→</div>
                            <div class="co-tl-node${late}">
                                <div class="co-tl-head">
                                    <span>#${o.n} ODM ${escapeHtml(o.o)}</span>
                                    <span class="co-mono">+${o.ma != null ? o.ma.toFixed(1) : '—'}m</span>
                                </div>
                                <div class="co-tl-meta"><strong>${escapeHtml(o.c)}</strong>${estadoStr ? ' · ' + escapeHtml(estadoStr) : ''}${jump}</div>
                                <div class="co-tl-meta">Creación: ${o.cr ? escapeHtml(o.cr.slice(5, 19)) : '—'}${o.tc ? ' · ' + escapeHtml(o.tc) : ''}</div>
                                ${detalle ? `<div class="co-tl-meta">${escapeHtml(detalle)}</div>` : ''}
                            </div>`);
                    });
                }

                html += `<tr class="co-detail-row"><td colspan="10"><div class="co-timeline">${nodes.join('')}</div></td></tr>`;
            }
        });

        tbody.innerHTML = html;
        tbody.querySelectorAll('tr.co-clickable').forEach((tr) => {
            const toggleTicket = () => {
                const t = tr.dataset.ticket;
                if (state.expanded.has(t)) state.expanded.delete(t);
                else state.expanded.add(t);
                renderTicketsTable(container, rows);
            };
            tr.onclick = toggleTicket;
            tr.onkeydown = (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleTicket();
                }
            };
        });
    }

    function renderCreacionOrdenes() {
        if (typeof document === 'undefined') return;
        const container = document.getElementById(CONTAINER_ID);
        if (!container) return;

        if (state.loading && !state.loaded) {
            state.shellMounted = false;
            container.innerHTML = `
                <div class="co-root">
                    <div class="co-state-box">
                        <div class="co-state-title">Cargando seguimiento de creación de órdenes...</div>
                        <div>Consultando tiempos entre inicio de ticket OMS y creación de ODMs en FSM.</div>
                    </div>
                </div>`;
            return;
        }

        if (state.error && !state.rows.length) {
            state.shellMounted = false;
            container.innerHTML = `
                <div class="co-root">
                    <div class="co-state-box">
                        <div class="co-state-title">No se pudo cargar el módulo</div>
                        <div class="co-state-msg">${escapeHtml(state.error)}</div>
                        <button type="button" class="co-btn co-btn-primary" id="coRetryBtn">Reintentar</button>
                    </div>
                </div>`;
            const retryBtn = container.querySelector('#coRetryBtn');
            if (retryBtn) retryBtn.onclick = () => loadCreacionOrdenes(true);
            return;
        }

        if (!state.rows.length) {
            state.shellMounted = false;
            container.innerHTML = `
                <div class="co-root">
                    <div class="co-state-box">
                        <div class="co-state-title">Sin datos disponibles</div>
                        <div>Aún no hay registros publicados en SEGUIMIENTO_CREACION_ODM.</div>
                    </div>
                </div>`;
            return;
        }

        if (!state.shellMounted || !container.querySelector('#coTblTickets')) {
            mountShell(container);
        }

        syncFilterControls(container);
        const dateRows = getDateFilteredRows();
        renderFallaPills(container, dateRows);
        const rowsNoBucket = getFilteredRows(dateRows, true);
        const rows = getFilteredRows(dateRows, false);
        renderKpis(container, rows);
        renderFallasTable(container, rows);
        renderRightAnalytics(container, rows, rowsNoBucket);
        renderTicketsTable(container, rows);
    }

    /* =========================================================================
       EXPOSICIÓN GLOBAL Y COMMONJS
       ========================================================================= */

    if (typeof global !== 'undefined') {
        global.loadCreacionOrdenes = loadCreacionOrdenes;
        global.renderCreacionOrdenes = renderCreacionOrdenes;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            computeOrderCreationStats,
            matchDelayBucket,
            parseOrdenesJson,
            normalizeOrderRow
        };
    }
})(typeof window !== 'undefined' ? window : globalThis);
