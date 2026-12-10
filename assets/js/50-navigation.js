        // Tab view Navigation Controls
        const fullViewOverlay = document.getElementById("tdOmsModalOverlay");
        const llamadasOverlay = document.getElementById('llamadasModalOverlay');
        const historialPluzOverlay = document.getElementById('historialPluzOverlay');
        const seguimientoDiaOverlay = document.getElementById('seguimientoDiaOverlay');
        const creacionOrdenesOverlay = document.getElementById('creacionOrdenesOverlay');
        const btnCloseModal = document.getElementById("btnCloseModal");
        const btnCloseLlamadas = document.getElementById('btnCloseLlamadas');
        const btnCloseHistorialPluz = document.getElementById('btnCloseHistorialPluz');
        const btnCloseSeguimientoDia = document.getElementById('btnCloseSeguimientoDia');
        const btnCloseCreacionOrdenes = document.getElementById('btnCloseCreacionOrdenes');
        const tabTdOms = document.getElementById("tabTdOms");
        const tabSeguimientoDia = document.getElementById('tabSeguimientoDia');
        const tabCreacionOrdenes = document.getElementById('tabCreacionOrdenes');
        const tabTecnicos = document.getElementById('tabTecnicos');
        const tecnicosOverlay = document.getElementById('tecnicosModalOverlay');
        const tabContratista = document.getElementById('tabContratista');
        const contratistaOverlay = document.getElementById('contratistaOverlay');
        const tabHistorialPluz = document.getElementById('tabHistorialPluz');
        const tabLlamadas = document.getElementById('tabLlamadas');
        const tabMapaEl = document.getElementById("tabMapa");
        const btnOpenHistorialPluzFromTdOms = document.getElementById('btnOpenHistorialPluzFromTdOms');

        const primaryViews = [
            { tab: tabMapaEl, panel: document.getElementById('map'), name: 'map' },
            { tab: tabTdOms, panel: fullViewOverlay, name: 'indicators' },
            { tab: tabSeguimientoDia, panel: seguimientoDiaOverlay, name: 'productivity' },
            { tab: tabTecnicos, panel: tecnicosOverlay, name: 'tracking' },
            { tab: tabContratista, panel: contratistaOverlay, name: 'contratista' },
            { tab: tabHistorialPluz, panel: historialPluzOverlay, name: 'historialPluz' },
            { tab: tabLlamadas, panel: llamadasOverlay, name: 'calls' },
            { tab: tabCreacionOrdenes, panel: creacionOrdenesOverlay, name: 'orderCreation' }
        ];

        const PRIMARY_VIEW_TITLES = {
            map: 'OMS Map — Operación en Mapa',
            indicators: 'OMS Map — Métricas & Control: Plazos & Reportes',
            productivity: 'OMS Map — Balance Diario & Productividad',
            tracking: 'OMS Map — Cuadrillas & Campo: Seguimiento de Técnicos',
            contratista: 'OMS Map — Supervisión Contratista',
            historialPluz: 'OMS Map — Historial de Supervisión PLUZ',
            calls: 'OMS Map — Señales & Registro de Llamadas',
            orderCreation: 'OMS Map — Creación de Órdenes'
        };

        function selectPrimaryView(name) {
            primaryViews.forEach(view => {
                const selected = view.name === name;
                view.tab?.classList.toggle('active', selected);
                view.tab?.setAttribute('aria-selected', String(selected));
                if (view.name !== 'map') view.panel?.classList.toggle('active-view', selected);
            });
            // Arquitectura B: Sincronizar estado macro en navbar superior
            const isMetricasModule = (name === 'indicators' || name === 'productivity' || name === 'calls' || name === 'orderCreation');
            const isCuadrillasModule = (name === 'tracking' || name === 'historialPluz');
            if (tabTdOms) {
                tabTdOms.classList.toggle('active', isMetricasModule);
                tabTdOms.setAttribute('aria-selected', String(isMetricasModule));
            }
            if (tabTecnicos) {
                tabTecnicos.classList.toggle('active', isCuadrillasModule);
                tabTecnicos.setAttribute('aria-selected', String(isCuadrillasModule));
            }
            // Sincronizar sub-navegación segmentada
            document.getElementById('btnSubnavPlazos')?.classList.toggle('active', name === 'indicators');
            document.getElementById('btnSubnavTecnicos')?.classList.toggle('active', name === 'tracking');

            const mainHeading = document.getElementById('shellMainHeading');
            if (mainHeading && PRIMARY_VIEW_TITLES[name]) {
                mainHeading.textContent = PRIMARY_VIEW_TITLES[name];
            }

            document.body.dataset.primaryView = name;
            const mapSelected = name === 'map';
            [
                document.getElementById('map'),
                document.getElementById('mapSearchToolbar'),
                document.getElementById('mapEmojiLegend') || document.querySelector('.map-legend')
            ].forEach(element => {
                if (!element) return;
                element.toggleAttribute('inert', !mapSelected);
                element.setAttribute('aria-hidden', String(!mapSelected));
            });
        }

        function showMapView() {
            selectPrimaryView('map');
            setTimeout(() => leafletMap?.invalidateSize?.(), 0);
        }

        function isOcaRole() {
            return String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca';
        }

        function showDashboardView() {
            if (isOcaRole()) return;
            selectPrimaryView('indicators');
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(() => {
                    setTimeout(refreshDashboard, 0);
                });
            } else {
                refreshDashboard();
            }
        }
        function showSeguimientoDiaView() {
            if (isOcaRole()) return;
            selectPrimaryView('productivity');
            if (typeof renderSeguimientoDia === 'function') {
                renderSeguimientoDia();
            }
            const isAdmin = sessionStorage.getItem('oms_user_role') === 'admin';
            if (isAdmin && typeof loadTecnicos === 'function' && typeof tecnicosLoaded !== 'undefined' && !tecnicosLoaded) {
                loadTecnicos({ silent: true }).then(() => {
                    if (typeof window.renderSeguimientoCerrados === 'function') window.renderSeguimientoCerrados();
                });
            }
        }
        function showLlamadasView() {
            if (sessionStorage.getItem('oms_user_role') !== 'admin') return;
            selectPrimaryView('calls');
            loadLlamadas();
        }
        function showCreacionOrdenesView() {
            if (sessionStorage.getItem('oms_user_role') !== 'admin') return;
            selectPrimaryView('orderCreation');
            if (typeof window.loadCreacionOrdenes === 'function') {
                window.loadCreacionOrdenes();
            }
        }
        function showTecnicosView() {
            if (isOcaRole()) return;
            selectPrimaryView('tracking');
            loadTecnicos();
        }
        function showCerradosView(options = {}) {
            if (sessionStorage.getItem('oms_user_role') !== 'admin') return;
            selectPrimaryView('productivity');
            if (typeof window.openBalanceCerradosSection === 'function') {
                window.openBalanceCerradosSection({ scrollIntoView: true });
            } else if (typeof renderSeguimientoDia === 'function') {
                renderSeguimientoDia();
            }
            if (options && typeof options.onlyRecent === 'boolean' && typeof window.setClosedOnlyRecentMode === 'function') {
                window.setClosedOnlyRecentMode(options.onlyRecent);
            }
            if (typeof loadTecnicos === 'function' && typeof tecnicosLoaded !== 'undefined' && !tecnicosLoaded) {
                loadTecnicos({ silent: true }).then(() => {
                    if (typeof window.renderSeguimientoCerrados === 'function') window.renderSeguimientoCerrados();
                });
            }
        }
        function showHistorialPluzView() {
            if (sessionStorage.getItem('oms_user_role') !== 'admin') return;
            selectPrimaryView('historialPluz');
            if (typeof renderHistorialPluz === 'function') {
                renderHistorialPluz();
            }
        }
        function showContratistaView() {
            if (isOcaRole()) return;
            const isEnabled = (typeof window !== 'undefined' && window.CONTRACTOR_SUPERVISION_ACTIVE === true) ||
                (typeof ContractorSupervisionService !== 'undefined' &&
                 typeof ContractorSupervisionService.isFeatureEnabledForCurrentUser === 'function' &&
                 ContractorSupervisionService.isFeatureEnabledForCurrentUser());
            if (!isEnabled) return;
            selectPrimaryView('contratista');
            if (typeof window.renderContratistaView === 'function') {
                window.renderContratistaView();
            }
            if (typeof window !== 'undefined' && typeof window.loadContractorClosureHistory === 'function') {
                window.loadContractorClosureHistory({ forceRefresh: false }).catch(() => {});
            }
        }

        selectPrimaryView('map');


        if (tabTdOms) tabTdOms.addEventListener("click", showDashboardView);
        if (tabSeguimientoDia) tabSeguimientoDia.addEventListener('click', showSeguimientoDiaView);
        if (tabHistorialPluz) tabHistorialPluz.addEventListener('click', showHistorialPluzView);
        if (btnOpenHistorialPluzFromTdOms) btnOpenHistorialPluzFromTdOms.addEventListener('click', showHistorialPluzView);
        if (tabLlamadas) tabLlamadas.addEventListener('click', showLlamadasView);
        if (tabCreacionOrdenes) tabCreacionOrdenes.addEventListener('click', showCreacionOrdenesView);
        if (tabTecnicos) tabTecnicos.addEventListener('click', showTecnicosView);
        if (tabContratista) tabContratista.addEventListener('click', showContratistaView);
        if (tabMapaEl) tabMapaEl.addEventListener("click", showMapView);
        if (btnCloseModal) btnCloseModal.addEventListener("click", showMapView);
        if (btnCloseLlamadas) btnCloseLlamadas.addEventListener('click', showMapView);
        if (btnCloseHistorialPluz) btnCloseHistorialPluz.addEventListener('click', showMapView);
        if (btnCloseSeguimientoDia) btnCloseSeguimientoDia.addEventListener('click', showMapView);
        if (btnCloseCreacionOrdenes) btnCloseCreacionOrdenes.addEventListener('click', showMapView);

        // Sub-navegación segmentada (Arquitectura B)
        document.getElementById('btnSubnavPlazos')?.addEventListener('click', showDashboardView);
        document.getElementById('btnSubnavPlazosFromSeg')?.addEventListener('click', showDashboardView);
        document.getElementById('btnSubnavPlazosFromCalls')?.addEventListener('click', showDashboardView);
        document.getElementById('btnSubnavPlazosFromCreacion')?.addEventListener('click', showDashboardView);
        document.getElementById('btnSubnavCallsFromSeg')?.addEventListener('click', showLlamadasView);
        document.getElementById('btnSubnavCallsFromCreacion')?.addEventListener('click', showLlamadasView);
        document.getElementById('btnSubnavBalanceFromCalls')?.addEventListener('click', showSeguimientoDiaView);
        document.getElementById('btnSubnavBalanceFromCreacion')?.addEventListener('click', showSeguimientoDiaView);
        document.getElementById('btnSubnavCreacionFromSeg')?.addEventListener('click', showCreacionOrdenesView);
        document.getElementById('btnSubnavCreacionFromCalls')?.addEventListener('click', showCreacionOrdenesView);
        document.getElementById('btnSubnavTecnicos')?.addEventListener('click', showTecnicosView);
        document.getElementById('btnSubnavTecnicosFromHist')?.addEventListener('click', showTecnicosView);
        document.getElementById('btnSubnavOpenBulkPluz')?.addEventListener('click', () => {
            document.getElementById('btnOpenBulkPluzEnEjecucion')?.click();
        });

        if (typeof window !== 'undefined') {
            window.showHistorialPluzView = showHistorialPluzView;
            window.showContratistaView = showContratistaView;
            window.showCerradosView = showCerradosView;
            window.showSeguimientoDiaView = showSeguimientoDiaView;
            window.showCreacionOrdenesView = showCreacionOrdenesView;
        }
        const mobileActionsTrigger = document.getElementById('btnMobileActions');
        const mobileActionsMenu = document.getElementById('mobileActionsMenu');
        const syncMobileActionsSummary = () => {
            const pendEl = document.getElementById('mobileActionsPendCount');
            const timeEl = document.getElementById('mobileActionsUpdateTime');
            const navCount = document.getElementById('topNavCount')?.textContent?.trim() || '—';
            const navTime = document.getElementById('topNavTime')?.textContent?.trim() || '🕒 --:--';
            if (pendEl) pendEl.textContent = `Pend. BT: ${navCount}`;
            if (timeEl) timeEl.textContent = navTime;
        };
        const closeMobileActions = () => {
            if (!mobileActionsTrigger || !mobileActionsMenu) return;
            mobileActionsTrigger.setAttribute('aria-expanded', 'false');
            mobileActionsMenu.hidden = true;
        };
        mobileActionsTrigger?.addEventListener('click', event => {
            event.stopPropagation();
            const willOpen = mobileActionsMenu?.hidden;
            if (!mobileActionsMenu) return;
            if (willOpen) syncMobileActionsSummary();
            mobileActionsMenu.hidden = !willOpen;
            mobileActionsTrigger.setAttribute('aria-expanded', String(willOpen));
        });
        document.getElementById('btn-mobile-refresh-oms')?.addEventListener('click', () => {
            document.getElementById('btnRefreshLiveOms')?.click();
        });
        mobileActionsMenu?.addEventListener('click', closeMobileActions);
        document.addEventListener('click', event => {
            if (!event.target.closest?.('.mobile-actions')) closeMobileActions();
        });
        const llamadasFilterInput = document.getElementById('inputFilterLlamadas');
        const resetCallsAndRender = () => { callsRenderLimit = CALLS_PAGE_SIZE; renderLlamadasTable(); };
        if (llamadasFilterInput) llamadasFilterInput.addEventListener('input', debounceUi(resetCallsAndRender, 120));
        document.getElementById('callsLoadMore')?.addEventListener('click', () => { callsRenderLimit += CALLS_PAGE_SIZE; renderLlamadasTable(); });
        document.getElementById('btnClearCallsFilters')?.addEventListener('click', () => {
            if (llamadasFilterInput) llamadasFilterInput.value = '';
            callsRepeatCtrl?.reset();
            callsStatusCtrl?.reset();
            resetCallsAndRender();
        });
        document.getElementById('btnCloseCallDetail')?.addEventListener('click', closeCallDetail);
        document.getElementById('callDetailOverlay')?.addEventListener('click', event => {
            if (event.target.id === 'callDetailOverlay') closeCallDetail();
        });

        // Eventos del Modal Detalle de Técnico
        document.getElementById('btnCloseTechDetail')?.addEventListener('click', closeTechDetailModal);
        document.getElementById('techDetailModalOverlay')?.addEventListener('click', (e) => {
            if (e.target.id === 'techDetailModalOverlay') closeTechDetailModal();
        });
        document.getElementById('inputFilterTechDetail')?.addEventListener('input', debounceUi(renderTechDetailTable, 100));
        document.getElementById('btnExportTechTickets')?.addEventListener('click', () => {
            if (!currentActiveTechTickets || !currentActiveTechTickets.length) {
                alert('No hay tickets disponibles para exportar.');
                return;
            }
            const techName = String(currentActiveTechRow?.['Tecnico visible'] || 'tecnico').replace(/[^a-zA-Z0-9]/g, '_');
            const fecha = String(currentActiveTechRow?.['día'] || 'fecha').replace(/[^a-zA-Z0-9]/g, '_');
            downloadExcel(currentActiveTechTickets, `tickets_${techName}_${fecha}`);
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.hasOpenModal === 'function' && ModalA11y.hasOpenModal()) {
                    return;
                }
                if (mobileActionsMenu && !mobileActionsMenu.hidden) {
                    closeMobileActions();
                    mobileActionsTrigger?.focus();
                    return;
                }
                const callDetail = document.getElementById('callDetailOverlay');
                const techModal = document.getElementById('techDetailModalOverlay');
                if (callDetail && callDetail.style.display !== 'none') {
                    closeCallDetail();
                } else if (techModal && techModal.style.display !== 'none') {
                    closeTechDetailModal();
                } else {
                    showMapView();
                }
            }
        });

        document.getElementById('inputFilterTecnicos')?.addEventListener('input', debounceUi(() => {
            renderTecnicos();
            renderTechGlobalSearchResults();
        }, 120));
        document.getElementById('inputFilterTecnicos')?.addEventListener('keydown', event => {
            if (event.key === 'Enter') document.querySelector('#techGlobalSearchResults .tech-search-result')?.click();
            if (event.key === 'Escape') document.getElementById('techGlobalSearchResults')?.classList.remove('show');
        });
        document.getElementById('btnResetTechFilters')?.addEventListener('click', () => {
            const input = document.getElementById('inputFilterTecnicos');
            if (input) input.value = '';
            const searchResults = document.getElementById('techGlobalSearchResults');
            if (searchResults) {
                searchResults.classList.remove('show');
                searchResults.innerHTML = '';
            }
            Object.values(techFilterControls).forEach(control => control?.reset());
            if (typeof refreshTechFilterOptions === 'function') refreshTechFilterOptions();
            renderTecnicos();
        });
        document.getElementById('btnTechChartMode')?.addEventListener('click', toggleTechChartMode);
        document.getElementById('btnCloseTecnicos')?.addEventListener('click', showMapView);
