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

    const STYLE_ID = 'creacion-ordenes-styles';
    const CONTAINER_ID = 'creacionOrdenesContainer';
    const STATUS_ID = 'creacionOrdenesStatus';
    const LOCAL_FALLBACK_URL = 'data_creacion_odm.json';

    const CONTRACTOR_COLORS = {
        COBRA: 'var(--contractor-cobra, #ea580c)',
        LARI: 'var(--contractor-lari, #7c3aed)',
        ALFACO: 'var(--contractor-inmel, #059669)',
        INMEL: 'var(--contractor-inmel, #059669)',
        PA: 'var(--contractor-dominion, #0284c7)',
        DOMINION: 'var(--contractor-dominion, #0284c7)',
        'SIN ODM': 'var(--ink-muted, #64748b)'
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

    /* =========================================================================
       INYECCIÓN DE ESTILOS SCOPED (.co-*) USANDO 00-tokens.css
       ========================================================================= */

    function injectStyles() {
        if (typeof document === 'undefined') return;
        if (document.getElementById(STYLE_ID)) return;

        const css = `
            .co-root {
                font-family: var(--font-sans, Inter, system-ui, -apple-system, sans-serif);
                color: var(--ink-primary, #17213a);
                font-size: var(--text-body, 0.8125rem);
                line-height: 1.45;
                display: flex;
                flex-direction: column;
                gap: var(--space-4, 16px);
                width: 100%;
                max-width: 1460px;
                margin: 0 auto;
                padding: 4px 2px 24px;
                box-sizing: border-box;
            }
            .co-root *, .co-root *::before, .co-root *::after {
                box-sizing: border-box;
            }
            .co-tabular { font-variant-numeric: tabular-nums; }
            .co-mono { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: var(--text-mono, 0.75rem); }

            /* Filter Card */
            .co-filter-card {
                background: var(--surface-card, #ffffff);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-lg, 14px);
                padding: 14px 16px;
                box-shadow: var(--shadow-sm);
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .co-filter-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
            }
            .co-filter-label {
                font-size: var(--text-label, 0.6875rem);
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                color: var(--ink-muted, #64748b);
                margin-right: 4px;
            }
            .co-date-pill {
                padding: 5px 10px;
                border-radius: var(--radius-sm, 6px);
                border: 1px solid var(--border-default, #dfe5ef);
                background: var(--surface-subtle, #f1f5f9);
                color: var(--ink-secondary, #475569);
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                transition: all var(--duration-fast, 120ms) var(--ease-out, ease);
            }
            .co-date-pill:hover {
                border-color: var(--pluz-blue, #3c5a9f);
                color: var(--pluz-blue, #3c5a9f);
            }
            .co-date-pill.active {
                background: var(--pluz-dark, #111c38);
                border-color: var(--pluz-dark, #111c38);
                color: #ffffff;
            }
            [data-theme="dark"] .co-date-pill.active {
                background: var(--pluz-blue, #3c5a9f);
                border-color: var(--pluz-blue, #3c5a9f);
            }
            .co-date-window {
                margin-left: auto;
                font-size: 12px;
                font-weight: 600;
                color: var(--ink-muted, #64748b);
            }

            .co-pill {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 5px 11px;
                border-radius: var(--radius-full, 9999px);
                border: 1px solid var(--border-default, #dfe5ef);
                background: var(--surface-subtle, #f1f5f9);
                color: var(--ink-secondary, #475569);
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                transition: all var(--duration-fast, 120ms) var(--ease-out, ease);
                user-select: none;
            }
            .co-pill:hover {
                border-color: var(--pluz-blue, #3c5a9f);
                color: var(--pluz-blue, #3c5a9f);
            }
            .co-pill:active, .co-date-pill:active, .co-btn:active {
                transform: scale(0.97);
            }
            .co-pill.active {
                background: var(--pluz-blue, #3c5a9f);
                border-color: var(--pluz-blue, #3c5a9f);
                color: #ffffff;
            }
            .co-pill-cnt {
                font-size: 11px;
                padding: 1px 6px;
                border-radius: var(--radius-full, 9999px);
                background: rgba(17, 28, 56, 0.08);
                font-variant-numeric: tabular-nums;
            }
            [data-theme="dark"] .co-pill-cnt {
                background: rgba(255, 255, 255, 0.12);
            }
            .co-pill.active .co-pill-cnt {
                background: rgba(255, 255, 255, 0.22);
                color: #ffffff;
            }

            .co-select, .co-input {
                background: var(--surface-card, #ffffff);
                color: var(--ink-primary, #17213a);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-sm, 6px);
                padding: 6px 10px;
                font-size: 12px;
                font-family: var(--font-sans, Inter, sans-serif);
                outline: none;
                transition: border-color var(--duration-fast, 120ms) ease;
            }
            .co-select:focus, .co-input:focus {
                border-color: var(--pluz-blue, #3c5a9f);
            }
            .co-search {
                min-width: 230px;
                flex: 1 1 220px;
                max-width: 320px;
            }
            .co-actions-right {
                margin-left: auto;
                display: inline-flex;
                align-items: center;
                gap: 8px;
            }
            .co-btn {
                background: transparent;
                color: var(--pluz-blue, #3c5a9f);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-sm, 6px);
                padding: 6px 11px;
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 5px;
                transition: all var(--duration-fast, 120ms) var(--ease-out, ease);
            }
            .co-btn:hover {
                background: var(--pluz-blue-subtle, #edf2fa);
                border-color: var(--pluz-blue, #3c5a9f);
            }
            .co-btn-primary {
                background: var(--pluz-blue, #3c5a9f);
                color: #ffffff;
                border-color: var(--pluz-blue, #3c5a9f);
            }
            .co-btn-primary:hover {
                background: var(--pluz-blue-hover, #2e4885);
                border-color: var(--pluz-blue-hover, #2e4885);
                color: #ffffff;
            }

            /* KPI Grid */
            .co-kpi-grid {
                display: grid;
                grid-template-columns: repeat(5, minmax(0, 1fr));
                gap: 12px;
            }
            .co-kpi-card {
                background: var(--surface-card, #ffffff);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-md, 10px);
                padding: 14px 16px;
                box-shadow: var(--shadow-sm);
                border-top: 3px solid var(--pluz-blue, #3c5a9f);
            }
            .co-kpi-card.co-ok { border-top-color: var(--plazo-ok, #6cab5e); }
            .co-kpi-card.co-warn { border-top-color: var(--plazo-warning, #d97706); }
            .co-kpi-card.co-danger { border-top-color: var(--plazo-overdue, #e63946); }
            .co-kpi-card.co-purple { border-top-color: var(--contractor-lari, #7c3aed); }
            .co-kpi-title {
                font-size: var(--text-label, 0.6875rem);
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                color: var(--ink-muted, #64748b);
                margin-bottom: 6px;
            }
            .co-kpi-val {
                font-family: var(--font-display, Outfit, Inter, sans-serif);
                font-size: 26px;
                font-weight: 800;
                line-height: 1.1;
                color: var(--ink-primary, #17213a);
            }
            .co-kpi-sub {
                margin-top: 5px;
                font-size: 12px;
                color: var(--ink-secondary, #475569);
            }

            /* Analytics Two-Column Layout */
            .co-two-col {
                display: grid;
                grid-template-columns: 1.35fr 1fr;
                gap: 14px;
            }
            .co-panel {
                background: var(--surface-card, #ffffff);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-lg, 14px);
                padding: 16px;
                box-shadow: var(--shadow-sm);
                min-width: 0;
            }
            .co-panel-stack {
                display: flex;
                flex-direction: column;
                gap: 16px;
            }
            .co-panel-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 10px;
                flex-wrap: wrap;
            }
            .co-panel-title {
                font-family: var(--font-display, Outfit, Inter, sans-serif);
                font-size: var(--text-title, 0.9375rem);
                font-weight: 700;
                color: var(--ink-primary, #17213a);
            }
            .co-panel-hint {
                font-size: var(--text-label, 0.6875rem);
                color: var(--ink-muted, #64748b);
            }
            .co-table-wrap {
                width: 100%;
                overflow-x: auto;
            }
            .co-table {
                width: 100%;
                border-collapse: collapse;
            }
            .co-table th {
                text-align: left;
                font-size: var(--text-label, 0.6875rem);
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.03em;
                color: var(--ink-muted, #64748b);
                padding: 8px 10px;
                border-bottom: 1px solid var(--border-default, #dfe5ef);
                white-space: nowrap;
            }
            .co-table th.co-num, .co-table td.co-num {
                text-align: right;
                font-variant-numeric: tabular-nums;
            }
            .co-table td {
                padding: 8px 10px;
                border-bottom: 1px solid var(--border-subtle, #edf0f5);
                vertical-align: middle;
                color: var(--ink-primary, #17213a);
            }
            .co-table tbody tr.co-clickable {
                cursor: pointer;
                transition: background var(--duration-fast, 120ms) ease;
            }
            .co-table tbody tr.co-clickable:hover {
                background: var(--pluz-blue-subtle, #edf2fa);
            }
            [data-theme="dark"] .co-table tbody tr.co-clickable:hover {
                background: rgba(60, 90, 159, 0.22);
            }
            .co-table tbody tr.co-row-active {
                background: var(--pluz-blue-subtle, #edf2fa);
            }
            [data-theme="dark"] .co-table tbody tr.co-row-active {
                background: rgba(60, 90, 159, 0.28);
            }

            .co-tip {
                cursor: help;
                border-bottom: 1px dotted var(--ink-muted, #64748b);
            }
            .co-bar-wrap {
                width: 68px;
                height: 7px;
                background: var(--surface-subtle, #f1f5f9);
                border-radius: var(--radius-full, 9999px);
                overflow: hidden;
                display: inline-block;
                vertical-align: middle;
                margin-right: 6px;
            }
            .co-bar-fill {
                height: 100%;
                background: var(--plazo-ok, #6cab5e);
                border-radius: var(--radius-full, 9999px);
            }

            /* Badges */
            .co-badge {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 2px 8px;
                border-radius: var(--radius-full, 9999px);
                font-size: 11px;
                font-weight: 700;
                white-space: nowrap;
            }
            .co-b-ok { background: var(--plazo-ok-subtle, #eef7ec); color: #2f6b24; }
            .co-b-warn { background: var(--plazo-warning-subtle, #fef3c7); color: #9a5104; }
            .co-b-danger { background: var(--plazo-overdue-subtle, #fdecee); color: #b91c1c; }
            .co-b-pend { background: var(--pluz-yellow-subtle, #fef7e0); color: #9a5104; }
            .co-b-ejec { background: var(--pluz-blue-subtle, #edf2fa); color: var(--pluz-blue, #3c5a9f); }

            [data-theme="dark"] .co-b-ok { background: rgba(108, 171, 94, 0.2); color: #86efac; }
            [data-theme="dark"] .co-b-warn,
            [data-theme="dark"] .co-b-pend { background: rgba(217, 119, 6, 0.22); color: #fcd34d; }
            [data-theme="dark"] .co-b-danger { background: rgba(230, 57, 70, 0.22); color: #fca5a5; }
            [data-theme="dark"] .co-b-ejec { background: rgba(60, 90, 159, 0.26); color: #93c5fd; }

            .co-dot {
                width: 8px;
                height: 8px;
                border-radius: 50%;
                display: inline-block;
                margin-right: 6px;
                vertical-align: middle;
            }

            /* Segmented toggle & Distribution bars */
            .co-seg-toggle {
                display: inline-flex;
                background: var(--surface-subtle, #f1f5f9);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-sm, 6px);
                padding: 2px;
                gap: 2px;
            }
            .co-seg-btn {
                border: none;
                background: transparent;
                color: var(--ink-secondary, #475569);
                font-size: 11px;
                font-weight: 700;
                padding: 4px 9px;
                border-radius: 4px;
                cursor: pointer;
                transition: all var(--duration-fast, 120ms) ease;
            }
            .co-seg-btn.active {
                background: var(--pluz-blue, #3c5a9f);
                color: #ffffff;
            }

            .co-dist-list {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin-top: 6px;
            }
            .co-dist-row {
                display: grid;
                grid-template-columns: 92px 1fr 94px;
                align-items: center;
                gap: 10px;
                padding: 4px 6px;
                border-radius: var(--radius-sm, 6px);
                cursor: pointer;
                transition: background var(--duration-fast, 120ms) ease;
            }
            .co-dist-row:hover, .co-dist-row.active {
                background: var(--pluz-blue-subtle, #edf2fa);
            }
            [data-theme="dark"] .co-dist-row:hover,
            [data-theme="dark"] .co-dist-row.active {
                background: rgba(60, 90, 159, 0.24);
            }
            .co-dist-lbl {
                font-size: 12px;
                font-weight: 600;
                color: var(--ink-secondary, #475569);
                white-space: nowrap;
            }
            .co-dist-track {
                height: 13px;
                background: var(--surface-subtle, #f1f5f9);
                border-radius: var(--radius-full, 9999px);
                overflow: hidden;
            }
            [data-theme="dark"] .co-dist-track {
                background: #0f172a;
            }
            .co-dist-fill {
                height: 100%;
                border-radius: var(--radius-full, 9999px);
                transition: width var(--duration-slow, 220ms) var(--ease-out, ease);
                min-width: 2px;
            }
            .co-dist-val {
                font-size: 12px;
                font-weight: 700;
                text-align: right;
                font-variant-numeric: tabular-nums;
                color: var(--ink-primary, #17213a);
            }

            /* Shift Strip */
            .co-turno-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: 8px;
                margin-top: 12px;
            }
            .co-turno-box {
                background: var(--surface-subtle, #f1f5f9);
                border: 1px solid var(--border-subtle, #edf0f5);
                border-radius: var(--radius-sm, 6px);
                padding: 8px 10px;
            }
            [data-theme="dark"] .co-turno-box {
                background: rgba(15, 23, 42, 0.55);
                border-color: var(--border-default, #334155);
            }
            .co-turno-name {
                font-size: 11px;
                font-weight: 700;
                color: var(--ink-muted, #64748b);
            }
            .co-turno-stat {
                font-size: 14px;
                font-weight: 800;
                font-family: var(--font-display, Outfit, Inter, sans-serif);
                color: var(--ink-primary, #17213a);
                margin-top: 2px;
            }
            .co-turno-sub {
                font-size: 11px;
                color: var(--ink-secondary, #475569);
                margin-top: 2px;
            }

            /* Expandable Timeline */
            .co-table tr.co-detail-row td {
                background: var(--surface-subtle, #f1f5f9);
                padding: 12px 16px;
            }
            [data-theme="dark"] .co-table tr.co-detail-row td {
                background: rgba(15, 23, 42, 0.55);
            }
            .co-timeline {
                display: flex;
                flex-wrap: wrap;
                align-items: stretch;
                gap: 10px;
            }
            .co-tl-node {
                background: var(--surface-card, #ffffff);
                border: 1px solid var(--border-default, #dfe5ef);
                border-left: 3px solid var(--pluz-blue, #3c5a9f);
                border-radius: var(--radius-sm, 6px);
                padding: 8px 11px;
                min-width: 215px;
                flex: 1 1 220px;
                max-width: 320px;
            }
            .co-tl-node.co-origin { border-left-color: var(--pluz-dark, #111c38); }
            .co-tl-node.co-late { border-left-color: var(--plazo-overdue, #e63946); }
            .co-tl-head {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                font-weight: 700;
                font-size: 12px;
                color: var(--ink-primary, #17213a);
                margin-bottom: 3px;
            }
            .co-tl-meta {
                font-size: 11px;
                color: var(--ink-secondary, #475569);
                margin-top: 2px;
            }
            .co-tl-arrow {
                display: flex;
                align-items: center;
                color: var(--ink-muted, #64748b);
                font-weight: 700;
                font-size: 14px;
            }

            /* Pagination */
            .co-pager {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-top: 12px;
                font-size: 12px;
                color: var(--ink-secondary, #475569);
                flex-wrap: wrap;
            }
            .co-pager-btns {
                display: flex;
                gap: 6px;
            }
            .co-pager-btn {
                background: var(--surface-subtle, #f1f5f9);
                color: var(--ink-primary, #17213a);
                border: 1px solid var(--border-default, #dfe5ef);
                border-radius: var(--radius-sm, 6px);
                padding: 5px 10px;
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
            }
            .co-pager-btn:disabled {
                opacity: 0.45;
                cursor: default;
            }

            /* Empty / Loading / Error states */
            .co-state-box {
                background: var(--surface-card, #ffffff);
                border: 1px dashed var(--border-default, #dfe5ef);
                border-radius: var(--radius-lg, 14px);
                padding: 36px 24px;
                text-align: center;
                color: var(--ink-secondary, #475569);
            }
            .co-state-title {
                font-family: var(--font-display, Outfit, Inter, sans-serif);
                font-size: 16px;
                font-weight: 700;
                color: var(--ink-primary, #17213a);
                margin-bottom: 6px;
            }

            @media (max-width: 1150px) {
                .co-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
                .co-two-col { grid-template-columns: 1fr; }
            }
            @media (max-width: 640px) {
                .co-kpi-grid { grid-template-columns: 1fr; }
                .co-turno-grid { grid-template-columns: 1fr; }
                .co-actions-right { margin-left: 0; }
            }
        `;

        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = css;
        document.head.appendChild(style);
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
                        <span style="color:var(--ink-muted);font-size:12px;">a</span>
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
                        <input type="search" class="co-input co-search" id="coSearch" placeholder="Buscar Ticket, ODM, Alimentador o Distrito..." />
                        <div class="co-actions-right">
                            <button type="button" class="co-btn" id="coReset">Limpiar</button>
                            <button type="button" class="co-btn co-btn-primary" id="coExportCsv">Exportar CSV</button>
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
                        <div class="co-table-wrap">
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
                            <div class="co-table-wrap">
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
                            <div class="co-panel-header" style="margin-bottom:4px;">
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
                    <div class="co-table-wrap">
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
        btnAyer.classList.toggle('active', state.datePreset === 'AYER');
        btn7d.classList.toggle('active', state.datePreset === '7D');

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
            btn.className = 'co-pill' + (state.falla === key ? ' active' : '');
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
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink-muted);padding:18px;">Sin registros para los filtros seleccionados.</td></tr>';
            return;
        }

        tbody.innerHTML = entries.map(([falla, list]) => {
            const st = computeOrderCreationStats(list);
            const activeCls = state.falla === falla ? ' co-row-active' : '';
            return `<tr class="co-clickable${activeCls}" data-falla="${escapeHtml(falla)}">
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
            tr.onclick = () => {
                const f = tr.dataset.falla;
                state.falla = state.falla === f ? 'ALL' : f;
                state.page = 1;
                renderCreacionOrdenes();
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
            tblContratas.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink-muted);padding:14px;">Sin órdenes asociadas en este filtro.</td></tr>';
        } else {
            tblContratas.innerHTML = entries.map(([c, list]) => {
                const st = computeOrderCreationStats(list);
                const dot = CONTRACTOR_COLORS[c.toUpperCase()] || 'var(--ink-muted, #64748b)';
                const activeCls = state.contrata === c ? ' co-row-active' : '';
                return `<tr class="co-clickable${activeCls}" data-contrata="${escapeHtml(c)}">
                    <td><span class="co-dot" style="background:${dot}"></span><strong>${escapeHtml(c)}</strong></td>
                    <td class="co-num">${list.length.toLocaleString()}</td>
                    <td class="co-num">${st.medianFirst == null ? '—' : st.medianFirst.toFixed(1) + 'm'}</td>
                    <td class="co-num">${st.meanFirst == null ? '—' : st.meanFirst.toFixed(1) + 'm'}</td>
                    <td class="co-num">${st.over30Count}</td>
                    <td class="co-num">${st.multiPct.toFixed(1)}%</td>
                </tr>`;
            }).join('');

            tblContratas.querySelectorAll('tr.co-clickable').forEach((tr) => {
                tr.onclick = () => {
                    const c = tr.dataset.contrata;
                    state.contrata = state.contrata === c ? 'ALL' : c;
                    state.page = 1;
                    renderCreacionOrdenes();
                };
            });
        }

        // 2. Distribución horizontal clickable
        container.querySelector('#coMode1ra').classList.toggle('active', state.distMode === '1RA');
        container.querySelector('#coModeUlt').classList.toggle('active', state.distMode === 'ULT');
        container.querySelector('#coDistTitle').textContent = state.distMode === '1RA'
            ? 'Distribución de demora (1.ª ODM)'
            : 'Distribución a Última ODM (solo Multi-ODM ≥ 2)';

        let buckets = [];
        let denom = 1;

        if (state.distMode === '1RA') {
            denom = Math.max(1, rowsNoBucket.length);
            buckets = [
                { key: 'B2', lbl: '≤ 2 min', color: 'var(--plazo-ok, #6cab5e)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B2', '1RA')).length },
                { key: 'B5', lbl: '2 – 5 min', color: 'var(--pluz-blue, #3c5a9f)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B5', '1RA')).length },
                { key: 'B15', lbl: '5 – 15 min', color: 'var(--pluz-yellow, #fbc140)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B15', '1RA')).length },
                { key: 'B30', lbl: '15 – 30 min', color: 'var(--plazo-warning, #d97706)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B30', '1RA')).length },
                { key: 'B30P', lbl: '> 30 min', color: 'var(--plazo-overdue, #e63946)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'B30P', '1RA')).length },
                { key: 'SIN', lbl: 'Sin ODM', color: 'var(--ink-muted, #94a3b8)', cnt: rowsNoBucket.filter((r) => matchDelayBucket(r, 'SIN', '1RA')).length }
            ];
        } else {
            const multiBase = rowsNoBucket.filter((r) => r.cantOdms >= 2 && r.minUlt != null);
            denom = Math.max(1, multiBase.length);
            buckets = [
                { key: 'U30', lbl: '≤ 30 min', color: 'var(--plazo-ok, #6cab5e)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U30', 'ULT')).length },
                { key: 'U60', lbl: '30 – 60 min', color: 'var(--pluz-blue, #3c5a9f)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U60', 'ULT')).length },
                { key: 'U180', lbl: '1 – 3 h', color: 'var(--pluz-yellow, #fbc140)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U180', 'ULT')).length },
                { key: 'U360', lbl: '3 – 6 h', color: 'var(--plazo-warning, #d97706)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U360', 'ULT')).length },
                { key: 'U360P', lbl: '> 6 h', color: 'var(--plazo-overdue, #e63946)', cnt: multiBase.filter((r) => matchDelayBucket(r, 'U360P', 'ULT')).length }
            ];
        }

        const distEl = container.querySelector('#coDistChart');
        distEl.innerHTML = buckets.map((b) => {
            const pct = (b.cnt / denom) * 100;
            const act = state.bucket === b.key ? ' active' : '';
            return `<div class="co-dist-row${act}" data-bucket="${b.key}" title="Clic para filtrar rango ${escapeHtml(b.lbl)}">
                <span class="co-dist-lbl">${escapeHtml(b.lbl)}</span>
                <div class="co-dist-track"><div class="co-dist-fill" style="width:${pct.toFixed(1)}%;background:${b.color}"></div></div>
                <span class="co-dist-val">${b.cnt.toLocaleString()} (${pct.toFixed(1)}%)</span>
            </div>`;
        }).join('');

        distEl.querySelectorAll('.co-dist-row').forEach((el) => {
            el.onclick = () => {
                const b = el.dataset.bucket;
                state.bucket = state.bucket === b ? 'ALL' : b;
                state.page = 1;
                renderCreacionOrdenes();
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
            const critColor = st.over30Count > 0 ? 'var(--plazo-overdue, #e63946)' : 'inherit';
            return `<div class="co-turno-box">
                <div class="co-turno-name">${escapeHtml(t.name)}</div>
                <div class="co-turno-stat co-tabular">${t.list.length.toLocaleString()} <span style="font-size:11px;font-weight:600;color:var(--ink-muted)">tickets</span></div>
                <div class="co-turno-sub co-tabular">Típico: ${st.medianFirst == null ? '—' : st.medianFirst.toFixed(1) + 'm'} · &gt;30m: <strong style="color:${critColor}">${st.over30Count}</strong></div>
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
            tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--ink-muted);padding:20px;">No hay tickets que coincidan con los filtros actuales.</td></tr>';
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

            const dot = CONTRACTOR_COLORS[r.contrata.toUpperCase()] || 'var(--ink-muted, #64748b)';
            const cambioBadge = r.cambioContrata
                ? ' <span class="co-badge co-b-warn" title="Cambió de contrata al escalar">⇄</span>'
                : '';

            html += `<tr class="co-clickable" data-ticket="${escapeHtml(r.ticket)}">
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
            tr.onclick = () => {
                const t = tr.dataset.ticket;
                if (state.expanded.has(t)) state.expanded.delete(t);
                else state.expanded.add(t);
                renderTicketsTable(container, rows);
            };
        });
    }

    function renderCreacionOrdenes() {
        if (typeof document === 'undefined') return;
        const container = document.getElementById(CONTAINER_ID);
        if (!container) return;

        injectStyles();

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
                        <div style="margin-bottom:12px;">${escapeHtml(state.error)}</div>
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
