/**
 * OMS JC Organic Areas Manager (Exclusivo perfil contratista habilitado)
 * Agrupa tickets visibles por Jefe de Cuadrilla (JC), dibuja áreas orgánicas
 * repeliendo tickets de otros JCs y SIN JC (usando OrganicAreaUtils),
 * conecta islas distantes con conectores MST punteados y provee filtrado rápido por JC.
 * UMD / Browser friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.JcAreasManager = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.JcAreasManager = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    let showJcAreas = false;
    let jcAreasGroup = null;
    let boundMapInstance = null;
    let jcAreaLayers = [];
    let activeJcKey = '';
    let bulkModeActive = false;
    let eventsBound = false;

    const JC_AREAS_PANE = 'jcAreasPane';
    const MAX_POPUP_TICKETS = 6;
    const PERSIST_LABEL_MIN_ZOOM = 14;

    function escapeHtmlSafe(val) {
        if (typeof root !== 'undefined' && root && typeof root.escapeHtml === 'function') {
            return root.escapeHtml(val);
        }
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(val);
        }
        return String(val == null ? '' : val).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;',
        }[c]));
    }

    function getLeafletMap() {
        if (typeof leafletMap !== 'undefined' && leafletMap) return leafletMap;
        if (typeof window !== 'undefined' && window.leafletMap) return window.leafletMap;
        if (root && root.leafletMap) return root.leafletMap;
        return null;
    }

    function getOrganicAreaUtils() {
        if (typeof window !== 'undefined' && window.OrganicAreaUtils) return window.OrganicAreaUtils;
        if (root && root.OrganicAreaUtils) return root.OrganicAreaUtils;
        if (typeof OrganicAreaUtils !== 'undefined') return OrganicAreaUtils;
        return null;
    }

    function getContractorSupervisionSvc() {
        if (typeof window !== 'undefined' && window.ContractorSupervisionService) {
            return window.ContractorSupervisionService;
        }
        if (root && root.ContractorSupervisionService) {
            return root.ContractorSupervisionService;
        }
        if (typeof ContractorSupervisionService !== 'undefined') {
            return ContractorSupervisionService;
        }
        return null;
    }

    function canEditContractorSupervision() {
        const svc = getContractorSupervisionSvc();
        return Boolean(
            svc &&
            typeof svc.canEditContractorSupervision === 'function' &&
            svc.canEditContractorSupervision()
        );
    }

    function getJcLabelForLocation(loc) {
        const svc = getContractorSupervisionSvc();
        if (svc && typeof svc.getContractorJcLabelForMap === 'function') {
            const label = svc.getContractorJcLabelForMap(loc && loc.ticket, loc);
            return String(label || 'SIN JC').trim().toUpperCase() || 'SIN JC';
        }
        return String((loc && loc.jc_contratista) || 'SIN JC').trim().toUpperCase() || 'SIN JC';
    }

    function getStatusLabelForLocation(loc) {
        const svc = getContractorSupervisionSvc();
        if (svc && typeof svc.getContractorStatusLabelForMap === 'function') {
            const label = svc.getContractorStatusLabelForMap(loc && loc.ticket);
            return String(label || 'SIN ESTADO').trim().toUpperCase() || 'SIN ESTADO';
        }
        return String((loc && loc.estado_contratista) || 'SIN ESTADO').trim().toUpperCase() || 'SIN ESTADO';
    }

    function isValidCoord(val) {
        if (val === null || val === undefined || val === '' || typeof val === 'boolean') return false;
        return Number.isFinite(Number(val));
    }

    function syncPanePassthroughClass(map) {
        if (!map || typeof map.getPane !== 'function') return;
        const pane = map.getPane(JC_AREAS_PANE);
        if (pane && pane.classList && typeof pane.classList.toggle === 'function') {
            pane.classList.toggle('jc-areas-pane--passthrough', bulkModeActive);
        }
    }

    function ensureJcAreasLayerGroup() {
        const map = getLeafletMap();
        if (!map || typeof L === 'undefined') {
            return jcAreasGroup;
        }

        if (typeof map.getPane === 'function' && !map.getPane(JC_AREAS_PANE) && typeof map.createPane === 'function') {
            const pane = map.createPane(JC_AREAS_PANE);
            if (pane && pane.style) {
                pane.style.zIndex = '380';
            }
        }
        syncPanePassthroughClass(map);

        if (!jcAreasGroup || boundMapInstance !== map) {
            if (typeof L.layerGroup === 'function') {
                jcAreasGroup = L.layerGroup().addTo(map);
                boundMapInstance = map;
                if (typeof window !== 'undefined') {
                    window.jcAreasGroup = jcAreasGroup;
                }
                if (root) {
                    root.jcAreasGroup = jcAreasGroup;
                }
            }
        }
        return jcAreasGroup;
    }

    function buildJcAreaPopupHtml(jcName, ownPoints, color) {
        const total = ownPoints.length;
        const statusCounts = new Map();
        for (let i = 0; i < ownPoints.length; i += 1) {
            const st = getStatusLabelForLocation(ownPoints[i].loc);
            statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
        }

        const statusBadgesHtml = Array.from(statusCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([st, cnt]) => (
                `<span class="jc-area-status-pill">${escapeHtmlSafe(st)}: <strong>${cnt}</strong></span>`
            ))
            .join('');

        const shownPoints = ownPoints.slice(0, MAX_POPUP_TICKETS);
        const remaining = total - shownPoints.length;
        const ticketItemsHtml = shownPoints.map((pt) => {
            const loc = pt.loc || {};
            const ticketCode = escapeHtmlSafe(loc.ticket || '—');
            const st = escapeHtmlSafe(getStatusLabelForLocation(loc));
            const falla = loc.falla ? ` · ${escapeHtmlSafe(loc.falla)}` : '';
            return `<li class="jc-area-popup-item"><span class="jc-area-ticket-id">${ticketCode}</span><span class="jc-area-ticket-meta">${st}${falla}</span></li>`;
        }).join('');

        const moreHtml = remaining > 0
            ? `<li class="jc-area-popup-more">+${remaining} más</li>`
            : '';

        const safeJc = escapeHtmlSafe(jcName);
        const badgeBg = escapeHtmlSafe(color && color.fill ? color.fill : '#3c5a9f');
        const badgeBorder = escapeHtmlSafe(color && color.stroke ? color.stroke : '#2e4885');

        return `
            <div class="jc-area-popup">
                <div class="jc-area-popup-header">
                    <span class="jc-area-color-dot" style="background:${badgeBg};border-color:${badgeBorder};"></span>
                    <div class="jc-area-popup-title-wrap">
                        <div class="jc-area-popup-title">JC ${safeJc}</div>
                        <div class="jc-area-popup-count">${total} ${total === 1 ? 'ticket' : 'tickets'}</div>
                    </div>
                </div>
                ${statusBadgesHtml ? `<div class="jc-area-popup-statuses">${statusBadgesHtml}</div>` : ''}
                <ul class="jc-area-popup-list">
                    ${ticketItemsHtml}
                    ${moreHtml}
                </ul>
                <button type="button" class="jc-area-filter-btn" data-jc="${safeJc}">🎯 Filtrar solo este JC</button>
            </div>
        `;
    }

    function getRestoredStyle(jcName) {
        if (!activeJcKey) {
            return { weight: 2.5, opacity: 0.9, fillOpacity: 0.14 };
        }
        if (jcName === activeJcKey) {
            return { weight: 3, opacity: 1, fillOpacity: 0.22 };
        }
        return { weight: 2, opacity: 0.28, fillOpacity: 0.04 };
    }

    /**
     * Renderiza áreas orgánicas agrupadas por JC sobre el mapa Leaflet.
     * @param {Array<Object>} locations Lista de incidencias visibles en el mapa
     */
    function renderJcAreas(locations) {
        const group = ensureJcAreasLayerGroup();
        if (group && typeof group.clearLayers === 'function') {
            group.clearLayers();
        }
        jcAreaLayers = [];

        if (!showJcAreas || !canEditContractorSupervision()) {
            return;
        }
        if (!group || typeof L === 'undefined' || typeof L.polygon !== 'function') {
            return;
        }

        const organicUtils = getOrganicAreaUtils();
        if (!organicUtils || typeof organicUtils.buildOrganicJcArea !== 'function') {
            return;
        }

        const allPoints = [];
        const jcGroups = new Map();

        (locations || []).forEach((loc) => {
            if (!loc || !isValidCoord(loc.lat) || !isValidCoord(loc.lon)) return;
            const jc = getJcLabelForLocation(loc);
            const pt = {
                lat: Number(loc.lat),
                lon: Number(loc.lon),
                jc,
                loc,
            };
            allPoints.push(pt);
            if (!jcGroups.has(jc)) {
                jcGroups.set(jc, []);
            }
            jcGroups.get(jc).push(pt);
        });

        jcGroups.forEach((ownPoints, jcName) => {
            // SIN JC nunca genera su propia área; solo actúa como punto extraño que repele áreas de JCs reales
            if (jcName === 'SIN JC' || ownPoints.length === 0) return;

            const foreignPoints = allPoints.filter((p) => p.jc !== jcName);
            const result = organicUtils.buildOrganicJcArea(ownPoints, foreignPoints, { maxLinkMeters: 1500 });
            if (!result) return;

            const color = typeof organicUtils.getJcColor === 'function'
                ? organicUtils.getJcColor(jcName)
                : { stroke: '#059669', fill: '#10b981', text: '#065f46' };

            const totalTickets = ownPoints.length;
            const tooltipText = `JC ${escapeHtmlSafe(jcName)} · ${totalTickets} ${totalTickets === 1 ? 'ticket' : 'tickets'}`;
            const popupHtml = buildJcAreaPopupHtml(jcName, ownPoints, color);

            const components = Array.isArray(result.components) ? result.components : [];
            components.forEach((comp) => {
                if (!comp || !Array.isArray(comp.rings) || comp.rings.length === 0) return;

                const poly = L.polygon(comp.rings, {
                    pane: JC_AREAS_PANE,
                    color: color.stroke,
                    fillColor: color.fill,
                    fillOpacity: 0.14,
                    weight: 2.5,
                    opacity: 0.9,
                    dashArray: '8, 6',
                    interactive: !bulkModeActive,
                    className: 'jc-area-shape',
                });

                if (typeof poly.bindTooltip === 'function') {
                    poly.bindTooltip(tooltipText, {
                        direction: 'center',
                        className: 'jc-area-label',
                        permanent: false,
                        opacity: 1,
                    });
                }

                if (typeof poly.bindPopup === 'function') {
                    const popupTopPad = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 132 : 196;
                    const popupOptions = (typeof L.point === 'function')
                        ? {
                            autoPanPaddingTopLeft: L.point(16, popupTopPad),
                            autoPanPaddingBottomRight: L.point(16, 84),
                            maxWidth: 300,
                        }
                        : { maxWidth: 300 };
                    poly.bindPopup(popupHtml, popupOptions);
                }

                if (typeof poly.on === 'function') {
                    poly.on('popupopen', (e) => {
                        focusJcArea(jcName);
                        const popupEl = e && e.popup && typeof e.popup.getElement === 'function'
                            ? e.popup.getElement()
                            : null;
                        if (popupEl && typeof popupEl.querySelector === 'function') {
                            const filterBtn = popupEl.querySelector('.jc-area-filter-btn');
                            if (filterBtn && !filterBtn._jcFilterBound) {
                                filterBtn._jcFilterBound = true;
                                filterBtn.addEventListener('click', (ev) => {
                                    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
                                    filterMapBySingleJc(jcName);
                                });
                            }
                        }
                    });
                    poly.on('popupclose', () => {
                        focusJcArea(null);
                    });
                    poly.on('mouseover', () => {
                        if (typeof poly.setStyle === 'function') {
                            poly.setStyle({ weight: 3.5, fillOpacity: 0.24 });
                        }
                    });
                    poly.on('mouseout', () => {
                        if (typeof poly.setStyle === 'function') {
                            poly.setStyle(getRestoredStyle(jcName));
                        }
                    });
                }

                group.addLayer(poly);
                jcAreaLayers.push({ layer: poly, jcKey: jcName, count: totalTickets, color });
            });

            const connectors = Array.isArray(result.connectors) ? result.connectors : [];
            if (typeof L.polyline === 'function') {
                connectors.forEach((pair) => {
                    if (!Array.isArray(pair) || pair.length < 2) return;
                    const line = L.polyline([pair[0], pair[1]], {
                        pane: JC_AREAS_PANE,
                        color: color.stroke,
                        weight: 2.5,
                        opacity: 0.78,
                        dashArray: '6, 8',
                        interactive: false,
                        className: 'jc-area-connector',
                    });
                    group.addLayer(line);
                });
            }
        });

        syncJcAreaLabelVisibility();
    }

    /**
     * Filtra el mapa para mostrar únicamente los tickets de un JC específico.
     * @param {string} jcName
     * @returns {boolean}
     */
    function filterMapBySingleJc(jcName) {
        const target = String(jcName || '').trim().toUpperCase();
        if (!target) return false;

        const ctrl = (typeof window !== 'undefined' && window.mapCtrlJcContratista)
            || (root && root.mapCtrlJcContratista)
            || (typeof mapCtrlJcContratista !== 'undefined' ? mapCtrlJcContratista : null);

        if (ctrl && typeof ctrl.setSelected === 'function') {
            ctrl.setSelected([target]);
        } else if (typeof document !== 'undefined') {
            const container = document.getElementById('mapMultiJcContratista');
            if (container && typeof container.querySelectorAll === 'function') {
                const boxes = container.querySelectorAll('input[type="checkbox"]');
                boxes.forEach((cb) => {
                    const val = String(cb.value || '').trim().toUpperCase();
                    cb.checked = val === target;
                });
            }
        }

        const map = getLeafletMap();
        if (map && typeof map.closePopup === 'function') {
            map.closePopup();
        }
        focusJcArea(null);

        if (typeof window !== 'undefined' && typeof window.applyMapFilters === 'function') {
            window.applyMapFilters();
        } else if (root && typeof root.applyMapFilters === 'function') {
            root.applyMapFilters();
        } else if (typeof applyMapFilters === 'function') {
            applyMapFilters();
        } else if (typeof filterMapMarkers === 'function') {
            filterMapMarkers();
        } else if (root && root.MarkersManager && typeof root.MarkersManager.filterMapMarkers === 'function') {
            root.MarkersManager.filterMapMarkers();
        }

        return true;
    }

    /**
     * Activa o desactiva la capa de áreas orgánicas de JC.
     * @param {boolean} [forceState]
     * @returns {boolean}
     */
    function toggleJcAreas(forceState) {
        showJcAreas = (typeof forceState === 'boolean') ? forceState : !showJcAreas;
        if (!canEditContractorSupervision()) {
            showJcAreas = false;
        }

        if (typeof document !== 'undefined') {
            const btn = document.getElementById('btnToggleJcAreasMap');
            if (btn) {
                if (btn.classList && typeof btn.classList.toggle === 'function') {
                    btn.classList.toggle('active', showJcAreas);
                }
                if (typeof btn.setAttribute === 'function') {
                    btn.setAttribute('aria-pressed', String(showJcAreas));
                }
                const labelEl = typeof btn.querySelector === 'function' ? btn.querySelector('.btn-layer-label') : null;
                const nextText = showJcAreas ? '👷 Áreas JC activas' : '👷 Áreas JC';
                if (labelEl) {
                    labelEl.textContent = nextText;
                } else {
                    btn.textContent = nextText;
                }
            }
            if (document.body && document.body.classList && typeof document.body.classList.toggle === 'function') {
                document.body.classList.toggle('jc-areas-active', showJcAreas);
            }
        }

        if (typeof filterMapMarkers === 'function') {
            filterMapMarkers();
        } else if (root && root.MarkersManager && typeof root.MarkersManager.filterMapMarkers === 'function') {
            root.MarkersManager.filterMapMarkers();
        } else if (typeof window !== 'undefined' && window.MarkersManager && typeof window.MarkersManager.filterMapMarkers === 'function') {
            window.MarkersManager.filterMapMarkers();
        } else {
            const visibleLocs = (typeof window !== 'undefined' && Array.isArray(window.visibleMapLocations))
                ? window.visibleMapLocations
                : ((root && Array.isArray(root.visibleMapLocations)) ? root.visibleMapLocations : []);
            renderJcAreas(visibleLocs);
        }

        return showJcAreas;
    }

    function isJcAreasVisible() {
        return Boolean(showJcAreas);
    }

    /**
     * Resalta los polígonos de un JC y atenúa los demás.
     * @param {string|null} jcName
     */
    function focusJcArea(jcName) {
        const selectedKey = String(jcName || '').trim().toUpperCase();
        activeJcKey = selectedKey;
        jcAreaLayers.forEach(({ layer, jcKey }) => {
            if (!layer || typeof layer.setStyle !== 'function') return;
            if (!selectedKey) {
                layer.setStyle({ opacity: 0.9, fillOpacity: 0.14, weight: 2.5 });
            } else if (jcKey === selectedKey) {
                layer.setStyle({ opacity: 1, fillOpacity: 0.22, weight: 3 });
            } else {
                layer.setStyle({ opacity: 0.28, fillOpacity: 0.04, weight: 2 });
            }
        });
    }

    /**
     * Muestra etiquetas permanentes cuando el zoom es >= 14 y las oculta al alejarse.
     */
    function syncJcAreaLabelVisibility() {
        const map = getLeafletMap();
        if (!map || typeof map.getZoom !== 'function') return;
        const zoom = map.getZoom();
        jcAreaLayers.forEach(({ layer }) => {
            if (!layer) return;
            if (zoom >= PERSIST_LABEL_MIN_ZOOM) {
                if (typeof layer.openTooltip === 'function') layer.openTooltip();
            } else if (typeof layer.closeTooltip === 'function') {
                layer.closeTooltip();
            }
        });
    }

    /**
     * Sincroniza la interactividad del pane de áreas JC con el modo de selección masiva.
     * @param {boolean} isBulkActive
     */
    function syncBulkModeInteractivity(isBulkActive) {
        bulkModeActive = Boolean(isBulkActive);
        const map = getLeafletMap();
        syncPanePassthroughClass(map);
        if (showJcAreas) {
            const visibleLocs = (typeof window !== 'undefined' && Array.isArray(window.visibleMapLocations))
                ? window.visibleMapLocations
                : ((root && Array.isArray(root.visibleMapLocations)) ? root.visibleMapLocations : []);
            renderJcAreas(visibleLocs);
        }
    }

    /**
     * Enlaza el botón de toggle #btnToggleJcAreasMap de forma idempotente.
     */
    function initJcAreasEvents() {
        if (eventsBound || typeof document === 'undefined') return;
        const btn = document.getElementById('btnToggleJcAreasMap');
        if (!btn || typeof btn.addEventListener !== 'function') return;
        eventsBound = true;
        btn.addEventListener('click', () => {
            toggleJcAreas();
        });
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => initJcAreasEvents());
        } else {
            initJcAreasEvents();
        }
    }

    const api = {
        renderJcAreas,
        toggleJcAreas,
        isJcAreasVisible,
        focusJcArea,
        syncJcAreaLabelVisibility,
        syncBulkModeInteractivity,
        filterMapBySingleJc,
        initJcAreasEvents,
    };

    if (typeof window !== 'undefined') {
        window.renderJcAreas = renderJcAreas;
        window.toggleJcAreas = toggleJcAreas;
        window.isJcAreasVisible = isJcAreasVisible;
        window.focusJcArea = focusJcArea;
        window.syncJcAreaLabelVisibility = syncJcAreaLabelVisibility;
        window.syncBulkModeInteractivity = syncBulkModeInteractivity;
        window.filterMapBySingleJc = filterMapBySingleJc;
        window.initJcAreasEvents = initJcAreasEvents;
    }

    return api;
}));
