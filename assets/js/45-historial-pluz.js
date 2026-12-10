/**
 * assets/js/45-historial-pluz.js
 * Módulo de Historial y Auditoría de Supervisión PLUZ
 * Historial de Tickets Críticos, Quánticos, Operativos y Seguimiento por SED
 */

(function () {
    let currentFilterType = 'ALL'; // 'ALL', 'QUANTICO', 'CRITICO', 'VENCIDO', 'IMPEDIDO', 'EJECUCION'
    let currentSearchQuery = '';
    let currentFilterSed = '';
    let expandedTickets = new Set();
    let isAllExpanded = false;

    let currentViewMode = 'TICKETS'; // 'TICKETS' | 'BITACORA_SED'
    let currentBitacoraFallaFilter = 'ALL'; // 'ALL' | 'SECCIONADOR' | 'FUSIBLE' | 'RED MONTADA'
    let expandedBitacoraSeds = new Set();
    let isAllBitacoraExpanded = false;
    let lastFilteredBitacoraEntries = [];
    let isBitacoraApiLoading = false;

    /**
     * Auto-enriquece en memoria los registros de supervisión con datos de OMS
     * (SED, Hora de Inicio, Alimentador, Empresa) para registros pasados que tenían celdas vacías.
     */
    function enrichSupervisorRecordsWithOmsData() {
        if (typeof supervisorRecordsMap === 'undefined' || !supervisorRecordsMap.size) return;

        let ticketMap = null;
        if (typeof window !== 'undefined' && window.omsRecordsByTicketMap instanceof Map && window.omsRecordsByTicketMap.size > 0) {
            ticketMap = window.omsRecordsByTicketMap;
        } else {
            ticketMap = new Map();
            const sources = [
                ...(typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) ? tdOmsRecords : []),
                ...(typeof ejecutadosRecords !== 'undefined' && Array.isArray(ejecutadosRecords) ? ejecutadosRecords : []),
                ...(typeof llamadasRecords !== 'undefined' && Array.isArray(llamadasRecords) ? llamadasRecords : [])
            ];
            for (let i = 0; i < sources.length; i++) {
                const s = sources[i];
                if (!s) continue;
                const rawTicket = s.ticket || s.Ticket || s.aviso || s.AVISO;
                if (rawTicket) {
                    const clean = String(rawTicket).trim().toLowerCase();
                    if (!ticketMap.has(clean)) {
                        ticketMap.set(clean, s);
                    }
                }
            }
        }

        if (!ticketMap.size) return;

        for (const [tKey, record] of supervisorRecordsMap.entries()) {
            if (!record) continue;
            const cleanTicket = String(record.latest?.ticket || tKey).trim().toLowerCase();

            // Buscar coincidencia en OMS en O(1)
            const match = ticketMap.get(cleanTicket) || ticketMap.get(cleanTicket.toUpperCase()) || ticketMap.get(String(record.latest?.ticket || tKey).trim());

            if (match) {
                const foundSed = match.sed || match.SED || match.SED_CANONICA || '';
                const foundHora = match.hora_inicio || match.fecha_inicio || match.horaRegistro || match.HoraRegistro || '';
                const foundAli = match.alimentador || match.Alimentador || match.ALIMENTADOR || '';
                const foundEmp = match.empresa || match.Empresa || match.Contratista || '';

                if (Array.isArray(record.history)) {
                    record.history.forEach(item => {
                        if ((!item.sed || item.sed === 'N/A') && foundSed) item.sed = foundSed;
                        if ((!item.horaInicio || item.horaInicio === 'N/A') && foundHora) item.horaInicio = foundHora;
                        if ((!item.alimentador || item.alimentador === 'N/A') && foundAli) item.alimentador = foundAli;
                        if ((!item.empresa || item.empresa === 'N/A') && foundEmp) item.empresa = foundEmp;
                    });
                }

                if (record.latest) {
                    if ((!record.latest.sed || record.latest.sed === 'N/A') && foundSed) record.latest.sed = foundSed;
                    if ((!record.latest.horaInicio || record.latest.horaInicio === 'N/A') && foundHora) record.latest.horaInicio = foundHora;
                    if ((!record.latest.alimentador || record.latest.alimentador === 'N/A') && foundAli) record.latest.alimentador = foundAli;
                    if ((!record.latest.empresa || record.latest.empresa === 'N/A') && foundEmp) record.latest.empresa = foundEmp;
                }

                // Indexar en supervisorRecordsBySedMap si faltaba
                if (foundSed && typeof supervisorRecordsBySedMap !== 'undefined') {
                    const sKey = String(foundSed).trim().toUpperCase();
                    let sList = supervisorRecordsBySedMap.get(sKey);
                    if (!sList) {
                        sList = [];
                        supervisorRecordsBySedMap.set(sKey, sList);
                    }
                    (record.history || []).forEach(h => {
                        if (!sList.includes(h)) sList.push(h);
                    });
                }
            }
        }
    }

    function isEntryQuantico(entry) {
        if (!entry) return false;
        const c = String(entry.estadoCritico || '').toUpperCase();
        const op = String(entry.estadoOperativo || entry.estado || '').toUpperCase();
        return c.includes('QUANT') || op.includes('QUANT');
    }

    function isEntryCritico(entry) {
        if (!entry) return false;
        const c = String(entry.estadoCritico || '').toUpperCase();
        const op = String(entry.estadoOperativo || entry.estado || '').toUpperCase();
        return c.includes('CRIT') || op.includes('CRIT');
    }

    function isTicketQuanticoOrCritico(data) {
        if (!data || !data.latest) return false;
        if (isEntryQuantico(data.latest) || isEntryCritico(data.latest)) return true;
        if (Array.isArray(data.history)) {
            return data.history.some(h => isEntryQuantico(h) || isEntryCritico(h));
        }
        return false;
    }

    /**
     * Devuelve la lista de tickets que son exclusivamente Quánticos o Críticos
     */
    function getSupervisorTicketsList() {
        enrichSupervisorRecordsWithOmsData();
        if (typeof supervisorRecordsMap === 'undefined') return [];

        const assignedContractor = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_assigned_contractor') : null) || '*';
        const hasContractorScope = assignedContractor.trim() !== '*';
        const targetCompanies = hasContractorScope
            ? assignedContractor.toUpperCase().split(',').map(s => s.trim()).filter(Boolean)
            : [];

        const list = [];
        for (const [key, data] of supervisorRecordsMap.entries()) {
            if (data && data.latest && isTicketQuanticoOrCritico(data)) {
                if (hasContractorScope) {
                    let emp = String(data.latest.empresa || '').trim();
                    if (!emp && Array.isArray(data.history)) {
                        const withEmp = data.history.find(h => h && String(h.empresa || '').trim());
                        if (withEmp) emp = String(withEmp.empresa).trim();
                    }
                    const matches = typeof recordMatchesAssignedContractor === 'function'
                        ? recordMatchesAssignedContractor(emp, assignedContractor)
                        : (Boolean(emp) && targetCompanies.some(t => emp.toUpperCase().includes(t) || t.includes(emp.toUpperCase())));
                    if (!matches) continue;
                }
                list.push(data);
            }
        }

        // Ordenar por la fecha de la última novedad desc
        list.sort((a, b) => {
            const dateA = new Date(String(a.latest.fecha || '').replace(' ', 'T')).getTime() || 0;
            const dateB = new Date(String(b.latest.fecha || '').replace(' ', 'T')).getTime() || 0;
            return dateB - dateA;
        });

        return list;
    }

    function getBitacoraAllEntriesSafe() {
        if (typeof SedBitacoraService !== 'undefined' && typeof SedBitacoraService.getAllSedBitacoraEntries === 'function') {
            return SedBitacoraService.getAllSedBitacoraEntries() || [];
        }
        return [];
    }

    function getBitacoraGroupsSafe() {
        if (typeof SedBitacoraService !== 'undefined' && typeof SedBitacoraService.getSedBitacoraGroupedBySed === 'function') {
            return SedBitacoraService.getSedBitacoraGroupedBySed() || [];
        }
        return [];
    }

    function getBitacoraFallaBadgeClass(falla) {
        const norm = String(falla || '').toUpperCase();
        if (norm.includes('SECCIONADOR')) return 'hp-bit-falla-badge--seccionador';
        if (norm.includes('FUSIBLE')) return 'hp-bit-falla-badge--fusible';
        if (norm.includes('RED MONTADA')) return 'hp-bit-falla-badge--red-montada';
        return 'hp-bit-falla-badge--otro';
    }

    function updateBitacoraFilterChipsUi() {
        const chips = document.querySelectorAll('.hp-bit-filter-chip');
        chips.forEach(btn => {
            const val = btn.getAttribute('data-bit-falla') || 'ALL';
            btn.classList.toggle('active', val === currentBitacoraFallaFilter);
        });
    }

    function setHistorialPluzViewMode(mode) {
        currentViewMode = mode === 'BITACORA_SED' ? 'BITACORA_SED' : 'TICKETS';

        const shell = document.getElementById('hpShellContainer');
        if (shell) {
            shell.setAttribute('data-hp-mode', currentViewMode);
        }

        const btnTickets = document.getElementById('btnHpModeTickets');
        const btnBitacora = document.getElementById('btnHpModeBitacora');
        if (btnTickets) {
            const active = currentViewMode === 'TICKETS';
            btnTickets.classList.toggle('active', active);
            btnTickets.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        if (btnBitacora) {
            const active = currentViewMode === 'BITACORA_SED';
            btnBitacora.classList.toggle('active', active);
            btnBitacora.setAttribute('aria-selected', active ? 'true' : 'false');
        }

        const ticketFilterGroup = document.getElementById('hpTicketFilterGroup');
        const bitacoraFilterGroup = document.getElementById('hpBitacoraFilterGroup');
        if (ticketFilterGroup) {
            ticketFilterGroup.classList.toggle('is-hidden', currentViewMode !== 'TICKETS');
        }
        if (bitacoraFilterGroup) {
            bitacoraFilterGroup.classList.toggle('is-hidden', currentViewMode !== 'BITACORA_SED');
        }

        const input = document.getElementById('inputFilterHistorialPluz');
        if (input) {
            input.placeholder = currentViewMode === 'BITACORA_SED'
                ? 'Buscar por SED (ej. 04074A), Llave (ej. L1), Ticket, Alimentador o descripción...'
                : 'Buscar por SED (ej. 01916S), Ticket (ej. 2600207903), JC o detalle...';
        }

        renderHistorialPluz();
    }

    function updateActiveSedAndSearchUi(query, activeSed) {
        const sedContainer = document.getElementById('hpActiveSedContainer');
        const sedText = document.getElementById('hpActiveSedText');
        if (sedContainer && sedText) {
            if (activeSed) {
                sedText.textContent = activeSed;
            }
            sedContainer.classList.toggle('is-visible', Boolean(activeSed));
        }

        const btnClearSearch = document.getElementById('btnClearSearchInput');
        if (btnClearSearch) {
            btnClearSearch.classList.toggle('is-visible', Boolean(query));
        }
    }

    /**
     * Renderiza la vista de Bitácora Permanente SED agrupada por SED
     */
    function renderHistorialBitacoraSed() {
        if (
            typeof SedBitacoraService !== 'undefined' &&
            typeof SedBitacoraService.isSedBitacoraLoaded === 'function' &&
            !SedBitacoraService.isSedBitacoraLoaded() &&
            typeof SedBitacoraService.loadSedBitacoraFromApi === 'function' &&
            !isBitacoraApiLoading
        ) {
            isBitacoraApiLoading = true;
            Promise.resolve(SedBitacoraService.loadSedBitacoraFromApi(false))
                .then(() => {
                    isBitacoraApiLoading = false;
                    renderHistorialPluz();
                })
                .catch(() => {
                    isBitacoraApiLoading = false;
                });
        }

        const allEntries = getBitacoraAllEntriesSafe();
        const allGroups = getBitacoraGroupsSafe();

        // Calcular conteos por tipo de falla
        let countSeccionador = 0;
        let countFusible = 0;
        let countRedMontada = 0;
        let countSeccOFus = 0;

        allEntries.forEach(entry => {
            const falla = String(entry?.tipoFalla || '').toUpperCase();
            const hasSecc = falla.includes('SECCIONADOR');
            const hasFus = falla.includes('FUSIBLE');
            const hasRed = falla.includes('RED MONTADA');
            if (hasSecc) countSeccionador++;
            if (hasFus) countFusible++;
            if (hasRed) countRedMontada++;
            if (hasSecc || hasFus) countSeccOFus++;
        });

        // Actualizar etiquetas y valores KPI
        const lbl1 = document.getElementById('hpKpiLbl1');
        const lbl2 = document.getElementById('hpKpiLbl2');
        const lbl3 = document.getElementById('hpKpiLbl3');
        const lbl4 = document.getElementById('hpKpiLbl4');
        if (lbl1) lbl1.textContent = 'Total Registros SED';
        if (lbl2) lbl2.textContent = 'SEDs Documentadas';
        if (lbl3) lbl3.textContent = 'Seccionador / Fusible';
        if (lbl4) lbl4.textContent = 'Red Montada';

        const elKpiTotal = document.getElementById('hpKpiTotalTickets');
        const elKpiSeds = document.getElementById('hpKpiTotalSeds');
        const elKpiQuant = document.getElementById('hpKpiTotalQuanticos');
        const elKpiCrit = document.getElementById('hpKpiTotalCriticos');
        if (elKpiTotal) elKpiTotal.textContent = String(allEntries.length);
        if (elKpiSeds) elKpiSeds.textContent = String(allGroups.length);
        if (elKpiQuant) elKpiQuant.textContent = String(countSeccOFus);
        if (elKpiCrit) elKpiCrit.textContent = String(countRedMontada);

        // Actualizar contadores de chips de falla
        const bitBadgeAll = document.getElementById('hpBitBadgeAll');
        const bitBadgeSecc = document.getElementById('hpBitBadgeSeccionador');
        const bitBadgeFus = document.getElementById('hpBitBadgeFusible');
        const bitBadgeRed = document.getElementById('hpBitBadgeRedMontada');
        if (bitBadgeAll) bitBadgeAll.textContent = String(allEntries.length);
        if (bitBadgeSecc) bitBadgeSecc.textContent = String(countSeccionador);
        if (bitBadgeFus) bitBadgeFus.textContent = String(countFusible);
        if (bitBadgeRed) bitBadgeRed.textContent = String(countRedMontada);

        const query = currentSearchQuery.trim().toLowerCase();
        const activeSed = currentFilterSed.trim().toUpperCase();
        const activeFalla = String(currentBitacoraFallaFilter || 'ALL').toUpperCase();

        const filteredGroups = [];
        const matchedEntriesFlat = [];

        allGroups.forEach(g => {
            const gSed = String(g?.sed || '').trim().toUpperCase();
            if (activeSed && gSed !== activeSed) return;

            const matchingEntries = (g.entries || []).filter(entry => {
                const fallaUpper = String(entry?.tipoFalla || '').toUpperCase();
                if (activeFalla !== 'ALL' && !fallaUpper.includes(activeFalla)) return false;

                if (query) {
                    const haystack = [
                        gSed,
                        entry?.sed,
                        g?.alimentador,
                        entry?.alimentador,
                        entry?.llave,
                        entry?.ticket,
                        entry?.tipoFalla,
                        entry?.descripcion,
                        entry?.usuario
                    ].map(v => String(v || '').toLowerCase()).join(' ');
                    if (!haystack.includes(query)) return false;
                }

                return true;
            });

            if (matchingEntries.length > 0) {
                filteredGroups.push({
                    ...g,
                    sed: gSed,
                    entries: matchingEntries,
                    count: matchingEntries.length,
                    latest: matchingEntries[0]
                });
                matchingEntries.forEach(e => matchedEntriesFlat.push(e));
            }
        });

        lastFilteredBitacoraEntries = matchedEntriesFlat;

        updateActiveSedAndSearchUi(query, activeSed);
        updateExpandAllButtonUi();

        const container = document.getElementById('historialPluzListContainer');
        const countHeader = document.getElementById('hpFilteredCount');
        const countLabel = document.getElementById('hpFilteredLabel');
        if (countHeader) countHeader.textContent = String(filteredGroups.length);
        if (countLabel) countLabel.textContent = `SEDs en bitácora (${matchedEntriesFlat.length} registros)`;

        if (!container) return;

        if (!filteredGroups.length) {
            container.innerHTML = `
                <div class="hp-empty-state">
                    <div class="hp-empty-icon">⚡</div>
                    <div class="hp-empty-title">No se encontraron registros en Bitácora Permanente SED</div>
                    <div class="hp-empty-desc">Prueba ajustando la búsqueda por SED, llave, ticket o cambiando el filtro de tipo de falla.</div>
                    ${(query || activeSed || activeFalla !== 'ALL') ? `<button type="button" class="hp-empty-reset-btn" onclick="clearHistorialPluzSearch()">Restablecer filtros</button>` : ''}
                </div>
            `;
            return;
        }

        container.innerHTML = filteredGroups.map(g => {
            const cleanSed = g.sed;
            const safeSed = escapeHtml(cleanSed);
            const isExpanded = expandedBitacoraSeds.has(cleanSed) || filteredGroups.length <= 2;
            const aliVal = g.alimentador || g.latest?.alimentador || '';
            const latestLlave = g.latest?.llave || '';
            const latestFecha = g.latest?.fecha || '';

            return `
                <div class="hp-bit-card" id="hpBitCard_${safeSed}">
                    <div class="hp-bit-card-header" id="hpBitHeader_${safeSed}" onclick="if(!event.target.closest('button')) toggleHistorialBitacoraCard('${safeSed}')">
                        <div class="hp-card-title-row">
                            <div class="hp-card-title-group">
                                <button type="button" class="hp-card-toggle-btn hp-bit-sed-title" id="hpBitToggle_${safeSed}" onclick="event.stopPropagation(); toggleHistorialBitacoraCard('${safeSed}')" aria-expanded="${isExpanded}">⚡ SED ${safeSed}</button>
                                <span class="hp-bit-count-pill">${g.count} ${g.count === 1 ? 'registro' : 'registros'}</span>
                                ${aliVal ? `<span class="hp-bit-ali-pill">🔌 Ali: ${escapeHtml(aliVal)}</span>` : ''}
                                ${latestLlave ? `<span class="hp-bit-llave-badge">🔑 ${escapeHtml(latestLlave)}</span>` : ''}
                            </div>
                            <span class="hp-chevron">
                                <span class="hp-chevron-icon" aria-hidden="true">▾</span>
                                <span class="hp-chevron-text" id="hpBitChevron_${safeSed}" data-count="${g.count}">${isExpanded ? 'Contraer' : `Historial (${g.count})`}</span>
                            </span>
                        </div>
                        <div class="hp-card-meta-row">
                            ${latestFecha ? `<span>🕒 Último registro: <b class="hp-meta-mono">${escapeHtml(latestFecha)}</b></span>` : ''}
                            ${g.latest?.ticket ? `<span>🎫 Último ticket: <b class="hp-meta-mono">#${escapeHtml(g.latest.ticket)}</b></span>` : ''}
                            <button type="button" class="hp-sed-pill" onclick="event.stopPropagation(); filterHistorialPluzBySed('${safeSed}')" title="Filtrar por esta SED">
                                🏢 Filtrar SED
                            </button>
                        </div>
                    </div>

                    <div class="hp-card-collapse-wrapper ${isExpanded ? 'expanded' : ''}" id="hpBitCollapse_${safeSed}">
                        <div class="hp-card-collapse-inner">
                            <div class="hp-bit-card-body">
                                ${g.entries.map(entry => {
                                    const fallas = String(entry.tipoFalla || '')
                                        .split(',')
                                        .map(f => f.trim())
                                        .filter(Boolean);
                                    return `
                                        <div class="hp-bit-entry-row">
                                            <div class="hp-bit-entry-top">
                                                <div class="hp-bit-entry-meta">
                                                    ${entry.ticket ? `<span class="hp-bit-ticket-pill">🎫 #${escapeHtml(entry.ticket)}</span>` : ''}
                                                    ${entry.llave ? `<span class="hp-bit-llave-badge">🔑 LLAVE ${escapeHtml(entry.llave)}</span>` : ''}
                                                    ${fallas.map(f => `<span class="hp-bit-falla-badge ${getBitacoraFallaBadgeClass(f)}">${escapeHtml(f)}</span>`).join('')}
                                                </div>
                                                <span class="hp-timeline-timestamp">🕒 ${escapeHtml(entry.fecha || '')}</span>
                                            </div>
                                            ${entry.descripcion ? `<div class="hp-bit-entry-desc">${escapeHtml(entry.descripcion)}</div>` : ''}
                                            <div class="hp-bit-entry-footer">
                                                <span>👤 Registrado por: <b>${escapeHtml(entry.usuario || 'PLUZ')}</b></span>
                                                ${entry.alimentador ? `<span>⚡ Alimentador: <b class="hp-meta-mono">${escapeHtml(entry.alimentador)}</b></span>` : ''}
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Renderiza la vista principal del Historial PLUZ
     */
    function renderHistorialPluz() {
        if (typeof isCurrentUserAdmin === 'function' && !isCurrentUserAdmin()) return;

        const allTickets = getSupervisorTicketsList();
        const allBitacoraEntries = getBitacoraAllEntriesSafe();

        // Actualizar siempre ambos contadores del switch segmentado
        const elSwitchTicketsCount = document.getElementById('hpModeTicketsCount');
        const elSwitchBitacoraCount = document.getElementById('hpModeBitacoraCount');
        if (elSwitchTicketsCount) elSwitchTicketsCount.textContent = String(allTickets.length);
        if (elSwitchBitacoraCount) elSwitchBitacoraCount.textContent = String(allBitacoraEntries.length);

        if (currentViewMode === 'BITACORA_SED') {
            renderHistorialBitacoraSed();
            return;
        }

        // Restaurar etiquetas KPI de modo TICKETS
        const lbl1 = document.getElementById('hpKpiLbl1');
        const lbl2 = document.getElementById('hpKpiLbl2');
        const lbl3 = document.getElementById('hpKpiLbl3');
        const lbl4 = document.getElementById('hpKpiLbl4');
        if (lbl1) lbl1.textContent = 'Total Quánticos y Críticos';
        if (lbl2) lbl2.textContent = 'SEDs con Casos';
        if (lbl3) lbl3.textContent = 'Casos Quánticos';
        if (lbl4) lbl4.textContent = 'Casos Críticos';

        // 1. Calcular KPIs superiores (solo Quánticos y Críticos)
        let countTotal = allTickets.length;
        let countQuantico = 0;
        let countCritico = 0;
        const sedSet = new Set();

        allTickets.forEach(t => {
            const hasQuant = isEntryQuantico(t.latest) || (t.history || []).some(isEntryQuantico);
            const hasCrit = isEntryCritico(t.latest) || (t.history || []).some(isEntryCritico);

            if (hasQuant) countQuantico++;
            if (hasCrit) countCritico++;

            const sed = String(t.latest?.sed || '').trim().toUpperCase();
            if (sed && sed !== 'N/A' && sed !== 'SIN SED') sedSet.add(sed);
        });

        const elKpiTotal = document.getElementById('hpKpiTotalTickets');
        const elKpiSeds = document.getElementById('hpKpiTotalSeds');
        const elKpiQuant = document.getElementById('hpKpiTotalQuanticos');
        const elKpiCrit = document.getElementById('hpKpiTotalCriticos');

        if (elKpiTotal) elKpiTotal.textContent = String(countTotal);
        if (elKpiSeds) elKpiSeds.textContent = String(sedSet.size);
        if (elKpiQuant) elKpiQuant.textContent = String(countQuantico);
        if (elKpiCrit) elKpiCrit.textContent = String(countCritico);

        // Actualizar contadores en los chips
        const badgeAll = document.getElementById('hpBadgeCountAll');
        const badgeQuant = document.getElementById('hpBadgeCountQuantico');
        const badgeCrit = document.getElementById('hpBadgeCountCritico');

        if (badgeAll) badgeAll.textContent = String(countTotal);
        if (badgeQuant) badgeQuant.textContent = String(countQuantico);
        if (badgeCrit) badgeCrit.textContent = String(countCritico);

        // 2. Filtrar tickets según búsqueda, filtro de SED y chip activo (ALL, QUANTICO, CRITICO)
        const query = currentSearchQuery.trim().toLowerCase();
        const activeSed = currentFilterSed.trim().toUpperCase();

        const filtered = allTickets.filter(t => {
            const hasQuant = isEntryQuantico(t.latest) || (t.history || []).some(isEntryQuantico);
            const hasCrit = isEntryCritico(t.latest) || (t.history || []).some(isEntryCritico);

            // Filtro por Chip
            if (currentFilterType === 'QUANTICO' && !hasQuant) return false;
            if (currentFilterType === 'CRITICO' && !hasCrit) return false;

            // Filtro por SED activa
            if (activeSed) {
                const tSed = String(t.latest?.sed || '').trim().toUpperCase();
                const hasSedInHistory = (t.history || []).some(h => String(h.sed || '').trim().toUpperCase() === activeSed);
                if (tSed !== activeSed && !hasSedInHistory) return false;
            }

            // Filtro por Texto de Búsqueda
            if (query) {
                const latest = t.latest || {};
                const ticketStr = String(latest.ticket || '').toLowerCase();
                const sedStr = String(latest.sed || '').toLowerCase();
                const aliStr = String(latest.alimentador || '').toLowerCase();
                const empStr = String(latest.empresa || '').toLowerCase();
                const jcStr = String(latest.jefeCuadrilla || '').toLowerCase();
                const detOp = String(latest.detalleOperativo || '').toLowerCase();
                const detCrit = String(latest.detalleCritico || '').toLowerCase();

                // También buscar dentro de todo el historial del ticket
                const historyMatch = (t.history || []).some(h => {
                    return String(h.detalleOperativo || '').toLowerCase().includes(query) ||
                           String(h.detalleCritico || '').toLowerCase().includes(query) ||
                           String(h.jefeCuadrilla || '').toLowerCase().includes(query) ||
                           String(h.estadoOperativo || '').toLowerCase().includes(query);
                });

                const matchesDirect = ticketStr.includes(query) ||
                                      sedStr.includes(query) ||
                                      aliStr.includes(query) ||
                                      empStr.includes(query) ||
                                      jcStr.includes(query) ||
                                      detOp.includes(query) ||
                                      detCrit.includes(query);

                if (!matchesDirect && !historyMatch) return false;
            }

            return true;
        });

        updateActiveSedAndSearchUi(query, activeSed);
        updateExpandAllButtonUi();

        // 3. Renderizar la lista
        const container = document.getElementById('historialPluzListContainer');
        const countHeader = document.getElementById('hpFilteredCount');
        const countLabel = document.getElementById('hpFilteredLabel');
        if (countHeader) countHeader.textContent = String(filtered.length);
        if (countLabel) countLabel.textContent = 'tickets con seguimiento';

        if (!container) return;

        if (!filtered.length) {
            container.innerHTML = `
                <div class="hp-empty-state">
                    <div class="hp-empty-icon">🔍</div>
                    <div class="hp-empty-title">No se encontraron registros de supervisión</div>
                    <div class="hp-empty-desc">Prueba ajustando el texto de búsqueda o cambiando el filtro de criticidad o SED.</div>
                    ${(query || activeSed) ? `<button type="button" class="hp-empty-reset-btn" onclick="clearHistorialPluzSearch()">Restablecer filtros</button>` : ''}
                </div>
            `;
            return;
        }

        container.innerHTML = filtered.map(t => {
            const latest = t.latest;
            const history = t.history || [latest];
            const cleanTicket = String(latest.ticket).trim();
            const isExpanded = expandedTickets.has(cleanTicket) || filtered.length <= 2;

            const opEst = latest.estadoOperativo || latest.estado || 'PENDIENTE';
            const critEst = latest.estadoCritico || '';
            const opBadgeClass = typeof getSupervisorBadgeClass === 'function' ? getSupervisorBadgeClass(opEst) : 'sup-status-normal';
            const critBadgeClass = critEst && typeof getCriticoBadgeClass === 'function' ? getCriticoBadgeClass(critEst) : '';

            const sedVal = latest.sed && latest.sed !== 'N/A' && latest.sed !== 'SIN SED' ? latest.sed : 'SIN SED';
            const horaIni = latest.horaInicio && latest.horaInicio !== 'N/A' ? latest.horaInicio : '--';
            const alimentador = latest.alimentador && latest.alimentador !== 'N/A' ? latest.alimentador : '--';
            const empresa = latest.empresa && latest.empresa !== 'N/A' ? latest.empresa : '--';
            const jcVal = latest.jefeCuadrilla || '';
            const jcPhone = (jcVal && typeof OperaLogService !== 'undefined' && typeof OperaLogService.getPhoneForJc === 'function')
                ? OperaLogService.getPhoneForJc(jcVal, empresa !== '--' ? empresa : '')
                : null;

            const critNorm = critEst.toLowerCase();
            const opNorm = opEst.toLowerCase();
            let cardModifierClass = 'is-normal';

            if (critNorm.includes('crit')) {
                cardModifierClass = 'is-critico';
            } else if (critNorm.includes('quant')) {
                cardModifierClass = 'is-quantico';
            } else if (critNorm.includes('vencid')) {
                cardModifierClass = 'is-vencido';
            } else if (opNorm.includes('imped')) {
                cardModifierClass = 'is-impedimento';
            } else if (opNorm.includes('ejecuc')) {
                cardModifierClass = 'is-ejecucion';
            }

            return `
                <div class="hp-ticket-card ${cardModifierClass}" id="hpCard_${cleanTicket}">
                    <!-- Cabecera de la tarjeta del ticket (clic para expandir/contraer con retroalimentación física) -->
                    <div class="hp-card-header" id="hpHeader_${cleanTicket}" onclick="if(!event.target.closest('button')) toggleHistorialPluzCard('${cleanTicket}')">
                        <div class="hp-card-title-row">
                            <button type="button" class="hp-card-toggle-btn hp-ticket-id" id="hpToggle_${cleanTicket}" onclick="event.stopPropagation(); toggleHistorialPluzCard('${cleanTicket}')" aria-expanded="${isExpanded}">
                                🎫 #${cleanTicket}
                            </button>
                            <div class="hp-card-badges-row">
                                <span class="sup-status-badge ${opBadgeClass}">⚙️ ${escapeHtml(opEst)}</span>
                                ${critEst ? `<span class="sup-status-badge ${critBadgeClass}">${escapeHtml(critEst)}</span>` : ''}
                                <span class="hp-chevron">
                                    <span class="hp-chevron-icon" aria-hidden="true">▾</span>
                                    <span class="hp-chevron-text" id="hpChevron_${cleanTicket}" data-count="${history.length}">${isExpanded ? 'Contraer' : `Historial (${history.length})`}</span>
                                </span>
                            </div>
                        </div>

                        <div class="hp-card-meta-row">
                            ${sedVal !== 'SIN SED' ? `
                                <button type="button" class="hp-sed-pill" onclick="event.stopPropagation(); filterHistorialPluzBySed('${escapeHtml(sedVal)}')" title="Filtrar por esta SED">
                                    🏢 SED: ${escapeHtml(sedVal)}
                                </button>
                            ` : `<span class="hp-meta-muted">(Sin SED)</span>`}
                            
                            <span>🕒 Inicio: <b class="hp-meta-mono">${escapeHtml(horaIni)}</b></span>
                            ${alimentador !== '--' ? `<span>⚡ Ali: <b class="hp-meta-mono">${escapeHtml(alimentador)}</b></span>` : ''}
                            ${empresa !== '--' ? `<span class="hp-meta-pill-empresa">🏢 ${escapeHtml(empresa)}</span>` : ''}
                            ${jcVal ? `<span class="hp-meta-pill-jc">JC: ${escapeHtml(jcVal)}</span>` : ''}
                            ${jcPhone ? `<span class="hp-jc-phone-pill"><span>📞 ${escapeHtml(jcPhone.display)}</span><button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${escapeHtml(jcPhone.digits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button></span>` : ''}
                        </div>
                    </div>

                    <!-- Acordeón Fluido con CSS Grid (Emil Kowalski) -->
                    <div class="hp-card-collapse-wrapper ${isExpanded ? 'expanded' : ''}" id="hpCollapse_${cleanTicket}">
                        <div class="hp-card-collapse-inner">
                            <div class="hp-card-body-content">
                                <div class="hp-card-actions-bar">
                                    <div class="hp-timeline-section-title">
                                        📜 Línea de tiempo de actualizaciones (${history.length} registros)
                                    </div>
                                    <div class="hp-timeline-actions">
                                        <button type="button" class="hp-btn-primary" onclick="event.stopPropagation(); openSupervisorModal('${cleanTicket}')">
                                            <span>➕</span>
                                            <span>Agregar Novedad</span>
                                        </button>
                                        <button type="button" class="hp-btn-ghost" onclick="event.stopPropagation(); locateTicketOnMap('${cleanTicket}')">
                                            <span>📍</span>
                                            <span>Ubicar en Mapa</span>
                                        </button>
                                    </div>
                                </div>

                                <div class="hp-timeline-list">
                                    ${history.map((h, hIdx) => {
                                        const hOp = h.estadoOperativo || h.estado || 'PENDIENTE';
                                        const hCrit = h.estadoCritico || '';
                                        const hOpClass = typeof getSupervisorBadgeClass === 'function' ? getSupervisorBadgeClass(hOp) : 'sup-status-normal';
                                        const hCritClass = hCrit && typeof getCriticoBadgeClass === 'function' ? getCriticoBadgeClass(hCrit) : '';
                                        const hJc = h.jefeCuadrilla || '';
                                        const hJcPhone = (hJc && typeof OperaLogService !== 'undefined' && typeof OperaLogService.getPhoneForJc === 'function')
                                            ? OperaLogService.getPhoneForJc(hJc, empresa !== '--' ? empresa : '')
                                            : null;
                                        const hOpDet = h.detalleOperativo || h.detalle || '';
                                        const hCritDet = h.detalleCritico || '';

                                        return `
                                            <div class="hp-timeline-item">
                                                <div class="hp-timeline-bullet"></div>
                                                <div class="hp-timeline-box">
                                                    <div class="hp-timeline-row-header">
                                                        <div class="hp-timeline-row-badges">
                                                            <span class="sup-status-badge sup-status-badge--sm ${hOpClass}">⚙️ ${escapeHtml(hOp)}</span>
                                                            ${hCrit ? `<span class="sup-status-badge sup-status-badge--sm ${hCritClass}">${escapeHtml(hCrit)}</span>` : ''}
                                                            ${hJc ? `<span class="hp-timeline-jc">JC: ${escapeHtml(hJc)}</span>` : ''}
                                                            ${hJcPhone ? `<span class="hp-jc-phone-pill"><span>📞 ${escapeHtml(hJcPhone.display)}</span><button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${escapeHtml(hJcPhone.digits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button></span>` : ''}
                                                            ${h.finEstimado ? `<span class="hp-timeline-fin-est">⏱️ Fin Est: ${escapeHtml(h.finEstimado)}</span>` : ''}
                                                        </div>
                                                        <span class="hp-timeline-timestamp">
                                                            🕒 ${escapeHtml(h.fecha || '')} • por <b>${escapeHtml(h.usuario || 'PLUZ')}</b>
                                                        </span>
                                                    </div>
                                                    ${hOpDet ? `<div class="hp-timeline-detail-op"><b>Operativo:</b> ${escapeHtml(hOpDet)}</div>` : ''}
                                                    ${hCritDet && !/^n\/?a$/i.test(hCritDet) ? `<div class="hp-timeline-detail-crit"><b>Criticidad:</b> ${escapeHtml(hCritDet)}</div>` : ''}
                                                </div>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Alternar expansión de una tarjeta con animación fluida
     */
    function toggleHistorialPluzCard(ticket) {
        const clean = String(ticket).trim();
        const willExpand = !expandedTickets.has(clean);
        if (willExpand) {
            expandedTickets.add(clean);
        } else {
            expandedTickets.delete(clean);
        }
        const toggleEl = document.getElementById(`hpToggle_${clean}`);
        const collapseEl = document.getElementById(`hpCollapse_${clean}`);
        const chevronEl = document.getElementById(`hpChevron_${clean}`);
        if (toggleEl) {
            toggleEl.setAttribute('aria-expanded', String(willExpand));
        }
        if (collapseEl) {
            collapseEl.classList.toggle('expanded', willExpand);
        }
        if (chevronEl) {
            const count = chevronEl.getAttribute('data-count') || '';
            chevronEl.textContent = willExpand ? 'Contraer' : `Historial (${count})`;
        }
    }

    /**
     * Alternar expansión de una tarjeta de Bitácora Permanente SED
     */
    function toggleHistorialBitacoraCard(sed) {
        const clean = String(sed || '').trim().toUpperCase();
        if (!clean) return;
        const willExpand = !expandedBitacoraSeds.has(clean);
        if (willExpand) {
            expandedBitacoraSeds.add(clean);
        } else {
            expandedBitacoraSeds.delete(clean);
        }
        const toggleEl = document.getElementById(`hpBitToggle_${clean}`);
        const collapseEl = document.getElementById(`hpBitCollapse_${clean}`);
        const chevronEl = document.getElementById(`hpBitChevron_${clean}`);
        if (toggleEl) {
            toggleEl.setAttribute('aria-expanded', String(willExpand));
        }
        if (collapseEl) {
            collapseEl.classList.toggle('expanded', willExpand);
        }
        if (chevronEl) {
            const count = chevronEl.getAttribute('data-count') || '';
            chevronEl.textContent = willExpand ? 'Contraer' : `Historial (${count})`;
        }
    }

    /**
     * Actualiza la interfaz del botón 'Expandir Todo / Contraer Todo'
     */
    function updateExpandAllButtonUi() {
        const label = document.getElementById('hpToggleAllLabel');
        const icon = document.getElementById('hpToggleAllIcon');
        const expanded = currentViewMode === 'BITACORA_SED' ? isAllBitacoraExpanded : isAllExpanded;
        if (label) label.textContent = expanded ? 'Contraer Todo' : 'Expandir Todo';
        if (icon) icon.textContent = expanded ? '▲' : '▼';
    }

    /**
     * Alternar expansión masiva de todas las tarjetas (soporta TICKETS y BITACORA_SED)
     */
    function toggleExpandAllHistorialPluz() {
        if (currentViewMode === 'BITACORA_SED') {
            isAllBitacoraExpanded = !isAllBitacoraExpanded;
            const allGroups = getBitacoraGroupsSafe();
            allGroups.forEach(g => {
                const clean = String(g?.sed || '').trim().toUpperCase();
                if (!clean) return;
                if (isAllBitacoraExpanded) {
                    expandedBitacoraSeds.add(clean);
                } else {
                    expandedBitacoraSeds.delete(clean);
                }
            });
            updateExpandAllButtonUi();
            document.querySelectorAll('.hp-card-toggle-btn').forEach(btn => {
                btn.setAttribute('aria-expanded', String(isAllBitacoraExpanded));
            });
            document.querySelectorAll('.hp-card-collapse-wrapper').forEach(wrapper => {
                wrapper.classList.toggle('expanded', isAllBitacoraExpanded);
            });
            document.querySelectorAll('.hp-chevron-text').forEach(span => {
                const count = span.getAttribute('data-count') || '';
                span.textContent = isAllBitacoraExpanded ? 'Contraer' : `Historial (${count})`;
            });
            return;
        }

        isAllExpanded = !isAllExpanded;
        const allTickets = getSupervisorTicketsList();
        allTickets.forEach(t => {
            const clean = String(t.latest?.ticket || '').trim();
            if (!clean) return;
            if (isAllExpanded) {
                expandedTickets.add(clean);
            } else {
                expandedTickets.delete(clean);
            }
        });
        updateExpandAllButtonUi();
        document.querySelectorAll('.hp-card-toggle-btn').forEach(btn => {
            btn.setAttribute('aria-expanded', String(isAllExpanded));
        });
        document.querySelectorAll('.hp-card-collapse-wrapper').forEach(wrapper => {
            wrapper.classList.toggle('expanded', isAllExpanded);
        });
        document.querySelectorAll('.hp-chevron-text').forEach(span => {
            const count = span.getAttribute('data-count') || '';
            span.textContent = isAllExpanded ? 'Contraer' : `Historial (${count})`;
        });
    }

    /**
     * Filtrar al hacer clic en una SED (con soporte para chip explícito)
     */
    function filterHistorialPluzBySed(sedCode) {
        currentFilterSed = String(sedCode || '').trim().toUpperCase();
        renderHistorialPluz();
    }

    /**
     * Quitar filtro de SED
     */
    function removeSedFilter() {
        currentFilterSed = '';
        renderHistorialPluz();
    }

    /**
     * Ubicar ticket en el mapa
     */
    function locateTicketOnMap(ticket) {
        if (typeof showMapView === 'function') {
            showMapView();
        }
        setTimeout(() => {
            if (typeof focusTicketInMap === 'function') {
                focusTicketInMap(ticket);
            }
        }, 150);
    }

    /**
     * Actualiza la selección visual de chips
     */
    function updateFilterChipsUi() {
        const chips = document.querySelectorAll('.hp-filter-chip');
        chips.forEach(btn => {
            const val = btn.getAttribute('data-val') || 'ALL';
            if (val === currentFilterType) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    /**
     * Limpiar búsqueda
     */
    function clearHistorialPluzSearch() {
        const input = document.getElementById('inputFilterHistorialPluz');
        if (input) input.value = '';
        currentSearchQuery = '';
        currentFilterSed = '';
        currentBitacoraFallaFilter = 'ALL';
        updateBitacoraFilterChipsUi();
        renderHistorialPluz();
    }

    /**
     * Abrir vista Historial PLUZ directamente enfocando un ticket o una SED
     */
    function openHistorialPluzForSed(sedCode) {
        if (typeof showHistorialPluzView === 'function') {
            showHistorialPluzView();
        }
        filterHistorialPluzBySed(sedCode);
    }

    function openHistorialPluzForTicket(ticket) {
        if (typeof showHistorialPluzView === 'function') {
            showHistorialPluzView();
        }
        const input = document.getElementById('inputFilterHistorialPluz');
        if (input) {
            input.value = ticket;
            currentSearchQuery = ticket;
        }
        currentFilterType = 'ALL';
        expandedTickets.add(String(ticket).trim());
        updateFilterChipsUi();
        renderHistorialPluz();
    }

    /**
     * Exportar todo el historial acumulado en CSV / Excel (Tickets o Bitácora SED según modo activo)
     */
    function exportHistorialPluzToExcel() {
        if (currentViewMode === 'BITACORA_SED') {
            const entries = lastFilteredBitacoraEntries.length
                ? lastFilteredBitacoraEntries
                : getBitacoraAllEntriesSafe();
            if (!entries.length) {
                alert('No hay registros de Bitácora SED para exportar.');
                return;
            }

            const rows = entries.map(e => ({
                "Fecha_Hora": e.fecha || '',
                "SED": e.sed || '',
                "Alimentador": e.alimentador || '',
                "Ticket": e.ticket || '',
                "Llave": e.llave || '',
                "Tipo_Falla": e.tipoFalla || '',
                "Descripcion": e.descripcion || '',
                "Usuario": e.usuario || 'PLUZ'
            }));

            const fileBase = `bitacora_sed_pluz_${Date.now()}`;
            if (typeof downloadExcel === 'function') {
                downloadExcel(rows, fileBase);
            } else {
                const csvContent = "\uFEFF" + Papa.unparse(rows);
                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${fileBase}.csv`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            }
            return;
        }

        const allTickets = getSupervisorTicketsList();
        if (!allTickets.length) {
            alert('No hay registros de supervisión para exportar.');
            return;
        }

        const rows = [];
        allTickets.forEach(t => {
            (t.history || []).forEach(h => {
                rows.push({
                    "Ticket": h.ticket || '',
                    "SED": h.sed || '',
                    "Hora_Inicio_OMS": h.horaInicio || '',
                    "Alimentador": h.alimentador || '',
                    "Empresa": h.empresa || '',
                    "Fecha_Novedad": h.fecha || '',
                    "Usuario": h.usuario || 'PLUZ',
                    "Estado_Operativo": h.estadoOperativo || h.estado || '',
                    "JC": h.jefeCuadrilla || '',
                    "Fin_Estimado": h.finEstimado || '',
                    "Detalle_Operativo": h.detalleOperativo || h.detalle || '',
                    "Estado_Critico": h.estadoCritico || '',
                    "Detalle_Critico": h.detalleCritico || ''
                });
            });
        });

        if (typeof downloadExcel === 'function') {
            downloadExcel(rows, `historial_supervision_pluz_${Date.now()}`);
        } else {
            // Fallback CSV simple
            const csvContent = "\uFEFF" + Papa.unparse(rows);
            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `historial_supervision_pluz_${Date.now()}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        }
    }

    /**
     * Inicializar eventos del módulo
     */
    function initHistorialPluzEvents() {
        const input = document.getElementById('inputFilterHistorialPluz');
        if (input) {
            input.addEventListener('input', debounceUi(() => {
                currentSearchQuery = input.value;
                renderHistorialPluz();
            }, 120));
        }

        const btnClearSearch = document.getElementById('btnClearSearchInput');
        if (btnClearSearch) {
            btnClearSearch.addEventListener('click', () => {
                if (input) {
                    input.value = '';
                    input.focus();
                }
                currentSearchQuery = '';
                renderHistorialPluz();
            });
        }

        const btnRemoveSed = document.getElementById('btnRemoveSedFilter');
        if (btnRemoveSed) {
            btnRemoveSed.addEventListener('click', removeSedFilter);
        }

        const btnToggleAll = document.getElementById('btnToggleExpandAllHistorialPluz');
        if (btnToggleAll) {
            btnToggleAll.addEventListener('click', toggleExpandAllHistorialPluz);
        }

        const btnModeTickets = document.getElementById('btnHpModeTickets');
        if (btnModeTickets) {
            btnModeTickets.addEventListener('click', () => setHistorialPluzViewMode('TICKETS'));
        }

        const btnModeBitacora = document.getElementById('btnHpModeBitacora');
        if (btnModeBitacora) {
            btnModeBitacora.addEventListener('click', () => setHistorialPluzViewMode('BITACORA_SED'));
        }

        const chips = document.querySelectorAll('.hp-filter-chip');
        chips.forEach(btn => {
            btn.addEventListener('click', () => {
                currentFilterType = btn.getAttribute('data-val') || 'ALL';
                updateFilterChipsUi();
                renderHistorialPluz();
            });
        });

        const bitChips = document.querySelectorAll('.hp-bit-filter-chip');
        bitChips.forEach(btn => {
            btn.addEventListener('click', () => {
                currentBitacoraFallaFilter = btn.getAttribute('data-bit-falla') || 'ALL';
                updateBitacoraFilterChipsUi();
                renderHistorialPluz();
            });
        });

        const btnExport = document.getElementById('btnExportHistorialPluz');
        if (btnExport) {
            btnExport.addEventListener('click', exportHistorialPluzToExcel);
        }

        const btnExportInline = document.getElementById('btnExportHistorialPluzInline');
        if (btnExportInline) {
            btnExportInline.addEventListener('click', exportHistorialPluzToExcel);
        }

        const btnClear = document.getElementById('btnClearHistorialPluz');
        if (btnClear) {
            btnClear.addEventListener('click', () => {
                currentFilterType = 'ALL';
                currentBitacoraFallaFilter = 'ALL';
                currentFilterSed = '';
                updateFilterChipsUi();
                updateBitacoraFilterChipsUi();
                clearHistorialPluzSearch();
            });
        }
    }

    // Exponer al scope global
    if (typeof window !== 'undefined') {
        window.renderHistorialPluz = renderHistorialPluz;
        window.setHistorialPluzViewMode = setHistorialPluzViewMode;
        window.openHistorialPluzForSed = openHistorialPluzForSed;
        window.openHistorialPluzForTicket = openHistorialPluzForTicket;
        window.toggleHistorialPluzCard = toggleHistorialPluzCard;
        window.toggleHistorialBitacoraCard = toggleHistorialBitacoraCard;
        window.toggleExpandAllHistorialPluz = toggleExpandAllHistorialPluz;
        window.filterHistorialPluzBySed = filterHistorialPluzBySed;
        window.removeSedFilter = removeSedFilter;
        window.locateTicketOnMap = locateTicketOnMap;
        window.clearHistorialPluzSearch = clearHistorialPluzSearch;
        window.exportHistorialPluzToExcel = exportHistorialPluzToExcel;
        window.enrichSupervisorRecordsWithOmsData = enrichSupervisorRecordsWithOmsData;
        window.initHistorialPluzEvents = initHistorialPluzEvents;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initHistorialPluzEvents);
    } else {
        initHistorialPluzEvents();
    }
})();
