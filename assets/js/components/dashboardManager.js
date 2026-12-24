/**
 * Dashboard Manager - Componente de Tabla TD-OMS, Filtros Facetados y Exportación
 * Renderizado de tabla responsiva con ordenamiento multi-tipo, sincronización facetada
 * y exportación a Excel / CSV con protección de datos sensibles.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.DashboardManager = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.DashboardManager = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    let currentSortCol = null;
    let currentSortDir = 'asc';

    /**
     * Convierte fechas de la fuente a un timestamp numérico para ordenamiento cronológico
     */
    function parseTdOmsDate(value) {
        if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (!value || typeof value !== 'string') return null;

        const clean = value.trim();
        if (!clean) return null;

        const dmyMatch = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (dmyMatch) {
            const day = parseInt(dmyMatch[1], 10);
            const month = parseInt(dmyMatch[2], 10) - 1;
            const year = parseInt(dmyMatch[3], 10);
            const hours = parseInt(dmyMatch[4] || '0', 10);
            const minutes = parseInt(dmyMatch[5] || '0', 10);
            const seconds = parseInt(dmyMatch[6] || '0', 10);
            const d = new Date(year, month, day, hours, minutes, seconds);
            return Number.isNaN(d.getTime()) ? null : d.getTime();
        }

        const ymdMatch = clean.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (ymdMatch) {
            const year = parseInt(ymdMatch[1], 10);
            const month = parseInt(ymdMatch[2], 10) - 1;
            const day = parseInt(ymdMatch[3], 10);
            const hours = parseInt(ymdMatch[4] || '0', 10);
            const minutes = parseInt(ymdMatch[5] || '0', 10);
            const seconds = parseInt(ymdMatch[6] || '0', 10);
            const d = new Date(year, month, day, hours, minutes, seconds);
            return Number.isNaN(d.getTime()) ? null : d.getTime();
        }

        const fallback = new Date(clean.replace(' ', 'T'));
        return Number.isNaN(fallback.getTime()) ? null : fallback.getTime();
    }

    /**
     * Formatea fecha/hora para visualización corta
     */
    function formatShortDate(value) {
        if (!value) return '';
        const s = String(value).trim();
        if (!s) return '';
        const match = s.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-]\d{2,4})?[T\s]+(\d{1,2}:\d{2})/);
        if (match) {
            const d = match[1].padStart(2, '0');
            const m = match[2].padStart(2, '0');
            const t = match[3];
            return `${d}/${m} ${t}`;
        }
        const timeOnly = s.match(/^(\d{1,2}:\d{2})/);
        if (timeOnly) return timeOnly[1];
        return s.length > 16 ? s.slice(0, 16) : s;
    }

    /**
     * Formatea fecha ISO o similar para el input datetime-local
     */
    function formatForDateTimeLocal(val) {
        if (!val) return '';
        const s = String(val).trim();
        if (s.includes('T')) return s.slice(0, 16);
        if (s.includes(' ') && s.length >= 16) return s.replace(' ', 'T').slice(0, 16);
        return s;
    }

    /**
     * Determina si la última novedad de supervisión de un registro ha sobrepasado su hora de fin estimada
     */
    function isSupervisorLogOverdue(record) {
        if (!record) return false;
        const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(record.ticket) : null;
        if (!supData || !supData.latest || !supData.latest.finEstimado) return false;

        const opState = String(supData.latest.estadoOperativo || supData.latest.estado || '').toUpperCase();
        if (opState.includes('NORMALIZ') || opState.includes('CERRAD') || opState.includes('RESUELT') || opState.includes('CAMPO')) {
            return false;
        }

        const finTimestamp = parseTdOmsDate(supData.latest.finEstimado);
        if (!finTimestamp) return false;

        return Date.now() > finTimestamp;
    }

    /**
     * Obtiene información detallada sobre el estado del Fin Estimado para alertas visuales
     */
    function getSupervisorFinEstimadoInfo(record) {
        if (!record) return null;
        const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(record.ticket) : null;
        if (!supData || !supData.latest || !supData.latest.finEstimado) return null;

        const finStr = String(supData.latest.finEstimado).trim();
        const finTimestamp = parseTdOmsDate(finStr);
        if (!finTimestamp) return null;

        const opState = String(supData.latest.estadoOperativo || supData.latest.estado || '').toUpperCase();
        const isDone = opState.includes('NORMALIZ') || opState.includes('CERRAD') || opState.includes('RESUELT') || opState.includes('CAMPO');

        const now = Date.now();
        const diffMs = now - finTimestamp;
        const isOverdue = !isDone && (diffMs > 0);

        let timeLabel = '';
        if (isOverdue) {
            const mins = Math.floor(diffMs / 60000);
            if (mins < 60) {
                timeLabel = `${mins}m`;
            } else {
                const hrs = Math.floor(mins / 60);
                const remMins = mins % 60;
                timeLabel = remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
            }
        }

        const shortTime = formatShortDate(finStr);
        return {
            finEstimado: finStr,
            isOverdue,
            isDone,
            timeLabel,
            shortTime,
            fullLabel: shortTime || finStr
        };
    }

    /**
     * Ordena la tabla TD-OMS según la columna solicitada
     */
    function sortTdOmsTable(key) {
        if (currentSortCol === key) {
            currentSortDir = currentSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            currentSortCol = key;
            currentSortDir = 'asc';
        }
        if (typeof getFilteredTdOms === 'function') {
            renderTdOmsTable(getFilteredTdOms());
        }
    }

    /**
     * Actualiza los iconos de flecha en los encabezados de columna de la tabla
     */
    function updateTableSortHeaderIcons() {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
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

    /**
     * Renderiza la tabla TD-OMS completa
     */
    function renderTdOmsTable(records) {
        if (typeof document === 'undefined') return;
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

        let filtered = records || [];
        if (query) {
            filtered = (records || []).filter(r => {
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

        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        const getStatusClass = (typeof getOmsStatusClass === 'function') ? getOmsStatusClass : (s => (typeof DomUtils !== 'undefined' && DomUtils.getOmsStatusClass) ? DomUtils.getOmsStatusClass(s) : 'otros');
        const getBadgeClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass : (typeof SupervisorService !== 'undefined' ? SupervisorService.getSupervisorBadgeClass : () => 'sup-status-generic');
        const getCritBadge = (typeof getCriticoBadgeClass === 'function') ? getCriticoBadgeClass : (typeof SupervisorService !== 'undefined' ? SupervisorService.getCriticoBadgeClass : () => 'sup-status-normal');

        tableBody.innerHTML = filtered.map((r) => {
            const stateClass = getStatusClass(r.estado);

            const overdueInfo = (isPluz && typeof getSupervisorFinEstimadoInfo === 'function') ? getSupervisorFinEstimadoInfo(r) : null;
            const isOverdue = !!(overdueInfo && overdueInfo.isOverdue);
            let hasFsmMismatch = false;
            let fsmMismatchNoteHtml = '';
            if (isContractorSup && contrSvc && typeof contrSvc.evaluateFsmTechnicianDiscrepancy === 'function') {
                const contrData = (typeof contrSvc.getContractorDataForTicket === 'function')
                    ? contrSvc.getContractorDataForTicket(r.ticket)
                    : null;
                const contrLatestTecnico = (contrData && contrData.latest && contrData.latest.tecnico) ? contrData.latest.tecnico : '';
                const discrepancy = contrSvc.evaluateFsmTechnicianDiscrepancy(r.ticket, contrLatestTecnico, r);
                if (discrepancy && discrepancy.hasDiscrepancy) {
                    hasFsmMismatch = true;
                    fsmMismatchNoteHtml = `<div class="td-fsm-mismatch-note" title="Técnico en SAP/FSM distinto al asignado en sistema">⚠️ FSM: ${esc(discrepancy.fsmTecnico)}</div>`;
                }
            }
            const rowClasses = [];
            if (isOverdue) rowClasses.push("row-sup-overdue");
            if (hasFsmMismatch) rowClasses.push("row-fsm-tech-mismatch");
            const rowClass = rowClasses.join(" ");
            const horaIni = r.hora_inicio || r.fecha_inicio || 'N/A';
            const horaIniShort = formatShortDate(horaIni);

            let rawOdm = String(r.odm || '').trim();
            let odmCellHtml = (!rawOdm || rawOdm === 'N/A' || rawOdm === 'Sin dato' || rawOdm === '0' || rawOdm === '0.0') ? '' : esc(rawOdm);

            let supOperativoTdHtml = '';
            let supCriticoTdHtml = '';
            let contractorSupTdHtml = '';
            if (isPluz) {
                const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(r.ticket) : null;
                const contractorIndicatorHtml = (contrSvc && typeof contrSvc.renderPluzContractorIndicatorHtml === 'function')
                    ? contrSvc.renderPluzContractorIndicatorHtml(r.ticket)
                    : '';
                if (supData && supData.latest) {
                    const supLatest = supData.latest;
                    const countHist = (supData.history && Array.isArray(supData.history)) ? supData.history.length : 1;
                    
                    const opEstado = supLatest.estadoOperativo || supLatest.estado || 'PENDIENTE';
                    const opDetalle = supLatest.detalleOperativo || supLatest.detalle || '';
                    const opJc = supLatest.jefeCuadrilla || '';
                    const opJcPhone = (opJc && typeof OperaLogService !== 'undefined' && typeof OperaLogService.getPhoneForJc === 'function')
                        ? OperaLogService.getPhoneForJc(opJc, r.empresa || supLatest.empresa || '')
                        : null;
                    const opBadgeClass = getBadgeClass(opEstado);
                    const opSnippet = opDetalle ? esc(opDetalle.length > 40 ? opDetalle.slice(0, 37) + '...' : opDetalle) : '';

                    supOperativoTdHtml = `
                        <td data-label="Estado (PLUZ)" class="td-cell-sup">
                            <div class="sup-cell-top">
                                <span class="sup-status-badge ${opBadgeClass}">${esc(opEstado)}</span>
                                ${contractorIndicatorHtml}
                                <button type="button" class="btn-sup-action" onclick="openSupervisorModal('${esc(r.ticket)}')" title="Historial (${countHist}) - Clic para actualizar" aria-label="Actualizar estado operativo">
                                    🔄
                                </button>
                            </div>
                            ${opJc ? `<div class="sup-cell-jc">JC: ${esc(opJc)}</div>` : ''}
                            ${opJcPhone ? `<div class="sup-cell-jc-phone"><span>📞 ${esc(opJcPhone.display)}</span><button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${esc(opJcPhone.digits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button></div>` : ''}
                            ${overdueInfo ? (
                                overdueInfo.isOverdue ? `
                                    <div class="sup-eta-tag overdue" title="Fin estimado: ${esc(overdueInfo.fullLabel)} (vencido hace ${esc(overdueInfo.timeLabel)})">
                                        <span>⚠️</span>
                                        <span>VENCIDO (${esc(overdueInfo.timeLabel)})</span>
                                    </div>
                                ` : (!overdueInfo.isDone ? `
                                    <div class="sup-eta-tag pending" title="Fin estimado: ${esc(overdueInfo.fullLabel)}">
                                        <span>⏱️</span>
                                        <span>Fin: ${esc(overdueInfo.shortTime)}</span>
                                    </div>
                                ` : '')
                            ) : ''}
                            ${opSnippet ? `<div class="sup-cell-snippet" title="${esc(opDetalle)}">"${opSnippet}"</div>` : ''}
                        </td>
                    `;

                    const critEstado = supLatest.estadoCritico || '';
                    const rawCritDetalle = String(supLatest.detalleCritico || '').trim();
                    const isNaCritDetalle = !rawCritDetalle || /^n\/?a$/i.test(rawCritDetalle) || rawCritDetalle === '-';
                    const critBadgeClass = getCritBadge(critEstado);
                    const critSnippet = !isNaCritDetalle ? esc(rawCritDetalle.length > 40 ? rawCritDetalle.slice(0, 37) + '...' : rawCritDetalle) : '';

                    supCriticoTdHtml = `
                        <td data-label="Criticidad (PLUZ)" class="td-cell-crit">
                            ${critEstado ? `
                                <div class="sup-cell-crit-wrap">
                                    <span class="sup-status-badge ${critBadgeClass}">${esc(critEstado)}</span>
                                </div>
                                ${critSnippet ? `<div class="sup-cell-crit-snippet" title="${esc(rawCritDetalle)}">"${critSnippet}"</div>` : ''}
                            ` : `
                                <span class="sup-cell-muted">NORMAL</span>
                            `}
                        </td>
                    `;
                } else {
                    supOperativoTdHtml = `
                        <td data-label="Estado (PLUZ)" class="td-cell-sup">
                            <div class="sup-cell-top">
                                <button type="button" class="btn-sup-new" onclick="openSupervisorModal('${esc(r.ticket)}')" title="Registrar novedad de supervisión PLUZ">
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
                const opBadgeClass = hasEstadoPluz ? getBadgeClass(opEstado) : 'sup-status-generic';
                const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(r.ticket) : null;
                const opJc = (supData && supData.latest && supData.latest.jefeCuadrilla) ? supData.latest.jefeCuadrilla : '';
                supOperativoTdHtml = `
                    <td data-label="Estado (PLUZ)" class="td-cell-sup">
                        ${hasEstadoPluz ? `
                            <div class="sup-cell-top">
                                <span class="sup-status-badge ${opBadgeClass}">${esc(opEstado)}</span>
                            </div>
                            ${opJc ? `<div class="sup-cell-jc">JC: ${esc(opJc)}</div>` : ''}
                        ` : `<span class="sup-cell-muted">SIN REGISTRO</span>`}
                    </td>
                `;
            } else if (isContractorSup && contrSvc && typeof contrSvc.renderContractorTableCellHtml === 'function') {
                contractorSupTdHtml = contrSvc.renderContractorTableCellHtml(r);
                if (fsmMismatchNoteHtml && contractorSupTdHtml) {
                    contractorSupTdHtml = contractorSupTdHtml.replace(/<\/td>\s*$/i, `${fsmMismatchNoteHtml}</td>`);
                }
            }

            const hasReincidente = Boolean(r.suministro_reincidente || (r.suministro_count >= 2));
            const hasImportante = Boolean(isPluz && r.es_suministro_importante);
            const ticketAlertsHtml = (hasReincidente || hasImportante) ? `
                            <div class="ticket-cell-badges">
                                ${hasReincidente ? `
                                    <button type="button" class="btn-ticket-reinc" onclick="event.stopPropagation(); openSuministroHistoryModal('${esc(r.ticket)}')" title="⚠️ Suministro Reincidente: ${esc(r.suministro_count)} fallas (${esc(r.suministro_ventana_dias || 7)}D). Clic para ver historial de notas">⚠️ x${esc(r.suministro_count)}</button>
                                ` : ''}
                                ${hasImportante ? `
                                    <span class="badge-suministro-importante" title="🔴 Suministro Importante: ${esc(r.suministro_importante_titular || 'CLIENTE IMPORTANTE')}">🔴 IMP</span>
                                ` : ''}
                            </div>` : '';

            return `
                <tr class="${rowClass}">
                    <td data-label="Ticket" class="td-cell-mono">
                        <div class="ticket-cell ticket-cell--stacked">
                            <div class="ticket-cell-main">
                                <span class="ticket-number">${esc(r.ticket)}</span>
                                <button type="button" class="btn-ticket-pin" onclick="navigateToTicketOnMap('${esc(r.ticket)}')" title="Localizar ticket #${esc(r.ticket)} en el mapa" aria-label="Localizar ticket #${esc(r.ticket)} en el mapa">📍</button>
                            </div>${ticketAlertsHtml}
                        </div>
                    </td>
                    <td data-label="ODM" class="td-cell-mono">${odmCellHtml}</td>
                    <td data-label="Hora de inicio" class="td-cell-mono" title="${esc(horaIni)}">${esc(horaIniShort)}</td>
                    <td data-label="SED" class="td-cell-mono">
                        ${r.es_sed_critica ? `<button type="button" class="sed-critical-link" onclick="if(typeof openCriticalSedPanel==='function') openCriticalSedPanel('${esc(r.sed)}')" title="Ver historial y análisis de la SED Crítica ${esc(r.sed)}">${esc(r.sed)}</button>` : esc(r.sed)}
                    </td>
                    <td data-label="Falla" class="td-cell-falla">${esc(r.falla)}</td>
                    <td data-label="Llamadas" class="td-cell-mono td-cell-center">${esc(r.llamadas)}</td>
                    <td data-label="Estado">
                        <span class="status-badge ${stateClass}">${esc(r.estado)}</span>
                        ${isPluz && r.tecnico_fsm && String(r.tecnico_fsm).trim() && String(r.tecnico_fsm).trim() !== 'N/A' && String(r.tecnico_fsm).trim() !== '-' ? `<div class="td-estado-fsm-tech" title="Técnico asignado por FSM: ${esc(r.tecnico_fsm)}">👷 ${esc(r.tecnico_fsm)}</div>` : ''}
                    </td>
                    <td data-label="Empresa">${esc(r.empresa)}</td>
                    <td data-label="Intervalo" class="td-cell-mono">${esc(r.intervalo)}</td>
                    <td data-label="Alimentador" class="td-cell-feed">${esc(r.alimentador || 'N/A')}</td>
                    <td data-label="Afectación" class="td-cell-mono td-cell-center">${esc(r.afectacion)}</td>
                    ${supOperativoTdHtml}
                    ${supCriticoTdHtml}
                    ${contractorSupTdHtml}
                </tr>
            `;
        }).join("");
    }

    /**
     * Refresca los controles facetados de TD-OMS
     */
    function refreshTdFacets(records, controls) {
        if (!records || !controls) return;
        const TD_FILTER_FIELDS = {
            dia: 'dia',
            intervalo: 'intervalo',
            empresa: 'empresa',
            falla: 'falla',
            estado: 'estado',
            distrito: 'distrito'
        };

        if (typeof refreshFacetedControls === 'function') {
            refreshFacetedControls(records, TD_FILTER_FIELDS, controls);
        } else if (typeof DomUtils !== 'undefined' && typeof DomUtils.getFacetedFilterValues === 'function') {
            const selections = {};
            Object.keys(controls).forEach(key => {
                const ctrl = controls[key];
                selections[key] = ctrl && typeof ctrl.getSelected === 'function' ? ctrl.getSelected() : [];
            });
            Object.keys(controls).forEach(key => {
                const ctrl = controls[key];
                if (ctrl && typeof ctrl.updateOptions === 'function') {
                    const field = TD_FILTER_FIELDS[key] || key;
                    const facetedValues = DomUtils.getFacetedFilterValues(records, field, TD_FILTER_FIELDS, selections, key);
                    ctrl.updateOptions(facetedValues);
                }
            });
        }
    }

    /**
     * Aplica los filtros facetados de TD-OMS y refresca la vista
     */
    function applyTdFilters() {
        const controls = {
            tdMultiDia: (typeof tdCtrlDia !== 'undefined') ? tdCtrlDia : null,
            tdMultiIntervalo: (typeof tdCtrlIntervalo !== 'undefined') ? tdCtrlIntervalo : null,
            tdMultiEmpresa: (typeof tdCtrlEmpresa !== 'undefined') ? tdCtrlEmpresa : null,
            tdMultiFalla: (typeof tdCtrlFalla !== 'undefined') ? tdCtrlFalla : null,
            tdMultiEstado: (typeof tdCtrlEstado !== 'undefined') ? tdCtrlEstado : null,
            tdMultiDistrito: (typeof tdCtrlDistrito !== 'undefined') ? tdCtrlDistrito : null
        };
        const records = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords)) ? tdOmsRecords : [];
        refreshTdFacets(records, controls);
        if (typeof refreshDashboard === 'function') {
            refreshDashboard();
        }
    }

    // Lazy load SheetJS
    let xlsxLoadPromise = null;
    function ensureXlsxLoaded() {
        if (typeof XLSX !== 'undefined') return Promise.resolve(true);
        if (xlsxLoadPromise) return xlsxLoadPromise;

        xlsxLoadPromise = new Promise(resolve => {
            if (typeof document === 'undefined') return resolve(false);
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
            script.async = true;
            script.onload = () => resolve(typeof XLSX !== 'undefined');
            script.onerror = () => resolve(false);
            document.head.appendChild(script);
        });
        return xlsxLoadPromise;
    }

    /**
     * Descarga dataset en formato Excel (.xlsx) o CSV como respaldo
     */
    async function downloadExcel(dataset, prefix) {
        const assignedContractor = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem("oms_assigned_contractor") : null;

        if (!assignedContractor) {
            if (typeof alert === 'function') alert("⚠️ No hay datos registrados para descargar para tu empresa asignada.");
            return;
        }

        const filterForContractor = (typeof filterRecordsForAssignedContractor === 'function')
            ? filterRecordsForAssignedContractor
            : (ds, c) => (!c || c === '*') ? ds : (ds || []).filter(r => String(r.empresa || '').toUpperCase() === c.toUpperCase());

        dataset = filterForContractor(dataset, assignedContractor);

        if (!dataset || dataset.length === 0) {
            if (typeof alert === 'function') alert("⚠️ No hay datos registrados para descargar para tu empresa asignada.");
            return;
        }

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
            if (xlsxAvailable && typeof XLSX !== 'undefined') {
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
            } else if (typeof Papa !== 'undefined') {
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
            if (typeof alert === 'function') alert("❌ Error al generar archivo Excel: " + err);
        }
    }

    /**
     * Construye filas limpias y ordenadas (29 columnas operativas) para la descarga
     * de la base de pendientes, eliminando columnas redundantes y metadatos internos.
     */
    function buildCleanPendingExportRows(records) {
        if (!Array.isArray(records)) return [];

        const INVALID_TOKENS = new Set(['', 'N/A', 'NAN', 'NONE', 'NULL', '-']);

        function pickCleanValue(item, ...keys) {
            if (!item || typeof item !== 'object') return '';
            const itemKeys = Object.keys(item);

            for (const key of keys) {
                let rawVal;
                if (Object.prototype.hasOwnProperty.call(item, key)) {
                    rawVal = item[key];
                } else {
                    const target = String(key).trim().toLowerCase();
                    const matchedKey = itemKeys.find(k => k.trim().toLowerCase() === target);
                    if (matchedKey !== undefined) {
                        rawVal = item[matchedKey];
                    }
                }
                if (rawVal === undefined || rawVal === null) continue;
                const trimmed = String(rawVal).trim();
                if (!INVALID_TOKENS.has(trimmed.toUpperCase())) {
                    return trimmed;
                }
            }
            return '';
        }

        return records.map(item => {
            let lat = pickCleanValue(item, 'Latitud', 'Latitude', 'Lat');
            let lon = pickCleanValue(item, 'Longitud', 'Longitude', 'Lon');

            if (!lat || !lon) {
                const coords = pickCleanValue(item, 'Coordenadas', 'coordenadas');
                if (coords && coords.includes(',')) {
                    const parts = coords.split(',').map(p => p.trim());
                    if (!lat && parts[0] && !INVALID_TOKENS.has(parts[0].toUpperCase())) lat = parts[0];
                    if (!lon && parts[1] && !INVALID_TOKENS.has(parts[1].toUpperCase())) lon = parts[1];
                }
            }

            return {
                'Ticket': pickCleanValue(item, 'Ticket', 'Ticket de Avería', 'ticket'),
                'ODM': pickCleanValue(item, 'ODM', 'Orden', 'odm'),
                'Prioridad': pickCleanValue(item, 'Prioridad', 'PRIORIDAD', 'prioridad'),
                'Estado': pickCleanValue(item, 'Estados', 'Estado', 'WO_STATUS_NAME', 'estado'),
                'Empresa': pickCleanValue(item, 'Empresa', 'Contratista', 'CONTRATISTA', 'empresa'),
                'Falla': pickCleanValue(item, 'Falla ODM2', 'Falla', 'Punto de Falla', 'Tipo de Equipo probable de falla', 'falla').toUpperCase(),
                'Técnico': pickCleanValue(item, 'Tecnico', 'Técnico', 'TECNICO', 'Persona', 'tecnico'),
                'Hora de inicio': pickCleanValue(item, 'Hora de inicio', 'Fecha Iniciio', 'Fecha Inicio', 'fecha_inicio'),
                'Duración (h)': pickCleanValue(item, 'Duración', 'Duracion', 'duracion'),
                'Intervalo': pickCleanValue(item, 'Intervalo', 'PERIODO', 'intervalo'),
                'SLA Máx (h)': pickCleanValue(item, 'SLA_MAX_HORAS', 'sla_max_horas'),
                'Fecha Límite SLA': pickCleanValue(item, 'FECHA_LIMITE_SLA', 'fecha_limite_sla'),
                'ETR': pickCleanValue(item, 'Tiempo estimado de reposición (ETR)', 'ETR', 'etr'),
                'Tensión': pickCleanValue(item, 'Tensión', 'Tension', 'VOL_TYPE', 'tension'),
                'Zona': pickCleanValue(item, 'Zona', 'ZONA', 'zona'),
                'SET': pickCleanValue(item, 'SET', 'set'),
                'Alimentador': pickCleanValue(item, 'Alimentador', 'ALIMENTADOR', 'ALIMENTADOR MT', 'alimentador'),
                'SED': pickCleanValue(item, 'SED', 'SED_CANONICA', 'sed 3', 'sed 2', 'sed'),
                'Alimentador BT': pickCleanValue(item, 'Alimentador BT', 'ALIMENTADOR BT'),
                'Suministro': pickCleanValue(item, 'Suministro', 'suministro', 'SUMINISTRO'),
                'Dirección': pickCleanValue(item, 'Dirección', 'Direccion', 'direccion'),
                'Distrito': pickCleanValue(item, 'Distrito2', 'Distrito', 'distrito'),
                'Afectación': pickCleanValue(item, 'Afectación', 'Afectacion', 'Afectacin', 'afectacion'),
                'Llamadas': pickCleanValue(item, 'Llamadas', 'llamadas'),
                'Origen de interrupción': pickCleanValue(item, 'Origen de interrupción', 'Origen de interrupcion'),
                'Fallas SED 7D': pickCleanValue(item, 'Conteo_Fallas_SED_7D', 'Fallas_SED_7D'),
                'Fallas Suministro 7D': pickCleanValue(item, 'Conteo_Fallas_Suministro_7D', 'Fallas_Suministro_7D'),
                'Latitud': lat,
                'Longitud': lon
            };
        });
    }

    const downloadPendingBase = () => {
        const raw = (typeof rawData !== 'undefined') ? rawData : [];
        downloadExcel(buildCleanPendingExportRows(raw), 'base_pendientes');
    };

    const MISSING_TECH_TOKENS = new Set(['', 'sin asignar', 'nan', 'none', 'null', 'n/a', '-', '--']);

    function normalizeExecutedTicketKey(val) {
        return String(val == null ? '' : val).trim().replace(/\.0$/, '');
    }

    function isMissingExecutedTech(val) {
        if (val === null || val === undefined) return true;
        return MISSING_TECH_TOKENS.has(String(val).trim().toLowerCase());
    }

    function pickExecutedField(obj, keys) {
        if (!obj || typeof obj !== 'object') return '';
        for (const key of keys) {
            if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== null && obj[key] !== undefined) {
                return obj[key];
            }
        }
        return '';
    }

    /**
     * Enriquece (sin mutar los registros originales ni normalizar nombres) el campo Tecnico
     * de filas ALFACO faltantes usando CIERRE_OMS únicamente para la descarga de base_ejecutados,
     * agregando la columna Fuente_Tecnico inmediatamente después de Tecnico.
     */
    function buildEnrichedExecutedExportRows(rows, cierreOmsRecords = []) {
        if (!Array.isArray(rows)) return [];

        const cierreOmsByTicket = new Map();
        if (Array.isArray(cierreOmsRecords)) {
            for (const rec of cierreOmsRecords) {
                if (!rec || typeof rec !== 'object') continue;
                const recEmpresa = String(pickExecutedField(rec, ['Empresa', 'empresa', 'EMPRESA'])).trim().toUpperCase();
                if (recEmpresa !== 'ALFACO') continue;
                const tk = normalizeExecutedTicketKey(pickExecutedField(rec, ['Ticket', 'ticket', 'TICKET']));
                if (!tk) continue;
                const rawRecTech = pickExecutedField(rec, ['Tecnico', 'Técnico', 'tecnico', 'TECNICO']);
                if (isMissingExecutedTech(rawRecTech)) continue;
                // Sin normalización: conservar el texto literal tal como viene en CIERRE_OMS.
                cierreOmsByTicket.set(tk, String(rawRecTech).trim());
            }
        }

        const techKeys = ['Tecnico', 'Técnico', 'tecnico', 'TECNICO'];

        return rows.map((row) => {
            if (!row || typeof row !== 'object') return row;

            const existingKeys = Object.keys(row);
            let techKey = techKeys.find((k) => Object.prototype.hasOwnProperty.call(row, k));
            if (!techKey) techKey = 'Tecnico';

            const rawTech = row[techKey];
            const empresaUpper = String(pickExecutedField(row, ['Empresa', 'empresa', 'EMPRESA'])).trim().toUpperCase();
            const tkKey = normalizeExecutedTicketKey(pickExecutedField(row, ['Ticket', 'ticket', 'TICKET']));

            let finalTech = rawTech;
            let fuenteTecnico = 'Sin asignar';

            if (!isMissingExecutedTech(rawTech)) {
                finalTech = rawTech;
                fuenteTecnico = 'FSM';
            } else if (empresaUpper === 'ALFACO' && tkKey && cierreOmsByTicket.has(tkKey)) {
                finalTech = cierreOmsByTicket.get(tkKey);
                fuenteTecnico = 'CIERRE_OMS';
            }

            const cloned = {};
            let insertedSource = false;
            for (const k of existingKeys) {
                if (k === techKey) {
                    cloned[k] = finalTech;
                    cloned['Fuente_Tecnico'] = fuenteTecnico;
                    insertedSource = true;
                } else if (k === 'Fuente_Tecnico') {
                    continue;
                } else {
                    cloned[k] = row[k];
                }
            }
            if (!insertedSource) {
                cloned[techKey] = finalTech;
                cloned['Fuente_Tecnico'] = fuenteTecnico;
            }
            return cloned;
        });
    }

    async function ensureCierreOmsRecordsForExport(assignedContractor) {
        const contractorUpper = String(assignedContractor || '*').trim().toUpperCase();
        const isEligible = contractorUpper === '*' || contractorUpper.split(',').some((c) => c.trim() === 'ALFACO');
        if (!isEligible) {
            return [];
        }

        const readExisting = () => {
            if (typeof window !== 'undefined' && Array.isArray(window.contractorCierreOmsRecords)) {
                return window.contractorCierreOmsRecords;
            }
            if (typeof globalThis !== 'undefined' && Array.isArray(globalThis.contractorCierreOmsRecords)) {
                return globalThis.contractorCierreOmsRecords;
            }
            return [];
        };

        const existing = readExisting();
        if (existing.length > 0) return existing;

        const directUrl = (typeof window !== 'undefined' && window.GOOGLE_SHEET_CIERRE_OMS_URL)
            ? String(window.GOOGLE_SHEET_CIERRE_OMS_URL).trim()
            : ((typeof globalThis !== 'undefined' && globalThis.GOOGLE_SHEET_CIERRE_OMS_URL)
                ? String(globalThis.GOOGLE_SHEET_CIERRE_OMS_URL).trim()
                : '');

        if (
            directUrl &&
            directUrl.includes('gviz/tq') &&
            !directUrl.includes('/pub') &&
            typeof fetch === 'function' &&
            typeof Papa !== 'undefined' &&
            typeof Papa.parse === 'function'
        ) {
            try {
                let queryUrl = directUrl;
                if (!/[?&]tq=/.test(queryUrl)) {
                    queryUrl += (queryUrl.includes('?') ? '&' : '?') + 'tq=select%20B%2CD%2CF';
                }
                queryUrl += (queryUrl.includes('?') ? '&' : '?') + '_nocache=' + Date.now();
                const res = await fetch(queryUrl, { method: 'GET' });
                if (res && res.ok) {
                    const text = await res.text();
                    if (text && text.trim().length > 0 && !text.includes('<!DOCTYPE html>')) {
                        const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
                        if (parsed && Array.isArray(parsed.data) && parsed.data.length > 0) {
                            return parsed.data;
                        }
                    }
                }
            } catch (_) {}
        }

        const loaderFn = (typeof loadContractorClosureHistory === 'function')
            ? loadContractorClosureHistory
            : ((typeof window !== 'undefined' && typeof window.loadContractorClosureHistory === 'function')
                ? window.loadContractorClosureHistory
                : null);

        if (loaderFn) {
            try {
                await loaderFn();
            } catch (_) {}
        }

        return readExisting();
    }

    /**
     * Exporta la base de tickets ejecutados reutilizando datos en memoria
     */
    const downloadExecutedBase = async () => {
        let downloaded = false;
        const filterForContractor = (typeof filterRecordsForAssignedContractor === 'function')
            ? filterRecordsForAssignedContractor
            : (ds, c) => (!c || c === '*') ? ds : (ds || []).filter(r => String(r.empresa || '').toUpperCase() === c.toUpperCase());

        if (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords) && window.ejecutadosRecords.length > 0) {
            const assignedContractor = typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem("oms_assigned_contractor") || "*") : "*";
            const filteredData = filterForContractor(window.ejecutadosRecords, assignedContractor);
            if (filteredData.length === 0) {
                if (typeof alert === 'function') alert('⚠️ No hay registros ejecutados para tu empresa en este período.');
                return;
            }
            const cierreOmsRecords = await ensureCierreOmsRecordsForExport(assignedContractor);
            const exportRows = buildEnrichedExecutedExportRows(filteredData, cierreOmsRecords);
            downloadExcel(exportRows, 'base_ejecutados');
            return;
        }

        const sheetExecUrl = (typeof GOOGLE_SHEET_EJECUTADOS_URL !== 'undefined') ? GOOGLE_SHEET_EJECUTADOS_URL : "";
        const sheetCsvUrl = (typeof GOOGLE_SHEET_CSV_URL !== 'undefined') ? GOOGLE_SHEET_CSV_URL : "";

        if (sheetExecUrl || sheetCsvUrl) {
            let targetUrl = sheetExecUrl;
            if (!targetUrl && sheetCsvUrl) {
                const match = sheetCsvUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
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
                            const parsed = (typeof Papa !== 'undefined') ? Papa.parse(text, { header: true, skipEmptyLines: true }) : { data: [] };
                            if (parsed.data && parsed.data.length > 0) {
                                const assignedContractor = typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem("oms_assigned_contractor") || "*") : "*";
                                const filteredData = filterForContractor(parsed.data, assignedContractor);
                                if (filteredData.length === 0) {
                                    if (typeof alert === 'function') alert('⚠️ No hay registros ejecutados para tu empresa en este período.');
                                    return;
                                }
                                const cierreOmsRecords = await ensureCierreOmsRecordsForExport(assignedContractor);
                                const exportRows = buildEnrichedExecutedExportRows(filteredData, cierreOmsRecords);
                                downloadExcel(exportRows, 'base_ejecutados');
                                downloaded = true;
                            }
                        }
                    }
                } catch (e) {}
            }
        }

        if (!downloaded) {
            if (typeof alert === 'function') alert('⚠️ No se pudo obtener la base de ejecutados desde Google Sheets. Intenta nuevamente cuando la hoja esté disponible.');
        }
    };

    /**
     * Exporta la tabla TD-OMS filtrada enriquecida con columnas de supervisión
     */
    const exportFilteredTdOmsTable = () => {
        const currentFiltered = (typeof getFilteredTdOms === 'function') ? getFilteredTdOms() : [];
        const filterInput = typeof document !== 'undefined' ? document.getElementById("inputFilterTable") : null;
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
            if (typeof alert === 'function') alert("⚠️ No hay registros visibles en la tabla para exportar.");
            return;
        }

        const exportData = visibleRecords.map(r => {
            const supData = (isPluz && typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(r.ticket) : null;
            const latest = supData ? supData.latest : null;
            const row = {
                "Ticket": r.ticket || "",
                "ODM": r.odm || "",
                "Suministro": r.suministro || r.cliente || "",
                "Dirección": r.direccion || "",
                "Distrito": r.distrito || "",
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
            row["SED"] = r.sed || "";
            row["Alimentador"] = r.alimentador || "";
            row["Afectación"] = r.afectacion !== undefined ? r.afectacion : "";
            row["Llamadas"] = r.llamadas !== undefined ? r.llamadas : "";
            row["Latitud"] = r.latitud !== undefined && r.latitud !== null ? r.latitud : (r.lat || "");
            row["Longitud"] = r.longitud !== undefined && r.longitud !== null ? r.longitud : (r.lon || "");
            return row;
        });

        downloadExcel(exportData, 'indicadores_tabla_filtrada');
    };

    return {
        parseTdOmsDate,
        formatShortDate,
        formatForDateTimeLocal,
        isSupervisorLogOverdue,
        getSupervisorFinEstimadoInfo,
        sortTdOmsTable,
        updateTableSortHeaderIcons,
        renderTdOmsTable,
        refreshTdFacets,
        applyTdFilters,
        ensureXlsxLoaded,
        downloadExcel,
        buildCleanPendingExportRows,
        buildEnrichedExecutedExportRows,
        ensureCierreOmsRecordsForExport,
        downloadPendingBase,
        downloadExecutedBase,
        exportFilteredTdOmsTable
    };
}));
