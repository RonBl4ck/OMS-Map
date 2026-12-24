        // Carga modular en entornos Node / CommonJS
        if (typeof require === 'function') {
            try {
                if (typeof SupervisorService === 'undefined') {
                    const mod = require('./services/supervisorService.js');
                    if (typeof globalThis !== 'undefined') globalThis.SupervisorService = mod.SupervisorService || mod;
                }
                if (typeof ChartsManager === 'undefined') {
                    const mod = require('./components/chartsManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.ChartsManager = mod.ChartsManager || mod;
                }
                if (typeof ModalsManager === 'undefined') {
                    const mod = require('./components/modalsManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.ModalsManager = mod.ModalsManager || mod;
                }
                if (typeof DashboardManager === 'undefined') {
                    const mod = require('./components/dashboardManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.DashboardManager = mod.DashboardManager || mod;
                }
            } catch (e) {
                // Fallback para entornos VM aislados sin sistema de archivos
            }
        }

        // === 4 GRÁFICOS & KPIS TD OMS ESTILO PLUZ ===
        let tdFilterDia = null;
        let tdFilterAreas = new Set();
        if (typeof window !== 'undefined') window.tdFilterAreas = tdFilterAreas;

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

        function getFilteredTdOms(options) {
            const ignoreAreaFilter = Boolean(options && options.ignoreAreaFilter);
            const getActiveMultiSelection = (ctrl) => (!ctrl || (typeof ctrl.isAllSelected === 'function' && ctrl.isAllSelected()))
                ? []
                : (typeof ctrl.getSelected === 'function' ? ctrl.getSelected() : []);
            const selDias = getActiveMultiSelection(tdCtrlDia);
            const selIntervalos = getActiveMultiSelection(tdCtrlIntervalo);
            const selEmps = getActiveMultiSelection(tdCtrlEmpresa);
            const selFallas = getActiveMultiSelection(tdCtrlFalla);
            const selStates = getActiveMultiSelection(tdCtrlEstado);
            const distCtrl = (typeof tdCtrlDistrito !== 'undefined' && tdCtrlDistrito) ? tdCtrlDistrito : (typeof window !== 'undefined' ? window.tdCtrlDistrito : null);
            const selDistritos = getActiveMultiSelection(distCtrl);
            const estPluzCtrl = (typeof tdCtrlEstadoPluz !== 'undefined' && tdCtrlEstadoPluz) ? tdCtrlEstadoPluz : (typeof window !== 'undefined' ? window.tdCtrlEstadoPluz : null);
            const selEstPluz = getActiveMultiSelection(estPluzCtrl);
            const selCapasSed = (typeof tdCtrlCapaSed !== 'undefined' && tdCtrlCapaSed) ? tdCtrlCapaSed.getSelected() : (typeof window !== 'undefined' && window.tdCtrlCapaSed ? window.tdCtrlCapaSed.getSelected() : []);
            const chk7Modal = document.getElementById("chk7LlamadasModal");
            const only7Llamadas = chk7Modal ? chk7Modal.checked : false;
            const chkSedModal = document.getElementById("chkReincSedModal");
            const onlyReincSed = chkSedModal ? chkSedModal.checked : false;
            const chkSumModal = document.getElementById("chkReincSuminModal");
            const onlyReincSum = chkSumModal ? chkSumModal.checked : false;
            const isAdmin = typeof isCurrentUserAdmin === 'function' ? isCurrentUserAdmin() : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');
            const isOca = typeof isCurrentUserOca === 'function' ? isCurrentUserOca() : (typeof sessionStorage !== 'undefined' && String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca');
            const canViewEstadoPluz = isAdmin || isOca;
            const chkCritModal = document.getElementById("chkCriticaModal");
            const onlyCritModal = isAdmin && chkCritModal ? chkCritModal.checked : false;
            const chkImpModal = document.getElementById("chkImpSuminModal");
            const onlyImpModal = isAdmin && chkImpModal ? chkImpModal.checked : false;
            const chkQuantCrit = document.getElementById("checkFilterQuanticoCritico");
            const onlyQuanticoCritico = isAdmin && chkQuantCrit ? chkQuantCrit.checked : false;
            const chkOverdue = document.getElementById("checkFilterOverdue");
            const onlyOverdue = isAdmin && chkOverdue ? chkOverdue.checked : false;

            const hasEstPluzCtrl = Boolean((typeof tdCtrlEstadoPluz !== 'undefined' && tdCtrlEstadoPluz) || (typeof window !== 'undefined' && window.tdCtrlEstadoPluz));
            const hasCapaSedCtrl = Boolean((typeof tdCtrlCapaSed !== 'undefined' && tdCtrlCapaSed) || (typeof window !== 'undefined' && window.tdCtrlCapaSed));

            return tdOmsRecords.filter(r => {
                const numLlamadas = parseInt(r.llamadas || 0, 10) || 0;
                const matchLlamadas = !only7Llamadas || numLlamadas >= 7;
                const matchSed = !onlyReincSed || (r.sed_reincidente || r.sed_count > 2);
                const matchSum = !onlyReincSum || (r.suministro_reincidente || r.suministro_count >= 2);
                const matchCrit = !onlyCritModal || r.es_top_critica;
                const matchImp = !onlyImpModal || (isAdmin && Boolean(r.es_suministro_importante || (typeof isSuministroImportante === 'function' && isSuministroImportante(r.suministro))));
                const matchDia = matchesMultiSelection(r.dia, selDias) && (!tdFilterDia || r.dia === tdFilterDia);

                const itemEstPluz = r.estado_pluz || (typeof getTicketPluzStatus === 'function' ? getTicketPluzStatus(r.ticket) : 'SIN REGISTRO');
                const matchEstPluz = !canViewEstadoPluz || !hasEstPluzCtrl || matchesMultiSelection(itemEstPluz, selEstPluz);
                const matchCapaSed = !isAdmin || !hasCapaSedCtrl || (typeof recordMatchesSedLayers === 'function' ? recordMatchesSedLayers(r, selCapasSed) : true);

                let matchQuanticoCritico = true;
                if (onlyQuanticoCritico) {
                    const sup = typeof getSupervisorDataForTicket === 'function' ? getSupervisorDataForTicket(r.ticket) : null;
                    const cState = (sup && sup.latest) ? String(sup.latest.estadoCritico || sup.latest.estado || '').toUpperCase() : '';
                    matchQuanticoCritico = cState.includes('QUANT') || cState.includes('CRIT') || cState.includes('VENCID');
                }

                let matchOverdue = true;
                if (onlyOverdue) {
                    matchOverdue = (typeof isSupervisorLogOverdue === 'function') ? isSupervisorLogOverdue(r) : false;
                }

                const isAsignadoFueraFilter = Boolean(typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true);
                const matchAsignadoFuera = !isAsignadoFueraFilter || resolveChartStatusLabel(r) === 'Asignado por fuera';

                let matchAreaPoligono = true;
                if (!ignoreAreaFilter && tdFilterAreas && tdFilterAreas.size > 0) {
                    const areaPanel = (typeof window !== 'undefined' && window.AreaPolygonsPanel) ? window.AreaPolygonsPanel : null;
                    const recArea = (areaPanel && typeof areaPanel.resolveRecordArea === 'function')
                        ? areaPanel.resolveRecordArea(r)
                        : (r.area_poligono || 'Sin área');
                    matchAreaPoligono = tdFilterAreas.has(recArea);
                }

                return (
                    matchesMultiSelection(r.intervalo, selIntervalos) &&
                    matchesMultiSelection(r.empresa, selEmps) &&
                    matchesMultiSelection(r.falla, selFallas) &&
                    matchesMultiSelection(r.estado, selStates) &&
                    matchesMultiSelection(r.distrito, selDistritos) &&
                    matchAsignadoFuera &&
                    matchAreaPoligono &&
                    matchEstPluz &&
                    matchCapaSed &&
                    matchLlamadas &&
                    matchSed &&
                    matchSum &&
                    matchCrit &&
                    matchImp &&
                    matchDia &&
                    matchQuanticoCritico &&
                    matchOverdue
                );
            });
        }

        function handleChartBarClick(field, categoryValue, stateValue) {
            const isCtrlEmpresa = (field === 'empresa');
            const isCtrlFalla = (field === 'falla');
            const isCtrlIntervalo = (field === 'intervalo');
            const isDia = (field === 'dia');

            // Verificar si esta combinación exacta ya está activa
            const isAsignadoFuera = (stateValue === 'Asignado por fuera');
            const isAsignadoFueraActive = Boolean(typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true);
            const currStates = tdCtrlEstado ? tdCtrlEstado.getSelected() : [];
            const isStateActive = isAsignadoFuera
                ? (isAsignadoFueraActive && (!tdCtrlEstado || (currStates.length === 1 && currStates[0] === 'Pendiente')))
                : (!isAsignadoFueraActive && currStates.length === 1 && currStates[0] === stateValue);

            let isCategoryActive = false;
            if (isCtrlEmpresa && tdCtrlEmpresa) {
                const sel = tdCtrlEmpresa.getSelected();
                isCategoryActive = sel.length === 1 && sel[0] === categoryValue;
            } else if (isCtrlFalla && tdCtrlFalla) {
                const sel = tdCtrlFalla.getSelected();
                isCategoryActive = sel.length === 1 && sel[0] === categoryValue;
            } else if (isCtrlIntervalo && tdCtrlIntervalo) {
                const sel = tdCtrlIntervalo.getSelected();
                isCategoryActive = sel.length === 1 && sel[0] === categoryValue;
            } else if (isDia) {
                isCategoryActive = (tdFilterDia === categoryValue);
            }

            if (isCategoryActive && isStateActive) {
                // Toggle off: Si ya está seleccionado, limpiar filtros para restaurar todos los registros
                if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
                if (tdCtrlEmpresa) tdCtrlEmpresa.reset();
                if (tdCtrlFalla) tdCtrlFalla.reset();
                if (tdCtrlEstado) tdCtrlEstado.reset();
                tdFilterDia = null;
                if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
                if (tdCtrlDia) tdCtrlDia.reset();
            } else {
                // Opción B: Aplicar filtro combinado de Categoría + Estado
                if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
                if (tdCtrlEmpresa) tdCtrlEmpresa.reset();
                if (tdCtrlFalla) tdCtrlFalla.reset();
                tdFilterDia = null;

                if (isCtrlEmpresa && tdCtrlEmpresa) {
                    tdCtrlEmpresa.setSelected([categoryValue], false);
                } else if (isCtrlFalla && tdCtrlFalla) {
                    tdCtrlFalla.setSelected([categoryValue], false);
                } else if (isCtrlIntervalo && tdCtrlIntervalo) {
                    tdCtrlIntervalo.setSelected([categoryValue], false);
                } else if (isDia) {
                    tdFilterDia = categoryValue;
                    if (tdCtrlDia) tdCtrlDia.setSelected([categoryValue], false);
                }

                if (isAsignadoFuera) {
                    if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = true;
                    if (tdCtrlEstado) {
                        tdCtrlEstado.setSelected(['Pendiente'], false);
                    }
                } else {
                    if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
                    if (tdCtrlEstado && stateValue) {
                        tdCtrlEstado.setSelected([stateValue], false);
                    }
                }
            }

            if (typeof applyDashboardFilters === 'function') {
                applyDashboardFilters();
            } else {
                refreshDashboard();
            }
        }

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

        function updateKpiCards(records) {
            const summary = summarizeDeadlineStatus(records);
            const pct = value => summary.total ? `${(value / summary.total * 100).toFixed(1)}% del total` : '0% del total';

            document.getElementById("kpiTotalInc").innerText = summary.total.toLocaleString('es-PE');
            document.getElementById("kpiWithinDeadline").innerText = summary.within.toLocaleString('es-PE');
            document.getElementById("kpiWithinDeadlinePct").innerText = pct(summary.within);
            document.getElementById("kpiDeadlineWarning").innerText = summary.warning.toLocaleString('es-PE');
            document.getElementById("kpiDeadlineWarningPct").innerText = pct(summary.warning);
            document.getElementById("kpiDeadlineOverdue").innerText = summary.overdue.toLocaleString('es-PE');
            document.getElementById("kpiDeadlineOverduePct").innerText = pct(summary.overdue);
        }

        let tdChartViewMode = 'stacked';
        let tdExpandAllFallas = false;
        let tdLastChartRecords = [];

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

        function getChartSegmentTextColor(stateName, fillColor) {
            const hex = String(fillColor || '').toUpperCase();
            if (hex === '#FBC140' || String(stateName || '').toLowerCase().includes('fuera')) {
                return '#17213a';
            }
            return '#ffffff';
        }

        function handleChartLegendStateClick(stateValue) {
            if (!stateValue) return;
            const isAsignadoFuera = (stateValue === 'Asignado por fuera');
            const isAsignadoFueraActive = Boolean(typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true);
            const currStates = tdCtrlEstado ? tdCtrlEstado.getSelected() : [];
            const isAlreadyActive = isAsignadoFuera
                ? (isAsignadoFueraActive && (!tdCtrlEstado || (currStates.length === 1 && currStates[0] === 'Pendiente')))
                : (!isAsignadoFueraActive && currStates.length === 1 && currStates[0] === stateValue);

            if (isAlreadyActive) {
                if (tdCtrlEstado) tdCtrlEstado.reset();
                if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
            } else if (isAsignadoFuera) {
                if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = true;
                if (tdCtrlEstado) tdCtrlEstado.setSelected(['Pendiente'], false);
            } else {
                if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
                if (tdCtrlEstado) tdCtrlEstado.setSelected([stateValue], false);
            }

            if (typeof applyDashboardFilters === 'function') {
                applyDashboardFilters();
            } else {
                refreshDashboard();
            }
        }

        function renderModernCharts(records) {
            const target = document.getElementById("tdOmsCharts");
            if (!target) return;

            const safeRecords = Array.isArray(records) ? records : [];
            tdLastChartRecords = safeRecords;

            const chartDefs = [
                ['Carga por contratista', 'empresa', true, 'Distribución apilada por empresa ejecutora'],
                ['Composición por tipo de falla', 'falla', true, 'Volumen operativo apilado por naturaleza de la falla'],
                ['Antigüedad de los casos', 'intervalo', false, 'Distribución por intervalo transcurrido'],
                ['Evolución diaria', 'dia', false, 'Comportamiento diario de incidencias en el periodo visible']
            ];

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
            const isStacked = (tdChartViewMode !== 'grouped');

            const activeStates = tdCtrlEstado ? tdCtrlEstado.getSelected() : [];
            const isAsignadoFueraActive = Boolean(typeof window !== 'undefined' && window.tdFilterAsignadoPorFuera === true);

            const sharedLegendHtml = allStates.map((st) => {
                const isSelected = (st === 'Asignado por fuera')
                    ? isAsignadoFueraActive
                    : (!isAsignadoFueraActive && activeStates.length === 1 && activeStates[0] === st);
                const statusCls = (typeof getOmsStatusClass === 'function')
                    ? getOmsStatusClass(st)
                    : ((typeof DomUtils !== 'undefined' && typeof DomUtils.getOmsStatusClass === 'function') ? DomUtils.getOmsStatusClass(st) : 'otros');
                const legendMod = (st === 'Asignado por fuera') ? 'asignado_fuera' : statusCls;
                return `
                    <button type="button" class="chart-legend-item${isSelected ? ' is-selected' : ''}" data-legend-state="${escapeHtml(st)}" aria-pressed="${isSelected ? 'true' : 'false'}">
                        <span class="legend-color legend-color--${escapeHtml(legendMod)}"></span>
                        <span>${escapeHtml(st)}</span>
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
                const sortFn = (field === 'intervalo') ? sortIntervals : (field === 'dia' ? ((a, b) => sortDias(a, b, safeRecords)) : (a, b) => String(a).localeCompare(String(b), 'es'));
                let categories = [...new Set(safeRecords.map(r => r[field]))].filter(v => v !== undefined && v !== null && String(v).trim() !== '').sort(sortFn);
                if (!categories.length) {
                    return `<section class="chart-card"><div class="chart-card__header"><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div></div><p class="chart-card__empty">Sin registros para los filtros seleccionados.</p></section>`;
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

                if (isHorizontal) {
                    categories.sort((a, b) => (categoryTotals[b] - categoryTotals[a]) || String(a).localeCompare(String(b), 'es'));
                }

                let hiddenFallasCount = 0;
                const totalCategoriesCount = categories.length;
                const OTHER_ROW_KEY = '__OTRAS_FALLAS__';
                if (field === 'falla' && categories.length > 7 && !tdExpandAllFallas) {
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

                    for (let tick = 1; tick <= 4; tick++) {
                        const xTick = leftMargin + (plotW * tick) / 4;
                        svgContent += `<line x1="${xTick}" y1="${topMargin}" x2="${xTick}" y2="${H - bottomMargin}" stroke="var(--border-subtle, #edf0f5)" stroke-dasharray="2 3"/>`;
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

                            svgContent += `<rect x="${leftMargin}" y="${y}" width="${plotW}" height="${barH}" fill="var(--surface-subtle, #f1f5f9)" rx="4" ry="4"/>`;

                            series.forEach((s) => {
                                const val = s.values[cIdx] || 0;
                                if (val <= 0) return;
                                const rawSegW = (val / maxVal) * plotW;
                                const segW = Math.max(2, rawSegW - segGap);
                                const color = getOmsStatusColor(s.name);
                                const txtColor = getChartSegmentTextColor(s.name, color);
                                const extraAttrs = isOtherRow
                                    ? `data-expand-fallas="true"`
                                    : `data-field="${escapeHtml(field)}" data-value="${escapeHtml(String(cat))}" data-state="${escapeHtml(s.name)}"`;
                                const actionHint = isOtherRow ? 'Clic para ver todas las fallas' : 'Clic para filtrar';

                                svgContent += `<rect class="chart-bar-interactive${isOtherRow ? ' chart-bar-expand' : ''}" ${extraAttrs} data-category-label="${escapeHtml(displayLabel)}" data-total="${totalVal}" data-val="${val}" data-breakdown="${escapeHtml(breakdown)}" x="${accX}" y="${y}" width="${segW}" height="${barH}" fill="${color}" rx="4" ry="4" tabindex="0" role="button" aria-label="${escapeHtml(displayLabel)}, ${escapeHtml(s.name)}: ${val} de ${totalVal} casos. ${actionHint}."></rect>`;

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
                                const color = getOmsStatusColor(s.name);
                                const extraAttrs = isOtherRow
                                    ? `data-expand-fallas="true"`
                                    : `data-field="${escapeHtml(field)}" data-value="${escapeHtml(String(cat))}" data-state="${escapeHtml(s.name)}"`;
                                svgContent += `<rect class="chart-bar-interactive${isOtherRow ? ' chart-bar-expand' : ''}" ${extraAttrs} data-category-label="${escapeHtml(displayLabel)}" data-total="${totalVal}" data-val="${val}" data-breakdown="${escapeHtml(breakdown)}" x="${leftMargin}" y="${y}" width="${Math.max(2, barW)}" height="${Math.max(2, barH - 1)}" fill="${color}" rx="4" ry="4" tabindex="0" role="button" aria-label="${escapeHtml(displayLabel)}, ${escapeHtml(s.name)}: ${val} casos. Clic para filtrar."></rect>`;
                                svgContent += `<text x="${leftMargin + barW + 4}" y="${y + barH - 1}" font-size="11" font-weight="700" fill="var(--ink-primary, #17213a)">${val}</text>`;
                            });
                        }

                        const truncated = displayLabel.length > 16 ? displayLabel.substring(0, 14) + '…' : displayLabel;
                        svgContent += `<text class="chart-cat-label${isOtherRow ? ' chart-cat-label--other' : ''}" x="${leftMargin - 8}" y="${rowCenterY + 4}" text-anchor="end" font-size="12" font-weight="700" fill="${isOtherRow ? 'var(--pluz-blue, #3c5a9f)' : 'var(--ink-secondary, #475569)'}">${escapeHtml(truncated)}</text>`;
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
                        svgContent += `<line x1="${leftMargin}" y1="${y}" x2="${W - rightMargin}" y2="${y}" stroke="${tick === 0 ? 'var(--border-strong, #cbd5e1)' : 'var(--border-subtle, #edf0f5)'}" stroke-dasharray="${tick === 0 ? '' : '3 3'}"/><text x="${leftMargin - 6}" y="${y + 4}" text-anchor="end" font-size="11" font-weight="600" fill="var(--ink-muted, #546377)">${val}</text>`;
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
                                const color = getOmsStatusColor(s.name);
                                const txtColor = getChartSegmentTextColor(s.name, color);

                                svgContent += `<rect class="chart-bar-interactive" data-field="${escapeHtml(field)}" data-value="${escapeHtml(String(cat))}" data-state="${escapeHtml(s.name)}" data-category-label="${escapeHtml(String(cat))}" data-total="${totalVal}" data-val="${val}" data-breakdown="${escapeHtml(breakdown)}" x="${x}" y="${y}" width="${barW}" height="${segH}" fill="${color}" rx="4" ry="4" tabindex="0" role="button" aria-label="${escapeHtml(cat)}, ${escapeHtml(s.name)}: ${val} de ${totalVal} casos. Clic para filtrar."></rect>`;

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
                                const color = getOmsStatusColor(s.name);
                                svgContent += `<rect class="chart-bar-interactive" data-field="${escapeHtml(field)}" data-value="${escapeHtml(String(cat))}" data-state="${escapeHtml(s.name)}" data-category-label="${escapeHtml(String(cat))}" data-total="${totalVal}" data-val="${val}" data-breakdown="${escapeHtml(breakdown)}" x="${x}" y="${y}" width="${Math.max(2, barW - 1)}" height="${barH}" fill="${color}" rx="4" ry="4" tabindex="0" role="button" aria-label="${escapeHtml(cat)}, ${escapeHtml(s.name)}: ${val} casos. Clic para filtrar."></rect>`;
                                svgContent += `<text x="${x + barW / 2}" y="${Math.max(12, y - 5)}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink-primary, #17213a)">${val}</text>`;
                            });
                        }

                        svgContent += `<text x="${colCenterX}" y="${topMargin + plotH + 18}" text-anchor="middle" font-size="${catFontSize}" font-weight="700" fill="var(--ink-secondary, #475569)">${escapeHtml(String(cat))}</text>`;
                    });
                }

                let headerRightHtml = '';
                if (field === 'falla' && totalCategoriesCount > 7) {
                    headerRightHtml = `<button type="button" class="chart-card__action-btn" data-expand-fallas="true">${tdExpandAllFallas ? 'Mostrar Top 6' : `Ver todas (${totalCategoriesCount})`}</button>`;
                } else if (isDia && categories.length >= 2) {
                    const lastVal = rowTotals[rowTotals.length - 1] || 0;
                    const prevVal = rowTotals[rowTotals.length - 2] || 0;
                    const diffPct = prevVal > 0 ? Math.round(((lastVal - prevVal) / prevVal) * 100) : 0;
                    const sign = diffPct > 0 ? '+' : '';
                    const deltaCls = diffPct > 0 ? 'chart-delta--up' : (diffPct < 0 ? 'chart-delta--down' : '');
                    headerRightHtml = `<div class="chart-card__pill ${deltaCls}"><span>${escapeHtml(String(categories[categories.length - 1]))}</span> <strong>${lastVal}</strong> <small>(${sign}${diffPct}%)</small></div>`;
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
                    <section class="chart-card" data-chart-field="${escapeHtml(field)}">
                        <div class="chart-card__header">
                            <div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div>
                            ${headerRightHtml}
                        </div>
                        <svg class="chart-card__svg" viewBox="0 0 ${W} ${H}" height="${Math.min(H, 340)}" role="group" aria-label="Gráfico: ${escapeHtml(title)}, ${safeRecords.length} casos">${svgContent}</svg>
                    </section>
                `;
            }).join('');

            target.innerHTML = toolbarHtml + cardsHtml;
        }

        let currentSortCol = null;
        let currentSortDir = 'asc';

        // Convierte fechas de la fuente (DD/MM/AAAA HH:MM:SS o AAAA-MM-DD HH:MM:SS)
        // a un valor cronológico, sin depender del orden lexicográfico del texto.
        function parseTdOmsDate(value) {
            if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();

            const text = String(value || '').trim();
            let match = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?)?$/);
            if (match) {
                const year = Number(match[3].length === 2 ? `20${match[3]}` : match[3]);
                return new Date(year, Number(match[2]) - 1, Number(match[1]), Number(match[4] || 0), Number(match[5] || 0), Number(match[6] || 0)).getTime();
            }

            match = text.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?)?$/);
            if (match) {
                return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] || 0), Number(match[5] || 0), Number(match[6] || 0)).getTime();
            }

            const fallback = new Date(text).getTime();
            return Number.isNaN(fallback) ? null : fallback;
        }

        function formatShortDate(value) {
            if (!value || value === 'N/A' || value === 'Sin dato') return 'N/A';
            const text = String(value).trim();
            let match = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
            if (match) {
                const d = match[1].padStart(2, '0');
                const m = match[2].padStart(2, '0');
                if (match[4] !== undefined) {
                    const hh = match[4].padStart(2, '0');
                    const mm = match[5] || '00';
                    return `${d}/${m} ${hh}:${mm}`;
                }
                return `${d}/${m}`;
            }
            match = text.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
            if (match) {
                const d = match[3].padStart(2, '0');
                const m = match[2].padStart(2, '0');
                if (match[4] !== undefined) {
                    const hh = match[4].padStart(2, '0');
                    const mm = match[5] || '00';
                    return `${d}/${m} ${hh}:${mm}`;
                }
                return `${d}/${m}`;
            }
            return text;
        }

        function formatForDateTimeLocal(val) {
            if (!val) return '';
            const ts = parseTdOmsDate(val);
            if (!ts) return '';
            const d = new Date(ts);
            const pad = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        }

        function isSupervisorLogOverdue(record) {
            if (!record) return false;
            const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(record.ticket) : null;
            const latest = supData ? supData.latest : null;
            if (!latest || !latest.finEstimado) return false;

            const opEst = String(latest.estadoOperativo || latest.estado || '').toUpperCase();
            const omsEst = String(record.estado || '').toUpperCase();

            const isDone = opEst.includes('C. CAMPO') || opEst.includes('CAMPO') || opEst.includes('EJECUTAD') || 
                           opEst.includes('FINALIZ') || opEst.includes('CERRAD') || opEst.includes('RESTABL') ||
                           omsEst.includes('EJECUTAD') || omsEst.includes('FINALIZ') || omsEst.includes('CERRAD') || omsEst.includes('RESTABL');
            if (isDone) return false;

            const finTimestamp = parseTdOmsDate(latest.finEstimado);
            if (!finTimestamp) return false;

            return Date.now() > finTimestamp;
        }

        function getSupervisorFinEstimadoInfo(record) {
            if (!record) return null;
            const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(record.ticket) : null;
            const latest = supData ? supData.latest : null;
            if (!latest || !latest.finEstimado) return null;

            const opEst = String(latest.estadoOperativo || latest.estado || '').toUpperCase();
            const omsEst = String(record.estado || '').toUpperCase();
            const isDone = opEst.includes('C. CAMPO') || opEst.includes('CAMPO') || opEst.includes('EJECUTAD') || 
                           opEst.includes('FINALIZ') || opEst.includes('CERRAD') || opEst.includes('RESTABL') ||
                           omsEst.includes('EJECUTAD') || omsEst.includes('FINALIZ') || omsEst.includes('CERRAD') || omsEst.includes('RESTABL');

            const finTimestamp = parseTdOmsDate(latest.finEstimado);
            if (!finTimestamp) return null;

            const isOverdue = !isDone && (Date.now() > finTimestamp);
            const diffMs = Math.abs(Date.now() - finTimestamp);
            const diffMins = Math.floor(diffMs / 60000);
            const hours = Math.floor(diffMins / 60);
            const mins = diffMins % 60;
            const timeLabel = hours > 0 ? `+${hours}h ${mins}m` : `+${diffMins}m`;

            const d = new Date(finTimestamp);
            const pad = n => String(n).padStart(2, '0');
            const shortTime = `${pad(d.getHours())}:${pad(d.getMinutes())}`;

            return {
                finEstimadoRaw: latest.finEstimado,
                finTimestamp,
                isDone,
                isOverdue,
                timeLabel,
                shortTime,
                fullLabel: `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${shortTime}`
            };
        }

        function sortTdOmsTable(key) {
            if (currentSortCol === key) {
                currentSortDir = currentSortDir === 'asc' ? 'desc' : 'asc';
            } else {
                currentSortCol = key;
                currentSortDir = 'asc';
            }
            renderTdOmsTable(getFilteredTdOms());
        }

        function updateTableSortHeaderIcons() {
            const tableHeaders = document.querySelectorAll("#tdOmsTable th[data-sort]");
            tableHeaders.forEach(th => {
                const key = th.getAttribute("data-sort");
                const label = th.getAttribute("data-short-label") || th.getAttribute("data-label");
                const target = th.querySelector('.td-sort-btn') || th;
                if (key === currentSortCol) {
                    const icon = currentSortDir === 'asc' ? '▲' : '▼';
                    th.setAttribute('aria-sort', currentSortDir === 'asc' ? 'ascending' : 'descending');
                    target.innerHTML = `${label} <span class="td-sort-icon td-sort-icon--active" aria-hidden="true">${icon}</span>`;
                } else {
                    th.setAttribute('aria-sort', 'none');
                    target.innerHTML = `${label} <span class="td-sort-icon" aria-hidden="true">↕</span>`;
                }
            });
        }

        function renderTdOmsTable(records) {
            const tableBody = document.getElementById("tdOmsTableBody");
            const countEl = document.getElementById("tableCasesCount");
            const filterInput = document.getElementById("inputFilterTable");
            const query = filterInput ? filterInput.value.trim().toLowerCase() : "";
            const isPluz = typeof isCurrentUserAdmin === 'function' && isCurrentUserAdmin();
            const isOca = typeof isCurrentUserOca === 'function' ? isCurrentUserOca() : (typeof sessionStorage !== 'undefined' && String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca');
            const showPluzOpCol = isPluz || isOca;
            const contrSvc = (typeof window !== 'undefined' && window.ContractorSupervisionService)
                ? window.ContractorSupervisionService
                : (typeof ContractorSupervisionService !== 'undefined' ? ContractorSupervisionService : null);
            const isContractorSup = !isOca && Boolean(contrSvc && typeof contrSvc.canEditContractorSupervision === 'function' && contrSvc.canEditContractorSupervision());

            const thSupOp = document.getElementById("thSupervisorOperativoCol");
            const thSupCrit = document.getElementById("thSupervisorCriticoCol");
            const thContractorSup = document.getElementById("thContractorSupCol");
            const lblFilterQC = document.getElementById("lblFilterQuanticoCritico");
            const lblFilterOverdue = document.getElementById("lblFilterOverdue");

            if (thSupOp) thSupOp.hidden = !showPluzOpCol;
            if (thSupCrit) thSupCrit.hidden = !isPluz;
            if (thContractorSup) thContractorSup.hidden = !isContractorSup;
            if (lblFilterQC) lblFilterQC.style.display = isPluz ? "inline-flex" : "none";
            if (lblFilterOverdue) lblFilterOverdue.style.display = isPluz ? "inline-flex" : "none";

            if (!tableBody) return;

            let filtered = records;
            if (query) {
                filtered = records.filter(r => {
                    const baseMatch = String(r.ticket || '').toLowerCase().includes(query) ||
                        String(r.estado || '').toLowerCase().includes(query) ||
                        String(r.empresa || '').toLowerCase().includes(query) ||
                        String(r.falla || '').toLowerCase().includes(query) ||
                        String(r.intervalo || '').toLowerCase().includes(query) ||
                        String(r.dia || '').toLowerCase().includes(query) ||
                        String(r.sed || '').toLowerCase().includes(query) ||
                        String(r.alimentador || '').toLowerCase().includes(query) ||
                        String(r.afectacion || '').toLowerCase().includes(query) ||
                        String(r.llamadas || '').toLowerCase().includes(query) ||
                        String(r.odm || '').toLowerCase().includes(query) ||
                        String(r.hora_inicio || r.fecha_inicio || '').toLowerCase().includes(query);
                    if (baseMatch) return true;
                    if (showPluzOpCol) {
                        if (isPluz && String(r.tecnico_fsm || '').toLowerCase().includes(query)) return true;
                        const itemEstPluz = r.estado_pluz || (typeof getTicketPluzStatus === 'function' ? getTicketPluzStatus(r.ticket) : 'SIN REGISTRO');
                        if (String(itemEstPluz || '').toLowerCase().includes(query)) return true;
                        if (isPluz && typeof getSupervisorDataForTicket === 'function') {
                            const sup = getSupervisorDataForTicket(r.ticket);
                            if (sup && sup.latest) {
                                return String(sup.latest.estadoOperativo || sup.latest.estado || '').toLowerCase().includes(query) ||
                                       String(sup.latest.detalleOperativo || sup.latest.detalle || '').toLowerCase().includes(query) ||
                                       String(sup.latest.estadoCritico || '').toLowerCase().includes(query) ||
                                       String(sup.latest.detalleCritico || '').toLowerCase().includes(query);
                            }
                        }
                    }
                    return false;
                });
            }

            if (currentSortCol) {
                const mult = currentSortDir === 'desc' ? -1 : 1;
                filtered = [...filtered].sort((a, b) => {
                    let valA = a[currentSortCol];
                    let valB = b[currentSortCol];

                    if (currentSortCol === 'supervisorOperativo' || currentSortCol === 'supervisor') {
                        const supA = typeof getSupervisorDataForTicket === 'function' ? getSupervisorDataForTicket(a.ticket) : null;
                        const supB = typeof getSupervisorDataForTicket === 'function' ? getSupervisorDataForTicket(b.ticket) : null;
                        valA = (supA && supA.latest) ? (supA.latest.estadoOperativo || supA.latest.estado || '') : '';
                        valB = (supB && supB.latest) ? (supB.latest.estadoOperativo || supB.latest.estado || '') : '';
                    } else if (currentSortCol === 'supervisorCritico') {
                        const supA = typeof getSupervisorDataForTicket === 'function' ? getSupervisorDataForTicket(a.ticket) : null;
                        const supB = typeof getSupervisorDataForTicket === 'function' ? getSupervisorDataForTicket(b.ticket) : null;
                        valA = (supA && supA.latest) ? (supA.latest.estadoCritico || '') : '';
                        valB = (supB && supB.latest) ? (supB.latest.estadoCritico || '') : '';
                    } else if (currentSortCol === 'contractorSup') {
                        const cA = typeof getContractorDataForTicket === 'function' ? getContractorDataForTicket(a.ticket) : null;
                        const cB = typeof getContractorDataForTicket === 'function' ? getContractorDataForTicket(b.ticket) : null;
                        valA = (cA && cA.latest) ? (cA.latest.estado || '') : '';
                        valB = (cB && cB.latest) ? (cB.latest.estado || '') : '';
                    } else if (currentSortCol === 'hora_inicio') {
                        valA = a.hora_inicio || a.fecha_inicio || '';
                        valB = b.hora_inicio || b.fecha_inicio || '';

                        const dateA = parseTdOmsDate(valA);
                        const dateB = parseTdOmsDate(valB);
                        if (dateA !== null && dateB !== null) return (dateA - dateB) * mult;
                        if (dateA !== null) return -1 * mult;
                        if (dateB !== null) return 1 * mult;
                    } else if (currentSortCol === 'latitud') {
                        valA = a.latitud !== undefined && a.latitud !== null ? a.latitud : (a.lat !== undefined ? a.lat : '');
                        valB = b.latitud !== undefined && b.latitud !== null ? b.latitud : (b.lat !== undefined ? b.lat : '');
                    } else if (currentSortCol === 'longitud') {
                        valA = a.longitud !== undefined && a.longitud !== null ? a.longitud : (a.lon !== undefined ? a.lon : '');
                        valB = b.longitud !== undefined && b.longitud !== null ? b.longitud : (b.lon !== undefined ? b.lon : '');
                    }

                    if (valA === undefined || valA === null) valA = '';
                    if (valB === undefined || valB === null) valB = '';

                    const numA = Number(valA);
                    const numB = Number(valB);
                    if (!isNaN(numA) && !isNaN(numB) && String(valA).trim() !== '' && String(valB).trim() !== '') {
                        return (numA - numB) * mult;
                    }

                    return String(valA).localeCompare(String(valB), 'es', { numeric: true, sensitivity: 'base' }) * mult;
                });
            }

            updateTableSortHeaderIcons();

            if (countEl) countEl.innerText = filtered.length;

            if (filtered.length === 0) {
                const emptyMsg = query ? "No hay casos pendientes que coincidan con la búsqueda." : "No hay casos pendientes.";
                const colSpanCount = isPluz ? 13 : ((isOca || isContractorSup) ? 12 : 11);
                tableBody.innerHTML = `<tr><td colspan="${colSpanCount}" class="td-empty-cell">${emptyMsg}</td></tr>`;
                return;
            }

            tableBody.innerHTML = filtered.map((r) => {
                const stateClass = getOmsStatusClass(r.estado);

                const overdueInfo = (isPluz && typeof getSupervisorFinEstimadoInfo === 'function') ? getSupervisorFinEstimadoInfo(r) : null;
                const isOverdue = !!(overdueInfo && overdueInfo.isOverdue);
                let hasFsmMismatch = false;
                let fsmMismatchNoteHtml = '';
                const contrSvc = (typeof window !== 'undefined' && window.ContractorSupervisionService)
                    ? window.ContractorSupervisionService
                    : (typeof ContractorSupervisionService !== 'undefined' ? ContractorSupervisionService : null);
                if (isContractorSup && contrSvc && typeof contrSvc.evaluateFsmTechnicianDiscrepancy === 'function') {
                    const contrData = (typeof contrSvc.getContractorDataForTicket === 'function')
                        ? contrSvc.getContractorDataForTicket(r.ticket)
                        : null;
                    const contrLatestTecnico = (contrData && contrData.latest && contrData.latest.tecnico) ? contrData.latest.tecnico : '';
                    const discrepancy = contrSvc.evaluateFsmTechnicianDiscrepancy(r.ticket, contrLatestTecnico, r);
                    if (discrepancy && discrepancy.hasDiscrepancy) {
                        hasFsmMismatch = true;
                        fsmMismatchNoteHtml = `<div class="td-fsm-mismatch-note" title="Técnico en SAP/FSM distinto al asignado en sistema">⚠️ FSM: ${escapeHtml(discrepancy.fsmTecnico)}</div>`;
                    }
                }
                const rowClasses = [];
                if (isOverdue) rowClasses.push("row-sup-overdue");
                if (hasFsmMismatch) rowClasses.push("row-fsm-tech-mismatch");
                const rowClass = rowClasses.join(" ");
                const horaIni = r.hora_inicio || r.fecha_inicio || 'N/A';
                const horaIniShort = formatShortDate(horaIni);
                const latVal = r.latitud !== undefined && r.latitud !== null ? r.latitud : (r.lat !== undefined ? r.lat : 'N/A');
                const lonVal = r.longitud !== undefined && r.longitud !== null ? r.longitud : (r.lon !== undefined ? r.lon : 'N/A');

                let rawOdm = String(r.odm || '').trim();
                let odmCellHtml = (!rawOdm || rawOdm === 'N/A' || rawOdm === 'Sin dato' || rawOdm === '0' || rawOdm === '0.0') ? '' : escapeHtml(rawOdm);

                let supOperativoTdHtml = '';
                let supCriticoTdHtml = '';
                let contractorSupTdHtml = '';
                if (isPluz) {
                    const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(r.ticket) : null;
                    const contractorIndicatorHtml = (window.ContractorSupervisionService && typeof window.ContractorSupervisionService.renderPluzContractorIndicatorHtml === 'function')
                        ? window.ContractorSupervisionService.renderPluzContractorIndicatorHtml(r.ticket)
                        : '';
                    if (supData && supData.latest) {
                        const supLatest = supData.latest;
                        const countHist = (supData.history && Array.isArray(supData.history)) ? supData.history.length : 1;
                        
                        // 1. Columna Estado (PLUZ)
                        const opEstado = supLatest.estadoOperativo || supLatest.estado || 'PENDIENTE';
                        const opDetalle = supLatest.detalleOperativo || supLatest.detalle || '';
                        const opJc = supLatest.jefeCuadrilla || '';
                        const opJcPhone = (opJc && typeof OperaLogService !== 'undefined' && typeof OperaLogService.getPhoneForJc === 'function')
                            ? OperaLogService.getPhoneForJc(opJc, r.empresa || supLatest.empresa || '')
                            : null;
                        const opBadgeClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass(opEstado) : 'sup-status-generic';
                        const opSnippet = opDetalle ? escapeHtml(opDetalle.length > 40 ? opDetalle.slice(0, 37) + '...' : opDetalle) : '';

                        supOperativoTdHtml = `
                            <td data-label="Estado (PLUZ)" class="td-cell-sup">
                                <div class="sup-cell-top">
                                    <span class="sup-status-badge ${opBadgeClass}">${escapeHtml(opEstado)}</span>
                                    ${contractorIndicatorHtml}
                                    <button type="button" class="btn-sup-action" onclick="openSupervisorModal('${escapeHtml(r.ticket)}')" title="Historial (${countHist}) - Clic para actualizar" aria-label="Actualizar estado operativo">
                                        🔄
                                    </button>
                                </div>
                                ${opJc ? `<div class="sup-cell-jc">JC: ${escapeHtml(opJc)}</div>` : ''}
                                ${opJcPhone ? `<div class="sup-cell-jc-phone"><span>📞 ${escapeHtml(opJcPhone.display)}</span><button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${escapeHtml(opJcPhone.digits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button></div>` : ''}
                                ${overdueInfo ? (
                                    overdueInfo.isOverdue ? `
                                        <div class="sup-eta-tag overdue" title="Fin estimado: ${escapeHtml(overdueInfo.fullLabel)} (vencido hace ${escapeHtml(overdueInfo.timeLabel)})">
                                            <span>⚠️</span>
                                            <span>VENCIDO (${escapeHtml(overdueInfo.timeLabel)})</span>
                                        </div>
                                    ` : (!overdueInfo.isDone ? `
                                        <div class="sup-eta-tag pending" title="Fin estimado: ${escapeHtml(overdueInfo.fullLabel)}">
                                            <span>⏱️</span>
                                            <span>Fin: ${escapeHtml(overdueInfo.shortTime)}</span>
                                        </div>
                                    ` : '')
                                ) : ''}
                                ${opSnippet ? `<div class="sup-cell-snippet" title="${escapeHtml(opDetalle)}">"${opSnippet}"</div>` : ''}
                            </td>
                        `;

                        // 2. Columna Criticidad
                        const critEstado = supLatest.estadoCritico || '';
                        const rawCritDetalle = String(supLatest.detalleCritico || '').trim();
                        const isNaCritDetalle = !rawCritDetalle || /^n\/?a$/i.test(rawCritDetalle) || rawCritDetalle === '-';
                        const critBadgeClass = (typeof getCriticoBadgeClass === 'function') ? getCriticoBadgeClass(critEstado) : 'sup-status-normal';
                        const critSnippet = !isNaCritDetalle ? escapeHtml(rawCritDetalle.length > 40 ? rawCritDetalle.slice(0, 37) + '...' : rawCritDetalle) : '';

                        supCriticoTdHtml = `
                            <td data-label="Criticidad (PLUZ)" class="td-cell-crit">
                                ${critEstado ? `
                                    <div class="sup-cell-crit-wrap">
                                        <span class="sup-status-badge ${critBadgeClass}">${escapeHtml(critEstado)}</span>
                                    </div>
                                    ${critSnippet ? `<div class="sup-cell-crit-snippet" title="${escapeHtml(rawCritDetalle)}">"${critSnippet}"</div>` : ''}
                                ` : `
                                    <span class="sup-cell-muted">NORMAL</span>
                                `}
                            </td>
                        `;
                    } else {
                        supOperativoTdHtml = `
                            <td data-label="Estado (PLUZ)" class="td-cell-sup">
                                <div class="sup-cell-top">
                                    <button type="button" class="btn-sup-new" onclick="openSupervisorModal('${escapeHtml(r.ticket)}')" title="Registrar novedad de supervisión PLUZ">
                                        ➕ Registrar
                                    </button>
                                    ${contractorIndicatorHtml}
                                </div>
                            </td>
                        `;
                        supCriticoTdHtml = `
                            <td data-label="Criticidad (PLUZ)" class="td-cell-crit">
                                <span class="sup-cell-muted">--</span>
                            </td>
                        `;
                    }
                } else if (isOca) {
                    const opEstado = r.estado_pluz || (typeof getTicketPluzStatus === 'function' ? getTicketPluzStatus(r.ticket) : 'SIN REGISTRO');
                    const hasEstadoPluz = opEstado && opEstado !== 'SIN REGISTRO';
                    const opBadgeClass = hasEstadoPluz && typeof getSupervisorBadgeClass === 'function' ? getSupervisorBadgeClass(opEstado) : 'sup-status-generic';
                    const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(r.ticket) : null;
                    const opJc = (supData && supData.latest && supData.latest.jefeCuadrilla) ? supData.latest.jefeCuadrilla : '';
                    supOperativoTdHtml = `
                        <td data-label="Estado (PLUZ)" class="td-cell-sup">
                            ${hasEstadoPluz ? `
                                <div class="sup-cell-top">
                                    <span class="sup-status-badge ${opBadgeClass}">${escapeHtml(opEstado)}</span>
                                </div>
                                ${opJc ? `<div class="sup-cell-jc">JC: ${escapeHtml(opJc)}</div>` : ''}
                            ` : `<span class="sup-cell-muted">SIN REGISTRO</span>`}
                        </td>
                    `;
                } else if (isContractorSup && window.ContractorSupervisionService && typeof window.ContractorSupervisionService.renderContractorTableCellHtml === 'function') {
                    contractorSupTdHtml = window.ContractorSupervisionService.renderContractorTableCellHtml(r);
                    if (fsmMismatchNoteHtml && contractorSupTdHtml) {
                        contractorSupTdHtml = contractorSupTdHtml.replace(/<\/td>\s*$/i, `${fsmMismatchNoteHtml}</td>`);
                    }
                }

                const hasReincidente = Boolean(r.suministro_reincidente || (r.suministro_count >= 2));
                const hasImportante = Boolean(isPluz && r.es_suministro_importante);
                const ticketAlertsHtml = (hasReincidente || hasImportante) ? `
                                <div class="ticket-cell-badges">
                                    ${hasReincidente ? `
                                        <button type="button" class="btn-ticket-reinc" onclick="event.stopPropagation(); openSuministroHistoryModal('${escapeHtml(r.ticket)}')" title="⚠️ Suministro Reincidente: ${escapeHtml(r.suministro_count)} fallas (${escapeHtml(r.suministro_ventana_dias || 7)}D). Clic para ver historial de notas">⚠️ x${escapeHtml(r.suministro_count)}</button>
                                    ` : ''}
                                    ${hasImportante ? `
                                        <span class="badge-suministro-importante" title="🔴 Suministro Importante: ${escapeHtml(r.suministro_importante_titular || 'CLIENTE IMPORTANTE')}">🔴 IMP</span>
                                    ` : ''}
                                </div>` : '';

                return `
                    <tr class="${rowClass}">
                        <td data-label="Ticket" class="td-cell-mono">
                            <div class="ticket-cell ticket-cell--stacked">
                                <div class="ticket-cell-main">
                                    <span class="ticket-number">${escapeHtml(r.ticket)}</span>
                                    <button type="button" class="btn-ticket-pin" onclick="navigateToTicketOnMap('${escapeHtml(r.ticket)}')" title="Localizar ticket #${escapeHtml(r.ticket)} en el mapa" aria-label="Localizar ticket #${escapeHtml(r.ticket)} en el mapa">📍</button>
                                </div>${ticketAlertsHtml}
                            </div>
                        </td>
                        <td data-label="ODM" class="td-cell-mono">${odmCellHtml}</td>
                        <td data-label="Hora de inicio" class="td-cell-mono" title="${escapeHtml(horaIni)}">${escapeHtml(horaIniShort)}</td>
                        <td data-label="SED" class="td-cell-mono">
                            ${r.es_sed_critica ? `<button type="button" class="sed-critical-link" onclick="if(typeof openCriticalSedPanel==='function') openCriticalSedPanel('${escapeHtml(r.sed)}')" title="Ver historial y análisis de la SED Crítica ${escapeHtml(r.sed)}">${escapeHtml(r.sed)}</button>` : escapeHtml(r.sed)}
                        </td>
                        <td data-label="Falla" class="td-cell-falla">${escapeHtml(r.falla)}</td>
                        <td data-label="Llamadas" class="td-cell-mono td-cell-center">${escapeHtml(r.llamadas)}</td>
                        <td data-label="Estado">
                            <span class="status-badge ${stateClass}">${escapeHtml(r.estado)}</span>
                            ${isPluz && r.tecnico_fsm && String(r.tecnico_fsm).trim() && String(r.tecnico_fsm).trim() !== 'N/A' && String(r.tecnico_fsm).trim() !== '-' ? `<div class="td-estado-fsm-tech" title="Técnico asignado por FSM: ${escapeHtml(r.tecnico_fsm)}">👷 ${escapeHtml(r.tecnico_fsm)}</div>` : ''}
                        </td>
                        <td data-label="Empresa">${escapeHtml(r.empresa)}</td>
                        <td data-label="Intervalo" class="td-cell-mono">${escapeHtml(r.intervalo)}</td>
                        <td data-label="Alimentador" class="td-cell-feed">${escapeHtml(r.alimentador || 'N/A')}</td>
                        <td data-label="Afectación" class="td-cell-mono td-cell-center">${escapeHtml(r.afectacion)}</td>
                        ${supOperativoTdHtml}
                        ${supCriticoTdHtml}
                        ${contractorSupTdHtml}
                    </tr>
                `;
            }).join("");
        }

        function getSelectedContractorForReport() {
            const selEmps = tdCtrlEmpresa ? tdCtrlEmpresa.getSelected() : [];
            if (selEmps && selEmps.length === 1 && selEmps[0] && selEmps[0] !== 'TODOS') {
                return selEmps[0];
            }
            const assigned = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem("oms_assigned_contractor") : null;
            if (assigned && assigned !== '*' && assigned !== 'TODOS') {
                return assigned;
            }
            return null;
        }

        function updateCopyContractorButtonState() {
            const container = document.getElementById("contractorReportBtnsContainer");
            const isPluz = typeof isCurrentUserAdmin === 'function' ? isCurrentUserAdmin() : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');

            if (container) {
                container.style.display = isPluz ? 'inline-flex' : 'none';
            }
            if (!isPluz) return;

            const btnFull = document.getElementById("btnCopyContractorReport");
            const lblFull = document.getElementById("lblCopyContractorReport");
            const btnCharts = document.getElementById("btnCopyContractorCharts");
            const btnTxt = document.getElementById("btnCopyContractorText");
            if (!btnFull) return;

            const contractor = getSelectedContractorForReport();
            if (contractor) {
                btnFull.disabled = false;
                btnFull.classList.remove("disabled");
                btnFull.classList.add("active");
                btnFull.title = `Copiar reporte completo (imagen con gráficos y texto) para ${contractor}`;
                if (lblFull) lblFull.textContent = `Reporte Completo [${contractor}]`;

                if (btnCharts) {
                    btnCharts.disabled = false;
                    btnCharts.classList.remove("disabled");
                    btnCharts.classList.add("active");
                    btnCharts.title = `Copiar solo imagen de gráficos para ${contractor}`;
                }

                if (btnTxt) {
                    btnTxt.disabled = false;
                    btnTxt.classList.remove("disabled");
                    btnTxt.classList.add("active");
                    btnTxt.title = `Copiar únicamente el texto para WhatsApp (${contractor})`;
                }
            } else {
                btnFull.disabled = true;
                btnFull.classList.add("disabled");
                btnFull.classList.remove("active");
                btnFull.title = "Selecciona una empresa contratista en el filtro para habilitar el reporte";
                if (lblFull) lblFull.textContent = "Reporte Completo";

                if (btnCharts) {
                    btnCharts.disabled = true;
                    btnCharts.classList.add("disabled");
                    btnCharts.classList.remove("active");
                    btnCharts.title = "Selecciona una empresa contratista en el filtro para habilitar el reporte";
                }

                if (btnTxt) {
                    btnTxt.disabled = true;
                    btnTxt.classList.add("disabled");
                    btnTxt.classList.remove("active");
                    btnTxt.title = "Selecciona una empresa contratista en el filtro para habilitar el reporte";
                }
            }
        }

        let areaPolygonsInitialized = false;

        function ensureAreaPolygonsInit() {
            if (areaPolygonsInitialized) return;
            const areaPanel = (typeof window !== 'undefined' && window.AreaPolygonsPanel) ? window.AreaPolygonsPanel : null;
            if (!areaPanel || typeof areaPanel.init !== 'function') return;
            areaPolygonsInitialized = true;
            areaPanel.init({
                onToggleArea: (area, opts) => {
                    const multi = Boolean(opts && opts.multi);
                    if (multi) {
                        if (tdFilterAreas.has(area)) tdFilterAreas.delete(area);
                        else tdFilterAreas.add(area);
                    } else if (tdFilterAreas.size === 1 && tdFilterAreas.has(area)) {
                        tdFilterAreas.clear();
                    } else {
                        tdFilterAreas.clear();
                        tdFilterAreas.add(area);
                    }
                    refreshDashboard();
                },
                onClearAreas: () => {
                    tdFilterAreas.clear();
                    refreshDashboard();
                },
                onFallbackLoaded: () => {
                    refreshDashboard();
                }
            });
        }

        function refreshDashboard() {
            ensureAreaPolygonsInit();
            const baseRecords = getFilteredTdOms({ ignoreAreaFilter: true });
            const records = (tdFilterAreas && tdFilterAreas.size > 0) ? getFilteredTdOms() : baseRecords;
            updateKpiCards(records);
            renderModernCharts(records);
            const areaPanel = (typeof window !== 'undefined' && window.AreaPolygonsPanel) ? window.AreaPolygonsPanel : null;
            if (areaPanel && typeof areaPanel.render === 'function') {
                areaPanel.render({
                    baseRecords: baseRecords,
                    filteredRecords: records,
                    selectedAreas: tdFilterAreas
                });
            }
            renderPluz24hPanel(records);
            renderTdOmsTable(records);
            updateCopyContractorButtonState();
        }

        const PLUZ24H_EXPANDED_KEY = 'oms_pluz24h_expanded';
        const expandedPluz24hIntervals = new Set();
        let currentPluz24hSummary = null;
        let currentPluz24hScope = 'all';
        let lastPluz24hRecords = [];
        let pluz24hEventsBound = false;

        function escapePluz24hHtml(str) {
            return String(str == null ? '' : str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        function getPluz24hEstadoCtrl() {
            if (typeof tdCtrlEstadoPluz !== 'undefined' && tdCtrlEstadoPluz) return tdCtrlEstadoPluz;
            if (typeof window !== 'undefined' && window.tdCtrlEstadoPluz) return window.tdCtrlEstadoPluz;
            return null;
        }

        function getOver24hIntervalsFromRecords() {
            if (!window.Pluz24hMatrix || typeof window.Pluz24hMatrix.isOver24hInterval !== 'function') return [];
            const source = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords)) ? tdOmsRecords : [];
            const set = new Set();
            source.forEach(r => {
                if (r && r.intervalo && window.Pluz24hMatrix.isOver24hInterval(r.intervalo)) {
                    set.add(r.intervalo);
                }
            });
            return Array.from(set);
        }

        function triggerPluz24hDashboardRefresh() {
            if (typeof applyDashboardFilters === 'function') {
                applyDashboardFilters();
            } else {
                refreshDashboard();
            }
        }

        function isPluz24hAllActive() {
            if (currentPluz24hScope !== 'over24') return false;
            const over24 = getOver24hIntervalsFromRecords();
            if (over24.length === 0) return false;
            const selInt = tdCtrlIntervalo ? tdCtrlIntervalo.getSelected() : [];
            const selEmps = tdCtrlEmpresa ? tdCtrlEmpresa.getSelected() : [];
            const selFalla = tdCtrlFalla ? tdCtrlFalla.getSelected() : [];
            const estPluzCtrl = getPluz24hEstadoCtrl();
            const selEstPluz = estPluzCtrl ? estPluzCtrl.getSelected() : [];

            const intMatch = selInt.length === over24.length && over24.every(iv => selInt.includes(iv));
            return intMatch && selEmps.length === 0 && selFalla.length === 0 && selEstPluz.length === 0;
        }

        function handlePluz24hTotalClick() {
            const estPluzCtrl = getPluz24hEstadoCtrl();
            if (currentPluz24hScope !== 'over24') {
                if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
                if (tdCtrlEmpresa) tdCtrlEmpresa.reset();
                if (tdCtrlFalla) tdCtrlFalla.reset();
                if (estPluzCtrl) estPluzCtrl.reset();
                triggerPluz24hDashboardRefresh();
                return;
            }
            if (isPluz24hAllActive()) {
                if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
            } else {
                const over24 = getOver24hIntervalsFromRecords();
                if (tdCtrlEmpresa) tdCtrlEmpresa.reset();
                if (tdCtrlFalla) tdCtrlFalla.reset();
                if (estPluzCtrl) estPluzCtrl.reset();
                if (tdCtrlIntervalo) {
                    if (over24.length > 0) tdCtrlIntervalo.setSelected(over24, false);
                    else tdCtrlIntervalo.reset();
                }
            }
            triggerPluz24hDashboardRefresh();
        }

        function isPluz24hChipActive(empresa) {
            const selEmps = tdCtrlEmpresa ? tdCtrlEmpresa.getSelected() : [];
            const estPluzCtrl = getPluz24hEstadoCtrl();
            const selEstPluz = estPluzCtrl ? estPluzCtrl.getSelected() : [];
            const selInt = tdCtrlIntervalo ? tdCtrlIntervalo.getSelected() : [];

            const empMatch = selEmps.length === 1 && selEmps[0] === empresa;
            const estMatch = selEstPluz.length === 1 && selEstPluz[0] === 'PENDIENTE';
            if (currentPluz24hScope !== 'over24') {
                return empMatch && estMatch && selInt.length === 0;
            }
            const over24 = getOver24hIntervalsFromRecords();
            const intMatch = over24.length === 0
                ? selInt.length === 0
                : (selInt.length === over24.length && over24.every(iv => selInt.includes(iv)));

            return empMatch && estMatch && intMatch;
        }

        function isPluz24hCellActive(interval, falla, pluzState) {
            const selInt = tdCtrlIntervalo ? tdCtrlIntervalo.getSelected() : [];
            const selFalla = tdCtrlFalla ? tdCtrlFalla.getSelected() : [];
            const estPluzCtrl = getPluz24hEstadoCtrl();
            const selEstPluz = estPluzCtrl ? estPluzCtrl.getSelected() : [];

            const intMatch = interval ? (selInt.length === 1 && selInt[0] === interval) : true;
            const fallaMatch = falla ? (selFalla.length === 1 && selFalla[0] === falla) : (selFalla.length === 0);
            const stateMatch = pluzState ? (selEstPluz.length === 1 && selEstPluz[0] === pluzState) : (selEstPluz.length === 0);

            return intMatch && fallaMatch && stateMatch;
        }

        function handlePluz24hChipClick(empresa) {
            if (!empresa) return;
            const estPluzCtrl = getPluz24hEstadoCtrl();

            if (isPluz24hChipActive(empresa)) {
                if (tdCtrlEmpresa) tdCtrlEmpresa.reset();
                if (estPluzCtrl) estPluzCtrl.reset();
                if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
            } else {
                if (tdCtrlEmpresa) tdCtrlEmpresa.setSelected([empresa], false);
                if (estPluzCtrl) estPluzCtrl.setSelected(['PENDIENTE'], false);
                if (tdCtrlIntervalo) {
                    if (currentPluz24hScope === 'over24') {
                        const over24 = getOver24hIntervalsFromRecords();
                        if (over24.length > 0) tdCtrlIntervalo.setSelected(over24, false);
                        else tdCtrlIntervalo.reset();
                    } else {
                        tdCtrlIntervalo.reset();
                    }
                }
            }

            triggerPluz24hDashboardRefresh();
        }

        function handlePluz24hCellClick(interval, falla, pluzState) {
            const estPluzCtrl = getPluz24hEstadoCtrl();

            if (isPluz24hCellActive(interval, falla, pluzState)) {
                if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
                if (tdCtrlFalla) tdCtrlFalla.reset();
                if (estPluzCtrl) estPluzCtrl.reset();
            } else {
                if (tdCtrlIntervalo) {
                    if (interval) tdCtrlIntervalo.setSelected([interval], false);
                    else tdCtrlIntervalo.reset();
                }
                if (tdCtrlFalla) {
                    if (falla) tdCtrlFalla.setSelected([falla], false);
                    else tdCtrlFalla.reset();
                }
                if (estPluzCtrl) {
                    if (pluzState) estPluzCtrl.setSelected([pluzState], false);
                    else estPluzCtrl.reset();
                }
            }

            triggerPluz24hDashboardRefresh();
        }

        function applyPluz24hExpandedState(panel, expanded, animate) {
            const toggleBtn = document.getElementById('btnTogglePluz24h');
            const bodyEl = document.getElementById('pluz24hBody');
            if (!panel) return;

            if (animate) panel.classList.add('is-animated');
            else panel.classList.remove('is-animated');

            panel.classList.toggle('is-expanded', expanded);
            if (toggleBtn) toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            if (bodyEl) {
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.setHiddenInert === 'function') {
                    ModalA11y.setHiddenInert(bodyEl, !expanded);
                } else {
                    bodyEl.setAttribute('aria-hidden', expanded ? 'false' : 'true');
                    if (typeof bodyEl.toggleAttribute === 'function') bodyEl.toggleAttribute('inert', !expanded);
                }
            }
        }

        function initPluz24hPanelEvents() {
            if (pluz24hEventsBound) return;
            const panel = document.getElementById('pluz24hPanel');
            if (!panel) return;
            pluz24hEventsBound = true;

            const toggleBtn = document.getElementById('btnTogglePluz24h');
            if (toggleBtn) {
                toggleBtn.addEventListener('click', () => {
                    const nextExpanded = !panel.classList.contains('is-expanded');
                    applyPluz24hExpandedState(panel, nextExpanded, true);
                });
            }

            panel.querySelectorAll('.pluz24h-scope-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const nextScope = btn.dataset.pluzScope === 'over24' ? 'over24' : 'all';
                    if (nextScope === currentPluz24hScope) return;
                    currentPluz24hScope = nextScope;
                    renderPluz24hPanel(lastPluz24hRecords);
                });
            });

            const totalBadgeBtn = document.getElementById('pluz24hTotalBadge');
            if (totalBadgeBtn) {
                totalBadgeBtn.addEventListener('click', () => {
                    handlePluz24hTotalClick();
                });
            }

            const chipsWrap = document.getElementById('pluz24hPendingChips');
            if (chipsWrap) {
                chipsWrap.addEventListener('click', (e) => {
                    const chip = e.target.closest('.pluz24h-chip');
                    if (!chip) return;
                    handlePluz24hChipClick(chip.dataset.empresa || '');
                });
            }

            const tableWrap = document.getElementById('pluz24hTableWrap');
            if (tableWrap) {
                tableWrap.addEventListener('click', (e) => {
                    const toggleIntervalBtn = e.target.closest('[data-toggle-interval]');
                    if (toggleIntervalBtn) {
                        const interval = toggleIntervalBtn.dataset.toggleInterval || '';
                        if (!interval) return;
                        const isCurrentlyExpanded = expandedPluz24hIntervals.has(interval);
                        if (isCurrentlyExpanded) expandedPluz24hIntervals.delete(interval);
                        else expandedPluz24hIntervals.add(interval);

                        const parentRow = toggleIntervalBtn.closest('tr.pluz24h-row-interval');
                        if (parentRow) parentRow.classList.toggle('is-collapsed', isCurrentlyExpanded);
                        toggleIntervalBtn.setAttribute('aria-expanded', isCurrentlyExpanded ? 'false' : 'true');

                        tableWrap.querySelectorAll('tr.pluz24h-row-falla').forEach(row => {
                            if (row.dataset.parentInterval === interval) {
                                row.classList.toggle('is-hidden', isCurrentlyExpanded);
                            }
                        });
                        return;
                    }

                    const cellBtn = e.target.closest('.pluz24h-cell-btn');
                    if (cellBtn) {
                        handlePluz24hCellClick(
                            cellBtn.dataset.interval || '',
                            cellBtn.dataset.falla || '',
                            cellBtn.dataset.pluzState || ''
                        );
                    }
                });
            }

            const btnImg = document.getElementById('btnCopyPluz24hImg');
            if (btnImg) {
                btnImg.addEventListener('click', async () => {
                    if (!currentPluz24hSummary || !window.Pluz24hMatrix || typeof window.Pluz24hMatrix.copyPluz24hImage !== 'function') return;
                    btnImg.disabled = true;
                    const scopeLabel = currentPluz24hScope === 'over24' ? 'Tickets +24h' : 'Matriz Estado PLUZ';
                    try {
                        const res = await window.Pluz24hMatrix.copyPluz24hImage(currentPluz24hSummary);
                        if (typeof showNotificationToast === 'function') {
                            const msg = res && res.mode === 'fallback_download'
                                ? `📥 Imagen de ${scopeLabel} descargada`
                                : `✅ Imagen de ${scopeLabel} copiada al portapapeles`;
                            showNotificationToast(msg, '📸');
                        }
                    } catch (err) {
                        console.error('Error copiando imagen matriz PLUZ:', err);
                        if (typeof showNotificationToast === 'function') {
                            showNotificationToast(`❌ No se pudo copiar la imagen de ${scopeLabel}`, '⚠️');
                        }
                    } finally {
                        btnImg.disabled = false;
                    }
                });
            }

            const btnTxt = document.getElementById('btnCopyPluz24hTxt');
            if (btnTxt) {
                btnTxt.addEventListener('click', async () => {
                    if (!currentPluz24hSummary || !window.Pluz24hMatrix || typeof window.Pluz24hMatrix.copyPluz24hText !== 'function') return;
                    btnTxt.disabled = true;
                    const scopeLabel = currentPluz24hScope === 'over24' ? 'Tickets +24h' : 'Matriz Estado PLUZ';
                    try {
                        await window.Pluz24hMatrix.copyPluz24hText(currentPluz24hSummary);
                        if (typeof showNotificationToast === 'function') {
                            showNotificationToast(`📝 Resumen de ${scopeLabel} copiado al portapapeles`, '📝');
                        }
                    } catch (err) {
                        console.error('Error copiando texto matriz PLUZ:', err);
                        if (typeof showNotificationToast === 'function') {
                            showNotificationToast(`❌ No se pudo copiar el texto de ${scopeLabel}`, '⚠️');
                        }
                    } finally {
                        btnTxt.disabled = false;
                    }
                });
            }
        }

        function renderPluz24hPanel(records) {
            const panel = document.getElementById('pluz24hPanel');
            if (!panel) return;

            const isAdmin = typeof isCurrentUserAdmin === 'function'
                ? isCurrentUserAdmin()
                : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');

            if (!isAdmin || !window.Pluz24hMatrix || typeof window.Pluz24hMatrix.buildPluz24hSummary !== 'function') {
                panel.hidden = true;
                currentPluz24hSummary = null;
                return;
            }

            initPluz24hPanelEvents();
            panel.hidden = false;

            if (!panel.dataset.pluz24hInit) {
                panel.dataset.pluz24hInit = '1';
                applyPluz24hExpandedState(panel, false, false);
                try {
                    localStorage.removeItem(PLUZ24H_EXPANDED_KEY);
                } catch (_) {}
            }

            lastPluz24hRecords = Array.isArray(records) ? records : [];
            const isOver24Scope = currentPluz24hScope === 'over24';
            panel.classList.toggle('is-scope-over24', isOver24Scope);

            const btnScopeAll = document.getElementById('btnPluzScopeAll');
            const btnScope24h = document.getElementById('btnPluzScope24h');
            if (btnScopeAll) {
                btnScopeAll.classList.toggle('is-active', !isOver24Scope);
                btnScopeAll.setAttribute('aria-pressed', !isOver24Scope ? 'true' : 'false');
            }
            if (btnScope24h) {
                btnScope24h.classList.toggle('is-active', isOver24Scope);
                btnScope24h.setAttribute('aria-pressed', isOver24Scope ? 'true' : 'false');
            }

            const summary = window.Pluz24hMatrix.buildPluz24hSummary(lastPluz24hRecords, { scope: currentPluz24hScope });
            currentPluz24hSummary = summary;

            const badgeEl = document.getElementById('pluz24hTotalBadge');
            if (badgeEl) {
                badgeEl.textContent = String(summary.total || 0);
                badgeEl.classList.toggle('is-active', isPluz24hAllActive());
                badgeEl.setAttribute('aria-pressed', isPluz24hAllActive() ? 'true' : 'false');
                const badgeLabel = isOver24Scope
                    ? 'Filtrar todos los tickets +24h'
                    : 'Limpiar filtros de la matriz';
                badgeEl.title = badgeLabel;
                badgeEl.setAttribute('aria-label', badgeLabel);
            }

            const chipsEl = document.getElementById('pluz24hPendingChips');
            if (chipsEl) {
                const pendingList = Array.isArray(summary.pendingByCompany) ? summary.pendingByCompany : [];
                if (!summary.totalPending || pendingList.length === 0) {
                    chipsEl.innerHTML = '<span class="pluz24h-empty-pending">Sin pendientes</span>';
                } else {
                    chipsEl.innerHTML = pendingList.map(item => {
                        const emp = item.empresa || '';
                        const activeCls = isPluz24hChipActive(emp) ? ' is-active' : '';
                        return `<button type="button" class="pluz24h-chip${activeCls}" data-empresa="${escapePluz24hHtml(emp)}">${escapePluz24hHtml(emp)}: ${Number(item.count || 0)}</button>`;
                    }).join('');
                }
            }

            const tableWrap = document.getElementById('pluz24hTableWrap');
            if (!tableWrap) return;

            const intervals = Array.isArray(summary.intervals) ? summary.intervals : [];
            const states = Array.isArray(summary.states) ? summary.states : [];

            if (intervals.length === 0) {
                const emptyMsg = isOver24Scope
                    ? 'Sin tickets +24h para los filtros actuales'
                    : 'Sin tickets para los filtros actuales';
                tableWrap.innerHTML = `<div class="pluz24h-empty-state">${emptyMsg}</div>`;
                return;
            }

            const stateTotals = {};
            states.forEach(st => { stateTotals[st] = 0; });

            const headerCells = states.map(st => {
                const pendingCls = st === 'PENDIENTE' ? ' class="is-pending-col"' : '';
                return `<th${pendingCls}>${escapePluz24hHtml(st)}</th>`;
            }).join('');

            const rowsHtml = intervals.map(ivObj => {
                const iv = ivObj.interval || '';
                const isCollapsed = !expandedPluz24hIntervals.has(iv);
                const escIv = escapePluz24hHtml(iv);

                const parentStateCells = states.map(st => {
                    const val = Number((ivObj.byState && ivObj.byState[st]) || 0);
                    stateTotals[st] += val;
                    if (!val) return '<td></td>';
                    const pendingCls = st === 'PENDIENTE' ? ' is-pending-nonzero' : '';
                    const activeCls = isPluz24hCellActive(iv, '', st) ? ' is-active' : '';
                    return `<td><button type="button" class="pluz24h-cell-btn${pendingCls}${activeCls}" data-interval="${escIv}" data-pluz-state="${escapePluz24hHtml(st)}">${val}</button></td>`;
                }).join('');

                const ivTotal = Number(ivObj.total || 0);
                const ivTotalCell = ivTotal
                    ? `<td><button type="button" class="pluz24h-cell-btn${isPluz24hCellActive(iv, '', '') ? ' is-active' : ''}" data-interval="${escIv}">${ivTotal}</button></td>`
                    : '<td></td>';

                const over24Cls = (!isOver24Scope && ivObj.isOver24h) ? ' is-over24h' : '';
                const over24Tag = (!isOver24Scope && ivObj.isOver24h) ? '<span class="pluz24h-over24-tag">+24h</span>' : '';
                const parentRow = `
                    <tr class="pluz24h-row-interval${isCollapsed ? ' is-collapsed' : ''}${over24Cls}" data-interval="${escIv}">
                        <td>
                            <button type="button" class="pluz24h-interval-btn" data-toggle-interval="${escIv}" aria-expanded="${isCollapsed ? 'false' : 'true'}">
                                <svg class="pluz24h-row-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <polyline points="9 18 15 12 9 6"></polyline>
                                </svg>
                                <span>${escIv}</span>
                                ${over24Tag}
                            </button>
                        </td>
                        ${parentStateCells}
                        ${ivTotalCell}
                    </tr>`;

                const fallaRows = (Array.isArray(ivObj.fallas) ? ivObj.fallas : []).map(fObj => {
                    const falla = fObj.falla || '';
                    const escFalla = escapePluz24hHtml(falla);

                    const fallaStateCells = states.map(st => {
                        const val = Number((fObj.byState && fObj.byState[st]) || 0);
                        if (!val) return '<td></td>';
                        const pendingCls = st === 'PENDIENTE' ? ' is-pending-nonzero' : '';
                        const activeCls = isPluz24hCellActive(iv, falla, st) ? ' is-active' : '';
                        return `<td><button type="button" class="pluz24h-cell-btn${pendingCls}${activeCls}" data-interval="${escIv}" data-falla="${escFalla}" data-pluz-state="${escapePluz24hHtml(st)}">${val}</button></td>`;
                    }).join('');

                    const fTotal = Number(fObj.total || 0);
                    const fTotalCell = fTotal
                        ? `<td><button type="button" class="pluz24h-cell-btn${isPluz24hCellActive(iv, falla, '') ? ' is-active' : ''}" data-interval="${escIv}" data-falla="${escFalla}">${fTotal}</button></td>`
                        : '<td></td>';

                    return `
                        <tr class="pluz24h-row-falla${isCollapsed ? ' is-hidden' : ''}" data-parent-interval="${escIv}">
                            <td>${escFalla}</td>
                            ${fallaStateCells}
                            ${fTotalCell}
                        </tr>`;
                }).join('');

                return parentRow + fallaRows;
            }).join('');

            const totalStateCells = states.map(st => {
                const val = Number(stateTotals[st] || 0);
                return val ? `<td>${val}</td>` : '<td></td>';
            }).join('');

            const grandTotalCell = summary.total ? `<td>${Number(summary.total)}</td>` : '<td></td>';

            tableWrap.innerHTML = `
                <table class="pluz24h-table">
                    <thead>
                        <tr>
                            <th>Intervalo / Falla</th>
                            ${headerCells}
                            <th>Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                        <tr class="pluz24h-row-total">
                            <td>${isOver24Scope ? 'Total +24h' : 'Total General'}</td>
                            ${totalStateCells}
                            ${grandTotalCell}
                        </tr>
                    </tbody>
                </table>`;
        }

        const btnCopyReportEl = document.getElementById("btnCopyContractorReport");
        if (btnCopyReportEl) {
            btnCopyReportEl.addEventListener("click", async () => {
                const contractor = getSelectedContractorForReport();
                if (!contractor) {
                    alert("⚠️ Selecciona una empresa contratista para copiar su reporte.");
                    return;
                }
                const filteredRecords = getFilteredTdOms();
                const origText = btnCopyReportEl.innerHTML;
                try {
                    btnCopyReportEl.classList.add("loading");
                    btnCopyReportEl.innerHTML = `<span>⏳</span><span>Generando...</span>`;

                    if (window.ContractorReport && typeof window.ContractorReport.copyContractorReportToClipboard === 'function') {
                        await window.ContractorReport.copyContractorReportToClipboard(contractor, filteredRecords, 'full');
                        if (typeof showNotificationToast === 'function') {
                            showNotificationToast(`✅ Reporte completo de ${contractor} copiado al portapapeles`, '📸');
                        } else {
                            alert(`✅ Reporte completo de ${contractor} copiado al portapapeles.`);
                        }
                    } else {
                        throw new Error("Módulo ContractorReport no inicializado.");
                    }
                } catch (err) {
                    console.error("Error al copiar reporte:", err);
                    alert("❌ Error al copiar reporte: " + (err.message || err));
                } finally {
                    btnCopyReportEl.classList.remove("loading");
                    btnCopyReportEl.innerHTML = origText;
                    updateCopyContractorButtonState();
                }
            });
        }

        const btnCopyChartsEl = document.getElementById("btnCopyContractorCharts");
        if (btnCopyChartsEl) {
            btnCopyChartsEl.addEventListener("click", async () => {
                const contractor = getSelectedContractorForReport();
                if (!contractor) {
                    alert("⚠️ Selecciona una empresa contratista para copiar los gráficos.");
                    return;
                }
                const filteredRecords = getFilteredTdOms();
                const origText = btnCopyChartsEl.innerHTML;
                try {
                    btnCopyChartsEl.classList.add("loading");
                    btnCopyChartsEl.innerHTML = `<span>⏳</span><span>Generando...</span>`;

                    if (window.ContractorReport && typeof window.ContractorReport.copyContractorReportToClipboard === 'function') {
                        await window.ContractorReport.copyContractorReportToClipboard(contractor, filteredRecords, 'charts');
                        if (typeof showNotificationToast === 'function') {
                            showNotificationToast(`✅ Gráficos de ${contractor} copiados al portapapeles`, '📊');
                        } else {
                            alert(`✅ Gráficos de ${contractor} copiados al portapapeles.`);
                        }
                    } else {
                        throw new Error("Módulo ContractorReport no inicializado.");
                    }
                } catch (err) {
                    console.error("Error al copiar gráficos:", err);
                    alert("❌ Error al copiar gráficos: " + (err.message || err));
                } finally {
                    btnCopyChartsEl.classList.remove("loading");
                    btnCopyChartsEl.innerHTML = origText;
                    updateCopyContractorButtonState();
                }
            });
        }

        const btnCopyTxtEl = document.getElementById("btnCopyContractorText");
        if (btnCopyTxtEl) {
            btnCopyTxtEl.addEventListener("click", async () => {
                const contractor = getSelectedContractorForReport();
                if (!contractor) return;
                const filteredRecords = getFilteredTdOms();
                try {
                    if (window.ContractorReport && typeof window.ContractorReport.copyContractorReportToClipboard === 'function') {
                        await window.ContractorReport.copyContractorReportToClipboard(contractor, filteredRecords, 'text');
                        if (typeof showNotificationToast === 'function') {
                            showNotificationToast(`📝 Texto de ${contractor} copiado al portapapeles`, '📝');
                        } else {
                            alert(`📝 Texto de ${contractor} copiado al portapapeles.`);
                        }
                    }
                } catch (err) {
                    alert("❌ Error al copiar texto: " + (err.message || err));
                }
            });
        }

        const chartsContainerEl = document.getElementById("tdOmsCharts");
        if (chartsContainerEl) {
            const supportsFineHover = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                ? () => window.matchMedia('(hover: hover) and (pointer: fine)').matches
                : () => false;

            let chartTooltipEl = null;
            let lastTooltipCloseTs = 0;

            const ensureChartTooltip = () => {
                if (chartTooltipEl) return chartTooltipEl;
                chartTooltipEl = document.getElementById("tdChartTooltip");
                if (!chartTooltipEl) {
                    chartTooltipEl = document.createElement("div");
                    chartTooltipEl.id = "tdChartTooltip";
                    chartTooltipEl.className = "td-chart-tooltip";
                    chartTooltipEl.setAttribute("role", "tooltip");
                    document.body.appendChild(chartTooltipEl);
                }
                return chartTooltipEl;
            };

            const positionChartTooltip = (tip, clientX, clientY) => {
                const offset = 14;
                const vw = window.innerWidth || 1280;
                const vh = window.innerHeight || 720;
                const rect = tip.getBoundingClientRect();
                let left = clientX + offset;
                let top = clientY - rect.height - offset;
                if (left + rect.width > vw - 12) left = Math.max(12, clientX - rect.width - offset);
                if (top < 12) top = Math.min(vh - rect.height - 12, clientY + offset);
                tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
            };

            const hideChartTooltip = () => {
                if (!chartTooltipEl || !chartTooltipEl.classList.contains("is-visible")) return;
                chartTooltipEl.classList.remove("is-visible");
                chartTooltipEl.removeAttribute("data-instant");
                lastTooltipCloseTs = Date.now();
            };

            const clearChartHighlight = () => {
                chartsContainerEl.removeAttribute("data-highlight-state");
                chartsContainerEl.querySelectorAll(".chart-bar-interactive.is-dimmed").forEach(el => el.classList.remove("is-dimmed"));
            };

            const applyChartHighlight = (stateName) => {
                if (!stateName || !supportsFineHover()) return;
                chartsContainerEl.setAttribute("data-highlight-state", stateName);
                chartsContainerEl.querySelectorAll(".chart-bar-interactive").forEach(el => {
                    const st = el.getAttribute("data-state");
                    if (st && st !== stateName) el.classList.add("is-dimmed");
                    else el.classList.remove("is-dimmed");
                });
            };

            chartsContainerEl.addEventListener("click", (e) => {
                const modeBtn = e.target.closest(".chart-mode-btn[data-chart-mode]");
                if (modeBtn) {
                    const nextMode = modeBtn.getAttribute("data-chart-mode");
                    if (nextMode && nextMode !== tdChartViewMode) {
                        tdChartViewMode = nextMode;
                        hideChartTooltip();
                        renderModernCharts(tdLastChartRecords);
                    }
                    return;
                }

                const expandTrigger = e.target.closest("[data-expand-fallas]");
                if (expandTrigger) {
                    tdExpandAllFallas = !tdExpandAllFallas;
                    hideChartTooltip();
                    renderModernCharts(tdLastChartRecords);
                    return;
                }

                const legendBtn = e.target.closest(".chart-legend-item[data-legend-state]");
                if (legendBtn) {
                    const st = legendBtn.getAttribute("data-legend-state");
                    hideChartTooltip();
                    clearChartHighlight();
                    handleChartLegendStateClick(st);
                    return;
                }

                const bar = e.target.closest(".chart-bar-interactive");
                if (!bar) return;
                const field = bar.getAttribute("data-field");
                const val = bar.getAttribute("data-value");
                const state = bar.getAttribute("data-state");
                if (field && val && state) {
                    hideChartTooltip();
                    clearChartHighlight();
                    handleChartBarClick(field, val, state);
                }
            });

            chartsContainerEl.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    const expandTrigger = e.target.closest("[data-expand-fallas]");
                    if (expandTrigger) {
                        e.preventDefault();
                        tdExpandAllFallas = !tdExpandAllFallas;
                        renderModernCharts(tdLastChartRecords);
                        return;
                    }
                    const bar = e.target.closest(".chart-bar-interactive");
                    if (!bar) return;
                    e.preventDefault();
                    const field = bar.getAttribute("data-field");
                    const val = bar.getAttribute("data-value");
                    const state = bar.getAttribute("data-state");
                    if (field && val && state) {
                        handleChartBarClick(field, val, state);
                    }
                }
            });

            chartsContainerEl.addEventListener("mouseover", (e) => {
                if (!supportsFineHover()) return;
                const legendBtn = e.target.closest(".chart-legend-item[data-legend-state]");
                if (legendBtn) {
                    hideChartTooltip();
                    applyChartHighlight(legendBtn.getAttribute("data-legend-state"));
                    return;
                }

                const bar = e.target.closest(".chart-bar-interactive");
                if (!bar) return;
                const activeState = bar.getAttribute("data-state") || '';
                if (activeState) applyChartHighlight(activeState);

                const catLabel = bar.getAttribute("data-category-label") || bar.getAttribute("data-value") || '';
                const total = bar.getAttribute("data-total") || '0';
                const breakdownRaw = bar.getAttribute("data-breakdown") || '';
                const isExpand = bar.hasAttribute("data-expand-fallas");

                const rowsHtml = breakdownRaw.split('|').filter(Boolean).map(pair => {
                    const idx = pair.lastIndexOf(':');
                    if (idx === -1) return '';
                    const stName = pair.slice(0, idx);
                    const stVal = pair.slice(idx + 1);
                    const isFocused = activeState && stName === activeState;
                    return `<div class="td-chart-tooltip__row${isFocused ? ' is-focused' : ''}">
                        <span class="td-chart-tooltip__dot" style="background:${getOmsStatusColor(stName)}"></span>
                        <span class="td-chart-tooltip__name">${escapeHtml(stName)}</span>
                        <strong class="td-chart-tooltip__val">${escapeHtml(stVal)}</strong>
                    </div>`;
                }).join('');

                const tip = ensureChartTooltip();
                const wasRecentlyOpen = tip.classList.contains("is-visible") || (Date.now() - lastTooltipCloseTs < 350);
                if (wasRecentlyOpen) tip.setAttribute("data-instant", "true");
                else tip.removeAttribute("data-instant");

                tip.innerHTML = `
                    <div class="td-chart-tooltip__head">
                        <span>${escapeHtml(catLabel)}</span>
                        <strong>${escapeHtml(total)}</strong>
                    </div>
                    <div class="td-chart-tooltip__rows">${rowsHtml}</div>
                    <div class="td-chart-tooltip__hint">${isExpand ? 'Clic para desplegar todas las fallas' : 'Clic para filtrar en tabla'}</div>
                `;
                tip.classList.add("is-visible");
                positionChartTooltip(tip, e.clientX, e.clientY);
            });

            chartsContainerEl.addEventListener("mousemove", (e) => {
                if (!chartTooltipEl || !chartTooltipEl.classList.contains("is-visible")) return;
                if (!e.target.closest(".chart-bar-interactive")) {
                    hideChartTooltip();
                    return;
                }
                positionChartTooltip(chartTooltipEl, e.clientX, e.clientY);
            });

            chartsContainerEl.addEventListener("mouseout", (e) => {
                const related = e.relatedTarget;
                if (!related || !chartsContainerEl.contains(related)) {
                    hideChartTooltip();
                    clearChartHighlight();
                    return;
                }
                const fromBar = e.target.closest(".chart-bar-interactive");
                const toBar = related.closest && related.closest(".chart-bar-interactive");
                const fromLegend = e.target.closest(".chart-legend-item");
                const toLegend = related.closest && related.closest(".chart-legend-item");
                if ((fromBar && !toBar) || (fromLegend && !toLegend)) {
                    hideChartTooltip();
                    clearChartHighlight();
                }
            });
        }

        const tblFilterInput = document.getElementById("inputFilterTable");
        if (tblFilterInput) {
            const deferDashboardFilter = typeof debounceUi === 'function' ? debounceUi : callback => callback;
            tblFilterInput.addEventListener("input", deferDashboardFilter(() => {
                renderTdOmsTable(getFilteredTdOms());
            }, 100));
        }

        const chkModal7 = document.getElementById("chk7LlamadasModal");
        if (chkModal7) chkModal7.addEventListener("change", refreshDashboard);
        const chkModalSed = document.getElementById("chkReincSedModal");
        if (chkModalSed) chkModalSed.addEventListener("change", refreshDashboard);
        const chkModalSum = document.getElementById("chkReincSuminModal");
        if (chkModalSum) chkModalSum.addEventListener("change", refreshDashboard);
        const chkModalCrit = document.getElementById("chkCriticaModal");
        if (chkModalCrit) chkModalCrit.addEventListener("change", refreshDashboard);
        const chkModalImp = document.getElementById("chkImpSuminModal");
        if (chkModalImp) chkModalImp.addEventListener("change", refreshDashboard);
        const chkModalQuantCrit = document.getElementById("checkFilterQuanticoCritico");
        if (chkModalQuantCrit) chkModalQuantCrit.addEventListener("change", refreshDashboard);
        const chkModalOverdue = document.getElementById("checkFilterOverdue");
        if (chkModalOverdue) chkModalOverdue.addEventListener("change", refreshDashboard);

        document.getElementById("btnResetFilters").addEventListener("click", () => {
            tdFilterDia = null;
            tdFilterAreas.clear();
            if (typeof window !== 'undefined') window.tdFilterAsignadoPorFuera = false;
            if (tdCtrlDia) tdCtrlDia.reset();
            const chk7Mod = document.getElementById("chk7LlamadasModal");
            if (chk7Mod) chk7Mod.checked = false;
            const chkSedMod = document.getElementById("chkReincSedModal");
            if (chkSedMod) chkSedMod.checked = false;
            const chkSumMod = document.getElementById("chkReincSuminModal");
            if (chkSumMod) chkSumMod.checked = false;
            const chkCritMod = document.getElementById("chkCriticaModal");
            if (chkCritMod) chkCritMod.checked = false;
            const chkImpMod = document.getElementById("chkImpSuminModal");
            if (chkImpMod) chkImpMod.checked = false;
            const chkQCMod = document.getElementById("checkFilterQuanticoCritico");
            if (chkQCMod) chkQCMod.checked = false;
            const chkOverdueMod = document.getElementById("checkFilterOverdue");
            if (chkOverdueMod) chkOverdueMod.checked = false;

            if (tdCtrlIntervalo) tdCtrlIntervalo.reset();
            if (tdCtrlEmpresa) tdCtrlEmpresa.reset();
            if (tdCtrlFalla) tdCtrlFalla.reset();
            if (tdCtrlEstado) tdCtrlEstado.reset();
            if (typeof tdCtrlDistrito !== 'undefined' && tdCtrlDistrito) tdCtrlDistrito.reset();
            else if (typeof window !== 'undefined' && window.tdCtrlDistrito) window.tdCtrlDistrito.reset();
            if (typeof tdCtrlEstadoPluz !== 'undefined' && tdCtrlEstadoPluz) tdCtrlEstadoPluz.reset();
            else if (typeof window !== 'undefined' && window.tdCtrlEstadoPluz) window.tdCtrlEstadoPluz.reset();
            if (typeof tdCtrlCapaSed !== 'undefined' && tdCtrlCapaSed) tdCtrlCapaSed.reset();
            else if (typeof window !== 'undefined' && window.tdCtrlCapaSed) window.tdCtrlCapaSed.reset();
            if (typeof applyDashboardFilters === 'function') {
                applyDashboardFilters();
            } else {
                refreshDashboard();
            }
        });

        // SheetJS solo se carga cuando el usuario solicita una exportación Excel.
        let xlsxLoadPromise = null;
        function ensureXlsxLoaded() {
            if (typeof XLSX !== 'undefined') return Promise.resolve(true);
            if (xlsxLoadPromise) return xlsxLoadPromise;

            xlsxLoadPromise = new Promise(resolve => {
                const script = document.createElement('script');
                script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
                script.async = true;
                script.onload = () => resolve(typeof XLSX !== 'undefined');
                script.onerror = () => resolve(false);
                document.head.appendChild(script);
            });
            return xlsxLoadPromise;
        }

        // Funciones de Descarga Excel (.xlsx)
        async function downloadExcel(dataset, prefix) {
            const assignedContractor = sessionStorage.getItem("oms_assigned_contractor");

            if (!assignedContractor) {
                alert("⚠️ No hay datos registrados para descargar para tu empresa asignada.");
                return;
            }

            dataset = filterRecordsForAssignedContractor(dataset, assignedContractor);

            if (!dataset || dataset.length === 0) {
                alert("⚠️ No hay datos registrados para descargar para tu empresa asignada.");
                return;
            }

            // Sanitización proactiva: no exportar columnas de celular/teléfono (datos personales)
            const SENSITIVE_KEYS = ['cel', 'cel 2', 'celular', 'telefono', 'teléfono', 'tel. llamante', 'teléfono de cliente'];
            const exportDataset = dataset.map(item => {
                const clean = { ...item };
                Object.keys(clean).forEach(k => {
                    if (SENSITIVE_KEYS.includes(k.trim().toLowerCase())) {
                        delete clean[k];
                    }
                });
                return clean;
            });

            try {
                const xlsxAvailable = await ensureXlsxLoaded();
                if (xlsxAvailable) {
                    const worksheet = XLSX.utils.json_to_sheet(exportDataset);
                    const keys = Object.keys(exportDataset[0] || {});
                    worksheet['!cols'] = keys.map(key => {
                        const maxLen = Math.max(
                            key.length,
                            ...exportDataset.slice(0, 100).map(row => String(row[key] || '').length)
                        );
                        return { wch: Math.min(Math.max(maxLen + 2, 10), 50) };
                    });
                    const workbook = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(workbook, worksheet, "Base_OMS");
                    const now = new Date().toISOString().slice(0, 10);
                    XLSX.writeFile(workbook, `${prefix}_oms_${now}.xlsx`);
                } else {
                    const csvStr = Papa.unparse(exportDataset);
                    const blob = new Blob(["\ufeff" + csvStr], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    const now = new Date().toISOString().slice(0, 10);
                    a.href = url;
                    a.download = `${prefix}_oms_${now}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                }
            } catch (err) {
                alert("❌ Error al generar archivo Excel: " + err);
            }
        }

        const downloadPendingBase = () => {
            const cleanRows = (typeof DashboardManager !== 'undefined' && typeof DashboardManager.buildCleanPendingExportRows === 'function')
                ? DashboardManager.buildCleanPendingExportRows(rawData)
                : rawData;
            downloadExcel(cleanRows, 'base_pendientes');
        };

        const exportFilteredTdOmsTable = () => {
            const currentFiltered = getFilteredTdOms();
            const filterInput = document.getElementById("inputFilterTable");
            const query = filterInput ? filterInput.value.trim().toLowerCase() : "";
            const isPluz = typeof isCurrentUserAdmin === 'function' && isCurrentUserAdmin();
            const contrSvc = (typeof window !== 'undefined' && window.ContractorSupervisionService)
                ? window.ContractorSupervisionService
                : (typeof ContractorSupervisionService !== 'undefined' ? ContractorSupervisionService : null);
            const isContractorSup = Boolean(contrSvc && typeof contrSvc.canEditContractorSupervision === 'function' && contrSvc.canEditContractorSupervision());

            let visibleRecords = currentFiltered;
            if (query) {
                visibleRecords = currentFiltered.filter(r => {
                    const baseMatch = String(r.ticket || '').toLowerCase().includes(query) ||
                        String(r.estado || '').toLowerCase().includes(query) ||
                        String(r.empresa || '').toLowerCase().includes(query) ||
                        String(r.falla || '').toLowerCase().includes(query) ||
                        String(r.intervalo || '').toLowerCase().includes(query) ||
                        String(r.dia || '').toLowerCase().includes(query) ||
                        String(r.sed || '').toLowerCase().includes(query) ||
                        String(r.alimentador || '').toLowerCase().includes(query) ||
                        String(r.afectacion || '').toLowerCase().includes(query) ||
                        String(r.llamadas || '').toLowerCase().includes(query) ||
                        String(r.odm || '').toLowerCase().includes(query) ||
                        String(r.hora_inicio || r.fecha_inicio || '').toLowerCase().includes(query);
                    if (baseMatch) return true;
                    if (showPluzOpCol) {
                        if (isPluz && String(r.tecnico_fsm || '').toLowerCase().includes(query)) return true;
                        const itemEstPluz = r.estado_pluz || (typeof getTicketPluzStatus === 'function' ? getTicketPluzStatus(r.ticket) : 'SIN REGISTRO');
                        if (String(itemEstPluz || '').toLowerCase().includes(query)) return true;
                        if (isPluz && typeof getSupervisorDataForTicket === 'function') {
                            const sup = getSupervisorDataForTicket(r.ticket);
                            if (sup && sup.latest) {
                                return String(sup.latest.estadoOperativo || sup.latest.estado || '').toLowerCase().includes(query) ||
                                       String(sup.latest.detalleOperativo || sup.latest.detalle || '').toLowerCase().includes(query) ||
                                       String(sup.latest.estadoCritico || '').toLowerCase().includes(query) ||
                                       String(sup.latest.detalleCritico || '').toLowerCase().includes(query);
                            }
                        }
                    }
                    return false;
                });
            }

            if (!visibleRecords || visibleRecords.length === 0) {
                alert("⚠️ No hay registros visibles en la tabla para exportar.");
                return;
            }

            // Construir dataset enriquecido con las columnas de supervisión, suministro numérico y dirección
            const exportData = visibleRecords.map(r => {
                const supData = (isPluz && typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(r.ticket) : null;
                const latest = supData ? supData.latest : null;

                // Formatear Suministro en tipo NÚMERO nativo para Excel
                let suministroVal = "";
                const rawSum = r.suministro !== undefined ? r.suministro : (r.Suministro || "");
                if (rawSum && rawSum !== 'N/A') {
                    const clean = String(rawSum).replace(/\D+/g, '');
                    const n = parseInt(clean, 10);
                    suministroVal = (!isNaN(n) && n > 0) ? n : (rawSum !== 'N/A' ? rawSum : "");
                }

                // Dirección limpia (sin 'N/A')
                const rawDir = r.direccion !== undefined ? r.direccion : (r.Dirección || r.Direccion || "");
                const direccionVal = (rawDir && rawDir !== 'N/A') ? rawDir : "";

                const row = {
                    "Ticket": r.ticket || "",
                    "ODM": r.odm || "",
                    "Suministro": suministroVal,
                    "Dirección": direccionVal,
                    "Hora Inicio": r.hora_inicio || r.fecha_inicio || "",
                    "SED": r.sed || "",
                    "Falla": r.falla || "",
                    "Llamadas": r.llamadas !== undefined ? r.llamadas : "",
                    "Estado": r.estado || "",
                    "Empresa": r.empresa || "",
                    "Intervalo": r.intervalo || "",
                    "Alimentador": r.alimentador || "",
                    "Afectación": r.afectacion !== undefined ? r.afectacion : ""
                };

                if (isPluz) {
                    row["Técnico FSM"] = (r.tecnico_fsm && r.tecnico_fsm !== 'N/A' && r.tecnico_fsm !== '-') ? r.tecnico_fsm : "";
                    row["Estado Operativo (PLUZ)"] = latest ? (latest.estadoOperativo || latest.estado || "") : "";
                    row["JC"] = latest ? (latest.jefeCuadrilla || "") : "";
                    row["Fin Estimado (PLUZ)"] = latest ? (latest.finEstimado || "") : "";
                    row["Detalle Operativo (PLUZ)"] = latest ? (latest.detalleOperativo || latest.detalle || "") : "";
                    row["Criticidad (PLUZ)"] = latest ? (latest.estadoCritico || "") : "";
                    row["Detalle Criticidad (PLUZ)"] = latest ? (latest.detalleCritico || "") : "";
                }

                if (isContractorSup) {
                    const contrData = (contrSvc && typeof contrSvc.getContractorDataForTicket === 'function')
                        ? contrSvc.getContractorDataForTicket(r.ticket)
                        : null;
                    const contrLatest = contrData ? contrData.latest : null;
                    const contrEstado = contrLatest && contrLatest.estado ? String(contrLatest.estado).trim() : '';
                    const contrTecnico = contrLatest && contrLatest.tecnico ? String(contrLatest.tecnico).trim() : '';
                    let supSummary = 'Sin asignar';
                    if (contrLatest) {
                        if (contrEstado && contrTecnico) {
                            supSummary = `${contrEstado} — JC: ${contrTecnico}`;
                        } else if (contrEstado) {
                            supSummary = `${contrEstado} — Sin JC`;
                        } else if (contrTecnico) {
                            supSummary = `JC: ${contrTecnico}`;
                        }
                    }
                    row["Sup. Contratista"] = supSummary;
                    row["Técnico (JC)"] = contrTecnico || "Sin asignar";
                }

                row["Día"] = r.dia || "";
                row["Distrito"] = (r.distrito && r.distrito !== 'N/A') ? r.distrito : "";
                row["Latitud"] = r.latitud !== undefined && r.latitud !== null ? r.latitud : (r.lat || "");
                row["Longitud"] = r.longitud !== undefined && r.longitud !== null ? r.longitud : (r.lon || "");
                return row;
            });

            downloadExcel(exportData, 'indicadores_tabla_filtrada');
        };

        const downloadExecutedBase = async () => {
                let downloaded = false;

                const enrichForExport = async (filteredData, assignedContractor) => {
                    if (typeof DashboardManager !== 'undefined' && typeof DashboardManager.buildEnrichedExecutedExportRows === 'function') {
                        let cierreOmsRecords = [];
                        if (typeof DashboardManager.ensureCierreOmsRecordsForExport === 'function') {
                            cierreOmsRecords = await DashboardManager.ensureCierreOmsRecordsForExport(assignedContractor);
                        } else {
                            const contractorUpper = String(assignedContractor || '*').trim().toUpperCase();
                            const isEligible = contractorUpper === '*' || contractorUpper.split(',').some(c => c.trim() === 'ALFACO');
                            if (isEligible) {
                                const existing = Array.isArray(window.contractorCierreOmsRecords) ? window.contractorCierreOmsRecords : [];
                                if (existing.length > 0) {
                                    cierreOmsRecords = existing;
                                } else if (typeof loadContractorClosureHistory === 'function') {
                                    try {
                                        await loadContractorClosureHistory();
                                    } catch (_) {}
                                    cierreOmsRecords = Array.isArray(window.contractorCierreOmsRecords) ? window.contractorCierreOmsRecords : [];
                                }
                            }
                        }
                        return DashboardManager.buildEnrichedExecutedExportRows(filteredData, cierreOmsRecords);
                    }
                    return filteredData;
                };

                if (Array.isArray(window.ejecutadosRecords) && window.ejecutadosRecords.length > 0) {
                    const assignedContractor = sessionStorage.getItem("oms_assigned_contractor") || "*";
                    const filteredData = filterRecordsForAssignedContractor(window.ejecutadosRecords, assignedContractor);
                    if (filteredData.length === 0) {
                        alert('⚠️ No hay registros ejecutados para tu empresa en este período.');
                        return;
                    }
                    const exportRows = await enrichForExport(filteredData, assignedContractor);
                    downloadExcel(exportRows, 'base_ejecutados');
                    return;
                }

                // 1. Intentar descargar directamente desde Google Sheets (pestaña BASE_EJECUTADOS)
                if (GOOGLE_SHEET_EJECUTADOS_URL || GOOGLE_SHEET_CSV_URL) {
                    let targetUrl = GOOGLE_SHEET_EJECUTADOS_URL;
                    if (!targetUrl && GOOGLE_SHEET_CSV_URL) {
                        const match = GOOGLE_SHEET_CSV_URL.match(/\/d\/([a-zA-Z0-9-_]+)/);
                        if (match) {
                            targetUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=BASE_EJECUTADOS`;
                        }
                    }
                    if (targetUrl) {
                        try {
                            const fetchUrl = targetUrl + (targetUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
                            const res = await fetch(fetchUrl);
                            if (res.ok) {
                                const text = await res.text();
                                if (text && text.trim().length > 0 && !text.includes('<!DOCTYPE html>')) {
                                    const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
                                    if (parsed.data && parsed.data.length > 0) {
                                        const assignedContractor = sessionStorage.getItem("oms_assigned_contractor") || "*";
                                        const filteredData = filterRecordsForAssignedContractor(parsed.data, assignedContractor);
                                        if (filteredData.length === 0) {
                                            alert('⚠️ No hay registros ejecutados para tu empresa en este período.');
                                            return;
                                        }
                                        const exportRows = await enrichForExport(filteredData, assignedContractor);
                                        downloadExcel(exportRows, 'base_ejecutados');
                                        downloaded = true;
                                    }
                                }
                            }
                        } catch (e) {}
                    }
                }

                if (!downloaded) {
                    alert('⚠️ No se pudo obtener la base de ejecutados desde Google Sheets. Intenta nuevamente cuando la hoja esté disponible.');
                }
        };

        ['btn-download-base', 'btn-mobile-download-base'].forEach(id => {
            document.getElementById(id)?.addEventListener('click', downloadPendingBase);
        });
        ['btn-download-ejecutados', 'btn-mobile-download-ejecutados'].forEach(id => {
            document.getElementById(id)?.addEventListener('click', downloadExecutedBase);
        });

        // ==========================================================================
        // GESTIÓN DE SUPERVISIÓN Y NOVEDADES PLUZ (Modal e Historial)
        // ==========================================================================
        let currentSupervisorTicket = null;

        function getSupervisorBadgeClass(status) {
            const s = String(status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            if (s.includes('camino')) return 'sup-status-en-camino';
            if (s.includes('sitio')) return 'sup-status-en-sitio';
            if (s.includes('ejecuc')) return 'sup-status-en-ejecucion';
            if (s.includes('pendient')) return 'sup-status-pendiente';
            if (s.includes('impedid')) return 'sup-status-impedido';
            if (s.includes('derivad')) return 'sup-status-derivado';
            if (s.includes('falla')) return 'sup-status-buscando-falla';
            if (s.includes('maniobra')) return 'sup-status-maniobras';
            if (s.includes('material')) return 'sup-status-materiales';
            if (s.includes('normaliz') || s.includes('resuelt') || s.includes('cerrad') || s.includes('c. campo') || s.includes('c.campo') || s.includes('campo')) return 'sup-status-normalizado';
            return 'sup-status-generic';
        }

        function getCriticoBadgeClass(status) {
            const s = String(status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            if (s.includes('quant')) return 'sup-status-quantico';
            if (s.includes('vencid')) return 'sup-status-vencido';
            if (s.includes('crit')) return 'sup-status-critico';
            return 'sup-status-normal';
        }

        function openSupervisorModal(ticket) {
            if (typeof isCurrentUserAdmin === 'function' && !isCurrentUserAdmin()) return;
            const cleanTicket = String(ticket || '').trim();
            if (!cleanTicket) return;

            currentSupervisorTicket = cleanTicket;

            // Buscar datos del caso para encabezado
            const rec = (tdOmsRecords || []).find(r => String(r.ticket || '').trim().toLowerCase() === cleanTicket.toLowerCase()) ||
                        (mapLocations || []).find(l => String(l.ticket || '').trim().toLowerCase() === cleanTicket.toLowerCase()) || {};

            const modal = document.getElementById("supervisorModalOverlay");
            const tNum = document.getElementById("supModalTicketNum");
            const bEmp = document.getElementById("supModalBadgeEmpresa");
            const bEst = document.getElementById("supModalBadgeEstadoOms");
            const sSed = document.getElementById("supModalSed");
            const sAli = document.getElementById("supModalAlimentador");
            const sFal = document.getElementById("supModalFalla");
            
            const inJc = document.getElementById("supInputJefeCuadrilla");
            const inFinEst = document.getElementById("supInputFinEstimado");
            const inEstOp = document.getElementById("supInputEstadoOperativo");
            const inDetOp = document.getElementById("supInputDetalleOperativo");
            const inEstCrit = document.getElementById("supInputEstadoCritico");
            const inDetCrit = document.getElementById("supInputDetalleCritico");
            const feedback = document.getElementById("supSaveFeedback");

            const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(cleanTicket) : null;
            const supLatest = supData ? supData.latest : null;
            const clean = (typeof cleanSupVal === 'function') ? cleanSupVal : (v => (!v || /^n\/?a$/i.test(String(v).trim()) || String(v).trim() === '--' || String(v).trim() === 'null') ? '' : String(v).trim());

            if (tNum) tNum.textContent = cleanTicket;
            if (bEmp) bEmp.textContent = clean(rec.empresa) || clean(supLatest ? supLatest.empresa : '') || 'N/A';
            if (bEst) bEst.textContent = clean(rec.estado) || (supLatest ? clean(supLatest.estadoOperativo || supLatest.estado) : '') || 'PENDIENTE';
            if (sSed) sSed.textContent = clean(rec.sed) || clean(supLatest ? supLatest.sed : '') || 'N/A';
            if (sAli) sAli.textContent = clean(rec.alimentador) || clean(supLatest ? supLatest.alimentador : '') || 'N/A';
            if (sFal) sFal.textContent = clean(rec.falla) || 'Sin falla especificada';

            if (feedback) feedback.style.display = 'none';
            if (inFinEst) inFinEst.value = (supLatest && supLatest.finEstimado) ? formatForDateTimeLocal(supLatest.finEstimado) : '';

            // HERO CARD: En el layout ancho de 2 columnas (Propuesta A), la última novedad
            // se destaca directamente como primer elemento de la Línea de Tiempo abajo.
            const heroEl = document.getElementById("supHeroLatestContainer");
            if (heroEl) {
                heroEl.innerHTML = "";
                heroEl.style.display = "none";
            }

            // Tarjeta solo lectura de reporte del Contratista (si existe y feature activa)
            const contractorCardEl = document.getElementById("supContractorReportCard");
            if (contractorCardEl) {
                const cardHtml = (window.ContractorSupervisionService && typeof window.ContractorSupervisionService.renderPluzModalContractorCardHtml === 'function')
                    ? window.ContractorSupervisionService.renderPluzModalContractorCardHtml(cleanTicket)
                    : '';
                contractorCardEl.innerHTML = cardHtml;
                contractorCardEl.style.display = cardHtml ? "block" : "none";
            }

            // Heredar JC, estados seleccionados y detalle de criticidad previo (la nueva novedad operativa sí inicia limpia, nunca 'N/A')
            if (inJc) inJc.value = clean(supLatest ? supLatest.jefeCuadrilla : '');
            if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.syncSupervisorOperaLogContext === 'function') {
                ModalsManager.syncSupervisorOperaLogContext({
                    ticket: cleanTicket,
                    empresa: clean(rec.empresa) || clean(supLatest ? supLatest.empresa : '') || '',
                    heroJcName: clean(supLatest ? supLatest.jefeCuadrilla : ''),
                    inputJcValue: inJc ? inJc.value : ''
                });
            }
            if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.syncSedBitacoraContext === 'function') {
                ModalsManager.syncSedBitacoraContext({
                    ticket: cleanTicket,
                    sed: clean(rec.sed) || clean(supLatest ? supLatest.sed : '') || '',
                    alimentador: clean(rec.alimentador) || clean(supLatest ? supLatest.alimentador : '') || ''
                });
            }
            if (inEstOp) inEstOp.value = clean(supLatest ? (supLatest.estadoOperativo || supLatest.estado) : '') || 'PENDIENTE';
            if (inDetOp) inDetOp.value = '';
            if (inEstCrit) inEstCrit.value = clean(supLatest ? supLatest.estadoCritico : '');
            if (inDetCrit) inDetCrit.value = clean(supLatest ? supLatest.detalleCritico : '');

            updateSupervisorOperativoChipSelection(inEstOp ? inEstOp.value : '');
            updateSupervisorCriticoChipSelection(inEstCrit ? inEstCrit.value : '');
            renderSupervisorTimeline(cleanTicket);

            if (modal) {
                modal.style.display = "flex";
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                    ModalA11y.openModal(modal, {
                        role: 'dialog',
                        initialFocus: inDetOp,
                        focusDelay: 100,
                        canClose: () => {
                            const dd = document.getElementById('supJcDropdown');
                            if (dd && !dd.hidden) {
                                if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.hideJcDropdown === 'function') {
                                    ModalsManager.hideJcDropdown();
                                }
                                return false;
                            }
                            return true;
                        },
                        onClose: closeSupervisorModal
                    });
                } else {
                    setTimeout(() => {
                        if (inDetOp) inDetOp.focus();
                    }, 100);
                }
            }
        }

        function closeSupervisorModal() {
            if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.hideJcDropdown === 'function') {
                ModalsManager.hideJcDropdown();
            }
            const modal = document.getElementById("supervisorModalOverlay");
            if (modal) {
                modal.style.display = "none";
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(modal);
                }
            }
            currentSupervisorTicket = null;
        }

        function updateSupervisorOperativoChipSelection(selectedState) {
            const chips = document.querySelectorAll("#supQuickOperativoChips .sup-chip-btn");
            const clean = String(selectedState || '').trim().toUpperCase();
            chips.forEach(btn => {
                const val = String(btn.getAttribute("data-val") || '').trim().toUpperCase();
                const isMatch = val && (
                    clean === val ||
                    (val === 'C. CAMPO' && (clean === 'C.CAMPO' || clean === 'C. CAMPO' || clean.includes('CERRADO') || clean.includes('CAMPO')))
                );
                if (isMatch) {
                    btn.classList.add("active");
                } else {
                    btn.classList.remove("active");
                }
            });
        }

        function updateSupervisorCriticoChipSelection(selectedState) {
            const chips = document.querySelectorAll("#supQuickCriticoChips .sup-chip-btn");
            const clean = String(selectedState || '').trim().toUpperCase();
            chips.forEach(btn => {
                const val = String(btn.getAttribute("data-val") || '').trim().toUpperCase();
                if (clean === val) {
                    btn.classList.add("active");
                } else {
                    btn.classList.remove("active");
                }
            });
        }

        function renderSupervisorTimeline(ticket) {
            const container = document.getElementById("supTimelineContainer");
            const countEl = document.getElementById("supTimelineCount");
            if (!container) return;

            const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(ticket) : null;
            const history = (supData && Array.isArray(supData.history)) ? supData.history : [];

            if (countEl) countEl.textContent = history.length;

            if (history.length === 0) {
                container.innerHTML = `
                    <div class="sup-tl-empty">
                        🛡️ Aún no hay registros de supervisión para el ticket #${escapeHtml(ticket)}.<br>
                        Selecciona un estado y escribe una novedad arriba para comenzar la bitácora.
                    </div>
                `;
                return;
            }

            const clean = (typeof cleanSupVal === 'function') ? cleanSupVal : (v => (!v || /^n\/?a$/i.test(String(v).trim()) || String(v).trim() === '--' || String(v).trim() === 'null') ? '' : String(v).trim());

            container.innerHTML = history.map((entry, idx) => {
                const isLatest = idx === 0;
                const opEst = clean(entry.estadoOperativo || entry.estado) || 'PENDIENTE';
                const critEst = clean(entry.estadoCritico);
                const opBadgeClass = getSupervisorBadgeClass(opEst);
                const critBadgeClass = critEst ? getCriticoBadgeClass(critEst) : '';
                const jcVal = clean(entry.jefeCuadrilla);
                const opDet = clean(entry.detalleOperativo || entry.detalle);
                const critDet = clean(entry.detalleCritico);

                let cardModifier = '';
                const opNorm = String(opEst).toLowerCase();
                const critNorm = String(critEst).toLowerCase();
                if (critNorm.includes('crit')) cardModifier = 'is-critico';
                else if (critNorm.includes('quant')) cardModifier = 'is-quantico';
                else if (critNorm.includes('vencid')) cardModifier = 'is-vencido';
                else if (opNorm.includes('impedid')) cardModifier = 'is-impedido';
                else if (opNorm.includes('derivad')) cardModifier = 'is-derivado';
                else if (opNorm.includes('ejecuc')) cardModifier = 'is-en-ejecucion';
                else if (opNorm.includes('camino')) cardModifier = 'is-en-camino';
                else if (opNorm.includes('normaliz') || opNorm.includes('cerrad') || opNorm.includes('campo')) cardModifier = 'is-normalizado';

                return `
                    <div class="sup-timeline-card ${cardModifier}${isLatest ? ' is-latest-entry' : ''}">
                        <div class="sup-tl-head">
                            <div class="sup-tl-badges">
                                ${isLatest ? '<span class="sup-timeline-latest-badge">📌 ÚLTIMA</span>' : ''}
                                <span class="sup-status-badge ${opBadgeClass}">⚙️ ${escapeHtml(opEst)}</span>
                                ${critEst ? `<span class="sup-status-badge ${critBadgeClass}">⚡ ${escapeHtml(critEst)}</span>` : ''}
                            </div>
                            <span class="sup-tl-date">🕒 ${escapeHtml(entry.fecha || '')}</span>
                        </div>
                        ${jcVal ? `
                            <div class="sup-tl-jc">
                                JC: <span class="sup-tl-jc-val">${escapeHtml(jcVal)}</span>
                            </div>
                        ` : ''}
                        ${entry.finEstimado ? `
                            <div class="sup-tl-eta">
                                ⏱️ Fin Estimado: <span>${escapeHtml(formatShortDate(entry.finEstimado) || entry.finEstimado)}</span>
                            </div>
                        ` : ''}
                        ${opDet ? `
                            <div class="sup-tl-detail">
                                <b>Operativo:</b> ${escapeHtml(opDet)}
                            </div>
                        ` : ''}
                        ${critDet ? `
                            <div class="sup-tl-detail sup-tl-detail--crit">
                                <b>Criticidad:</b> ${escapeHtml(critDet)}
                            </div>
                        ` : ''}
                        <div class="sup-tl-author">
                            Registrado por: <b>${escapeHtml(entry.usuario || 'PLUZ')}</b>
                        </div>
                    </div>
                `;
            }).join("");
        }

        async function saveSupervisorLog() {
            if (!currentSupervisorTicket) return;
            const inJc = document.getElementById("supInputJefeCuadrilla");
            const inFinEst = document.getElementById("supInputFinEstimado");
            const inEstOp = document.getElementById("supInputEstadoOperativo");
            const inDetOp = document.getElementById("supInputDetalleOperativo");
            const inEstCrit = document.getElementById("supInputEstadoCritico");
            const inDetCrit = document.getElementById("supInputDetalleCritico");
            const btnSave = document.getElementById("btnSaveSupervisorLog");
            const feedback = document.getElementById("supSaveFeedback");

            const clean = (typeof cleanSupVal === 'function') ? cleanSupVal : (v => (!v || /^n\/?a$/i.test(String(v).trim()) || String(v).trim() === '--' || String(v).trim() === 'null') ? '' : String(v).trim());

            const jefeCuadrilla = clean(inJc ? inJc.value : "").toUpperCase();
            const finEstimado = clean(inFinEst ? inFinEst.value : "");
            const estadoOperativo = clean(inEstOp ? inEstOp.value : "").toUpperCase();
            const detalleOperativo = clean(inDetOp ? inDetOp.value : "");
            const estadoCritico = clean(inEstCrit ? inEstCrit.value : "").toUpperCase();
            const detalleCritico = clean(inDetCrit ? inDetCrit.value : "");

            if (!estadoOperativo && !estadoCritico && !jefeCuadrilla && !finEstimado) {
                if (feedback) {
                    feedback.style.color = "#dc2626";
                    feedback.textContent = "⚠️ Debes ingresar al menos un estado operativo, JC o nivel de criticidad.";
                    feedback.style.display = "block";
                }
                return;
            }

            if (btnSave) {
                btnSave.disabled = true;
                btnSave.textContent = "⏳ Guardando...";
            }
            if (feedback) {
                feedback.style.color = "#0284c7";
                feedback.textContent = "Guardando actualización...";
                feedback.style.display = "block";
            }

            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const localTimestamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

            // Extraer metadatos de contexto del ticket (SED, Hora de Inicio, Alimentador, Empresa)
            const targetRec = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) ? tdOmsRecords.find(r => String(r.ticket || '').trim().toLowerCase() === currentSupervisorTicket.toLowerCase()) : null) ||
                              (typeof mapLocations !== 'undefined' && Array.isArray(mapLocations) ? mapLocations.find(l => String(l.ticket || '').trim().toLowerCase() === currentSupervisorTicket.toLowerCase()) : null) || {};

            const supDataCurrent = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(currentSupervisorTicket) : null;
            const supLatestCurrent = supDataCurrent ? supDataCurrent.latest : null;

            const sedRaw = clean(targetRec.sed) || clean(supLatestCurrent ? supLatestCurrent.sed : '') || clean(document.getElementById("supModalSed") ? document.getElementById("supModalSed").textContent : '');
            const cleanSedVal = sedRaw;

            const horaIniRaw = clean(targetRec.hora_inicio || targetRec.fecha_inicio) || clean(supLatestCurrent ? supLatestCurrent.horaInicio : '');
            const cleanHoraIniVal = horaIniRaw;

            const aliRaw = clean(targetRec.alimentador) || clean(supLatestCurrent ? supLatestCurrent.alimentador : '') || clean(document.getElementById("supModalAlimentador") ? document.getElementById("supModalAlimentador").textContent : '');
            const cleanAliVal = aliRaw;

            const empRaw = clean(targetRec.empresa) || clean(supLatestCurrent ? supLatestCurrent.empresa : '') || clean(document.getElementById("supModalBadgeEmpresa") ? document.getElementById("supModalBadgeEmpresa").textContent : '');
            const cleanEmpVal = empRaw;

            const optimisticEntry = {
                fecha: localTimestamp,
                ticket: currentSupervisorTicket,
                sed: cleanSedVal,
                horaInicio: cleanHoraIniVal,
                alimentador: cleanAliVal,
                empresa: cleanEmpVal,
                estadoOperativo: estadoOperativo,
                detalleOperativo: detalleOperativo,
                jefeCuadrilla: jefeCuadrilla,
                finEstimado: finEstimado,
                estadoCritico: estadoCritico,
                detalleCritico: detalleCritico,
                estado: estadoOperativo || estadoCritico,
                detalle: detalleOperativo || detalleCritico,
                usuario: 'PLUZ'
            };

            // 1. Actualización optimista inmediata en memoria
            if (typeof addSupervisorLogOptimistic === 'function') {
                addSupervisorLogOptimistic(optimisticEntry);
            }
            renderSupervisorTimeline(currentSupervisorTicket);
            renderTdOmsTable(getFilteredTdOms());
            if (typeof setupMapMarkers === 'function') setupMapMarkers(); else if (typeof renderMapMarkers === 'function') renderMapMarkers();

            // Actualizar la Hero Card superior con el nuevo estado recién guardado
            const heroEl = document.getElementById("supHeroLatestContainer");
            if (heroEl) {
                const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(currentSupervisorTicket) : null;
                const supLatest = supData ? supData.latest : null;
                if (supLatest) {
                    const opEst = supLatest.estadoOperativo || supLatest.estado || 'PENDIENTE';
                    const critEst = supLatest.estadoCritico || '';
                    const opBadgeClass = getSupervisorBadgeClass(opEst);
                    const critBadgeClass = critEst ? getCriticoBadgeClass(critEst) : '';
                    const jcVal = supLatest.jefeCuadrilla || '';
                    const opDet = supLatest.detalleOperativo || supLatest.detalle || '';
                    const critDet = supLatest.detalleCritico || '';

                    let borderClass = 'is-en-ejecucion';
                    const critNorm = String(critEst).toLowerCase();
                    const opNorm = String(opEst).toLowerCase();
                    if (critNorm.includes('crit')) borderClass = 'has-critico';
                    else if (critNorm.includes('quant')) borderClass = 'has-quantico';
                    else if (critNorm.includes('vencid')) borderClass = 'has-vencido';
                    else if (opNorm.includes('impedid')) borderClass = 'has-impedido';
                    else if (opNorm.includes('normaliz') || opNorm.includes('cerrad') || opNorm.includes('campo')) borderClass = 'has-normalizado';

                    heroEl.innerHTML = `
                        <div class="sup-hero-card ${borderClass}">
                            <div class="sup-tl-head">
                                <div class="sup-tl-badges">
                                    <span class="sup-hero-label">📌 Última Novedad:</span>
                                    <span class="sup-status-badge ${opBadgeClass}">⚙️ ${escapeHtml(opEst)}</span>
                                    ${critEst ? `<span class="sup-status-badge ${critBadgeClass}">${escapeHtml(critEst)}</span>` : ''}
                                </div>
                                <span class="sup-tl-date">🕒 ${escapeHtml(supLatest.fecha || '')} • por <b>${escapeHtml(supLatest.usuario || 'PLUZ')}</b></span>
                            </div>
                            ${jcVal ? `<div class="sup-hero-jc-row"><span>JC: <span class="sup-tl-jc-val">${escapeHtml(jcVal)}</span></span><span id="supHeroJcMeta" class="sup-hero-jc-meta"></span></div>` : ''}
                            ${opDet ? `<div class="sup-tl-detail"><b>Operativo:</b> ${escapeHtml(opDet)}</div>` : ''}
                            ${critDet && !/^n\/?a$/i.test(critDet) ? `<div class="sup-tl-detail sup-tl-detail--crit"><b>Criticidad:</b> ${escapeHtml(critDet)}</div>` : ''}
                        </div>
                    `;
                    heroEl.style.display = "block";
                }
            }

            // Limpiar inputs de notas tras guardar
            if (inDetOp) inDetOp.value = '';
            if (inDetCrit) inDetCrit.value = '';

            // 2. Persistencia en Backend / Google Sheets
            try {
                const userRole = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('oms_user_role') : 'admin';
                const resp = await fetch('/api/update-supervisor-status', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-user-role': userRole || 'admin'
                    },
                    body: JSON.stringify({
                        ticket: currentSupervisorTicket,
                        sed: cleanSedVal,
                        horaInicio: cleanHoraIniVal,
                        alimentador: cleanAliVal,
                        empresa: cleanEmpVal,
                        estadoOperativo: estadoOperativo,
                        detalleOperativo: detalleOperativo,
                        jefeCuadrilla: jefeCuadrilla,
                        finEstimado: finEstimado,
                        estadoCritico: estadoCritico,
                        detalleCritico: detalleCritico,
                        role: userRole || 'admin'
                    })
                });

                const data = await resp.json();

                if (resp.ok && data.success) {
                    if (feedback) {
                        feedback.style.color = "#16a34a";
                        feedback.textContent = "✅ " + (data.message || "Guardado exitosamente.");
                        feedback.style.display = "block";
                    }
                    if (typeof showAppNotification === 'function') {
                        showAppNotification(`Novedad registrada para ticket #${currentSupervisorTicket}`, 'success');
                    }
                    setTimeout(() => {
                        closeSupervisorModal();
                    }, 1100);
                } else {
                    if (feedback) {
                        feedback.style.color = "#dc2626";
                        feedback.textContent = "⚠️ " + (data.message || "Error al sincronizar con Sheets.");
                        feedback.style.display = "block";
                    }
                }
            } catch (err) {
                console.error("Error guardando novedad de supervisión:", err);
                if (feedback) {
                    feedback.style.color = "#f59e0b";
                    feedback.textContent = "Guardado localmente (sin conexión a Sheets).";
                    feedback.style.display = "block";
                }
            } finally {
                if (btnSave) {
                    btnSave.disabled = false;
                    btnSave.textContent = "💾 Guardar Novedad";
                }
            }
        }


        // ========================================================
        // REGISTRO MASIVO A EN EJECUCIÓN (SUPERVISIÓN PLUZ)
        // ========================================================
        function getLimaTodayStr() {
            try {
                return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
            } catch (e) {
                const now = new Date();
                const utcMs = now.getTime() + (now.getTimezoneOffset() * 60000);
                const limaTime = new Date(utcMs - (5 * 3600000));
                const pad = n => String(n).padStart(2, '0');
                return `${limaTime.getFullYear()}-${pad(limaTime.getMonth() + 1)}-${pad(limaTime.getDate())}`;
            }
        }

        function parseDateTimeCandidate(val) {
            if (!val || (typeof val !== 'string' && typeof val !== 'number')) return '';
            const str = String(val).trim();
            if (!str) return '';

            const pad = n => String(n).padStart(2, '0');

            // 1. Detectar si el valor es solo hora (HH:MM, HH:MM:SS, h:mm a, 14:30 hrs, etc.)
            const timeOnlyMatch = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?\s*m\.?|\s*hrs?|\s*hs?))?$/i);
            if (timeOnlyMatch) {
                let hh = parseInt(timeOnlyMatch[1], 10);
                const mm = parseInt(timeOnlyMatch[2], 10);
                const mod = (timeOnlyMatch[4] || '').toLowerCase().replace(/\./g, '').trim();

                if (mod === 'pm' || mod === 'p m') {
                    if (hh < 12) hh += 12;
                } else if (mod === 'am' || mod === 'a m') {
                    if (hh === 12) hh = 0;
                }

                if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
                    return `${getLimaTodayStr()} ${pad(hh)}:${pad(mm)}`;
                }
            }

            // 2. Fecha completa DD/MM/YYYY HH:MM o DD-MM-YYYY HH:MM
            const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?\s*m\.?))?$/i);
            if (dmyMatch) {
                const dd = parseInt(dmyMatch[1], 10);
                const mon = parseInt(dmyMatch[2], 10);
                const yyyy = parseInt(dmyMatch[3], 10);
                let hh = parseInt(dmyMatch[4], 10);
                const mm = parseInt(dmyMatch[5], 10);
                const mod = (dmyMatch[7] || '').toLowerCase().replace(/\./g, '').trim();

                if (mod === 'pm' || mod === 'p m') {
                    if (hh < 12) hh += 12;
                } else if (mod === 'am' || mod === 'a m') {
                    if (hh === 12) hh = 0;
                }

                if (mon >= 1 && mon <= 12 && dd >= 1 && dd <= 31 && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
                    return `${yyyy}-${pad(mon)}-${pad(dd)} ${pad(hh)}:${pad(mm)}`;
                }
            }

            // 3. Fecha completa YYYY-MM-DD HH:MM o YYYY/MM/DD HH:MM
            const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?\s*m\.?))?$/i);
            if (ymdMatch) {
                const yyyy = parseInt(ymdMatch[1], 10);
                const mon = parseInt(ymdMatch[2], 10);
                const dd = parseInt(ymdMatch[3], 10);
                let hh = parseInt(ymdMatch[4], 10);
                const mm = parseInt(ymdMatch[5], 10);
                const mod = (ymdMatch[7] || '').toLowerCase().replace(/\./g, '').trim();

                if (mod === 'pm' || mod === 'p m') {
                    if (hh < 12) hh += 12;
                } else if (mod === 'am' || mod === 'a m') {
                    if (hh === 12) hh = 0;
                }

                if (mon >= 1 && mon <= 12 && dd >= 1 && dd <= 31 && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
                    return `${yyyy}-${pad(mon)}-${pad(dd)} ${pad(hh)}:${pad(mm)}`;
                }
            }

            // 4. ISO con zona horaria o T (ej: 2026-11-02T16:30:00Z)
            if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
                const parsed = new Date(str);
                if (!isNaN(parsed.getTime())) {
                    try {
                        const parts = new Intl.DateTimeFormat('en-CA', {
                            timeZone: 'America/Lima',
                            year: 'numeric',
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false
                        }).formatToParts(parsed);
                        const p = {};
                        parts.forEach(part => p[part.type] = part.value);
                        const hourVal = p.hour === '24' ? '00' : p.hour;
                        return `${p.year}-${p.month}-${p.day} ${hourVal}:${p.minute}`;
                    } catch (e) {
                        return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
                    }
                }
            }

            return '';
        }

        function parseBulkTicketsWithJc(rawText) {
            if (!rawText || typeof rawText !== 'string') return [];
            
            const lines = rawText.split(/\r?\n/);
            const resultMap = new Map();
            const isPlaceholder = s => (!s || /^n\/?a$/i.test(s) || s === '-' || s === '--' || s.toLowerCase() === 'null');

            lines.forEach(rawLine => {
                const line = rawLine.trim();
                if (!line) return;

                // Si la línea contiene tabulación (copiado clásico de 2+ columnas de Excel)
                if (line.includes('\t')) {
                    const parts = line.split('\t').map(p => p.trim());
                    const ticketIdx = parts.findIndex(p => /\b\d{5,12}\b/.test(p));
                    if (ticketIdx !== -1) {
                        const ticketMatch = parts[ticketIdx].match(/\b\d{5,12}\b/);
                        const ticket = ticketMatch ? ticketMatch[0] : '';
                        if (ticket) {
                            let jc = '';
                            let finEstimado = '';
                            const otherParts = parts.filter((_, idx) => idx !== ticketIdx);

                            if (parts.length >= 3) {
                                for (const other of otherParts) {
                                    if (!other || isPlaceholder(other)) continue;
                                    const dt = parseDateTimeCandidate(other);
                                    if (dt && !finEstimado) {
                                        finEstimado = dt;
                                    } else if (!jc && !dt) {
                                        jc = other.toUpperCase();
                                    }
                                }
                            } else if (parts.length === 2) {
                                const other = otherParts[0] || '';
                                if (other && !isPlaceholder(other)) {
                                    const dt = parseDateTimeCandidate(other);
                                    if (dt) {
                                        finEstimado = dt;
                                    } else {
                                        jc = other.toUpperCase();
                                    }
                                }
                            }

                            resultMap.set(ticket, { ticket, jc, finEstimado });
                            return;
                        }
                    }
                }

                // Si hay múltiples tickets en la misma línea (ej: "12345, 67890" o texto libre)
                const allTicketMatches = line.match(/\b\d{5,12}\b/g) || [];
                if (allTicketMatches.length > 1) {
                    allTicketMatches.forEach(t => {
                        if (!resultMap.has(t)) {
                            resultMap.set(t, { ticket: t, jc: '', finEstimado: '' });
                        }
                    });
                    return;
                }

                // Si hay exactamente un ticket en la línea
                if (allTicketMatches.length === 1) {
                    const ticket = allTicketMatches[0];
                    let rest = line.replace(ticket, '').trim();
                    // Limpiar separadores comunes como guiones, comas, dos puntos, barras
                    rest = rest.replace(/^[\s,;\-|:]+|[\s,;\-|:]+$/g, '').trim();
                    let jcVal = '';
                    let finEstVal = '';
                    if (rest && !isPlaceholder(rest)) {
                        const dt = parseDateTimeCandidate(rest);
                        if (dt) {
                            finEstVal = dt;
                        } else {
                            jcVal = rest.toUpperCase();
                        }
                    }
                    resultMap.set(ticket, { ticket, jc: jcVal, finEstimado: finEstVal });
                }
            });

            return Array.from(resultMap.values());
        }

        function parseBulkTickets(rawText) {
            return parseBulkTicketsWithJc(rawText).map(item => item.ticket);
        }

        function setBulkPluzSelectedEstado(estadoVal) {
            const target = String(estadoVal || 'EN EJECUCION').trim().toUpperCase();
            const chips = document.querySelectorAll('#bulkPluzEstadoChips .sup-chip-btn');
            chips.forEach(btn => {
                const val = String(btn.getAttribute('data-val') || '').trim().toUpperCase();
                const isActive = (val === target);
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            });
        }

        function getSelectedBulkPluzEstado() {
            const chips = document.querySelectorAll('#bulkPluzEstadoChips .sup-chip-btn');
            for (let i = 0; i < chips.length; i++) {
                const btn = chips[i];
                if (btn && btn.classList && btn.classList.contains('active')) {
                    const val = String(btn.getAttribute('data-val') || '').trim().toUpperCase();
                    if (val) return val;
                }
            }
            return 'EN EJECUCION';
        }

        const bulkJcUserOverrides = new Map();

        function findBulkTicketEmpresa(ticket) {
            const key = String(ticket || '').trim().toLowerCase();
            if (!key) return '';
            const rec = (Array.isArray(tdOmsRecords) ? tdOmsRecords.find(r => String(r.ticket || '').trim().toLowerCase() === key) : null) ||
                        (Array.isArray(mapLocations) ? mapLocations.find(l => String(l.ticket || '').trim().toLowerCase() === key) : null) || null;
            if (rec && rec.empresa && String(rec.empresa).trim().toUpperCase() !== 'N/A') {
                return String(rec.empresa).trim().toUpperCase();
            }
            const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(ticket) : null;
            if (supData && supData.latest && supData.latest.empresa && String(supData.latest.empresa).trim().toUpperCase() !== 'N/A') {
                return String(supData.latest.empresa).trim().toUpperCase();
            }
            return '';
        }

        function resolveBulkJcForItem(item, empresa) {
            const ticketKey = String(item.ticket || '').trim().toLowerCase();
            const rawJc = String(item.jc || '').trim().toUpperCase();
            const hasSvc = (typeof OperaLogService !== 'undefined' && typeof OperaLogService.findSimilarFieldMatches === 'function');
            const matchInfo = hasSvc
                ? OperaLogService.findSimilarFieldMatches(rawJc, empresa)
                : { exactMatch: null, autoSelected: null, suggestions: [], sameCompanyAll: [] };

            if (bulkJcUserOverrides.has(ticketKey)) {
                const chosen = String(bulkJcUserOverrides.get(ticketKey) || '').trim().toUpperCase();
                const isOperaLogMatch = hasSvc && chosen ? Boolean(OperaLogService.findMatchByJcName(chosen, empresa)) : false;
                return {
                    value: chosen,
                    mode: !chosen ? 'empty' : (isOperaLogMatch ? 'exact' : 'custom'),
                    matchInfo
                };
            }
            if (matchInfo.exactMatch) {
                return { value: matchInfo.exactMatch.nombres, mode: 'exact', matchInfo };
            }
            if (matchInfo.autoSelected) {
                return { value: matchInfo.autoSelected.nombres, mode: 'auto', matchInfo };
            }
            return { value: rawJc, mode: rawJc ? 'custom' : 'empty', matchInfo };
        }

        function openBulkPluzModal() {
            if (typeof isCurrentUserAdmin === 'function' && !isCurrentUserAdmin()) return;
            const modal = document.getElementById('bulkPluzModalOverlay');
            if (!modal) return;

            bulkJcUserOverrides.clear();
            const inputTickets = document.getElementById('bulkPluzTicketsInput');
            const alertEl = document.getElementById('bulkPluzAlert');
            const previewContainer = document.getElementById('bulkPluzPreviewContainer');
            const previewList = document.getElementById('bulkPluzPreviewList');

            if (inputTickets) inputTickets.value = '';
            if (previewList) previewList.innerHTML = '';
            if (previewContainer) previewContainer.style.display = 'none';
            if (alertEl) {
                alertEl.style.display = 'none';
                alertEl.textContent = '';
            }

            setBulkPluzSelectedEstado('EN EJECUCION');
            updateBulkPluzCounter();
            modal.style.display = 'flex';
            if (typeof OperaLogService !== 'undefined' && typeof OperaLogService.loadTodayTurns === 'function' && OperaLogService.getCachedRows().length === 0) {
                OperaLogService.loadTodayTurns(false).then(() => {
                    if (modal.style.display !== 'none') updateBulkPluzCounter();
                }).catch(() => {});
            }
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                ModalA11y.openModal(modal, {
                    role: 'dialog',
                    initialFocus: inputTickets,
                    focusDelay: 80,
                    onClose: closeBulkPluzModal
                });
            } else if (inputTickets) {
                setTimeout(() => inputTickets.focus(), 80);
            }
        }

        function closeBulkPluzModal() {
            const modal = document.getElementById('bulkPluzModalOverlay');
            if (modal) {
                modal.style.display = 'none';
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(modal);
                }
            }
            bulkJcUserOverrides.clear();
        }

        function updateBulkPluzCounter() {
            const inputTickets = document.getElementById('bulkPluzTicketsInput');
            const countEl = document.getElementById('bulkPluzDetectionCount');
            const matchedEl = document.getElementById('bulkPluzMatchedCount');
            const previewContainer = document.getElementById('bulkPluzPreviewContainer');
            const previewList = document.getElementById('bulkPluzPreviewList');
            const previewSummary = document.getElementById('bulkPluzPreviewSummary');
            if (!countEl) return;

            const raw = inputTickets ? inputTickets.value : '';
            const items = parseBulkTicketsWithJc(raw);
            const total = items.length;

            const activeSet = new Set();
            if (Array.isArray(tdOmsRecords)) {
                tdOmsRecords.forEach(r => {
                    const tk = String(r.ticket || '').trim().toLowerCase();
                    if (tk) activeSet.add(tk);
                });
            }

            let matched = 0;
            let assignedJcCount = 0;
            let assignedFinCount = 0;
            items.forEach(it => {
                if (activeSet.has(it.ticket.toLowerCase())) matched++;
                if (it.jc) assignedJcCount++;
                if (it.finEstimado) assignedFinCount++;
            });

            let details = [];
            if (assignedJcCount > 0) details.push(`${assignedJcCount} con JC`);
            if (assignedFinCount > 0) details.push(`${assignedFinCount} con Hora Límite`);
            const detailStr = details.length > 0 ? ` (${details.join(', ')})` : '';

            countEl.textContent = `🔍 ${total} ticket${total === 1 ? '' : 's'} detectado${total === 1 ? '' : 's'}${detailStr}`;
            if (matchedEl) {
                matchedEl.textContent = `(${matched} activo${matched === 1 ? '' : 's'} en OMS)`;
            }

            // Renderizar Vista Previa de Asignaciones (Ticket ➔ JC ➔ Fin Estimado)
            if (previewContainer && previewList) {
                if (total === 0) {
                    previewContainer.style.display = 'none';
                    previewList.innerHTML = '';
                } else {
                    previewContainer.style.display = 'block';
                    if (previewSummary) {
                        previewSummary.textContent = `${total} total | ${assignedJcCount} con JC | ${assignedFinCount} con Hora Límite | ${matched} en OMS`;
                    }
                    const limaToday = getLimaTodayStr();
                    let operaLogMatchedCount = 0;
                    const prevScrollTop = previewList.scrollTop || 0;
                    previewList.innerHTML = items.map(it => {
                        const inOms = activeSet.has(it.ticket.toLowerCase());
                        const empVal = findBulkTicketEmpresa(it.ticket);
                        const resolved = resolveBulkJcForItem(it, empVal);
                        if (resolved.mode === 'exact' || resolved.mode === 'auto') operaLogMatchedCount++;

                        const omsBadge = inOms
                            ? `<span class="bulk-jc-tag bulk-jc-tag-exact">OMS ✓</span>`
                            : `<span class="bulk-emp-pill">no en vista</span>`;
                        const empBadge = empVal
                            ? `<span class="bulk-emp-pill">${escapeHtml(empVal)}</span>`
                            : '';

                        const hasOperaLogOptions = (resolved.matchInfo.suggestions.length > 0 || resolved.matchInfo.sameCompanyAll.length > 0);
                        let jcControlHtml = '';

                        if (hasOperaLogOptions) {
                            const seenNames = new Set();
                            const formatOptLabel = (row, prefix = '') => {
                                const parts = [row.nombres];
                                if (row.frente) parts.push(`[${row.frente}]`);
                                return `${prefix}${parts.join(' ')}`;
                            };

                            let optsHtml = '';
                            if (resolved.matchInfo.suggestions.length > 0) {
                                optsHtml += `<optgroup label="✨ Sugeridos OperaLog">`;
                                resolved.matchInfo.suggestions.forEach(s => {
                                    const nameKey = s.row.nombres;
                                    if (seenNames.has(nameKey)) return;
                                    seenNames.add(nameKey);
                                    const sel = resolved.value === nameKey ? ' selected' : '';
                                    optsHtml += `<option value="${escapeHtml(nameKey)}"${sel}>${escapeHtml(formatOptLabel(s.row, '✨ '))}</option>`;
                                });
                                optsHtml += `</optgroup>`;
                            }

                            const rawJc = String(it.jc || '').trim().toUpperCase();
                            if (rawJc && !seenNames.has(rawJc)) {
                                const sel = resolved.value === rawJc ? ' selected' : '';
                                optsHtml += `<option value="${escapeHtml(rawJc)}"${sel}>Mantener: "${escapeHtml(rawJc)}"</option>`;
                                seenNames.add(rawJc);
                            } else if (!rawJc) {
                                const sel = !resolved.value ? ' selected' : '';
                                optsHtml += `<option value=""${sel}>(Sin JC)</option>`;
                            }

                            const remainingSame = resolved.matchInfo.sameCompanyAll.filter(r => !seenNames.has(r.nombres));
                            if (remainingSame.length > 0) {
                                optsHtml += `<optgroup label="En turno — ${escapeHtml(empVal || 'BT')}">`;
                                remainingSame.forEach(r => {
                                    const sel = resolved.value === r.nombres ? ' selected' : '';
                                    optsHtml += `<option value="${escapeHtml(r.nombres)}"${sel}>${escapeHtml(formatOptLabel(r))}</option>`;
                                });
                                optsHtml += `</optgroup>`;
                            }

                            const statusTag = resolved.mode === 'auto'
                                ? `<span class="bulk-jc-tag bulk-jc-tag-auto" title="Pre-seleccionado automáticamente desde OperaLog">✨ Auto</span>`
                                : (resolved.mode === 'exact'
                                    ? `<span class="bulk-jc-tag bulk-jc-tag-exact" title="Coincide con OperaLog BT hoy">✓ OperaLog</span>`
                                    : '');

                            jcControlHtml = `
                                <div class="bulk-jc-selector-wrap">
                                    <select class="bulk-jc-select is-${resolved.mode}" data-bulk-ticket="${escapeHtml(it.ticket)}" aria-label="Seleccionar JC para ticket ${escapeHtml(it.ticket)}">
                                        ${optsHtml}
                                    </select>
                                    ${statusTag}
                                </div>
                            `;
                        } else {
                            jcControlHtml = it.jc
                                ? `<span class="bulk-jc-pill">👷 ${escapeHtml(it.jc)}</span>`
                                : `<span class="bulk-muted-tag">(Sin JC)</span>`;
                        }
                        
                        let finBadge = `<span class="bulk-muted-tag">(Sin hora límite)</span>`;
                        if (it.finEstimado) {
                            let displayTime = '';
                            if (it.finEstimado.startsWith(limaToday)) {
                                displayTime = it.finEstimado.slice(11, 16);
                            } else {
                                const parts = it.finEstimado.split(' ');
                                const dateParts = (parts[0] || '').split('-');
                                const timePart = parts[1] || '';
                                if (dateParts.length === 3) {
                                    displayTime = `${dateParts[2]}/${dateParts[1]} ${timePart.slice(0, 5)}`;
                                } else {
                                    displayTime = it.finEstimado;
                                }
                            }
                            finBadge = `<span class="bulk-fin-pill">⏱️ Fin Est: ${displayTime}</span>`;
                        }

                        return `
                            <div class="bulk-preview-row">
                                <div class="bulk-preview-left">
                                    <span class="bulk-preview-ticket">#${escapeHtml(it.ticket)}</span>
                                    ${omsBadge}
                                    ${empBadge}
                                </div>
                                <div class="bulk-preview-right">
                                    ${jcControlHtml}
                                    ${finBadge}
                                </div>
                            </div>
                        `;
                    }).join('');
                    previewList.scrollTop = prevScrollTop;
                    if (previewSummary) {
                        const opStr = operaLogMatchedCount > 0 ? ` | ✨ ${operaLogMatchedCount} OperaLog` : '';
                        previewSummary.textContent = `${total} total | ${assignedJcCount} con JC${opStr} | ${assignedFinCount} con Hora Límite | ${matched} en OMS`;
                    }
                }
            }
        }

        function setBulkPluzAlertState(alertEl, variant, message) {
            if (!alertEl) return;
            alertEl.classList.remove('ops-alert--error', 'ops-alert--info', 'ops-alert--success');
            if (!variant) {
                alertEl.style.display = 'none';
                alertEl.textContent = '';
                return;
            }
            alertEl.classList.add(`ops-alert--${variant}`);
            alertEl.style.display = 'block';
            alertEl.textContent = message;
        }

        async function executeBulkPluzEnEjecucion() {
            const inputTickets = document.getElementById('bulkPluzTicketsInput');
            const alertEl = document.getElementById('bulkPluzAlert');
            const btnSubmit = document.getElementById('btnSubmitBulkPluz');
            const spinner = document.getElementById('bulkPluzSubmitSpinner');
            const textEl = document.getElementById('bulkPluzSubmitText');

            const rawText = inputTickets ? inputTickets.value : '';
            const items = parseBulkTicketsWithJc(rawText);

            if (items.length === 0) {
                setBulkPluzAlertState(alertEl, 'error', '⚠️ Ingresa o pega al menos un número de ticket válido con o sin JC.');
                return;
            }

            const clean = (typeof cleanSupVal === 'function') ? cleanSupVal : (v => (!v || /^n\/?a$/i.test(String(v).trim()) || String(v).trim() === '--' || String(v).trim() === 'null') ? '' : String(v).trim());
            const selectedEstado = getSelectedBulkPluzEstado();

            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const localTimestamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

            const entries = [];
            items.forEach(it => {
                const t = it.ticket;

                const targetRec = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) ? tdOmsRecords.find(r => String(r.ticket || '').trim().toLowerCase() === t.toLowerCase()) : null) ||
                                  (typeof mapLocations !== 'undefined' && Array.isArray(mapLocations) ? mapLocations.find(l => String(l.ticket || '').trim().toLowerCase() === t.toLowerCase()) : null) || {};

                const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(t) : null;
                const supLatest = supData ? supData.latest : null;

                const sedVal = clean(targetRec.sed) || clean(supLatest ? supLatest.sed : '');
                const horaIniVal = clean(targetRec.hora_inicio || targetRec.fecha_inicio) || clean(supLatest ? supLatest.horaInicio : '');
                const aliVal = clean(targetRec.alimentador) || clean(supLatest ? supLatest.alimentador : '');
                const empVal = clean(targetRec.empresa) || clean(supLatest ? supLatest.empresa : '');
                const resolvedJc = resolveBulkJcForItem(it, empVal);
                const jcVal = clean(resolvedJc.value).toUpperCase();
                const prevDetOp = supLatest ? clean(supLatest.detalleOperativo || supLatest.detalle) : '';
                const prevEstCrit = supLatest ? clean(supLatest.estadoCritico) : '';
                const prevDetCrit = supLatest ? clean(supLatest.detalleCritico) : '';

                const optEntry = {
                    fecha: localTimestamp,
                    ticket: t,
                    sed: sedVal,
                    horaInicio: horaIniVal,
                    alimentador: aliVal,
                    empresa: empVal,
                    estadoOperativo: selectedEstado,
                    detalleOperativo: prevDetOp,
                    jefeCuadrilla: jcVal || (supLatest ? clean(supLatest.jefeCuadrilla) : ''),
                    jc: jcVal || (supLatest ? clean(supLatest.jefeCuadrilla) : ''),
                    finEstimado: it.finEstimado || (supLatest ? clean(supLatest.finEstimado) : ''),
                    estadoCritico: prevEstCrit,
                    detalleCritico: prevDetCrit,
                    estado: selectedEstado,
                    detalle: prevDetOp || prevDetCrit,
                    usuario: 'PLUZ'
                };

                entries.push(optEntry);
                if (typeof addSupervisorLogOptimistic === 'function') {
                    addSupervisorLogOptimistic(optEntry);
                }
            });

            renderTdOmsTable(getFilteredTdOms());
            if (typeof setupMapMarkers === 'function') setupMapMarkers(); else if (typeof renderMapMarkers === 'function') renderMapMarkers();

            if (btnSubmit) btnSubmit.disabled = true;
            if (spinner) spinner.style.display = 'inline-block';
            if (textEl) textEl.textContent = 'Sincronizando con Google Sheets...';
            setBulkPluzAlertState(alertEl, 'info', `⏳ Sincronizando ${entries.length} tickets con Google Sheets...`);

            try {
                const userRole = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('oms_user_role') : 'admin';
                const resp = await fetch('/api/update-supervisor-status', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-user-role': userRole || 'admin'
                    },
                    body: JSON.stringify({
                        tickets: entries,
                        estadoOperativo: selectedEstado,
                        role: userRole || 'admin'
                    })
                });

                const data = await resp.json();

                if (resp.ok && data.success) {
                    setBulkPluzAlertState(alertEl, 'success', `✅ ${data.message || `${entries.length} tickets guardados exitosamente.`}`);
                    if (typeof showAppNotification === 'function') {
                        showAppNotification(`Se registraron ${entries.length} tickets en ${selectedEstado} (PLUZ)`, 'success');
                    }
                    setTimeout(() => {
                        closeBulkPluzModal();
                    }, 1200);
                } else {
                    setBulkPluzAlertState(alertEl, 'error', `⚠️ Guardado en memoria. Sincronización: ${data.message || 'Error desconocido'}`);
                }
            } catch (err) {
                console.error('Error sincronizando lote:', err);
                setBulkPluzAlertState(alertEl, 'error', `⚠️ Guardado en memoria. Error de red: ${err.message}`);
            } finally {
                if (btnSubmit) btnSubmit.disabled = false;
                if (spinner) spinner.style.display = 'none';
                if (textEl) textEl.textContent = '🚀 Registrar en Supervisión PLUZ';
            }
        }

        function initSupervisorModalEvents() {
            if (typeof document === 'undefined') return;

            const btnClose = document.getElementById("btnCloseSupervisorModal");
            const modal = document.getElementById("supervisorModalOverlay");
            const btnSave = document.getElementById("btnSaveSupervisorLog");
            const inEstOp = document.getElementById("supInputEstadoOperativo");
            const inDetOp = document.getElementById("supInputDetalleOperativo");
            const inEstCrit = document.getElementById("supInputEstadoCritico");
            const inDetCrit = document.getElementById("supInputDetalleCritico");

            if (btnClose) {
                btnClose.onclick = closeSupervisorModal;
            }

            if (modal) {
                modal.onclick = (e) => {
                    if (e.target === modal) closeSupervisorModal();
                };
            }

            if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
                window.addEventListener('keydown', (e) => {
                    if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.hasOpenModal === 'function' && ModalA11y.hasOpenModal()) {
                        return;
                    }
                    const mBulk = document.getElementById('bulkPluzModalOverlay');
                    if (e.key === 'Escape' && mBulk && mBulk.style.display !== 'none') {
                        closeBulkPluzModal();
                    }
                    if (e.key === 'Escape' && modal && modal.style.display !== 'none') {
                        const dd = document.getElementById('supJcDropdown');
                        if (dd && !dd.hidden) {
                            if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.hideJcDropdown === 'function') {
                                ModalsManager.hideJcDropdown();
                            }
                            return;
                        }
                        closeSupervisorModal();
                    }
                });
            }

            if (btnSave) {
                btnSave.onclick = saveSupervisorLog;
            }

            [inDetOp, inDetCrit].forEach(el => {
                if (el) {
                    el.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault();
                            saveSupervisorLog();
                        }
                    });
                }
            });

            // Delegación de chips de Estado Operativo
            const opChips = document.querySelectorAll("#supQuickOperativoChips .sup-chip-btn");
            opChips.forEach(btn => {
                btn.addEventListener('click', () => {
                    const val = btn.getAttribute("data-val") || "";
                    if (inEstOp) inEstOp.value = val;
                    updateSupervisorOperativoChipSelection(val);
                });
            });

            if (inEstOp) {
                inEstOp.addEventListener('input', () => {
                    updateSupervisorOperativoChipSelection(inEstOp.value);
                });
            }

            // Delegación de chips de Criticidad
            const critChips = document.querySelectorAll("#supQuickCriticoChips .sup-chip-btn");
            critChips.forEach(btn => {
                btn.addEventListener('click', () => {
                    const val = btn.getAttribute("data-val") || "";
                    if (inEstCrit) inEstCrit.value = val;
                    updateSupervisorCriticoChipSelection(val);
                });
            });

            if (inEstCrit) {
                inEstCrit.addEventListener('input', () => {
                    updateSupervisorCriticoChipSelection(inEstCrit.value);
                });
            }

            if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.initOperaLogJcEvents === 'function') {
                ModalsManager.initOperaLogJcEvents();
            }
            if (typeof ModalsManager !== 'undefined' && typeof ModalsManager.initSedBitacoraEvents === 'function') {
                ModalsManager.initSedBitacoraEvents();
            }

            // Checkbox Filtro Quántico / Crítico en la barra de filtros superiores
            const chkQC = document.getElementById("checkFilterQuanticoCritico");
            if (chkQC) {
                chkQC.addEventListener('change', () => {
                    refreshDashboard();
                });
            }

            // Botón Exportar Tabla Filtrada
            const btnExpTable = document.getElementById("btnExportFilteredTable");
            if (btnExpTable) {
                btnExpTable.addEventListener('click', () => {
                    exportFilteredTdOmsTable();
                });
            }

            // Eventos para el Modal Masivo de PLUZ
            const btnOpenBulk = document.getElementById('btnOpenBulkPluzEnEjecucion');
            const btnCloseBulk = document.getElementById('btnCloseBulkPluzModal');
            const btnCancelBulk = document.getElementById('btnCancelBulkPluzModal');
            const modalBulk = document.getElementById('bulkPluzModalOverlay');
            const inputBulkTickets = document.getElementById('bulkPluzTicketsInput');
            const btnSubmitBulk = document.getElementById('btnSubmitBulkPluz');

            if (btnOpenBulk) btnOpenBulk.addEventListener('click', openBulkPluzModal);
            if (btnCloseBulk) btnCloseBulk.addEventListener('click', closeBulkPluzModal);
            if (btnCancelBulk) btnCancelBulk.addEventListener('click', closeBulkPluzModal);
            if (modalBulk) {
                modalBulk.addEventListener('click', (e) => {
                    if (e.target === modalBulk) closeBulkPluzModal();
                });
            }
            if (inputBulkTickets) {
                inputBulkTickets.addEventListener('input', updateBulkPluzCounter);
                inputBulkTickets.addEventListener('paste', () => setTimeout(updateBulkPluzCounter, 50));
            }
            const previewListBulk = document.getElementById('bulkPluzPreviewList');
            if (previewListBulk) {
                previewListBulk.addEventListener('change', (e) => {
                    const sel = e.target.closest('.bulk-jc-select');
                    if (!sel) return;
                    const tk = String(sel.getAttribute('data-bulk-ticket') || '').trim().toLowerCase();
                    if (!tk) return;
                    bulkJcUserOverrides.set(tk, sel.value);
                    updateBulkPluzCounter();
                });
            }
            if (btnSubmitBulk) {
                btnSubmitBulk.addEventListener('click', executeBulkPluzEnEjecucion);
            }
            const bulkEstadoChips = document.querySelectorAll('#bulkPluzEstadoChips .sup-chip-btn');
            bulkEstadoChips.forEach(btn => {
                btn.addEventListener('click', () => {
                    const val = btn.getAttribute('data-val') || 'EN EJECUCION';
                    setBulkPluzSelectedEstado(val);
                });
            });

        }

        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', initSupervisorModalEvents);
            } else {
                initSupervisorModalEvents();
            }
        }

        if (typeof window !== 'undefined') {
            if (typeof SupervisorService !== 'undefined') window.SupervisorService = SupervisorService;
            if (typeof ChartsManager !== 'undefined') window.ChartsManager = ChartsManager;
            if (typeof ModalsManager !== 'undefined') window.ModalsManager = ModalsManager;
            if (typeof DashboardManager !== 'undefined') window.DashboardManager = DashboardManager;
            window.openSupervisorModal = openSupervisorModal;
            window.closeSupervisorModal = closeSupervisorModal;
            window.openBulkPluzModal = openBulkPluzModal;
            window.closeBulkPluzModal = closeBulkPluzModal;
            window.parseBulkTickets = parseBulkTickets;
            window.parseBulkTicketsWithJc = parseBulkTicketsWithJc;
            window.parseDateTimeCandidate = parseDateTimeCandidate;
            window.executeBulkPluzEnEjecucion = executeBulkPluzEnEjecucion;
            window.getSupervisorBadgeClass = getSupervisorBadgeClass;
            window.getCriticoBadgeClass = getCriticoBadgeClass;
            window.exportFilteredTdOmsTable = exportFilteredTdOmsTable;
            window.renderModernCharts = renderModernCharts;
            window.renderTdOmsTable = renderTdOmsTable;
            window.sortTdOmsTable = sortTdOmsTable;
            window.summarizeDeadlineStatus = summarizeDeadlineStatus;
            window.updateKpiCards = updateKpiCards;
            window.downloadExcel = downloadExcel;
            window.downloadExecutedBase = downloadExecutedBase;
        }

        /**
         * Abre modal interactivo con el historial de notas y fallas del suministro reincidente.
         */
        function openSuministroHistoryModal(ticketId) {
            if (!ticketId) return;
            const tStr = String(ticketId).trim();

            let target = null;
            if (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords)) {
                target = tdOmsRecords.find(r => String(r.ticket).trim() === tStr);
            }
            if (!target && typeof mapLocations !== 'undefined' && Array.isArray(mapLocations)) {
                target = mapLocations.find(l => String(l.ticket).trim() === tStr);
            }
            if (!target && typeof window !== 'undefined' && Array.isArray(window.mapLocations)) {
                target = window.mapLocations.find(l => String(l.ticket).trim() === tStr);
            }
            if (!target && typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)) {
                target = window.tdOmsRecords.find(r => String(r.ticket).trim() === tStr);
            }

            const ticket = tStr;
            const suministro = target ? (target.suministro || 'N/A') : 'N/A';
            const sed = target ? (target.sed || 'N/A') : 'N/A';
            const falla = target ? (target.falla || 'N/A') : 'N/A';
            const alimentador = target ? (target.alimentador || 'N/A') : 'N/A';
            const fechaIni = target ? (target.hora_inicio || target.fecha_inicio || target.fecha || '') : '';
            const sumCount = target ? (parseInt(target.suministro_count, 10) || 2) : 2;
            const sumDias = target ? (target.suministro_ventana_dias || 7) : 7;

            let historial = (target && Array.isArray(target.suministro_historial)) ? [...target.suministro_historial] : [];
            if (historial.length === 0 && suministro && suministro !== 'N/A') {
                const exList = (typeof root !== 'undefined' && Array.isArray(root.ejecutadosRecords))
                    ? root.ejecutadosRecords
                    : (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords) ? window.ejecutadosRecords : []);
                if (exList.length > 0) {
                    const sumNorm = String(suministro).trim().toLowerCase();
                    const matched = exList.filter(e => String(e.suministro || e.Suministro || '').trim().toLowerCase() === sumNorm);
                    historial = matched.slice(-10).map(e => ({
                        t: e.ticket || e.Ticket || '',
                        f: e.fecha || e.Fecha || e.fecha_inicio || '',
                        falla: e.falla || e.Falla || '',
                        fr: e.falla_real || e.fallaReal || e['Falla Real'] || '',
                        nota: String(e.nota || e.Nota || e.nota_especifica || e['Nota específica'] || '').substring(0, 300),
                        tec: e.tecnico || e.Tecnico || e.empresa || e.Empresa || ''
                    }));
                }
            }

            let modalEl = document.getElementById('modal-suministro-historial');
            if (!modalEl && typeof document !== 'undefined') {
                modalEl = document.createElement('div');
                modalEl.id = 'modal-suministro-historial';
                modalEl.className = 'modal-suministro-overlay';
                document.body.appendChild(modalEl);
            }
            if (!modalEl) return;

            const escSafe = (val) => typeof escapeHtml === 'function' ? escapeHtml(val) : String(val == null ? '' : val).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

            let itemsHtml = '';
            if (historial.length > 0) {
                itemsHtml = `
                    <div class="modal-reinc-timeline">
                        ${historial.map((h) => {
                            const tk = escSafe(h.t || h.ticket || 'S/N');
                            const fe = escSafe(h.f || h.fecha || 'Sin fecha');
                            const falOms = escSafe(h.falla || 'N/A');
                            const falReal = escSafe(h.fr || h.falla_real || h.fallaReal || '');
                            const tec = escSafe(h.tec || h.tecnico || h.empresa || 'No registrado');
                            const nota = escSafe(h.nota || h.comentario || '');
                            return `
                                <div class="reinc-timeline-card">
                                    <div class="reinc-card-head">
                                        <span class="reinc-card-ticket">#${tk}</span>
                                        <span class="reinc-card-date">🕒 ${fe}</span>
                                        <span class="reinc-card-tech">👷 ${tec}</span>
                                    </div>
                                    <div class="reinc-card-badges">
                                        <span class="reinc-badge-oms">Falla OMS: ${falOms}</span>
                                        ${falReal ? `<span class="reinc-badge-real">Falla Real: ${falReal}</span>` : ''}
                                    </div>
                                    ${nota ? `
                                        <div class="reinc-card-note">
                                            <span class="reinc-note-label">Nota de cierre:</span>
                                            <div class="reinc-note-text">"${nota}"</div>
                                        </div>
                                    ` : `
                                        <div class="reinc-card-note-empty">Sin nota de cierre registrada en este ticket.</div>
                                    `}
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            } else {
                itemsHtml = `
                    <div class="modal-reinc-empty">
                        <span style="font-size: 24px; display: block; margin-bottom: 6px;">ℹ️</span>
                        No se registraron notas de cierres previos para el suministro <strong>#${escSafe(suministro)}</strong> en los últimos ${escSafe(sumDias)} días.
                    </div>
                `;
            }

            modalEl.innerHTML = `
                <div class="modal-suministro-dialog" role="dialog" aria-modal="true" aria-labelledby="modal-reinc-title">
                    <div class="modal-suministro-header">
                        <div>
                            <h3 id="modal-reinc-title" class="modal-suministro-title">
                                ⚠️ Suministro Reincidente #${escSafe(suministro)}
                            </h3>
                            <div class="modal-suministro-subtitle">
                                Ticket actual: <strong>#${escSafe(ticket)}</strong> · SED: <strong>${escSafe(sed)}</strong> ${alimentador !== 'N/A' ? `· Alim: <strong>${escSafe(alimentador)}</strong>` : ''}
                            </div>
                        </div>
                        <button type="button" class="modal-suministro-close-btn" onclick="closeSuministroHistoryModal()" aria-label="Cerrar modal">&times;</button>
                    </div>
                    <div class="modal-suministro-pill-row">
                        <span class="modal-reinc-kpi-pill">🔥 Reincidencia: ${escSafe(sumCount)} eventos en ${escSafe(sumDias)} días</span>
                        <span class="modal-reinc-falla-pill">Falla actual: ${escSafe(falla)}</span>
                        ${fechaIni ? `<span class="modal-reinc-time-pill">Inicio: ${escSafe(fechaIni)}</span>` : ''}
                    </div>
                    <div class="modal-suministro-body">
                        <h4 class="modal-section-title">Historial de Cierres y Notas Anteriores (${historial.length})</h4>
                        ${itemsHtml}
                    </div>
                    <div class="modal-suministro-footer">
                        <button type="button" class="modal-btn-map" onclick="closeSuministroHistoryModal(); if(typeof navigateToTicketOnMap==='function') navigateToTicketOnMap('${escSafe(ticket)}');">
                            📍 Ubicar Ticket #${escSafe(ticket)} en Mapa
                        </button>
                        <button type="button" class="modal-btn-close" onclick="closeSuministroHistoryModal()">
                            Cerrar
                        </button>
                    </div>
                </div>
            `;

            modalEl.style.display = 'flex';
            if (typeof document !== 'undefined' && document.body) {
                document.body.style.overflow = 'hidden';
            }

            modalEl.onclick = (e) => {
                if (e.target === modalEl) {
                    closeSuministroHistoryModal();
                }
            };

            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                ModalA11y.openModal(modalEl, {
                    role: 'dialog',
                    initialFocus: () => modalEl.querySelector('.modal-suministro-close-btn'),
                    onClose: closeSuministroHistoryModal
                });
            } else {
                const onEsc = (e) => {
                    if (e.key === 'Escape') {
                        closeSuministroHistoryModal();
                        document.removeEventListener('keydown', onEsc);
                    }
                };
                document.addEventListener('keydown', onEsc);
            }
        }

        function closeSuministroHistoryModal() {
            const modalEl = document.getElementById('modal-suministro-historial');
            if (modalEl) {
                modalEl.style.display = 'none';
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(modalEl);
                }
            }
            if (typeof document !== 'undefined' && document.body) {
                document.body.style.overflow = '';
            }
        }

        if (typeof window !== 'undefined') {
            window.openSuministroHistoryModal = openSuministroHistoryModal;
            window.closeSuministroHistoryModal = closeSuministroHistoryModal;
        }

        if (typeof module === 'object' && module.exports) {
            module.exports = {
                summarizeDeadlineStatus,
                renderModernCharts,
                handleChartBarClick,
                parseTdOmsDate,
                formatShortDate,
                formatForDateTimeLocal,
                isSupervisorLogOverdue,
                getSupervisorFinEstimadoInfo,
                sortTdOmsTable,
                renderTdOmsTable,
                downloadExcel,
                downloadExecutedBase,
                openSupervisorModal,
                closeSupervisorModal,
                openBulkPluzModal,
                closeBulkPluzModal,
                parseBulkTicketsWithJc,
                parseBulkTickets,
                parseDateTimeCandidate,
                executeBulkPluzEnEjecucion,
                openSuministroHistoryModal,
                closeSuministroHistoryModal
            };
        }


        // Refresco periódico cada 60s para actualizar automáticamente alertas de tiempo vencido sin recargar
        if (typeof setInterval !== 'undefined') {
            setInterval(() => {
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                const modal = typeof document !== 'undefined' ? document.getElementById('tdOmsModalOverlay') : null;
                if (modal && modal.classList && modal.classList.contains('hidden')) return;

                if (typeof isCurrentUserAdmin === 'function' && isCurrentUserAdmin()) {
                    const hasRecords = typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) && tdOmsRecords.length > 0;
                    if (hasRecords && typeof renderTdOmsTable === 'function' && typeof getFilteredTdOms === 'function') {
                        renderTdOmsTable(getFilteredTdOms());
                    }
                }
            }, 60000);
        }
