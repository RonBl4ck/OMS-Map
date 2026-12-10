/**
 * Charts Manager - Componente de Gráficos e Indicadores OMS
 * Gráficos SVG interactivos optimizados en O(n), reportes gráficos en Canvas 2D,
 * y resumen de KPIs operacionales (Plazos).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ChartsManager = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.ChartsManager = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    /**
     * Resume el estado de cumplimiento de plazos de los registros sin solapamiento
     */
    function summarizeDeadlineStatus(records) {
        return (records || []).reduce((summary, record) => {
            const pct = Number(record?.sla?.pct);
            summary.total += 1;
            if (pct >= 100) summary.overdue += 1;
            else if (pct >= 75) summary.warning += 1;
            else summary.within += 1;
            return summary;
        }, { total: 0, within: 0, warning: 0, overdue: 0 });
    }

    /**
     * Actualiza las tarjetas superiores de KPI en el dashboard
     */
    function updateKpiCards(records) {
        if (typeof document === 'undefined') return;
        const summary = summarizeDeadlineStatus(records);
        const pct = value => summary.total ? `${(value / summary.total * 100).toFixed(1)}% del total` : '0% del total';

        const setTxt = (id, txt) => {
            const el = document.getElementById(id);
            if (el) el.innerText = txt;
        };

        setTxt("kpiTotalInc", summary.total);
        setTxt("kpiWithinDeadline", summary.within);
        setTxt("kpiWithinDeadlinePct", pct(summary.within));
        setTxt("kpiDeadlineWarning", summary.warning);
        setTxt("kpiDeadlineWarningPct", pct(summary.warning));
        setTxt("kpiDeadlineOverdue", summary.overdue);
        setTxt("kpiDeadlineOverduePct", pct(summary.overdue));
    }

    /**
     * Resuelve la etiqueta de estado para los gráficos SVG (separa "Asignado por fuera" para supervisión contratista)
     */
    function resolveChartStatusLabel(record) {
        const baseEstado = record && record.estado ? record.estado : '';
        const contrSvc = (typeof window !== 'undefined' && window.ContractorSupervisionService)
            ? window.ContractorSupervisionService
            : (typeof ContractorSupervisionService !== 'undefined' ? ContractorSupervisionService : null);
        const isAdmin = (typeof isCurrentUserAdmin === 'function')
            ? Boolean(isCurrentUserAdmin())
            : (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('oms_user_role') === 'admin' || sessionStorage.getItem('oms_user_role') === '*'));
        const canContr = Boolean(contrSvc && typeof contrSvc.canEditContractorSupervision === 'function' && contrSvc.canEditContractorSupervision());
        if (!canContr && !isAdmin) return baseEstado;
        const statusCls = (typeof getOmsStatusClass === 'function')
            ? getOmsStatusClass(baseEstado)
            : ((typeof DomUtils !== 'undefined' && typeof DomUtils.getOmsStatusClass === 'function') ? DomUtils.getOmsStatusClass(baseEstado) : '');
        if (statusCls === 'pendiente') {
            const contrData = (typeof contrSvc.getContractorDataForTicket === 'function')
                ? contrSvc.getContractorDataForTicket(record.ticket)
                : null;
            const contrEst = String(contrData && contrData.latest && contrData.latest.estado || '').trim().toUpperCase();
            if (contrEst && contrEst !== 'SIN ESTADO' && contrEst !== 'N/A' && contrEst !== '--') {
                return 'Asignado por fuera';
            }
        }
        return baseEstado;
    }

    /**
     * Maneja el clic sobre una barra de estado individual dentro de un gráfico SVG
     */
    function handleChartBarClick(field, categoryValue, stateValue) {
        const isCtrlEmpresa = (field === 'empresa');
        const isCtrlFalla = (field === 'falla');
        const isCtrlIntervalo = (field === 'intervalo');
        const isDia = (field === 'dia');

        const tdCtrlEst = (typeof tdCtrlEstado !== 'undefined') ? tdCtrlEstado : null;
        const tdCtrlEmp = (typeof tdCtrlEmpresa !== 'undefined') ? tdCtrlEmpresa : null;
        const tdCtrlFal = (typeof tdCtrlFalla !== 'undefined') ? tdCtrlFalla : null;
        const tdCtrlInt = (typeof tdCtrlIntervalo !== 'undefined') ? tdCtrlIntervalo : null;
        const tdCtrlD = (typeof tdCtrlDia !== 'undefined') ? tdCtrlDia : null;

        const isAsignadoFuera = (stateValue === 'Asignado por fuera');
        const isAsignadoFueraActive = Boolean(
            (typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true) ||
            (typeof globalThis !== 'undefined' && globalThis.tdFilterAsignadoPorFuera === true)
        );
        const currStates = tdCtrlEst ? tdCtrlEst.getSelected() : [];
        const isStateActive = isAsignadoFuera
            ? (isAsignadoFueraActive && (!tdCtrlEst || (currStates.length === 1 && currStates[0] === 'Pendiente')))
            : (!isAsignadoFueraActive && currStates.length === 1 && currStates[0] === stateValue);

        let isCategoryActive = false;
        if (isCtrlEmpresa && tdCtrlEmp) {
            const sel = tdCtrlEmp.getSelected();
            isCategoryActive = sel.length === 1 && sel[0] === categoryValue;
        } else if (isCtrlFalla && tdCtrlFal) {
            const sel = tdCtrlFal.getSelected();
            isCategoryActive = sel.length === 1 && sel[0] === categoryValue;
        } else if (isCtrlIntervalo && tdCtrlInt) {
            const sel = tdCtrlInt.getSelected();
            isCategoryActive = sel.length === 1 && sel[0] === categoryValue;
        } else if (isDia) {
            isCategoryActive = (typeof tdFilterDia !== 'undefined' && tdFilterDia === categoryValue);
        }

        if (isCategoryActive && isStateActive) {
            // Toggle off: limpiar filtros para restaurar todos los registros
            if (tdCtrlInt) tdCtrlInt.reset();
            if (tdCtrlEmp) tdCtrlEmp.reset();
            if (tdCtrlFal) tdCtrlFal.reset();
            if (tdCtrlEst) tdCtrlEst.reset();
            if (typeof tdFilterDia !== 'undefined') {
                if (typeof globalThis !== 'undefined') globalThis.tdFilterDia = null;
                if (typeof window !== 'undefined') window.tdFilterDia = null;
            }
            if (typeof globalThis !== 'undefined') globalThis.tdFilterAsignadoPorFuera = false;
            if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
            if (tdCtrlD) tdCtrlD.reset();
        } else {
            // Opción B: Aplicar filtro combinado de Categoría + Estado
            if (tdCtrlInt) tdCtrlInt.reset();
            if (tdCtrlEmp) tdCtrlEmp.reset();
            if (tdCtrlFal) tdCtrlFal.reset();
            if (typeof tdFilterDia !== 'undefined') {
                if (typeof globalThis !== 'undefined') globalThis.tdFilterDia = null;
                if (typeof window !== 'undefined') window.tdFilterDia = null;
            }

            if (isCtrlEmpresa && tdCtrlEmp) {
                tdCtrlEmp.setSelected([categoryValue], false);
            } else if (isCtrlFalla && tdCtrlFal) {
                tdCtrlFal.setSelected([categoryValue], false);
            } else if (isCtrlIntervalo && tdCtrlInt) {
                tdCtrlInt.setSelected([categoryValue], false);
            } else if (isDia) {
                if (typeof globalThis !== 'undefined') globalThis.tdFilterDia = categoryValue;
                if (typeof window !== 'undefined') window.tdFilterDia = categoryValue;
                if (tdCtrlD) tdCtrlD.setSelected([categoryValue], false);
            }

            if (isAsignadoFuera) {
                if (typeof globalThis !== 'undefined') globalThis.tdFilterAsignadoPorFuera = true;
                if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = true;
                if (tdCtrlEst) {
                    tdCtrlEst.setSelected(['Pendiente'], false);
                }
            } else {
                if (typeof globalThis !== 'undefined') globalThis.tdFilterAsignadoPorFuera = false;
                if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
                if (tdCtrlEst) {
                    tdCtrlEst.setSelected([stateValue], false);
                }
            }
        }

        if (typeof applyDashboardFilters === 'function') {
            applyDashboardFilters();
        } else if (typeof refreshDashboard === 'function') {
            refreshDashboard();
        }
    }

    let currentChartMode = 'stacked';
    let expandAllFallas = false;
    let lastRenderedRecords = [];

    function computeNiceChartMax(maxVal) {
        const safeMax = Math.max(1, Number(maxVal) || 1);
        const rawStep = safeMax / 4;
        const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
        const normalized = rawStep / magnitude;
        let niceNormalized = 1;
        if (normalized <= 1) niceNormalized = 1;
        else if (normalized <= 1.5) niceNormalized = 1.5;
        else if (normalized <= 2) niceNormalized = 2;
        else if (normalized <= 2.5) niceNormalized = 2.5;
        else if (normalized <= 3) niceNormalized = 3;
        else if (normalized <= 4) niceNormalized = 4;
        else if (normalized <= 5) niceNormalized = 5;
        else if (normalized <= 7.5) niceNormalized = 7.5;
        else niceNormalized = 10;
        const step = Math.ceil(niceNormalized * magnitude);
        return Math.max(4, step * 4);
    }

    function getIntervalLowerHours(label) {
        const match = String(label || '').match(/(\d+)/);
        return match ? Number(match[1]) : 0;
    }

    function getSegmentTextColor(stateName, fillColor) {
        const hex = String(fillColor || '').toUpperCase();
        if (hex === '#FBC140' || String(stateName || '').toLowerCase().includes('fuera')) {
            return '#17213a';
        }
        return '#ffffff';
    }

    function setChartViewMode(mode) {
        currentChartMode = (mode === 'grouped') ? 'grouped' : 'stacked';
        if (lastRenderedRecords.length) {
            renderModernCharts(lastRenderedRecords);
        }
    }

    function toggleExpandAllFallas() {
        expandAllFallas = !expandAllFallas;
        if (lastRenderedRecords.length) {
            renderModernCharts(lastRenderedRecords);
        }
    }

    function handleLegendStateClick(stateValue) {
        if (!stateValue) return;
        const tdCtrlEst = (typeof tdCtrlEstado !== 'undefined') ? tdCtrlEstado : null;
        const isAsignadoFuera = (stateValue === 'Asignado por fuera');
        const isAsignadoFueraActive = Boolean(
            (typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true) ||
            (typeof globalThis !== 'undefined' && globalThis.tdFilterAsignadoPorFuera === true)
        );
        const currStates = tdCtrlEst ? tdCtrlEst.getSelected() : [];
        const isAlreadyActive = isAsignadoFuera
            ? (isAsignadoFueraActive && (!tdCtrlEst || (currStates.length === 1 && currStates[0] === 'Pendiente')))
            : (!isAsignadoFueraActive && currStates.length === 1 && currStates[0] === stateValue);

        if (isAlreadyActive) {
            if (tdCtrlEst) tdCtrlEst.reset();
            if (typeof globalThis !== 'undefined') globalThis.tdFilterAsignadoPorFuera = false;
            if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
        } else if (isAsignadoFuera) {
            if (typeof globalThis !== 'undefined') globalThis.tdFilterAsignadoPorFuera = true;
            if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = true;
            if (tdCtrlEst) tdCtrlEst.setSelected(['Pendiente'], false);
        } else {
            if (typeof globalThis !== 'undefined') globalThis.tdFilterAsignadoPorFuera = false;
            if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
            if (tdCtrlEst) tdCtrlEst.setSelected([stateValue], false);
        }

        if (typeof applyDashboardFilters === 'function') {
            applyDashboardFilters();
        } else if (typeof refreshDashboard === 'function') {
            refreshDashboard();
        }
    }

    /**
     * Renderiza los 4 gráficos interactivos SVG principales con complejidad O(n)
     * Estética Impeccable (Pluz Energía) + micro-interacciones Emil Kowalski
     */
    function renderModernCharts(records) {
        if (typeof document === 'undefined') return;
        const target = document.getElementById("tdOmsCharts");
        if (!target) return;

        const safeRecords = Array.isArray(records) ? records : [];
        lastRenderedRecords = safeRecords;

        const chartDefs = [
            ['Carga por contratista', 'empresa', true, 'Distribución apilada por empresa ejecutora'],
            ['Composición por tipo de falla', 'falla', true, 'Volumen operativo apilado por naturaleza de la falla'],
            ['Antigüedad de los casos', 'intervalo', false, 'Distribución por intervalo transcurrido'],
            ['Evolución diaria', 'dia', false, 'Comportamiento diario de incidencias en el periodo visible']
        ];

        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        const getStatusColor = (typeof getOmsStatusColor === 'function') ? getOmsStatusColor : (s => (typeof DomUtils !== 'undefined' && DomUtils.getOmsStatusColor) ? DomUtils.getOmsStatusColor(s) : '#3C5A9F');
        const statusSortFn = (typeof sortOmsStatuses === 'function')
            ? sortOmsStatuses
            : ((typeof DomUtils !== 'undefined' && typeof DomUtils.sortOmsStatuses === 'function')
                ? DomUtils.sortOmsStatuses
                : (a, b) => String(a).localeCompare(String(b), 'es'));

        const statusTotals = {};
        safeRecords.forEach(r => {
            const st = resolveChartStatusLabel(r);
            statusTotals[st] = (statusTotals[st] || 0) + 1;
        });
        const allStates = Object.keys(statusTotals).sort(statusSortFn);
        const isStacked = (currentChartMode !== 'grouped');

        const tdCtrlEst = (typeof tdCtrlEstado !== 'undefined') ? tdCtrlEstado : null;
        const activeStates = tdCtrlEst ? tdCtrlEst.getSelected() : [];
        const isAsignadoFueraActive = Boolean(
            (typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true) ||
            (typeof globalThis !== 'undefined' && globalThis.tdFilterAsignadoPorFuera === true)
        );

        const legendModMap = {
            'Pendiente': 'pendiente',
            'Asignado por fuera': 'asignado_fuera',
            'Asignado': 'asignado',
            'En Ejecución': 'ejecucion',
            'Ejecutado': 'ejecutado'
        };
        const sharedLegendHtml = allStates.map((st) => {
            const isSelected = (st === 'Asignado por fuera')
                ? isAsignadoFueraActive
                : (!isAsignadoFueraActive && activeStates.length === 1 && activeStates[0] === st);
            const legendMod = legendModMap[st] || 'otros';
            return `
                <button type="button" class="chart-legend-item${isSelected ? ' is-selected' : ''}" data-legend-state="${esc(st)}" aria-pressed="${isSelected ? 'true' : 'false'}">
                    <span class="legend-color legend-color--${legendMod}"></span>
                    <span>${esc(st)}</span>
                    <strong class="chart-legend-count">${(statusTotals[st] || 0).toLocaleString('es-PE')}</strong>
                </button>
            `;
        }).join('');

        const toolbarHtml = safeRecords.length ? `
            <section class="charts-toolbar-card" aria-label="Leyenda interactiva y modo de visualización">
                <div class="charts-toolbar__head">
                    <div class="charts-toolbar__meta">
                        <span class="charts-toolbar__label">Estados operativos</span>
                        <span class="charts-toolbar__hint">Clic en estado o barra para filtrar</span>
                    </div>
                    <div class="chart-mode-toggle" role="group" aria-label="Modo de visualización">
                        <button type="button" class="chart-mode-btn${isStacked ? ' is-active' : ''}" data-chart-mode="stacked" aria-pressed="${isStacked ? 'true' : 'false'}">Apilado</button>
                        <button type="button" class="chart-mode-btn${!isStacked ? ' is-active' : ''}" data-chart-mode="grouped" aria-pressed="${!isStacked ? 'true' : 'false'}">Comparar</button>
                    </div>
                </div>
                <div class="chart-legend">${sharedLegendHtml}</div>
            </section>
        ` : '';

        const cardsHtml = chartDefs.map(([title, field, isHorizontal, description]) => {
            const sortFn = (field === 'intervalo')
                ? ((typeof sortIntervals === 'function') ? sortIntervals : (a, b) => String(a).localeCompare(String(b), 'es'))
                : (field === 'dia'
                    ? ((a, b) => (typeof sortDias === 'function') ? sortDias(a, b, safeRecords) : String(a).localeCompare(String(b), 'es'))
                    : (a, b) => String(a).localeCompare(String(b), 'es'));

            let categories = [...new Set(safeRecords.map(r => r[field]))].filter(v => v !== undefined && v !== null && String(v).trim() !== '').sort(sortFn);
            if (!categories.length) {
                return `<section class="chart-card"><div class="chart-card__header"><div><h3>${esc(title)}</h3><p>${esc(description)}</p></div></div><p class="chart-card__empty">Sin registros para los filtros seleccionados.</p></section>`;
            }

            const matrixCounts = {};
            const categoryTotals = {};
            allStates.forEach(st => { matrixCounts[st] = {}; categories.forEach(cat => { matrixCounts[st][cat] = 0; }); });
            categories.forEach(cat => { categoryTotals[cat] = 0; });

            safeRecords.forEach(r => {
                const st = resolveChartStatusLabel(r);
                const cat = r[field];
                if (matrixCounts[st] && matrixCounts[st][cat] !== undefined) {
                    matrixCounts[st][cat]++;
                    categoryTotals[cat]++;
                }
            });

            // Orden descendente por volumen total en contratistas y tipo de falla
            if (isHorizontal) {
                categories.sort((a, b) => (categoryTotals[b] - categoryTotals[a]) || String(a).localeCompare(String(b), 'es'));
            }

            // En Tipo de falla, mostrar Top 6 + fila "Otras N fallas" apilada por estado (expandible)
            let hiddenFallasCount = 0;
            const totalCategoriesCount = categories.length;
            const OTHER_ROW_KEY = '__OTRAS_FALLAS__';
            if (field === 'falla' && categories.length > 7 && !expandAllFallas) {
                const topCats = categories.slice(0, 6);
                const restCats = categories.slice(6);
                hiddenFallasCount = restCats.length;
                categoryTotals[OTHER_ROW_KEY] = 0;
                allStates.forEach(st => {
                    let sumRest = 0;
                    restCats.forEach(rc => { sumRest += (matrixCounts[st][rc] || 0); });
                    matrixCounts[st][OTHER_ROW_KEY] = sumRest;
                    categoryTotals[OTHER_ROW_KEY] += sumRest;
                });
                categories = [...topCats, OTHER_ROW_KEY];
            }

            const series = allStates.map(st => ({
                name: st,
                values: categories.map(cat => matrixCounts[st][cat] || 0)
            }));

            const rowTotals = categories.map(cat => categoryTotals[cat] || 0);
            const rawMaxVal = isStacked
                ? Math.max(1, ...rowTotals)
                : Math.max(1, ...series.flatMap(s => s.values));
            const maxVal = computeNiceChartMax(rawMaxVal);
            const grandTotal = safeRecords.length || 1;

            const isIntervalo = (field === 'intervalo');
            const isDia = (field === 'dia');
            const W = (!isHorizontal && (isIntervalo || categories.length > 6)) ? 580 : 520;
            const H = isHorizontal
                ? Math.max(210, 24 + categories.length * (isStacked ? 34 : Math.max(38, series.length * 10 + 12)))
                : 256;

            let svgContent = '';

            const buildBreakdownAttr = (cIdx) => {
                return series
                    .map(s => ({ name: s.name, val: s.values[cIdx] || 0 }))
                    .filter(item => item.val > 0)
                    .map(item => `${item.name}:${item.val}`)
                    .join('|');
            };

            if (isHorizontal) {
                const leftMargin = 128;
                const rightMargin = (field === 'falla') ? 68 : 48;
                const topMargin = 10;
                const bottomMargin = 14;
                const plotW = W - leftMargin - rightMargin;
                const plotH = H - topMargin - bottomMargin;
                const rowH = plotH / Math.max(categories.length, 1);

                // Guías verticales muy sutiles en modo apilado
                for (let tick = 1; tick <= 4; tick++) {
                    const xTick = leftMargin + (plotW * tick) / 4;
                    svgContent += `<line x1="${xTick}" y1="${topMargin}" x2="${xTick}" y2="${H - bottomMargin}" stroke="var(--border-subtle, #eef2f7)" stroke-dasharray="2 3"/>`;
                }

                categories.forEach((cat, cIdx) => {
                    const isOtherRow = (cat === OTHER_ROW_KEY);
                    const displayLabel = isOtherRow ? `Otras ${hiddenFallasCount} fallas` : String(cat);
                    const totalVal = rowTotals[cIdx] || 0;
                    const breakdown = buildBreakdownAttr(cIdx);
                    const rowCenterY = topMargin + cIdx * rowH + rowH / 2;

                    if (isStacked) {
                        const barH = Math.min(20, Math.max(14, rowH * 0.58));
                        const y = rowCenterY - barH / 2;
                        let accX = leftMargin;
                        const activeSegs = series.filter(s => (s.values[cIdx] || 0) > 0);
                        const segGap = activeSegs.length > 1 ? 1.5 : 0;

                        // Carril neutro sutil de fondo
                        svgContent += `<rect x="${leftMargin}" y="${y}" width="${plotW}" height="${barH}" fill="var(--surface-muted, #f1f5f9)" rx="4" ry="4"/>`;

                        series.forEach((s) => {
                            const val = s.values[cIdx] || 0;
                            if (val <= 0) return;
                            const rawSegW = (val / maxVal) * plotW;
                            const segW = Math.max(2, rawSegW - segGap);
                            const color = getStatusColor(s.name);
                            const txtColor = getSegmentTextColor(s.name, color);
                            const extraAttrs = isOtherRow
                                ? `data-expand-fallas="true"`
                                : `data-field="${esc(field)}" data-value="${esc(String(cat))}" data-state="${esc(s.name)}"`;
                            const actionHint = isOtherRow ? 'Clic para ver todas las fallas' : 'Clic para filtrar';

                            svgContent += `<rect class="chart-bar-interactive${isOtherRow ? ' chart-bar-expand' : ''}" ${extraAttrs} data-category-label="${esc(displayLabel)}" data-total="${totalVal}" data-val="${val}" data-breakdown="${esc(breakdown)}" x="${accX}" y="${y}" width="${segW}" height="${barH}" fill="${color}" rx="4" ry="4" tabindex="0" role="button" aria-label="${esc(displayLabel)}, ${esc(s.name)}: ${val} de ${totalVal} casos. ${actionHint}."></rect>`;

                            if (segW >= 26) {
                                svgContent += `<text class="chart-seg-val" x="${accX + segW / 2}" y="${y + barH / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${txtColor}" pointer-events="none">${val}</text>`;
                            }
                            accX += rawSegW;
                        });

                        const endX = Math.min(W - rightMargin + 6, leftMargin + (totalVal / maxVal) * plotW + 7);
                        const sharePct = Math.round((totalVal / grandTotal) * 100);
                        const rightText = (field === 'falla') ? `${totalVal} (${sharePct}%)` : `${totalVal}`;
                        svgContent += `<text class="chart-total-label" x="${endX}" y="${rowCenterY + 4}" font-size="12" font-weight="800" fill="var(--ink-primary, #17213a)">${rightText}</text>`;
                    } else {
                        const barH = Math.max(4, Math.min(12, (rowH * 0.78) / Math.max(series.length, 1)));
                        const y0 = rowCenterY - (barH * series.length) / 2;
                        series.forEach((s, sIdx) => {
                            const val = s.values[cIdx] || 0;
                            if (val <= 0) return;
                            const barW = (val / maxVal) * plotW;
                            const y = y0 + sIdx * barH;
                            const color = getStatusColor(s.name);
                            const extraAttrs = isOtherRow
                                ? `data-expand-fallas="true"`
                                : `data-field="${esc(field)}" data-value="${esc(String(cat))}" data-state="${esc(s.name)}"`;
                            svgContent += `<rect class="chart-bar-interactive${isOtherRow ? ' chart-bar-expand' : ''}" ${extraAttrs} data-category-label="${esc(displayLabel)}" data-total="${totalVal}" data-val="${val}" data-breakdown="${esc(breakdown)}" x="${leftMargin}" y="${y}" width="${Math.max(2, barW)}" height="${Math.max(2, barH - 1)}" fill="${color}" rx="2" ry="2" tabindex="0" role="button" aria-label="${esc(displayLabel)}, ${esc(s.name)}: ${val} casos. Clic para filtrar."></rect>`;
                            svgContent += `<text x="${leftMargin + barW + 4}" y="${y + barH - 1}" font-size="11" font-weight="700" fill="var(--ink-primary, #17213a)">${val}</text>`;
                        });
                    }

                    const truncated = displayLabel.length > 16 ? displayLabel.substring(0, 14) + '…' : displayLabel;
                    svgContent += `<text class="chart-cat-label${isOtherRow ? ' chart-cat-label--other' : ''}" x="${leftMargin - 8}" y="${rowCenterY + 4}" text-anchor="end" font-size="12" font-weight="${isOtherRow ? '700' : '700'}" fill="${isOtherRow ? 'var(--pluz-blue, #3c5a9f)' : 'var(--ink-secondary, #334155)'}">${esc(truncated)}</text>`;
                });
            } else {
                const leftMargin = 32;
                const rightMargin = 10;
                const topMargin = 26;
                const bottomMargin = 34;
                const plotW = W - leftMargin - rightMargin;
                const plotH = H - topMargin - bottomMargin;
                const groupW = plotW / Math.max(categories.length, 1);
                const catFontSize = (categories.length > 6 || isIntervalo) ? 11 : 12;

                // Banda sutil de zona crítica > 24h en Antigüedad de los casos
                if (isIntervalo) {
                    const riskStartIdx = categories.findIndex(cat => getIntervalLowerHours(cat) >= 24);
                    if (riskStartIdx > 0) {
                        const riskX = leftMargin + riskStartIdx * groupW;
                        const riskW = (categories.length - riskStartIdx) * groupW;
                        svgContent += `<rect x="${riskX}" y="${topMargin}" width="${riskW}" height="${plotH}" fill="var(--plazo-overdue-subtle, #fdecee)" fill-opacity="0.45" rx="4" ry="4"/>`;
                        svgContent += `<line x1="${riskX}" y1="${topMargin - 4}" x2="${riskX}" y2="${topMargin + plotH}" stroke="var(--plazo-overdue, #e63946)" stroke-opacity="0.45" stroke-dasharray="3 3"/>`;
                        svgContent += `<text x="${riskX + 5}" y="${topMargin + 10}" font-size="11" font-weight="700" fill="var(--plazo-overdue-text, #991b1b)">&gt; 24h</text>`;
                    }
                }

                for (let tick = 0; tick <= 4; tick++) {
                    const val = Math.round((maxVal * tick) / 4);
                    const y = topMargin + plotH - (plotH * tick) / 4;
                    svgContent += `<line x1="${leftMargin}" y1="${y}" x2="${W - rightMargin}" y2="${y}" stroke="${tick === 0 ? 'var(--border-strong, #cbd5e1)' : 'var(--border-subtle, #eef2f7)'}" stroke-dasharray="${tick === 0 ? '' : '3 3'}"/><text x="${leftMargin - 6}" y="${y + 4}" text-anchor="end" font-size="11" font-weight="600" fill="var(--ink-muted, #546377)">${val}</text>`;
                }

                categories.forEach((cat, cIdx) => {
                    const totalVal = rowTotals[cIdx] || 0;
                    const breakdown = buildBreakdownAttr(cIdx);
                    const colCenterX = leftMargin + cIdx * groupW + groupW / 2;

                    if (isStacked) {
                        const barW = Math.min(isDia ? 44 : 30, Math.max(14, groupW * 0.56));
                        const x = colCenterX - barW / 2;
                        let currentBottomY = topMargin + plotH;
                        const activeSegs = series.filter(s => (s.values[cIdx] || 0) > 0);
                        const segGap = activeSegs.length > 1 ? 1.5 : 0;

                        series.forEach((s) => {
                            const val = s.values[cIdx] || 0;
                            if (val <= 0) return;
                            const rawSegH = (val / maxVal) * plotH;
                            const segH = Math.max(2, rawSegH - segGap);
                            const y = currentBottomY - rawSegH;
                            const color = getStatusColor(s.name);
                            const txtColor = getSegmentTextColor(s.name, color);

                            svgContent += `<rect class="chart-bar-interactive" data-field="${esc(field)}" data-value="${esc(String(cat))}" data-state="${esc(s.name)}" data-category-label="${esc(String(cat))}" data-total="${totalVal}" data-val="${val}" data-breakdown="${esc(breakdown)}" x="${x}" y="${y}" width="${barW}" height="${segH}" fill="${color}" rx="4" ry="4" tabindex="0" role="button" aria-label="${esc(cat)}, ${esc(s.name)}: ${val} de ${totalVal} casos. Clic para filtrar."></rect>`;

                            if (segH >= 18 && barW >= 24) {
                                svgContent += `<text class="chart-seg-val" x="${colCenterX}" y="${y + segH / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${txtColor}" pointer-events="none">${val}</text>`;
                            }
                            currentBottomY = y;
                        });

                        if (totalVal > 0) {
                            const totalY = Math.max(13, currentBottomY - 6);
                            svgContent += `<text class="chart-total-label" x="${colCenterX}" y="${totalY}" text-anchor="middle" font-size="12" font-weight="800" fill="var(--ink-primary, #17213a)">${totalVal}</text>`;
                        }
                    } else {
                        const barW = Math.max(4, Math.min(20, (groupW * 0.78) / Math.max(series.length, 1)));
                        const x0 = colCenterX - (barW * series.length) / 2;
                        series.forEach((s, sIdx) => {
                            const val = s.values[cIdx] || 0;
                            if (val <= 0) return;
                            const barH = (val / maxVal) * plotH;
                            const x = x0 + sIdx * barW;
                            const y = topMargin + plotH - barH;
                            const color = getStatusColor(s.name);
                            svgContent += `<rect class="chart-bar-interactive" data-field="${esc(field)}" data-value="${esc(String(cat))}" data-state="${esc(s.name)}" data-category-label="${esc(String(cat))}" data-total="${totalVal}" data-val="${val}" data-breakdown="${esc(breakdown)}" x="${x}" y="${y}" width="${Math.max(2, barW - 1)}" height="${barH}" fill="${color}" rx="2" ry="2" tabindex="0" role="button" aria-label="${esc(cat)}, ${esc(s.name)}: ${val} casos. Clic para filtrar."></rect>`;
                            svgContent += `<text x="${x + barW / 2}" y="${Math.max(12, y - 5)}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink-primary, #17213a)">${val}</text>`;
                        });
                    }

                    svgContent += `<text x="${colCenterX}" y="${topMargin + plotH + 18}" text-anchor="middle" font-size="${catFontSize}" font-weight="700" fill="var(--ink-secondary, #334155)">${esc(String(cat))}</text>`;
                });
            }

            // Badge informativo contextual en el header de cada tarjeta
            let headerRightHtml = '';
            if (field === 'falla' && totalCategoriesCount > 7) {
                headerRightHtml = `<button type="button" class="chart-card__action-btn" data-expand-fallas="true">${expandAllFallas ? 'Mostrar Top 6' : `Ver todas (${totalCategoriesCount})`}</button>`;
            } else if (isDia && categories.length >= 2) {
                const lastVal = rowTotals[rowTotals.length - 1] || 0;
                const prevVal = rowTotals[rowTotals.length - 2] || 0;
                const diffPct = prevVal > 0 ? Math.round(((lastVal - prevVal) / prevVal) * 100) : 0;
                const sign = diffPct > 0 ? '+' : '';
                const deltaCls = diffPct > 0 ? 'chart-delta--up' : (diffPct < 0 ? 'chart-delta--down' : '');
                headerRightHtml = `<div class="chart-card__pill ${deltaCls}"><span>${esc(String(categories[categories.length - 1]))}</span> <strong>${lastVal}</strong> <small>(${sign}${diffPct}%)</small></div>`;
            } else if (field === 'empresa') {
                const pendTotal = statusTotals['Pendiente'] || 0;
                const pendPct = Math.round((pendTotal / grandTotal) * 100);
                headerRightHtml = `<div class="chart-card__pill"><span>Total</span> <strong>${safeRecords.length.toLocaleString('es-PE')}</strong>${pendTotal > 0 ? ` <small>· ${pendPct}% pend.</small>` : ''}</div>`;
            } else if (isIntervalo) {
                const over24 = categories.reduce((acc, cat, idx) => acc + (getIntervalLowerHours(cat) >= 24 ? (rowTotals[idx] || 0) : 0), 0);
                if (over24 > 0) {
                    headerRightHtml = `<div class="chart-card__pill chart-delta--up"><span>&gt; 24h</span> <strong>${over24}</strong> <small>(${Math.round((over24 / grandTotal) * 100)}%)</small></div>`;
                }
            }

            return `
                <section class="chart-card" data-chart-field="${esc(field)}">
                    <div class="chart-card__header">
                        <div><h3>${esc(title)}</h3><p>${esc(description)}</p></div>
                        ${headerRightHtml}
                    </div>
                    <svg class="chart-card__svg" viewBox="0 0 ${W} ${H}" height="${Math.min(H, 340)}" role="group" aria-label="Gráfico: ${esc(title)}, ${safeRecords.length} casos">${svgContent}</svg>
                </section>
            `;
        }).join('');

        target.innerHTML = toolbarHtml + cardsHtml;
    }

    /**
     * Dibuja un gráfico de barras verticales agrupado sobre Canvas 2D
     */
    function drawVerticalGroupedBarChart(ctx, opts) {
        if (typeof window !== 'undefined' && window.ContractorReport && typeof window.ContractorReport.drawVerticalGroupedBarChart === 'function') {
            return window.ContractorReport.drawVerticalGroupedBarChart(ctx, opts);
        }

        const COLOR_EJECUCION = '#6cab5e';
        const COLOR_ASIGNADO = '#3c5a9f';
        const COLOR_PENDIENTE = '#e63946';
        const COLOR_LINEA = '#dfe5ef';
        const COLOR_TEXTO_MUTED = '#546377';

        const { x, y, width, height, title, categories, seriesData } = opts;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = COLOR_LINEA;
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, width, height);

        ctx.fillStyle = COLOR_ASIGNADO;
        ctx.font = 'bold 15px Inter, system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(title, x + 12, y + 22);

        const legendX = x + width - 220;
        ctx.fillStyle = COLOR_EJECUCION;
        ctx.fillRect(legendX, y + 12, 9, 9);
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 11px Inter, system-ui, sans-serif';
        ctx.fillText('En Ejecución', legendX + 13, y + 20);

        ctx.fillStyle = COLOR_ASIGNADO;
        ctx.fillRect(legendX + 82, y + 12, 9, 9);
        ctx.fillStyle = '#334155';
        ctx.fillText('Asignado', legendX + 95, y + 20);

        ctx.fillStyle = COLOR_PENDIENTE;
        ctx.fillRect(legendX + 150, y + 12, 9, 9);
        ctx.fillStyle = '#334155';
        ctx.fillText('Pendiente', legendX + 163, y + 20);

        if (!categories || categories.length === 0) {
            ctx.fillStyle = COLOR_TEXTO_MUTED;
            ctx.font = 'italic 11px Inter, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Sin datos disponibles', x + width / 2, y + height / 2);
            return;
        }

        const plotX = x + 24;
        const plotY = y + 36;
        const plotW = width - 30;
        const plotH = height - 68;

        let maxVal = 1;
        categories.forEach((cat, idx) => {
            const ejec = (seriesData && seriesData.ejecucion && seriesData.ejecucion[idx]) || 0;
            const asig = (seriesData && seriesData.asignado && seriesData.asignado[idx]) || 0;
            const pend = (seriesData && seriesData.pendiente && seriesData.pendiente[idx]) || 0;
            if (ejec > maxVal) maxVal = ejec;
            if (asig > maxVal) maxVal = asig;
            if (pend > maxVal) maxVal = pend;
        });

        const numTicks = 3;
        ctx.strokeStyle = '#f3f5fa';
        ctx.lineWidth = 1;
        for (let i = 0; i <= numTicks; i++) {
            const val = Math.round((maxVal * i) / numTicks);
            const gy = plotY + plotH - (plotH * i) / numTicks;
            ctx.beginPath();
            ctx.moveTo(plotX, gy);
            ctx.lineTo(plotX + plotW, gy);
            ctx.stroke();

            ctx.fillStyle = COLOR_TEXTO_MUTED;
            ctx.font = 'bold 11px Inter, system-ui, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText(String(val), plotX - 4, gy + 3);
        }

        const numGroups = categories.length;
        const groupW = plotW / Math.max(numGroups, 1);
        const barW = Math.max(4, Math.min(18, (groupW * 0.78) / 3));
        const barGap = 2;
        const totalBarsW = barW * 3 + barGap * 2;
        const catFontSize = '11px';

        categories.forEach((cat, idx) => {
            const ejecVal = (seriesData && seriesData.ejecucion && seriesData.ejecucion[idx]) || 0;
            const asigVal = (seriesData && seriesData.asignado && seriesData.asignado[idx]) || 0;
            const pendVal = (seriesData && seriesData.pendiente && seriesData.pendiente[idx]) || 0;

            const groupCenterX = plotX + (idx + 0.5) * groupW;
            const startX = groupCenterX - totalBarsW / 2;
            const barSpecs = [
                { val: ejecVal, color: COLOR_EJECUCION, x: startX },
                { val: asigVal, color: COLOR_ASIGNADO, x: startX + barW + barGap },
                { val: pendVal, color: COLOR_PENDIENTE, x: startX + (barW + barGap) * 2 }
            ];

            barSpecs.forEach(({ val, color, x: barX }) => {
                if (val > 0) {
                    const barH = (val / maxVal) * plotH;
                    const barY = plotY + plotH - barH;
                    ctx.fillStyle = color;
                    ctx.fillRect(barX, barY, barW, barH);
                    ctx.fillStyle = '#0f172a';
                    ctx.font = 'bold 10px system-ui, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText(String(val), barX + barW / 2, barY - 3);
                }
            });

            ctx.fillStyle = '#1e293b';
            ctx.font = `bold ${catFontSize} system-ui, sans-serif`;
            ctx.textAlign = 'center';
            const catLabel = String(cat);
            const truncatedCat = catLabel.length > 11 ? catLabel.slice(0, 9) + '…' : catLabel;
            ctx.fillText(truncatedCat, groupCenterX, plotY + plotH + 16);
        });
    }

    /**
     * Renderiza el lienzo de reporte de contratista completo en Canvas 2D
     */
    function renderContractorReportCanvas(summaryData, records, logoImg, options = {}) {
        if (typeof window !== 'undefined' && window.ContractorReport && typeof window.ContractorReport.renderContractorReportCanvas === 'function') {
            return window.ContractorReport.renderContractorReportCanvas(summaryData, records, logoImg, options);
        }
        if (typeof document === 'undefined') return null;

        const onlyCharts = !!(options && options.onlyCharts);
        const W = 760;
        const H = onlyCharts ? 618 : 836;
        const scale = 2;

        const canvas = document.createElement('canvas');
        canvas.width = W * scale;
        canvas.height = H * scale;

        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.scale(scale, scale);

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);

        return canvas;
    }

    return {
        summarizeDeadlineStatus,
        updateKpiCards,
        resolveChartStatusLabel,
        handleChartBarClick,
        handleLegendStateClick,
        setChartViewMode,
        toggleExpandAllFallas,
        computeNiceChartMax,
        renderModernCharts,
        drawVerticalGroupedBarChart,
        renderContractorReportCanvas
    };
}));
