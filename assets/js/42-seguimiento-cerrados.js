/**
 * assets/js/42-seguimiento-cerrados.js
 * Sección exclusiva PLUZ integrada en Balance Diario: Seguimiento de Tickets Cerrados (OMS + FSM)
 * - Hereda los filtros globales de Balance Diario (Periodo, Empresa, Falla OMS, Falla Real, Horario).
 * - Mantiene filtros locales exclusivos (Técnico, Zona/SET, Estado, Recién cerrados y buscador libre).
 * - Detecta nuevas actualizaciones de la base y muestra un pop-up interactivo con redirección directa.
 */
(function () {
    const BASELINE_STORAGE_KEY = 'oms_pluz_closed_baseline_v2';
    const LEGACY_BASELINE_KEY = 'oms_pluz_closed_baseline_v1';
    const CLOSED_PAGE_SIZE = 80;
    const CLOSED_LOCAL_FILTER_FIELDS = {
        tecnico: 'closedFilterTech',
        zona: 'closedFilterZone',
        estado: 'closedFilterState'
    };
    const CLOSED_LOCAL_FILTER_LABELS = {
        closedFilterTech: 'Técnico',
        closedFilterZone: 'Zona / SET',
        closedFilterState: 'Estado'
    };

    let allClosedTickets = [];
    let currentBaseTimestamp = '';
    let closedFilterControls = {};
    let closedFiltersInitialized = false;
    let onlyRecentMode = false;
    let recentClosedKeys = new Set();
    let currentClosedSortCol = 'fin';
    let currentClosedSortDir = 'desc';
    let closedRenderLimit = CLOSED_PAGE_SIZE;
    let closedToastAutoHideTimer = null;

    let globalFilters = {
        selectedDate: '7D',
        selectedContractor: 'ALL',
        selectedFallas: [],
        selectedFallasReales: [],
        startHour: 0,
        endHour: 24,
        availableDays: []
    };

    function isPluzAdmin() {
        if (typeof isCurrentUserAdmin === 'function') return Boolean(isCurrentUserAdmin());
        if (typeof sessionStorage !== 'undefined') return sessionStorage.getItem('oms_user_role') === 'admin';
        return false;
    }

    function normalizeFault(val) {
        if (typeof window !== 'undefined' && typeof window.normalizeFaultCategory === 'function') {
            return window.normalizeFaultCategory(val);
        }
        return String(val || '').trim().toUpperCase();
    }

    function getEjecutadosSource() {
        if (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords)) {
            return window.ejecutadosRecords;
        }
        if (typeof ejecutadosRecords !== 'undefined' && Array.isArray(ejecutadosRecords)) {
            return ejecutadosRecords;
        }
        if (typeof omsStore !== 'undefined' && typeof omsStore.get === 'function') {
            return omsStore.get('ejecutadosRecords') || [];
        }
        return [];
    }

    function getTecnicosSource() {
        if (typeof tecnicosRecords !== 'undefined' && Array.isArray(tecnicosRecords)) {
            return tecnicosRecords;
        }
        if (typeof omsStore !== 'undefined' && typeof omsStore.get === 'function') {
            return omsStore.get('tecnicosRecords') || [];
        }
        return [];
    }

    function readStoredBaseline() {
        try {
            if (typeof localStorage === 'undefined') return null;
            localStorage.removeItem(LEGACY_BASELINE_KEY);
            const raw = localStorage.getItem(BASELINE_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && Array.isArray(parsed.keys) ? parsed : null;
        } catch (_) {
            return null;
        }
    }

    function writeStoredBaseline(tickets, baseTimestamp) {
        try {
            if (typeof localStorage === 'undefined' || typeof CerradosService === 'undefined') return;
            const snapshot = CerradosService.createBaselineSnapshot(tickets, baseTimestamp, Date.now());
            localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(snapshot));
        } catch (_) {
            // Ignorar errores de cuota/privacidad de storage
        }
    }

    function rebuildClosedTicketsFromSources() {
        if (typeof CerradosService === 'undefined') return { tickets: [], baseTimestamp: '' };
        const result = CerradosService.buildClosedTicketsList(getTecnicosSource(), getEjecutadosSource());
        allClosedTickets = result.tickets;
        currentBaseTimestamp = result.baseTimestamp;
        return result;
    }

    function updateClosedNavBadges() {
        if (typeof document === 'undefined') return;
        const count = recentClosedKeys.size;
        const label = count > 99 ? '99+' : String(count);

        const badgeIds = [
            'metricasClosedBadge',
            'balanceSubnavBadge',
            'balanceSubnavBadgeFromPlazos',
            'balanceSubnavBadgeFromCalls',
            'balanceSubnavBadgeFromCreacion'
        ];
        badgeIds.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            if (count > 0 && isPluzAdmin()) {
                el.textContent = label;
                el.hidden = false;
            } else {
                el.textContent = '';
                el.hidden = true;
            }
        });

        const accRecentPill = document.getElementById('closedAccordionRecentPill');
        if (accRecentPill) {
            if (count > 0 && isPluzAdmin()) {
                accRecentPill.textContent = `${count} nuevo${count === 1 ? '' : 's'}`;
                accRecentPill.hidden = false;
            } else {
                accRecentPill.hidden = true;
            }
        }

        const recentBtn = document.getElementById('btnClosedOnlyRecent');
        const recentCountEl = document.getElementById('closedRecentChipCount');
        if (recentCountEl) recentCountEl.textContent = String(count);
        if (recentBtn) {
            recentBtn.classList.toggle('has-new', count > 0);
            recentBtn.classList.toggle('active', onlyRecentMode);
            recentBtn.setAttribute('aria-pressed', String(onlyRecentMode));
        }

        const markReadBtn = document.getElementById('btnClosedMarkReviewed');
        if (markReadBtn) {
            markReadBtn.hidden = count === 0;
        }
    }

    function ensureClosedToastDom() {
        if (typeof document === 'undefined') return null;
        let toast = document.getElementById('closedTicketsToastNotification');
        if (toast) return toast;

        toast = document.createElement('div');
        toast.id = 'closedTicketsToastNotification';
        toast.className = 'closed-toast-banner';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        toast.innerHTML = `
            <div class="closed-toast-icon" aria-hidden="true">✅</div>
            <div class="closed-toast-content">
                <div class="closed-toast-title" id="closedToastTitle">Nuevos tickets cerrados</div>
                <div class="closed-toast-desc" id="closedToastDesc"></div>
                <div class="closed-toast-meta" id="closedToastMeta"></div>
            </div>
            <div class="closed-toast-actions">
                <button type="button" class="closed-toast-btn-action" id="closedToastBtnAction">Ver en Balance →</button>
                <button type="button" class="closed-toast-btn-close" id="closedToastBtnClose" title="Cerrar aviso" aria-label="Cerrar aviso">✕</button>
            </div>
        `;
        document.body.appendChild(toast);

        const closeBtn = toast.querySelector('#closedToastBtnClose');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeClosedTicketsPopup);
        }
        return toast;
    }

    function closeClosedTicketsPopup() {
        if (closedToastAutoHideTimer) {
            clearTimeout(closedToastAutoHideTimer);
            closedToastAutoHideTimer = null;
        }
        const toast = typeof document !== 'undefined' ? document.getElementById('closedTicketsToastNotification') : null;
        if (toast) {
            toast.classList.remove('slide-in');
        }
    }

    function showClosedTicketsPopup(diff) {
        if (!isPluzAdmin() || !diff || !diff.newTickets || diff.newTickets.length === 0) return;
        const toast = ensureClosedToastDom();
        if (!toast) return;

        const totalNew = diff.newTickets.length;
        const totalPendingReview = recentClosedKeys.size;
        const titleEl = toast.querySelector('#closedToastTitle');
        const descEl = toast.querySelector('#closedToastDesc');
        const metaEl = toast.querySelector('#closedToastMeta');
        const btnAction = toast.querySelector('#closedToastBtnAction');

        const ticketWord = totalNew === 1 ? 'ticket' : 'tickets';
        const closedVerb = totalNew === 1 ? 'Se cerró' : 'Se cerraron';

        if (titleEl) {
            titleEl.textContent = `${closedVerb} ${totalNew} ${ticketWord} desde la última actualización`;
        }

        if (descEl) {
            const topCompanies = (diff.summaryByCompany || [])
                .slice(0, 4)
                .map(c => `${escapeHtml(c.empresa)}: <strong>${c.count}</strong>`)
                .join(' · ');
            descEl.innerHTML = topCompanies || 'Haz clic para revisar el detalle y las notas declaradas.';
        }

        if (metaEl) {
            const tsLabel = diff.baseTimestamp ? `Corte base: ${diff.baseTimestamp}` : 'Base actualizada';
            metaEl.textContent = totalPendingReview > totalNew
                ? `${tsLabel} · ${totalPendingReview} sin revisar en total`
                : tsLabel;
        }

        if (btnAction) {
            btnAction.textContent = `Ver ${totalPendingReview} cerrado${totalPendingReview === 1 ? '' : 's'} →`;
            btnAction.onclick = () => {
                closeClosedTicketsPopup();
                if (typeof window.showCerradosView === 'function') {
                    window.showCerradosView({ onlyRecent: true });
                }
            };
        }

        toast.classList.remove('slide-in');
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => toast.classList.add('slide-in'));
        } else {
            toast.classList.add('slide-in');
        }

        if (closedToastAutoHideTimer) clearTimeout(closedToastAutoHideTimer);
        closedToastAutoHideTimer = setTimeout(() => {
            closeClosedTicketsPopup();
        }, 18000);
    }

    /**
     * Aplica los filtros globales heredados de Balance Diario (Periodo, Empresa, Fallas, Horario).
     */
    function matchesBalanceGlobalFilters(row) {
        if (onlyRecentMode) {
            if (!recentClosedKeys.has(row.key)) return false;
        } else {
            // 1. Periodo ('7D' o día puntual D/M/YYYY)
            if (globalFilters.selectedDate && globalFilters.selectedDate !== '7D') {
                if (row.diaDmy !== globalFilters.selectedDate) return false;
            } else if (Array.isArray(globalFilters.availableDays) && globalFilters.availableDays.length > 0) {
                const windowDays = new Set(globalFilters.availableDays.slice(0, 8));
                if (row.diaDmy && !windowDays.has(row.diaDmy)) return false;
            }

            // 2. Rango horario (Desde / Hasta)
            const startH = Number(globalFilters.startHour) || 0;
            const endH = globalFilters.endHour === undefined ? 24 : Number(globalFilters.endHour);
            if ((startH > 0 || endH < 24) && row.finHour !== null && row.finHour !== undefined) {
                if (row.finHour < startH || row.finHour >= endH) return false;
            }
        }

        // 3. Empresa / Contratista
        if (globalFilters.selectedContractor && globalFilters.selectedContractor !== 'ALL') {
            const target = String(globalFilters.selectedContractor).trim().toUpperCase();
            const emp = String(row.empresa || '').trim().toUpperCase();
            if (emp !== target) return false;
        }

        // 4. Falla (OMS) — multi-select
        if (Array.isArray(globalFilters.selectedFallas) && globalFilters.selectedFallas.length > 0) {
            const f = normalizeFault(row.fallaOms || row.tipo);
            const matched = globalFilters.selectedFallas.some(sel => {
                const normSel = normalizeFault(sel);
                return f === normSel || (normSel && f.includes(normSel));
            });
            if (!matched) return false;
        }

        // 5. Falla Real — multi-select
        if (Array.isArray(globalFilters.selectedFallasReales) && globalFilters.selectedFallasReales.length > 0) {
            const fr = normalizeFault(row.fallaReal || row.tipoFallaReal || row.tipo);
            const matched = globalFilters.selectedFallasReales.some(sel => {
                const normSel = normalizeFault(sel);
                return fr === normSel || (normSel && fr.includes(normSel));
            });
            if (!matched) return false;
        }

        return true;
    }

    function closedFilterValues() {
        return Object.fromEntries(Object.values(CLOSED_LOCAL_FILTER_FIELDS).map(id => {
            const ctrl = closedFilterControls[id];
            return [id, ctrl?.isAllSelected() ? [] : (ctrl?.getSelected() || [])];
        }));
    }

    function closedMatchesLocalFilters(row, values, excludedId = '') {
        return Object.entries(CLOSED_LOCAL_FILTER_FIELDS).every(([field, id]) => {
            const selected = values[id];
            return id === excludedId || matchesMultiSelection(row[field], selected);
        });
    }

    function refreshClosedFilterOptions() {
        const selections = closedFilterValues();
        const basePool = allClosedTickets.filter(matchesBalanceGlobalFilters);

        Object.entries(CLOSED_LOCAL_FILTER_FIELDS).forEach(([field, id]) => {
            closedFilterControls[id]?.setOptions(
                getFacetedFilterValues(basePool, field, CLOSED_LOCAL_FILTER_FIELDS, selections, id)
            );
        });
    }

    function applyClosedFilters() {
        closedRenderLimit = CLOSED_PAGE_SIZE;
        refreshClosedFilterOptions();
        renderSeguimientoCerrados();
    }

    function initializeClosedFilters(preserveSelection = false) {
        if (typeof document === 'undefined' || !document.getElementById('closedFilterTech')) return;

        const prevSelection = preserveSelection ? closedFilterValues() : null;
        closedFilterControls = {};
        Object.entries(CLOSED_LOCAL_FILTER_FIELDS).forEach(([field, id]) => {
            closedFilterControls[id] = initMultiSelect(
                id,
                CLOSED_LOCAL_FILTER_LABELS[id],
                allClosedTickets.map(row => String(row[field] || '')).filter(Boolean),
                applyClosedFilters,
                v => v,
                { searchable: id !== 'closedFilterState', searchPlaceholder: `Buscar ${CLOSED_LOCAL_FILTER_LABELS[id].toLowerCase()}…` }
            );
        });

        if (preserveSelection && prevSelection) {
            Object.entries(prevSelection).forEach(([id, selected]) => {
                if (Array.isArray(selected) && selected.length > 0) {
                    closedFilterControls[id]?.setSelected(selected, false);
                }
            });
        }

        closedFiltersInitialized = true;
        refreshClosedFilterOptions();
    }

    function closedSortValue(row, key) {
        const map = {
            fin: row.finTimestamp || 0,
            inicio: row.inicioTimestamp || 0,
            ticket: row.ticket || row.odm || '',
            tecnico: row.tecnico || '',
            empresa: row.empresa || '',
            zona: row.zona || '',
            sed: row.sed || '',
            tipo: row.fallaOms || row.tipo || '',
            duracion: row.duracionSegundos || 0,
            estado: row.estado || ''
        };
        return map[key] ?? '';
    }

    function updateClosedSortHeaderIcons() {
        if (typeof document === 'undefined') return;
        document.querySelectorAll('[data-closed-sort]').forEach(header => {
            const key = header.dataset.closedSort;
            const label = header.dataset.label;
            const isActive = key === currentClosedSortCol;
            const arrow = isActive ? (currentClosedSortDir === 'asc' ? '▲' : '▼') : '↕';
            header.setAttribute('aria-sort', isActive ? (currentClosedSortDir === 'asc' ? 'ascending' : 'descending') : 'none');
            const target = header.querySelector('.closed-sort-btn') || header;
            target.innerHTML = `${escapeHtml(label)} <span class="closed-sort-icon${isActive ? ' is-active' : ''}" aria-hidden="true">${arrow}</span>`;
        });
    }

    function sortCerradosTable(key) {
        if (currentClosedSortCol === key) {
            currentClosedSortDir = currentClosedSortDir === 'asc' ? 'desc' : 'asc';
        } else {
            currentClosedSortCol = key;
            currentClosedSortDir = key === 'fin' || key === 'duracion' ? 'desc' : 'asc';
        }
        renderSeguimientoCerrados();
    }

    function getVisibleClosedTickets() {
        const query = String(document.getElementById('inputFilterCerrados')?.value || '').trim().toLowerCase();
        const localFilters = closedFilterValues();

        return allClosedTickets.filter(row => {
            if (!matchesBalanceGlobalFilters(row)) return false;
            if (!closedMatchesLocalFilters(row, localFilters)) return false;

            if (query) {
                const haystack = [
                    row.ticket, row.odm, row.tecnico, row.skill, row.empresa,
                    row.zona, row.sed, row.distrito, row.suministro, row.alimentador,
                    row.tipo, row.fallaOms, row.fallaReal, row.estado, row.nota
                ].join(' ').toLowerCase();
                if (!haystack.includes(query)) return false;
            }
            return true;
        });
    }

    function setClosedOnlyRecentMode(enabled) {
        onlyRecentMode = Boolean(enabled);
        closedRenderLimit = CLOSED_PAGE_SIZE;
        updateClosedNavBadges();
        refreshClosedFilterOptions();
        renderSeguimientoCerrados();
    }

    function markRecentClosedAsReviewed() {
        recentClosedKeys.clear();
        if (onlyRecentMode) onlyRecentMode = false;
        closeClosedTicketsPopup();
        updateClosedNavBadges();
        refreshClosedFilterOptions();
        renderSeguimientoCerrados();
    }

    function syncCerradosFromBalance(ctx) {
        if (!isPluzAdmin()) return;
        if (ctx && typeof ctx === 'object') {
            globalFilters = {
                selectedDate: ctx.selectedDate || '7D',
                selectedContractor: ctx.selectedContractor || 'ALL',
                selectedFallas: Array.isArray(ctx.selectedFallas) ? [...ctx.selectedFallas] : [],
                selectedFallasReales: Array.isArray(ctx.selectedFallasReales) ? [...ctx.selectedFallasReales] : [],
                startHour: Number(ctx.startHour) || 0,
                endHour: ctx.endHour === undefined ? 24 : Number(ctx.endHour),
                availableDays: Array.isArray(ctx.availableDays) ? [...ctx.availableDays] : []
            };
        }
        closedRenderLimit = CLOSED_PAGE_SIZE;
        if (!allClosedTickets.length && (getEjecutadosSource().length > 0 || getTecnicosSource().length > 0)) {
            rebuildClosedTicketsFromSources();
        }
        if (!closedFiltersInitialized || !document.getElementById('closedFilterTech')?.querySelector('.multiselect-btn')) {
            initializeClosedFilters(true);
        } else {
            refreshClosedFilterOptions();
        }
        bindClosedViewEvents();
        renderSeguimientoCerrados();
    }

    function renderSeguimientoCerrados() {
        if (!isPluzAdmin() || typeof document === 'undefined') return;

        const body = document.getElementById('cerradosTableBody');
        const statusEl = document.getElementById('closedStatus');
        if (!body) return;

        if (!allClosedTickets.length && (getEjecutadosSource().length > 0 || getTecnicosSource().length > 0)) {
            rebuildClosedTicketsFromSources();
        }
        if (!closedFiltersInitialized || !document.getElementById('closedFilterTech')?.querySelector('.multiselect-btn')) {
            initializeClosedFilters(false);
        }

        const records = getVisibleClosedTickets();
        records.sort((a, b) => {
            const valA = closedSortValue(a, currentClosedSortCol);
            const valB = closedSortValue(b, currentClosedSortCol);
            const numA = Number(valA);
            const numB = Number(valB);
            const cmp = (Number.isFinite(numA) && Number.isFinite(numB) && typeof valA === 'number' && typeof valB === 'number')
                ? numA - numB
                : String(valA).localeCompare(String(valB), 'es', { numeric: true, sensitivity: 'base' });
            return cmp * (currentClosedSortDir === 'asc' ? 1 : -1);
        });

        const total = records.length;
        const closedCount = records.filter(r => String(r.estado || '').toLowerCase().includes('cerrad')).length;
        const restoredCount = records.filter(r => String(r.estado || '').toLowerCase().includes('restaur')).length;
        const validDurations = records.map(r => r.duracionSegundos).filter(s => s > 0);
        const avgDuration = validDurations.length
            ? CerradosService.formatDurationFromSeconds(validDurations.reduce((a, b) => a + b, 0) / validDurations.length)
            : '--';

        // Actualizar métricas inline en la cabecera del acordeón
        const accCount = document.getElementById('closedAccordionCount');
        const accBreakdown = document.getElementById('closedAccordionBreakdown');
        if (accCount) accCount.textContent = `${total} cerrado${total === 1 ? '' : 's'}`;
        if (accBreakdown) {
            accBreakdown.textContent = `${closedCount} Cerr. · ${restoredCount} Rest. · Prom. ${avgDuration}`;
        }

        if (statusEl) {
            const ts = currentBaseTimestamp || '--';
            const modeTag = onlyRecentMode ? ' · Mostrando solo recién cerrados' : '';
            statusEl.textContent = `${total} ticket${total === 1 ? '' : 's'} visible${total === 1 ? '' : 's'} de ${allClosedTickets.length} cargados · Actualizado: ${ts}${modeTag}`;
        }

        updateClosedNavBadges();
        updateClosedSortHeaderIcons();

        const visibleSlice = records.slice(0, closedRenderLimit);
        const loadMoreWrap = document.getElementById('closedLoadMoreWrap');
        const loadMoreBtn = document.getElementById('btnClosedLoadMore');
        if (loadMoreWrap && loadMoreBtn) {
            const remaining = records.length - visibleSlice.length;
            loadMoreWrap.hidden = remaining <= 0;
            if (remaining > 0) {
                loadMoreBtn.textContent = `Mostrar más (${remaining} restantes)`;
            }
        }

        if (!visibleSlice.length) {
            let emptyTitle = 'Sin coincidencias';
            let emptyMsg = 'No hay tickets cerrados para los filtros seleccionados.';
            if (allClosedTickets.length === 0) {
                emptyTitle = 'Sin cierres cargados';
                emptyMsg = 'Aún no hay registros de tickets cerrados en la base actual.';
            } else if (onlyRecentMode) {
                emptyTitle = 'Sin recién cerrados pendientes';
                emptyMsg = 'No hay tickets recién cerrados pendientes de revisión. Desactiva "Recién cerrados" para ver el historial.';
            }
            body.innerHTML = `<tr><td colspan="6" class="closed-empty-cell"><div class="closed-empty-state"><div class="closed-empty-title">${emptyTitle}</div><div class="closed-empty-desc">${emptyMsg}</div></div></td></tr>`;
            return;
        }

        body.innerHTML = visibleSlice.map(row => {
            const isNew = recentClosedKeys.has(row.key);
            const st = String(row.estado || '').toLowerCase();
            const stateClass = st.includes('cerrad') ? 'closed-state-pill--cerrado' : (st.includes('restaur') ? 'closed-state-pill--restaurado' : 'closed-state-pill--otro');
            const fallaMain = row.fallaOms || row.tipo;
            const fallaExtra = row.fallaReal ? `<div class="closed-subtext">Real: ${escapeHtml(row.fallaReal)}</div>` : '';
            const extraLoc = [row.suministro ? `Sum: ${row.suministro}` : '', row.alimentador ? row.alimentador : ''].filter(Boolean).join(' · ');
            const notaText = row.nota ? escapeHtml(row.nota) : '<span class="closed-note-empty">Sin nota registrada</span>';
            const newBadge = isNew ? '<span class="closed-new-badge">NUEVO</span>' : '';
            const shortStart = row.inicioDisplay && row.inicioDisplay !== '--'
                ? row.inicioDisplay.replace(/\/\d{4}\s+/, ' ')
                : '--';
            const isOmsOnly = row.source === 'OMS';

            return `
                <tr class="${isNew ? 'closed-row-recent' : ''}">
                    <td data-label="Cierre / Dur." class="closed-cell-nowrap">
                        <div class="closed-time-cell">
                            ${newBadge}
                            <strong>${escapeHtml(row.finTime)}</strong>
                            <span class="closed-dur-chip" title="Duración de atención">${escapeHtml(row.duracion)}</span>
                        </div>
                        <div class="closed-subtext" title="Inicio: ${escapeHtml(row.inicioDisplay)}">Ini: ${escapeHtml(shortStart)}</div>
                    </td>
                    <td data-label="Ticket / Estado" class="closed-cell-nowrap">
                        <div class="closed-ticket-row">
                            <span class="ticket-number">${escapeHtml(row.ticket || '--')}</span>
                            <span class="closed-state-pill ${stateClass}">${escapeHtml(row.estado)}</span>
                        </div>
                        <div class="closed-subtext">ODM: ${escapeHtml(row.odm || '--')}</div>
                    </td>
                    <td data-label="Quién cerró">
                        <div class="closed-tech-row">
                            <span class="closed-company-tag">${escapeHtml(row.empresa)}</span>
                            <strong class="closed-tech-name${isOmsOnly ? ' closed-tech-name--oms' : ''}">${escapeHtml(row.tecnico)}</strong>
                        </div>
                        <div class="closed-subtext">${escapeHtml(row.skill)}</div>
                    </td>
                    <td data-label="SED / Zona" class="closed-cell-sed">
                        <div class="closed-sed-line">${escapeHtml(row.sed)} <span class="closed-zone-sep">· ${escapeHtml(row.zona)}</span></div>
                        <div class="closed-subtext">${escapeHtml(row.distrito)}${extraLoc ? ` · ${escapeHtml(extraLoc)}` : ''}</div>
                    </td>
                    <td data-label="Falla" class="closed-cell-fault">
                        <span class="closed-fault-pill">${escapeHtml(fallaMain)}</span>
                        ${fallaExtra}
                    </td>
                    <td data-label="Nota declarada" class="closed-note-cell">
                        ${row.nota
                            ? `<div class="closed-note-text" role="button" tabindex="0" aria-expanded="false" title="${escapeHtml(row.nota)} (Clic o Enter para expandir/contraer)">${notaText}</div>`
                            : notaText}
                    </td>
                </tr>
            `;
        }).join('');
    }

    function exportVisibleClosedTickets() {
        const records = getVisibleClosedTickets();
        if (!records.length) {
            if (typeof showAppNotification === 'function') {
                showAppNotification('No hay tickets cerrados visibles para exportar.', 'warning');
            }
            return;
        }
        const rows = records.map(r => ({
            Recien_Cerrado: recentClosedKeys.has(r.key) ? 'SI' : 'NO',
            Origen: r.source || 'OMS+FSM',
            Fecha: r.dia,
            Hora_Cierre: r.finDisplay,
            Hora_Inicio: r.inicioDisplay,
            Duracion: r.duracion,
            Ticket: r.ticket,
            ODM: r.odm,
            Empresa: r.empresa,
            Tecnico: r.tecnico,
            Skill: r.skill,
            Zona_SET: r.zona,
            SED: r.sed,
            Distrito: r.distrito,
            Suministro: r.suministro,
            Alimentador: r.alimentador,
            Falla_OMS: r.fallaOms || r.tipo,
            Falla_Real: r.fallaReal,
            Estado: r.estado,
            Nota_Declarada: r.nota
        }));
        const suffix = onlyRecentMode ? 'recien_cerrados' : 'seguimiento_cerrados';
        if (typeof downloadExcel === 'function') {
            downloadExcel(rows, `${suffix}_${CerradosService.toIsoDateKey(new Date())}`);
        }
    }

    function onTecnicosRecordsUpdated() {
        if (!isPluzAdmin() || typeof CerradosService === 'undefined') return;

        const prevBaseline = readStoredBaseline();
        const { tickets, baseTimestamp } = rebuildClosedTicketsFromSources();

        const diff = CerradosService.diffClosedSnapshots(prevBaseline, tickets, baseTimestamp, {
            maxAgeMs: 12 * 60 * 60 * 1000,
            nowMs: Date.now()
        });

        if (diff.hasUpdate) {
            diff.newKeys.forEach(k => recentClosedKeys.add(k));
            writeStoredBaseline(tickets, baseTimestamp);
            updateClosedNavBadges();
            showClosedTicketsPopup(diff);
        } else if (diff.isInitialBaseline || (diff.timestampChanged && tickets.length > 0)) {
            writeStoredBaseline(tickets, baseTimestamp);
            updateClosedNavBadges();
        } else {
            updateClosedNavBadges();
        }

        if (closedFiltersInitialized) {
            initializeClosedFilters(true);
        }

        const isViewingBalance = typeof document !== 'undefined' && document.body?.dataset?.primaryView === 'productivity';
        if (isViewingBalance) {
            renderSeguimientoCerrados();
        }
    }

    function onEjecutadosRecordsUpdatedForCerrados() {
        if (!isPluzAdmin() || typeof CerradosService === 'undefined') return;
        rebuildClosedTicketsFromSources();
        if (closedFiltersInitialized) {
            refreshClosedFilterOptions();
        }
        const isViewingBalance = typeof document !== 'undefined' && document.body?.dataset?.primaryView === 'productivity';
        if (isViewingBalance) {
            renderSeguimientoCerrados();
        }
    }

    function bindClosedViewEvents() {
        if (typeof document === 'undefined') return;
        const input = document.getElementById('inputFilterCerrados');
        if (input && !input._closedBound) {
            input.addEventListener('input', debounceUi(() => {
                closedRenderLimit = CLOSED_PAGE_SIZE;
                renderSeguimientoCerrados();
            }, 120));
            input._closedBound = true;
        }

        const btnRecent = document.getElementById('btnClosedOnlyRecent');
        if (btnRecent && !btnRecent._closedBound) {
            btnRecent.addEventListener('click', () => setClosedOnlyRecentMode(!onlyRecentMode));
            btnRecent._closedBound = true;
        }

        const btnMarkReviewed = document.getElementById('btnClosedMarkReviewed');
        if (btnMarkReviewed && !btnMarkReviewed._closedBound) {
            btnMarkReviewed.addEventListener('click', markRecentClosedAsReviewed);
            btnMarkReviewed._closedBound = true;
        }

        const btnReset = document.getElementById('btnResetClosedFilters');
        if (btnReset && !btnReset._closedBound) {
            btnReset.addEventListener('click', () => {
                if (input) input.value = '';
                onlyRecentMode = false;
                closedRenderLimit = CLOSED_PAGE_SIZE;
                Object.values(closedFilterControls).forEach(ctrl => ctrl?.reset());
                refreshClosedFilterOptions();
                renderSeguimientoCerrados();
            });
            btnReset._closedBound = true;
        }

        const btnExport = document.getElementById('btnExportCerrados');
        if (btnExport && !btnExport._closedBound) {
            btnExport.addEventListener('click', exportVisibleClosedTickets);
            btnExport._closedBound = true;
        }

        const btnLoadMore = document.getElementById('btnClosedLoadMore');
        if (btnLoadMore && !btnLoadMore._closedBound) {
            btnLoadMore.addEventListener('click', () => {
                closedRenderLimit += CLOSED_PAGE_SIZE;
                renderSeguimientoCerrados();
            });
            btnLoadMore._closedBound = true;
        }

        const tbody = document.getElementById('cerradosTableBody');
        if (tbody && !tbody._noteBound) {
            const toggleNote = (noteEl) => {
                const expanded = noteEl.classList.toggle('is-expanded');
                noteEl.setAttribute('aria-expanded', String(expanded));
            };
            tbody.addEventListener('click', (e) => {
                const noteEl = e.target.closest('.closed-note-text');
                if (noteEl) toggleNote(noteEl);
            });
            tbody.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                const noteEl = e.target.closest('.closed-note-text');
                if (!noteEl) return;
                e.preventDefault();
                toggleNote(noteEl);
            });
            tbody._noteBound = true;
        }
    }

    if (typeof window !== 'undefined') {
        window.onTecnicosRecordsUpdated = onTecnicosRecordsUpdated;
        window.onEjecutadosRecordsUpdatedForCerrados = onEjecutadosRecordsUpdatedForCerrados;
        window.syncCerradosFromBalance = syncCerradosFromBalance;
        window.bindClosedViewEvents = bindClosedViewEvents;
        window.renderSeguimientoCerrados = renderSeguimientoCerrados;
        window.setClosedOnlyRecentMode = setClosedOnlyRecentMode;
        window.markRecentClosedAsReviewed = markRecentClosedAsReviewed;
        window.sortCerradosTable = sortCerradosTable;
        window.closeClosedTicketsPopup = closeClosedTicketsPopup;
        window.showClosedTicketsPopup = showClosedTicketsPopup;
        window.getClosedRecentCount = () => recentClosedKeys.size;
    }
})();
