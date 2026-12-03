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
        alerta: '#9333ea',
        cerrado: '#64748b'
    });

    const STATE_META = Object.freeze([
        { key: 'sinTomar', label: 'Sin tomar', color: STATE_PALETTE.sinTomar, filterEstado: 'SIN_TOMAR' },
        { key: 'pendiente', label: 'Pendiente', color: STATE_PALETTE.pendiente, filterEstado: 'PENDIENTE' },
        { key: 'enCurso', label: 'En curso', color: STATE_PALETTE.enCurso, filterEstado: 'EN_CURSO' },
        { key: 'alerta', label: 'Alerta', color: STATE_PALETTE.alerta, filterEstado: 'ALERTA' },
        { key: 'cerrado', label: 'Cerrado', color: STATE_PALETTE.cerrado, filterEstado: 'CERRADO' }
    ]);

    const WORKLOAD_SEGMENTS = Object.freeze([
        { key: 'pendiente', label: 'Pendiente', color: STATE_PALETTE.pendiente, filterEstado: 'PENDIENTE' },
        { key: 'enCurso', label: 'En curso', color: STATE_PALETTE.enCurso, filterEstado: 'EN_CURSO' },
        { key: 'alerta', label: 'Alerta', color: STATE_PALETTE.alerta, filterEstado: 'ALERTA' },
        { key: 'cerrado', label: 'Cerrado', color: STATE_PALETTE.cerrado, filterEstado: 'CERRADO' }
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
            rec.incidencia ||
            rec.nro_incidencia ||
            rec.codigo_incidencia ||
            rec.id ||
            ''
        );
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
        if (st === 'PENDIENTE') return 'pendiente';
        if (st === 'EN CAMINO' || st === 'EN EJECUCION' || st === 'EN SITIO') return 'enCurso';
        if (st === 'IMPEDIDO' || st === 'DERIVADO') return 'alerta';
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

    /**
     * 1. Carga por Técnico (JC) — O(n)
     */
    function buildTechWorkloadChartData(entries, options = {}) {
        const list = Array.isArray(entries) ? entries : [];
        const showAll = Boolean(options && options.showAll);
        const rawLimit = Number(options && options.limit);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 8;

        const groups = new Map();

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row || typeof row !== 'object') continue;

            const rawName = cleanVal(row.tecnico);
            const key = rawName ? rawName.toUpperCase() : SIN_TECNICO_KEY;
            const label = rawName ? rawName : SIN_TECNICO_LABEL;

            let bucket = groups.get(key);
            if (!bucket) {
                bucket = {
                    key,
                    label,
                    pendiente: 0,
                    enCurso: 0,
                    alerta: 0,
                    cerrado: 0,
                    total: 0
                };
                groups.set(key, bucket);
            }

            bucket.total += 1;
            const stateKey = classifyState(row.estado, null);
            if (stateKey && stateKey !== 'sinTomar') {
                bucket[stateKey] += 1;
            }
        }

        const allRows = Array.from(groups.values()).sort((a, b) => {
            if (a.key === SIN_TECNICO_KEY && b.key !== SIN_TECNICO_KEY) return 1;
            if (b.key === SIN_TECNICO_KEY && a.key !== SIN_TECNICO_KEY) return -1;
            if (b.total !== a.total) return b.total - a.total;
            return a.label.localeCompare(b.label);
        });

        let maxTotal = 0;
        for (let i = 0; i < allRows.length; i++) {
            if (allRows[i].total > maxTotal) maxTotal = allRows[i].total;
        }

        const rows = showAll ? allRows : allRows.slice(0, limit);

        return {
            rows,
            totalTechnicians: allRows.length,
            hasMore: allRows.length > limit && !showAll,
            maxTotal
        };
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
            alerta: 0,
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

        const total = counts.sinTomar + counts.pendiente + counts.enCurso + counts.alerta + counts.cerrado;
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
            alerta: 0,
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
            alerta: 0,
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
            alerta: 0,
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

    // -------------------------------------------------------------------------
    // Renderizado HTML / SVG
    // -------------------------------------------------------------------------

    function renderWorkloadCardHtml(workload, activeFilters, showAllTechs, limit) {
        const activeTech = activeFilters && activeFilters.tecnico ? String(activeFilters.tecnico) : '';
        const activeEstado = activeFilters && activeFilters.estado ? String(activeFilters.estado) : '';

        let bodyHtml = '';
        if (!workload.rows.length) {
            bodyHtml = `<div class="contr-chart-empty" role="status">Sin registros asignados a técnicos en esta vista</div>`;
        } else {
            const rowsHtml = workload.rows.map((row) => {
                const isRowActive = activeTech && activeTech === row.key;
                const techTooltip = `${row.label}: ${row.total} total (${row.pendiente} pend · ${row.enCurso} en curso · ${row.alerta} alerta · ${row.cerrado} cerrado)`;

                const segsHtml = WORKLOAD_SEGMENTS.map((seg) => {
                    const count = row[seg.key];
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

        const miniLegendHtml = WORKLOAD_SEGMENTS.map((seg) =>
            `<span class="contr-mini-legend-item"><span class="contr-legend-dot" style="background:${seg.color};"></span>${seg.label}</span>`
        ).join('');

        return `
            <section class="contr-chart-card contr-chart-card--workload" aria-label="Carga por Técnico (JC)">
                <header class="contr-chart-header">
                    <div class="contr-chart-title-group">
                        <h3 class="contr-chart-title">Carga por Técnico (JC)</h3>
                        <span class="contr-chart-subtitle">${workload.totalTechnicians} ${workload.totalTechnicians === 1 ? 'técnico' : 'técnicos'}</span>
                    </div>
                    <div class="contr-mini-legend" aria-hidden="true">${miniLegendHtml}</div>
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
                const rowTooltip = `${row.label}: ${row.total} total (${row.sinTomar} sin tomar · ${row.pendiente} pend · ${row.enCurso} en curso · ${row.alerta} alerta · ${row.cerrado} cerrado)`;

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
            const svgWidth = 360;
            const svgHeight = 140;
            const padLeft = 14;
            const padRight = 14;
            const padTop = 24;
            const padBottom = 26;
            const plotW = svgWidth - padLeft - padRight;
            const plotH = svgHeight - padTop - padBottom;
            const baselineY = padTop + plotH;
            const slotW = plotW / hourly.bars.length;
            const barW = Math.max(10, Math.min(28, slotW * 0.62));
            const maxVal = hourly.peakCount || 1;

            const barsSvg = hourly.bars.map((bar, idx) => {
                const centerX = padLeft + slotW * idx + slotW / 2;
                const x = (centerX - barW / 2).toFixed(1);
                const h = bar.count > 0 ? Math.max(4, (bar.count / maxVal) * plotH) : 2;
                const y = (baselineY - h).toFixed(1);
                const fill = bar.count === 0
                    ? 'var(--border-default, #dfe5ef)'
                    : (bar.isPeak ? '#2563eb' : '#64748b');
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

    /**
     * Genera el HTML completo de los 4 gráficos (función pura útil para pruebas y render).
     */
    function buildContractorChartsHtml({
        entries = [],
        allCompanyOmsRecords = [],
        recordsMap = null,
        activeFilters = {},
        showAllTechs = false,
        techLimit = 8,
        currentHour
    } = {}) {
        const workload = buildTechWorkloadChartData(entries, { showAll: showAllTechs, limit: techLimit });
        const coverage = buildCoverageDonutData(allCompanyOmsRecords, recordsMap);
        const plazoMatrix = buildDeadlineUrgencyMatrix(allCompanyOmsRecords, recordsMap);
        const hourly = buildHourlyClosureData(entries, { currentHour });

        return `
            <div class="contr-charts-row contr-charts-row--primary">
                ${renderWorkloadCardHtml(workload, activeFilters, showAllTechs, techLimit)}
                ${renderCoverageCardHtml(coverage, activeFilters)}
            </div>
            <div class="contr-charts-row contr-charts-row--secondary">
                ${renderPlazoCardHtml(plazoMatrix, activeFilters)}
                ${renderHourlyCardHtml(hourly)}
            </div>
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
        const container = target.closest('.contr-stacked-track, .contr-donut-svg, .contr-hourly-svg');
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
                    showAllTechs: state.showAllTechs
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

        gridEl.addEventListener('keydown', (evt) => {
            if (evt.key === 'Enter' || evt.key === ' ') {
                const interactive = evt.target && typeof evt.target.closest === 'function'
                    ? evt.target.closest('[data-filter-type], [data-action="toggle-all-techs"]')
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
     * Renderiza los 4 gráficos interactivos dentro de `gridEl` (`#contratistaChartsGrid`).
     */
    function renderContractorCharts({
        gridEl,
        entries = [],
        allCompanyOmsRecords = [],
        recordsMap = null,
        activeFilters = {},
        onFilterSelect = null,
        showAllTechs,
        techLimit = 8,
        currentHour
    } = {}) {
        if (!gridEl) return '';

        const prevState = _gridStateMap ? _gridStateMap.get(gridEl) : null;
        const resolvedShowAll = typeof showAllTechs === 'boolean'
            ? showAllTechs
            : Boolean(prevState && prevState.showAllTechs);

        const html = buildContractorChartsHtml({
            entries,
            allCompanyOmsRecords,
            recordsMap,
            activeFilters,
            showAllTechs: resolvedShowAll,
            techLimit,
            currentHour
        });

        gridEl.innerHTML = html;

        if (_gridStateMap) {
            _gridStateMap.set(gridEl, {
                showAllTechs: resolvedShowAll,
                onFilterSelect,
                lastParams: {
                    gridEl,
                    entries,
                    allCompanyOmsRecords,
                    recordsMap,
                    activeFilters,
                    onFilterSelect,
                    techLimit,
                    currentHour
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
        buildContractorChartsHtml,
        renderContractorCharts,
        initChartsCollapseToggle
    };
}));
