/**
 * OMS Markers Manager
 * Handles marker creation, custom SLA and fault icons, marker clusters,
 * faceted filtering with batch insertion and map bounds fit.
 * UMD / Browser friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.MarkersManager = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.MarkersManager = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    function getPopupsModule() {
        if (typeof root !== 'undefined' && root.MapPopups) return root.MapPopups;
        if (typeof window !== 'undefined' && window.MapPopups) return window.MapPopups;
        return null;
    }

    function getContractorSupervisionSvc() {
        if (typeof window !== 'undefined' && window.ContractorSupervisionService) {
            return window.ContractorSupervisionService;
        }
        if (typeof root !== 'undefined' && root && root.ContractorSupervisionService) {
            return root.ContractorSupervisionService;
        }
        return null;
    }

    function getTicketContractorStatusForMap(ticket) {
        const svc = getContractorSupervisionSvc();
        if (svc && typeof svc.getContractorStatusLabelForMap === 'function') {
            return svc.getContractorStatusLabelForMap(ticket);
        }
        return 'SIN ESTADO';
    }

    function getTicketContractorJcForMap(ticket, loc) {
        const svc = getContractorSupervisionSvc();
        if (svc && typeof svc.getContractorJcLabelForMap === 'function') {
            return svc.getContractorJcLabelForMap(ticket, loc);
        }
        return 'SIN JC';
    }

    /**
     * Crea el DivIcon personalizado para un ticket con SLA y estado
     * @param {Object} loc Datos de la incidencia
     * @returns {Object} Instancia L.divIcon
     */
    function getMarkerIcon(loc) {
        if (typeof L === 'undefined') return null;
        const popups = getPopupsModule();
        let iconHtml = '';
        if (popups && typeof popups.renderIncidentIcon === 'function') {
            iconHtml = popups.renderIncidentIcon(loc);
        } else {
            const stateClass = (typeof getOmsStatusClass === 'function') 
                ? getOmsStatusClass(loc.estado) 
                : String(loc.estado || '').toLowerCase();
            const isExecution = stateClass === 'ejecucion';
            const isAssigned = stateClass === 'asignado';
            const sla = loc.sla || { statusClass: '', label: '' };
            const faultIcon = (typeof getFaultIconHtml === 'function') ? getFaultIconHtml(loc.falla) : '⚡';
            const safeTicket = String(loc.ticket || '').replace(/"/g, '&quot;');
            const safeFalla = String(loc.falla || '').replace(/"/g, '&quot;');
            const safeSla = String(sla.label || '').replace(/"/g, '&quot;');
            const isAdmin = typeof isCurrentUserAdmin === 'function' 
                ? isCurrentUserAdmin() 
                : (typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem('oms_user_role') === 'admin' || sessionStorage.getItem('oms_user_role') === '*') : true);
            const isSuministroReinc = Boolean(loc.suministro_reincidente || (loc.suministro_count >= 2));
            const isSuministroImp = isAdmin && Boolean(loc.es_suministro_importante || (typeof isSuministroImportante === 'function' && isSuministroImportante(loc.suministro)));
            const sumCount = parseInt(loc.suministro_count || 1, 10);
            const sumDias = loc.suministro_ventana_dias || 7;
            let titleText = `Ticket: ${safeTicket} | ${safeFalla} | Plazo: ${safeSla}`;
            if (isSuministroImp) {
                const safeTit = String(loc.suministro_importante_titular || 'IMPORTANTE').replace(/"/g, '&quot;');
                titleText += ` | 🔴 S. IMPORTANTE: ${safeTit}`;
            }
            if (isSuministroReinc) {
                titleText += ` | ⚠️ S. REINCIDENTE (${sumCount} fallas en ${sumDias} días)`;
            }
            iconHtml = `
                <div class="marker-sla-badge ${sla.statusClass}${isExecution ? ' is-execution' : ''}${isAssigned ? ' is-assigned' : ''}${loc.es_top_critica ? ' is-sed-critica-pulse' : ''}${isSuministroReinc ? ' is-suministro-reincidente' : ''}${isSuministroImp ? ' is-suministro-importante' : ''}" title="${titleText}">
                    ${isSuministroImp ? '<span class="marker-imp-badge" title="Suministro Importante">IMP</span>' : ''}
                    ${isSuministroReinc ? `<span class="marker-reinc-badge" title="Falla recurrente: ${sumCount} veces">x${sumCount}</span>` : ''}
                    ${isExecution ? '<span class="marker-vehicle-backdrop" aria-hidden="true">🚚</span>' : ''}
                    ${isAssigned ? '<span class="marker-assigned-backdrop" aria-hidden="true">👷</span>' : ''}
                    <span class="marker-fault-icon">${faultIcon}</span>
                </div>
            `;
        }

        return L.divIcon({
            className: 'custom-leaflet-marker-wrapper',
            html: iconHtml,
            iconSize: [48, 48],
            iconAnchor: [24, 24],
            popupAnchor: [0, -24]
        });
    }

    /**
     * Construye y mapea todos los marcadores en el mapa Leaflet
     */
    function setupMapMarkers() {
        const mg = (typeof markersGroup !== 'undefined') ? markersGroup : (typeof window !== 'undefined' ? window.markersGroup : null);
        const mm = (typeof markerMap !== 'undefined') ? markerMap : (typeof window !== 'undefined' ? window.markerMap : null);
        const locs = (typeof mapLocations !== 'undefined') ? mapLocations : (typeof window !== 'undefined' ? window.mapLocations : []);
        const tdRecords = (typeof tdOmsRecords !== 'undefined') ? tdOmsRecords : (typeof window !== 'undefined' ? window.tdOmsRecords : []);

        if (mg && typeof mg.clearLayers === 'function') mg.clearLayers();
        if (mm && typeof mm.clear === 'function') mm.clear();

        const isAdmin = typeof isCurrentUserAdmin === 'function' 
            ? isCurrentUserAdmin() 
            : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');

        if (isAdmin && typeof recalculateTopCriticalSeds === 'function') {
            recalculateTopCriticalSeds();
        } else if (!isAdmin) {
            if (typeof topCriticalSedsSet !== 'undefined' && topCriticalSedsSet && typeof topCriticalSedsSet.clear === 'function') {
                topCriticalSedsSet.clear();
            }
            if (typeof topCriticalSedsList !== 'undefined') {
                topCriticalSedsList = [];
            }
        }

        tdRecords.forEach(r => {
            r.es_sed_critica = isAdmin && (typeof isSedCritica === 'function' ? isSedCritica(r.sed) : false);
            r.es_top_critica = isAdmin && (typeof isTopCriticalSed === 'function' ? isTopCriticalSed(r.sed) : false);
        });

        const popups = getPopupsModule();

        locs.forEach(loc => {
            loc.es_sed_critica = isAdmin && (typeof isSedCritica === 'function' ? isSedCritica(loc.sed) : false);
            loc.es_top_critica = isAdmin && (typeof isTopCriticalSed === 'function' ? isTopCriticalSed(loc.sed) : false);

            const popupHtml = popups && typeof popups.renderIncidentPopup === 'function'
                ? popups.renderIncidentPopup(loc)
                : `<b>Ticket: ${loc.ticket}</b><br>${loc.falla}`;

            const customIcon = getMarkerIcon(loc);

            if (typeof L !== 'undefined' && loc.lat && loc.lon) {
                const popupTopPad = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 132 : 196;
                const marker = L.marker([loc.lat, loc.lon], { icon: customIcon, keyboard: false }).bindPopup(popupHtml, {
                    autoPanPaddingTopLeft: L.point(16, popupTopPad),
                    autoPanPaddingBottomRight: L.point(16, 84),
                    maxWidth: 310
                });
                const hadDefaultPopupClick = Boolean(typeof marker.off === 'function' && marker._openPopup);
                if (hadDefaultPopupClick) {
                    marker.off('click', marker._openPopup);
                }

                marker.on('click', (e) => {
                    const bulkMgr = (typeof window !== 'undefined' && window.ContractorMapBulkManager)
                        ? window.ContractorMapBulkManager
                        : (typeof root !== 'undefined' && root && root.ContractorMapBulkManager ? root.ContractorMapBulkManager : null);
                    const isBulk = Boolean(bulkMgr && typeof bulkMgr.isBulkSelectMode === 'function' && bulkMgr.isBulkSelectMode());
                    if (isBulk) {
                        if (typeof bulkMgr.toggleTicketSelection === 'function') {
                            bulkMgr.toggleTicketSelection(loc.ticket);
                        }
                        if (typeof marker.isPopupOpen === 'function') {
                            if (marker.isPopupOpen() && typeof marker.closePopup === 'function') {
                                marker.closePopup();
                            }
                        } else if (!hadDefaultPopupClick && typeof marker.closePopup === 'function') {
                            marker.closePopup();
                        }
                        return;
                    }
                    if (typeof marker.openPopup === 'function') {
                        marker.openPopup(e && e.latlng ? e.latlng : undefined);
                    }
                });
                marker.on('popupopen', () => {
                    if (typeof focusSedCloud === 'function') focusSedCloud(loc.sed);
                    else if (root.SedCloudsManager && typeof root.SedCloudsManager.focusSedCloud === 'function') {
                        root.SedCloudsManager.focusSedCloud(loc.sed);
                    }
                });
                marker.on('popupclose', () => {
                    if (typeof focusSedCloud === 'function') focusSedCloud(null);
                    else if (root.SedCloudsManager && typeof root.SedCloudsManager.focusSedCloud === 'function') {
                        root.SedCloudsManager.focusSedCloud(null);
                    }
                });

                if (mm) {
                    mm.set(String(loc.ticket).toLowerCase(), { marker, loc });
                }
            }
        });

        if (typeof checkAndNotifyCriticalSedsOnLoad === 'function') {
            checkAndNotifyCriticalSedsOnLoad();
        }

        if (typeof window !== 'undefined') {
            window.renderMapMarkers = setupMapMarkers;
            if (window.ContractorMapBulkManager) {
                if (typeof window.ContractorMapBulkManager.syncContractorMapToolbarVisibility === 'function') {
                    window.ContractorMapBulkManager.syncContractorMapToolbarVisibility();
                }
                if (typeof window.ContractorMapBulkManager.refreshContractorLegendCounts === 'function') {
                    window.ContractorMapBulkManager.refreshContractorLegendCounts();
                }
            }
        }
    }

    /**
     * Filtra los marcadores visibles en el mapa en base a los controles facetados
     * @param {Object} options Opciones de filtrado (p. ej. forceFitBounds: true)
     */
    function filterMapMarkers(options = {}) {
        if (typeof document === 'undefined') return;
        const mg = (typeof markersGroup !== 'undefined') ? markersGroup : (typeof window !== 'undefined' ? window.markersGroup : null);
        const mm = (typeof markerMap !== 'undefined') ? markerMap : (typeof window !== 'undefined' ? window.markerMap : null);
        const locs = (typeof mapLocations !== 'undefined') ? mapLocations : (typeof window !== 'undefined' ? window.mapLocations : []);
        const tdRecords = (typeof tdOmsRecords !== 'undefined') ? tdOmsRecords : (typeof window !== 'undefined' ? window.tdOmsRecords : []);
        const map = (typeof leafletMap !== 'undefined' && leafletMap) || (typeof window !== 'undefined' && window.leafletMap);

        const searchTypeEl = document.getElementById("searchTypeMap");
        const searchType = searchTypeEl ? searchTypeEl.value : "ticket";
        const inputTicketEl = document.getElementById("inputTicket");
        const query = inputTicketEl ? inputTicketEl.value.trim().toLowerCase() : "";

        const mapDia = (typeof mapCtrlDia !== 'undefined') ? mapCtrlDia : (typeof window !== 'undefined' ? window.mapCtrlDia : null);
        const mapEst = (typeof mapCtrlEstado !== 'undefined') ? mapCtrlEstado : (typeof window !== 'undefined' ? window.mapCtrlEstado : null);
        const mapEmp = (typeof mapCtrlEmpresa !== 'undefined') ? mapCtrlEmpresa : (typeof window !== 'undefined' ? window.mapCtrlEmpresa : null);
        const mapFal = (typeof mapCtrlFalla !== 'undefined') ? mapCtrlFalla : (typeof window !== 'undefined' ? window.mapCtrlFalla : null);
        const mapDist = (typeof mapCtrlDistrito !== 'undefined') ? mapCtrlDistrito : (typeof window !== 'undefined' ? window.mapCtrlDistrito : null);
        const mapEstPluz = (typeof mapCtrlEstadoPluz !== 'undefined') ? mapCtrlEstadoPluz : (typeof window !== 'undefined' ? window.mapCtrlEstadoPluz : null);
        const mapTecPluz = (typeof mapCtrlTecnicoPluz !== 'undefined') ? mapCtrlTecnicoPluz : (typeof window !== 'undefined' ? window.mapCtrlTecnicoPluz : null);
        const mapEstContr = (typeof mapCtrlEstadoContratista !== 'undefined') ? mapCtrlEstadoContratista : (typeof window !== 'undefined' ? window.mapCtrlEstadoContratista : null);
        const mapJcContr = (typeof mapCtrlJcContratista !== 'undefined') ? mapCtrlJcContratista : (typeof window !== 'undefined' ? window.mapCtrlJcContratista : null);
        const mapCapaSed = (typeof mapCtrlCapaSed !== 'undefined') ? mapCtrlCapaSed : (typeof window !== 'undefined' ? window.mapCtrlCapaSed : null);

        const getActiveMultiSelection = (ctrl) => (!ctrl || (typeof ctrl.isAllSelected === 'function' && ctrl.isAllSelected()))
            ? []
            : (typeof ctrl.getSelected === 'function' ? ctrl.getSelected() : []);
        const selDias = getActiveMultiSelection(mapDia);
        const selEsts = getActiveMultiSelection(mapEst);
        const selEmps = getActiveMultiSelection(mapEmp);
        const selFallas = getActiveMultiSelection(mapFal);
        const selDistritos = getActiveMultiSelection(mapDist);
        const selEstPluz = getActiveMultiSelection(mapEstPluz);
        const selTecPluz = getActiveMultiSelection(mapTecPluz);
        const selEstContr = getActiveMultiSelection(mapEstContr);
        const hasEstContrCtrl = Boolean(mapEstContr);
        const selJcContr = getActiveMultiSelection(mapJcContr);
        const hasJcContrCtrl = Boolean(mapJcContr);
        const contrSvc = getContractorSupervisionSvc();
        const canEditContr = Boolean(contrSvc && typeof contrSvc.canEditContractorSupervision === 'function' && contrSvc.canEditContractorSupervision());
        const selCapasSed = mapCapaSed ? mapCapaSed.getSelected() : [];

        const chk7 = document.getElementById("chk7LlamadasMap");
        const only7Llamadas = chk7 ? chk7.checked : false;
        const chkSed = document.getElementById("chkReincSedMap");
        const onlyReincSed = chkSed ? chkSed.checked : false;
        const chkSum = document.getElementById("chkReincSuminMap");
        const onlyReincSum = chkSum ? chkSum.checked : false;
        const isAdmin = typeof isCurrentUserAdmin === 'function' ? isCurrentUserAdmin() : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');
        const chkCrit = document.getElementById("chkCriticaMap");
        const onlyCritica = isAdmin && chkCrit ? chkCrit.checked : false;
        const chkImp = document.getElementById("chkImpSuminMap");
        const onlyImpSum = isAdmin && chkImp ? chkImp.checked : false;

        if (mg && typeof mg.clearLayers === 'function') mg.clearLayers();
        let count = 0;
        const visibleBounds = [];
        const bounds = visibleBounds;
        const visibleLocations = [];
        const markersToAdd = [];

        function matchesCurrentMapFilter(item) {
            let matchQuery = true;
            if (query && searchType === "ticket") {
                matchQuery = true;
            } else if (query && searchType === "sed") {
                matchQuery = String(item.sed || '').toLowerCase().includes(query);
            } else if (query && searchType === "alimentador") {
                matchQuery = String(item.alimentador || '').toLowerCase().includes(query);
            }

            const matchDia = (typeof matchesMultiSelection === 'function') ? matchesMultiSelection(item.dia, selDias) : true;
            const matchEst = (typeof matchesMultiSelection === 'function') ? matchesMultiSelection(item.estado, selEsts) : true;
            const matchEmp = (typeof matchesMultiSelection === 'function') ? matchesMultiSelection(item.empresa, selEmps) : true;
            const matchFal = (typeof matchesMultiSelection === 'function') ? matchesMultiSelection(item.falla, selFallas) : true;
            const matchDist = (typeof matchesMultiSelection === 'function') ? matchesMultiSelection(item.distrito, selDistritos) : true;
            const isOca = typeof isCurrentUserOca === 'function' ? isCurrentUserOca() : (typeof sessionStorage !== 'undefined' && String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca');
            const canViewEstadoPluz = isAdmin || isOca;
            const itemEstPluz = item.estado_pluz || (typeof getTicketPluzStatus === 'function' ? getTicketPluzStatus(item.ticket) : 'SIN REGISTRO');
            const matchEstPluz = !canViewEstadoPluz || !mapEstPluz || ((typeof matchesMultiSelection === 'function') ? matchesMultiSelection(itemEstPluz, selEstPluz) : true);
            const itemTecPluz = item.tecnico_pluz || (typeof getTicketPluzTechnician === 'function' ? getTicketPluzTechnician(item.ticket) : 'SIN TÉCNICO');
            const matchTecPluz = !isAdmin || !mapTecPluz || ((typeof matchesMultiSelection === 'function') ? matchesMultiSelection(itemTecPluz, selTecPluz) : true);
            const itemEstContr = getTicketContractorStatusForMap(item.ticket);
            const matchEstContr = !canEditContr || !hasEstContrCtrl || ((typeof matchesMultiSelection === 'function') ? matchesMultiSelection(itemEstContr, selEstContr) : true);
            const itemJcContr = getTicketContractorJcForMap(item.ticket, item);
            const matchJcContr = !canEditContr || !hasJcContrCtrl || ((typeof matchesMultiSelection === 'function') ? matchesMultiSelection(itemJcContr, selJcContr) : true);
            const matchCapaSed = !isAdmin || !mapCapaSed || ((typeof recordMatchesSedLayers === 'function') ? recordMatchesSedLayers(item, selCapasSed) : true);
            const numLlamadas = parseInt(item.llamadas || 0, 10) || 0;
            const matchLlamadas = !only7Llamadas || numLlamadas >= 7;
            const matchSed = !onlyReincSed || (item.sed_reincidente || item.sed_count > 2);
            const matchSum = !onlyReincSum || (item.suministro_reincidente || item.suministro_count >= 2);
            const isTopCrit = isAdmin && (typeof isTopCriticalSed === 'function' ? isTopCriticalSed(item.sed) : !!item.es_top_critica);
            const matchCrit = !onlyCritica || isTopCrit;
            const isImpSum = isAdmin && Boolean(item.es_suministro_importante || (typeof isSuministroImportante === 'function' && isSuministroImportante(item.suministro)));
            const matchImp = !onlyImpSum || isImpSum;

            return matchQuery && matchDia && matchEst && matchEmp && matchFal && matchDist && matchEstPluz && matchTecPluz && matchEstContr && matchJcContr && matchCapaSed && matchLlamadas && matchSed && matchSum && matchCrit && matchImp;
        }

        const allRecordsSource = (tdRecords && tdRecords.length > 0) ? tdRecords : locs;
        allRecordsSource.forEach(record => {
            if (matchesCurrentMapFilter(record)) {
                count++;
            }
        });

        locs.forEach(loc => {
            if (matchesCurrentMapFilter(loc)) {
                const key = String(loc.ticket || '').toLowerCase();
                if (mm && mm.has(key)) {
                    const markerObj = mm.get(key).marker;
                    markersToAdd.push(markerObj);
                    visibleBounds.push([loc.lat, loc.lon]);
                    visibleLocations.push(loc);
                }
            }
        });

        if (markersToAdd.length > 0 && mg) {
            if (typeof mg.addLayers === 'function') {
                mg.addLayers(markersToAdd);
            } else if (typeof mg.addLayer === 'function') {
                markersToAdd.forEach(m => mg.addLayer(m));
            }
        }

        const resBoxEl = document.getElementById('addressResultBox');
        if (markersToAdd.length === 0 && locs.length > 0 && searchType !== 'address') {
            const emptyMsg = query
                ? `No se encontraron incidencias en el mapa para "${query}".`
                : 'No hay incidencias visibles con los filtros actuales.';
            const mapMgrNotice = (typeof window !== 'undefined' && window.MapManager)
                ? window.MapManager
                : (root && root.MapManager ? root.MapManager : null);
            if (mapMgrNotice && typeof mapMgrNotice.showMapNotice === 'function') {
                mapMgrNotice.showMapNotice(emptyMsg, 'info');
                if (resBoxEl) resBoxEl.dataset.emptyFilterNotice = 'true';
            }
        } else if (resBoxEl && resBoxEl.dataset && resBoxEl.dataset.emptyFilterNotice === 'true') {
            resBoxEl.style.display = 'none';
            delete resBoxEl.dataset.emptyFilterNotice;
        }

        if (bounds.length > 0 && (!query || searchType !== "ticket")) {
            if (visibleBounds.length > 0 && (!window._mapInitialBoundsFitted || options.forceFitBounds === true)) {
                if (map && typeof map.fitBounds === 'function') {
                    map.fitBounds(visibleBounds, { padding: [50, 50], maxZoom: 16 });
                }
                window._mapInitialBoundsFitted = true;
            }
        }

        const topNavEl = document.getElementById("topNavCount");
        if (topNavEl) {
            const noGpsCount = count - visibleLocations.length;
            if (noGpsCount > 0) {
                topNavEl.title = `Total: ${count} incidencias (${visibleLocations.length} en mapa, ${noGpsCount} sin coordenadas GPS)`;
            } else {
                topNavEl.title = `Total: ${count} incidencias pendientes`;
            }
            topNavEl.innerText = count > 0 ? `🚨 ${count}` : '0';
        }

        if (typeof renderSedPerimeters === 'function') {
            renderSedPerimeters(visibleLocations);
        } else if (root.SedCloudsManager && typeof root.SedCloudsManager.renderSedPerimeters === 'function') {
            root.SedCloudsManager.renderSedPerimeters(visibleLocations);
        }

        if (typeof window !== 'undefined' && window.JcAreasManager && typeof window.JcAreasManager.renderJcAreas === 'function') {
            window.JcAreasManager.renderJcAreas(visibleLocations);
        } else if (root && root.JcAreasManager && typeof root.JcAreasManager.renderJcAreas === 'function') {
            root.JcAreasManager.renderJcAreas(visibleLocations);
        } else if (typeof renderJcAreas === 'function') {
            renderJcAreas(visibleLocations);
        }

        if (typeof window !== 'undefined' && window.ContractorMapBulkManager) {
            if (typeof window.ContractorMapBulkManager.syncContractorMapToolbarVisibility === 'function') {
                window.ContractorMapBulkManager.syncContractorMapToolbarVisibility();
            }
            if (typeof window.ContractorMapBulkManager.refreshContractorLegendCounts === 'function') {
                window.ContractorMapBulkManager.refreshContractorLegendCounts();
            }
        }

        if (typeof window !== 'undefined') {
            window.visibleMapLocations = visibleLocations;
        }
        if (root) {
            root.visibleMapLocations = visibleLocations;
        }
        const mapMgr = (typeof window !== 'undefined' && window.MapManager)
            ? window.MapManager
            : (root && root.MapManager ? root.MapManager : null);
        if (mapMgr && typeof mapMgr.updateCurrentDistrictHud === 'function') {
            mapMgr.updateCurrentDistrictHud(visibleLocations);
        } else if (typeof updateCurrentDistrictHud === 'function') {
            updateCurrentDistrictHud(visibleLocations);
        }
    }

    /**
     * Refresca icono y popup de marcadores específicos (o todos) tras cambios de supervisión/selección contratista
     * @param {Array<string>} [tickets] Lista opcional de tickets a refrescar; si se omite o está vacía, refresca todos
     * @returns {number} Cantidad de marcadores actualizados
     */
    function refreshContractorMarkers(tickets) {
        const mm = (typeof markerMap !== 'undefined') ? markerMap : (typeof window !== 'undefined' ? window.markerMap : (root ? root.markerMap : null));
        if (!mm || typeof mm.get !== 'function') return 0;

        const popups = getPopupsModule();
        const targetKeys = (Array.isArray(tickets) && tickets.length > 0)
            ? tickets.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
            : Array.from(mm.keys());

        let updated = 0;
        targetKeys.forEach((key) => {
            const entry = mm.get(key);
            if (!entry || !entry.marker || !entry.loc) return;
            const { marker, loc } = entry;
            loc.estado_contratista = getTicketContractorStatusForMap(loc.ticket);
            loc.jc_contratista = getTicketContractorJcForMap(loc.ticket, loc);
            if (typeof marker.setIcon === 'function') {
                const nextIcon = getMarkerIcon(loc);
                if (nextIcon) marker.setIcon(nextIcon);
            }
            if (popups && typeof popups.renderIncidentPopup === 'function' && typeof marker.setPopupContent === 'function') {
                marker.setPopupContent(popups.renderIncidentPopup(loc));
            }
            updated++;
        });

        const tdRecords = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) && tdOmsRecords.length > 0)
            ? tdOmsRecords
            : ((typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords) && window.tdOmsRecords.length > 0) ? window.tdOmsRecords : null);

        const mapEstContr = (typeof window !== 'undefined' && window.mapCtrlEstadoContratista)
            ? window.mapCtrlEstadoContratista
            : (root && root.mapCtrlEstadoContratista ? root.mapCtrlEstadoContratista : null);
        if (mapEstContr) {
            const statusValues = [];
            if (tdRecords) {
                const seenRefs = new Set();
                tdRecords.forEach((rec) => {
                    if (rec && typeof rec === 'object') {
                        const st = getTicketContractorStatusForMap(rec.ticket);
                        rec.estado_contratista = st;
                        statusValues.push(st);
                        seenRefs.add(rec);
                    }
                });
                if (typeof mm.forEach === 'function') {
                    mm.forEach((entry) => {
                        if (entry && entry.loc && !seenRefs.has(entry.loc)) {
                            entry.loc.estado_contratista = getTicketContractorStatusForMap(entry.loc.ticket);
                        }
                    });
                }
            } else if (typeof mm.forEach === 'function') {
                mm.forEach((entry) => {
                    if (entry && entry.loc) {
                        const st = getTicketContractorStatusForMap(entry.loc.ticket);
                        entry.loc.estado_contratista = st;
                        statusValues.push(st);
                    }
                });
            }
            if (typeof syncMultiSelectControl === 'function') {
                syncMultiSelectControl(
                    mapEstContr,
                    'mapMultiEstadoContratista',
                    'Estado (Contr.)',
                    statusValues,
                    typeof applyMapFilters === 'function' ? applyMapFilters : undefined
                );
            } else {
                if (typeof mapEstContr.setBaseOptions === 'function') {
                    mapEstContr.setBaseOptions(statusValues);
                }
                if (typeof mapEstContr.setOptions === 'function') {
                    mapEstContr.setOptions(statusValues);
                }
            }
        }

        const mapJcContr = (typeof window !== 'undefined' && window.mapCtrlJcContratista)
            ? window.mapCtrlJcContratista
            : (root && root.mapCtrlJcContratista ? root.mapCtrlJcContratista : null);
        if (mapJcContr) {
            const jcValues = [];
            if (tdRecords) {
                const seenRefs = new Set();
                tdRecords.forEach((rec) => {
                    if (rec && typeof rec === 'object') {
                        const jc = getTicketContractorJcForMap(rec.ticket, rec);
                        rec.jc_contratista = jc;
                        jcValues.push(jc);
                        seenRefs.add(rec);
                    }
                });
                if (typeof mm.forEach === 'function') {
                    mm.forEach((entry) => {
                        if (entry && entry.loc && !seenRefs.has(entry.loc)) {
                            entry.loc.jc_contratista = getTicketContractorJcForMap(entry.loc.ticket, entry.loc);
                        }
                    });
                }
            } else if (typeof mm.forEach === 'function') {
                mm.forEach((entry) => {
                    if (entry && entry.loc) {
                        const jc = getTicketContractorJcForMap(entry.loc.ticket, entry.loc);
                        entry.loc.jc_contratista = jc;
                        jcValues.push(jc);
                    }
                });
            }
            if (typeof syncMultiSelectControl === 'function') {
                syncMultiSelectControl(
                    mapJcContr,
                    'mapMultiJcContratista',
                    'JC',
                    jcValues,
                    typeof applyMapFilters === 'function' ? applyMapFilters : undefined,
                    {
                        searchable: true,
                        searchPlaceholder: 'Buscar JC...',
                        pinnedTopValues: ['SIN JC'],
                        pinnedIndependentFromAll: true,
                        selectAllLabel: '(Seleccionar todos los JC)',
                        optionLabels: { 'SIN JC': '📭 Sin asignar (SIN JC)' }
                    }
                );
            } else {
                if (typeof mapJcContr.setBaseOptions === 'function') {
                    mapJcContr.setBaseOptions(jcValues);
                }
                if (typeof mapJcContr.setOptions === 'function') {
                    mapJcContr.setOptions(jcValues);
                }
            }
        }

        const bulkMgr = (typeof window !== 'undefined' && window.ContractorMapBulkManager)
            ? window.ContractorMapBulkManager
            : (root && root.ContractorMapBulkManager ? root.ContractorMapBulkManager : null);
        if (bulkMgr && typeof bulkMgr.refreshContractorLegendCounts === 'function') {
            bulkMgr.refreshContractorLegendCounts();
        }
        return updated;
    }

    if (typeof window !== 'undefined') {
        window.setupMapMarkers = setupMapMarkers;
        window.renderMapMarkers = setupMapMarkers;
        window.filterMapMarkers = filterMapMarkers;
        window.refreshContractorMarkers = refreshContractorMarkers;
        window.getTicketContractorStatusForMap = getTicketContractorStatusForMap;
        window.getTicketContractorJcForMap = getTicketContractorJcForMap;
    }

    return {
        setupMapMarkers,
        filterMapMarkers,
        refreshContractorMarkers,
        getTicketContractorStatusForMap,
        getTicketContractorJcForMap,
        getMarkerIcon,
        createMarkerIcon: getMarkerIcon
    };
}));
