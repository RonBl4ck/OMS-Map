/**
 * Area Polygons Panel (BT - CUADRILLA_SAE)
 * Módulo UMD para el panel colapsable de Distribución por Área BT en Métricas & Control.
 * Incluye lógica pura de agregación (testeable en Node) y visualización interactiva
 * con tabla + mapa Leaflet cargado de forma diferida (lazy init).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.AreaPolygonsPanel = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.AreaPolygonsPanel = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
    'use strict';

    const SIN_AREA_LABEL = 'Sin área';
    const EXPANDED_STORAGE_KEY = 'oms_area_polygons_expanded';
    const GEOJSON_URL = 'assets/data/poligonos_bt.geojson';
    const FALLBACK_MAP_URL = 'assets/data/sed_to_area.json';

    const ZONE_COLORS = {
        Z1: '#3c5a9f',
        Z2: '#0284c7',
        Z3: '#059669',
        Z4: '#ea580c',
        Z5: '#7c3aed',
        OTRO: '#64748b'
    };

    const HEAT_STOPS = [
        [0.00, '#edf2fa'],
        [0.35, '#fbc140'],
        [0.70, '#d97706'],
        [1.00, '#e63946']
    ];

    function normalizeSedKey(val) {
        if (val === null || val === undefined) return '';
        let s = String(val).trim().toUpperCase();
        if (!s || s === 'NONE' || s === 'NAN' || s === 'NULL' || s === 'N/A' || s === '-' || s === '0') {
            return '';
        }
        s = s.replace(/^SED[\s.:_-]*/i, '').trim();
        return s.replace(/\s+/g, ' ');
    }

    function normalizeAreaLabel(val) {
        if (val === null || val === undefined) return SIN_AREA_LABEL;
        const s = String(val).trim().toUpperCase();
        if (!s || s === 'NONE' || s === 'NAN' || s === 'NULL' || s === 'N/A' || s === '-' || s === 'SIN AREA' || s === 'SIN ÁREA') {
            return SIN_AREA_LABEL;
        }
        if (s === 'SJLNO') return 'MC_SJLNOR_Z3';
        return s;
    }

    function extractZone(area) {
        const match = String(area || '').match(/_(Z\d+)$/i);
        return match ? match[1].toUpperCase() : 'OTRO';
    }

    function resolveRecordArea(record, fallbackSedMap) {
        if (!record || typeof record !== 'object') return SIN_AREA_LABEL;

        if (record.area_poligono_from_sheet === true) {
            return normalizeAreaLabel(record.area_poligono);
        }

        const direct = normalizeAreaLabel(record.area_poligono);
        if (direct !== SIN_AREA_LABEL) {
            return direct;
        }

        const mapObj = fallbackSedMap || state.fallbackSedMap;
        if (mapObj && typeof mapObj === 'object') {
            const sedKey = normalizeSedKey(record.sed);
            if (sedKey && Object.prototype.hasOwnProperty.call(mapObj, sedKey)) {
                return normalizeAreaLabel(mapObj[sedKey]);
            }
        }

        return SIN_AREA_LABEL;
    }

    function summarizeByArea(records, fallbackSedMap) {
        const list = Array.isArray(records) ? records : [];
        const counts = new Map();
        let sinAreaCount = 0;

        for (let i = 0; i < list.length; i += 1) {
            const area = resolveRecordArea(list[i], fallbackSedMap);
            if (area === SIN_AREA_LABEL) {
                sinAreaCount += 1;
            } else {
                counts.set(area, (counts.get(area) || 0) + 1);
            }
        }

        const total = list.length;
        const items = [];
        counts.forEach((count, area) => {
            items.push({
                area,
                zone: extractZone(area),
                count,
                pct: total > 0 ? (count / total) * 100 : 0
            });
        });

        items.sort((a, b) => {
            if (b.count !== a.count) return b.count - a.count;
            return a.area.localeCompare(b.area, 'es');
        });

        const sinAreaPct = total > 0 ? (sinAreaCount / total) * 100 : 0;
        const topAreas = items.slice(0, 3);

        return {
            total,
            items,
            sinAreaCount,
            sinAreaPct,
            topAreas,
            countsMap: counts
        };
    }

    function escapeHtml(val) {
        return String(val == null ? '' : val).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function hexToRgb(hex) {
        const n = parseInt(hex.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function rgbToHex(r, g, b) {
        return '#' + [r, g, b]
            .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
            .join('');
    }

    function getHeatColor(value, maxVal) {
        if (!maxVal || maxVal <= 0 || !value) return HEAT_STOPS[0][1];
        const t = Math.max(0, Math.min(1, value / maxVal));
        for (let i = 0; i < HEAT_STOPS.length - 1; i += 1) {
            const [t0, c0] = HEAT_STOPS[i];
            const [t1, c1] = HEAT_STOPS[i + 1];
            if (t >= t0 && t <= t1) {
                const u = (t - t0) / (t1 - t0 || 1);
                const a = hexToRgb(c0);
                const b = hexToRgb(c1);
                return rgbToHex(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u));
            }
        }
        return HEAT_STOPS[HEAT_STOPS.length - 1][1];
    }

    // Internal UI state (browser only)
    const state = {
        initialized: false,
        expanded: false,
        colorMode: 'heat', // 'heat' | 'zone'
        labelMode: 'num',  // 'num' | 'code'
        searchTerm: '',
        sortCol: 'count',  // 'area' | 'zone' | 'count'
        sortDir: -1,
        baseRecords: [],
        filteredRecords: [],
        selectedAreas: new Set(),
        summary: { total: 0, items: [], sinAreaCount: 0, sinAreaPct: 0, topAreas: [], countsMap: new Map() },
        fallbackSedMap: null,
        fallbackLoading: false,
        fallbackAttempted: false,
        geojson: null,
        geojsonLoading: false,
        map: null,
        hasInitialFit: false,
        resizeObserver: null,
        geoLayer: null,
        labelGroup: null,
        layerByArea: new Map(),
        callbacks: {
            onToggleArea: null,
            onClearAreas: null,
            onFallbackLoaded: null
        }
    };

    function loadExpandedPreference() {
        try {
            return localStorage.getItem(EXPANDED_STORAGE_KEY) === 'true';
        } catch (e) {
            return false;
        }
    }

    function saveExpandedPreference(val) {
        try {
            localStorage.setItem(EXPANDED_STORAGE_KEY, val ? 'true' : 'false');
        } catch (e) {}
    }

    function getFillColor(area, count, maxCount) {
        if (state.colorMode === 'zone') {
            return ZONE_COLORS[extractZone(area)] || ZONE_COLORS.OTRO;
        }
        return getHeatColor(count, maxCount);
    }

    function ensureFallbackMap(records) {
        if (typeof fetch !== 'function') return;
        if (state.fallbackSedMap || state.fallbackLoading || state.fallbackAttempted) return;
        if (!Array.isArray(records) || records.length === 0) return;

        const hasSheetArea = records.some(r => r && r.area_poligono_from_sheet === true);
        if (hasSheetArea) return;

        state.fallbackLoading = true;
        state.fallbackAttempted = true;
        fetch(FALLBACK_MAP_URL)
            .then(resp => {
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                return resp.json();
            })
            .then(data => {
                if (data && typeof data === 'object') {
                    state.fallbackSedMap = data;
                    if (typeof state.callbacks.onFallbackLoaded === 'function') {
                        state.callbacks.onFallbackLoaded();
                    } else {
                        render({
                            baseRecords: state.baseRecords,
                            filteredRecords: state.filteredRecords,
                            selectedAreas: state.selectedAreas
                        });
                    }
                }
            })
            .catch(() => {
                // Silencioso si no existe o falla red; quedará en 'Sin área'
            })
            .finally(() => {
                state.fallbackLoading = false;
            });
    }

    function setActiveCtrl(ids, activeId) {
        ids.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.toggle('is-active', id === activeId);
        });
    }

    function setExpanded(nextExpanded, persist) {
        state.expanded = Boolean(nextExpanded);
        if (persist) saveExpandedPreference(state.expanded);

        const card = document.getElementById('areaPolygonsPanel');
        const btn = document.getElementById('btnToggleAreaPolygons');
        const body = document.getElementById('areaPolygonsBody');
        if (card) card.classList.toggle('is-expanded', state.expanded);
        if (btn) btn.setAttribute('aria-expanded', state.expanded ? 'true' : 'false');
        if (body) body.hidden = !state.expanded;

        if (state.expanded) {
            const scheduleInit = (typeof requestAnimationFrame === 'function')
                ? requestAnimationFrame
                : (fn => setTimeout(fn, 16));
            scheduleInit(() => {
                ensureMapLoaded();
                if (state.map && typeof state.map.invalidateSize === 'function') {
                    state.map.invalidateSize(false);
                }
            });
            setTimeout(() => {
                if (state.map && typeof state.map.invalidateSize === 'function') {
                    state.map.invalidateSize(false);
                    if (state.geoLayer && !state.hasInitialFit) {
                        fitMapZones(['Z1', 'Z2', 'Z3', 'Z4']);
                    }
                }
            }, 240);
        }
    }

    function ensureMapLoaded() {
        if (typeof document === 'undefined' || typeof L === 'undefined') return;
        const container = document.getElementById('areaPolyMap');
        if (!container) return;

        if (!state.map) {
            state.map = L.map(container, {
                zoomControl: true,
                preferCanvas: false,
                scrollWheelZoom: false
            });

            let cartoKey = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_carto_key'))
                ? String(sessionStorage.getItem('oms_carto_key')).trim()
                : '';
            if (cartoKey === 'undefined' || cartoKey === 'null') {
                cartoKey = '';
            }

            if (cartoKey) {
                const cleanKey = encodeURIComponent(cartoKey);
                const keyParam = `?key=${cleanKey}&api_key=${cleanKey}`;
                L.tileLayer(`https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png${keyParam}`, {
                    attribution: '&copy; OpenStreetMap &copy; CARTO',
                    subdomains: 'abcd',
                    maxZoom: 20
                }).addTo(state.map);
            } else {
                L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                    attribution: '&copy; OpenStreetMap contributors',
                    maxZoom: 19
                }).addTo(state.map);
            }

            // Avoid scroll-hijacking: enable wheel zoom only after clicking inside map
            state.map.on('click', () => {
                if (state.map && state.map.scrollWheelZoom) state.map.scrollWheelZoom.enable();
            });
            container.addEventListener('mouseleave', () => {
                if (state.map && state.map.scrollWheelZoom) state.map.scrollWheelZoom.disable();
            });

            if (typeof ResizeObserver === 'function' && !state.resizeObserver) {
                state.resizeObserver = new ResizeObserver(() => {
                    if (!state.map) return;
                    if (container.clientWidth > 50 && container.clientHeight > 50) {
                        state.map.invalidateSize(false);
                        if (state.geoLayer && !state.hasInitialFit) {
                            fitMapZones(['Z1', 'Z2', 'Z3', 'Z4']);
                        }
                    }
                });
                state.resizeObserver.observe(container);
            }

            state.labelGroup = L.layerGroup().addTo(state.map);
            state.map.setView([-11.98, -77.05], 11);
        }

        if (state.geojson) {
            if (!state.geoLayer) {
                mountGeoJsonLayer();
                fitMapZones(['Z1', 'Z2', 'Z3', 'Z4']);
            }
            updateMapVisualization();
            return;
        }

        if (state.geojsonLoading || typeof fetch !== 'function') return;
        state.geojsonLoading = true;
        setMapStatus('Cargando polígonos BT...');

        fetch(GEOJSON_URL)
            .then(resp => {
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                return resp.json();
            })
            .then(data => {
                state.geojson = data;
                setMapStatus('');
                mountGeoJsonLayer();
                fitMapZones(['Z1', 'Z2', 'Z3', 'Z4']);
                updateMapVisualization();
            })
            .catch(() => {
                setMapStatus('No se pudo cargar poligonos_bt.geojson');
            })
            .finally(() => {
                state.geojsonLoading = false;
            });
    }

    function setMapStatus(text) {
        const el = document.getElementById('areaPolyMapStatus');
        if (!el) return;
        el.textContent = text;
        el.hidden = !text;
    }

    function styleForFeature(feature) {
        const p = feature && feature.properties ? feature.properties : {};
        const area = p.area;
        const counts = state.summary.countsMap;
        const count = counts ? (counts.get(area) || 0) : 0;
        const maxCount = state.summary.topAreas.length ? state.summary.topAreas[0].count : 0;

        const hasSel = state.selectedAreas && state.selectedAreas.size > 0;
        const isSel = hasSel && state.selectedAreas.has(area);
        const dim = hasSel && !isSel;

        return {
            color: isSel ? '#111c38' : '#334155',
            weight: isSel ? 2.5 : 1.05,
            opacity: dim ? 0.35 : 0.82,
            fillColor: getFillColor(area, count, maxCount),
            fillOpacity: isSel ? 0.72 : (dim ? 0.22 : 0.56)
        };
    }

    function mountGeoJsonLayer() {
        if (!state.map || !state.geojson) return;
        state.layerByArea.clear();

        state.geoLayer = L.geoJSON(state.geojson, {
            style: styleForFeature,
            onEachFeature: (feature, layer) => {
                const p = feature.properties || {};
                const area = p.area;
                state.layerByArea.set(area, layer);

                layer.bindTooltip('', { sticky: true, direction: 'top', className: 'area-poly-tooltip' });
                layer.on({
                    mouseover: () => {
                        const counts = state.summary.countsMap;
                        const count = counts ? (counts.get(area) || 0) : 0;
                        const pct = state.summary.total > 0 ? ((count / state.summary.total) * 100).toFixed(1) : '0.0';
                        layer.setTooltipContent(
                            `<strong>${escapeHtml(area)}</strong> <span class="tt-zone">${escapeHtml(p.zone)}</span><br>` +
                            `Tickets: <b>${count}</b> (${pct}%)<br>` +
                            `<span class="tt-meta">SEDs mapeadas: ${p.seds_matched || 0} / ${p.seds_total || 0}</span>`
                        );
                        if (!state.selectedAreas.has(area)) {
                            layer.setStyle({ weight: 2.2, color: '#111c38', fillOpacity: 0.72 });
                            layer.bringToFront();
                        }
                    },
                    mouseout: () => {
                        if (state.geoLayer) state.geoLayer.resetStyle(layer);
                    },
                    click: (ev) => {
                        const orig = ev && ev.originalEvent;
                        const multi = Boolean(orig && (orig.ctrlKey || orig.metaKey));
                        triggerToggleArea(area, multi);
                    }
                });
            }
        }).addTo(state.map);
    }

    function updateMapVisualization() {
        if (!state.map || !state.geoLayer || !state.geojson) return;
        state.geoLayer.setStyle(styleForFeature);

        if (state.labelGroup) {
            state.labelGroup.clearLayers();
            const counts = state.summary.countsMap;
            const hasSel = state.selectedAreas && state.selectedAreas.size > 0;
            const features = state.geojson.features || [];

            features.forEach(f => {
                const p = f.properties || {};
                const area = p.area;
                const count = counts ? (counts.get(area) || 0) : 0;
                const isSel = hasSel && state.selectedAreas.has(area);
                const shortCode = String(area || '').replace(/^MC_/, '').replace(/_Z\d+$/, '');
                const badgeCls = [
                    'area-poly-map-badge',
                    count === 0 ? 'is-zero' : '',
                    isSel ? 'is-selected' : '',
                    hasSel && !isSel ? 'is-dim' : ''
                ].filter(Boolean).join(' ');

                const html = state.labelMode === 'code'
                    ? `<div class="${badgeCls}"><span class="area-code">${escapeHtml(shortCode)}</span><span>${count}</span></div>`
                    : `<div class="${badgeCls}">${count}</div>`;

                const icon = L.divIcon({ className: 'area-poly-div-icon', html, iconSize: [0, 0] });
                L.marker([p.label_lat, p.label_lon], { icon, interactive: false }).addTo(state.labelGroup);
            });
        }

        renderLegend();
    }

    function renderLegend() {
        const box = document.getElementById('areaPolyLegend');
        if (!box) return;
        const maxCount = state.summary.topAreas.length ? state.summary.topAreas[0].count : 0;
        if (state.colorMode === 'heat') {
            box.innerHTML =
                `<div class="area-poly-legend-title">Tickets</div>` +
                `<div class="area-poly-legend-bar"></div>` +
                `<div class="area-poly-legend-scale"><span>0</span><span>${maxCount}</span></div>`;
        } else {
            box.innerHTML =
                `<div class="area-poly-legend-title">Zonas</div>` +
                `<div class="area-poly-legend-zones">` +
                ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'].map(z =>
                    `<span><i style="background:${ZONE_COLORS[z]}"></i>${z}</span>`
                ).join('') +
                `</div>`;
        }
    }

    function fitMapZones(zones) {
        if (!state.map || !state.geoLayer || !state.geojson) return;
        const features = state.geojson.features || [];
        const layers = [];
        features.forEach(f => {
            const p = f.properties || {};
            if (!zones || zones.includes(p.zone)) {
                const l = state.layerByArea.get(p.area);
                if (l) layers.push(l);
            }
        });
        if (layers.length > 0 && typeof L !== 'undefined') {
            const container = document.getElementById('areaPolyMap');
            if (typeof state.map.invalidateSize === 'function') {
                state.map.invalidateSize(false);
            }
            const bounds = L.featureGroup(layers).getBounds();
            if (bounds && bounds.isValid()) {
                state.map.fitBounds(bounds, { padding: [14, 14] });
                if (container && container.clientWidth > 50 && container.clientHeight > 50) {
                    state.hasInitialFit = true;
                }
            }
        }
    }

    function zoomToArea(area) {
        if (!state.map || !area) return;
        const l = state.layerByArea.get(area);
        if (l && typeof l.getBounds === 'function') {
            l.bringToFront();
            state.map.fitBounds(l.getBounds(), { padding: [36, 36], maxZoom: 14 });
        }
    }

    function triggerToggleArea(area, multi) {
        if (typeof state.callbacks.onToggleArea === 'function') {
            state.callbacks.onToggleArea(area, { multi: Boolean(multi) });
        }
    }

    function triggerClearAreas() {
        if (typeof state.callbacks.onClearAreas === 'function') {
            state.callbacks.onClearAreas();
        }
    }

    function renderHeaderExtras() {
        const badge = document.getElementById('areaPolyTotalBadge');
        if (badge) badge.textContent = String(state.summary.total || 0);

        const topWrap = document.getElementById('areaPolyTopChips');
        if (topWrap) {
            const chips = [];
            state.summary.topAreas.forEach(item => {
                const isSel = state.selectedAreas.has(item.area);
                chips.push(
                    `<button type="button" class="area-poly-chip ${isSel ? 'is-selected' : ''}" data-area="${escapeHtml(item.area)}" title="Filtrar por ${escapeHtml(item.area)} (Ctrl+clic para múltiple)">` +
                    `<span class="chip-name">${escapeHtml(item.area.replace(/^MC_/, ''))}</span>` +
                    `<span class="chip-count">${item.count}</span>` +
                    `</button>`
                );
            });
            if (state.summary.sinAreaCount > 0) {
                const isSelSin = state.selectedAreas.has(SIN_AREA_LABEL);
                chips.push(
                    `<button type="button" class="area-poly-chip is-sin-area ${isSelSin ? 'is-selected' : ''}" data-area="${SIN_AREA_LABEL}" title="Filtrar tickets sin área BT asignada">` +
                    `<span class="chip-name">Sin área</span>` +
                    `<span class="chip-count">${state.summary.sinAreaCount}</span>` +
                    `</button>`
                );
            }
            topWrap.innerHTML = chips.join('');
            topWrap.querySelectorAll('.area-poly-chip').forEach(btn => {
                btn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    triggerToggleArea(btn.dataset.area, ev.ctrlKey || ev.metaKey);
                });
            });
        }

        const activePill = document.getElementById('areaPolyActivePill');
        if (activePill) {
            const selSize = state.selectedAreas.size;
            if (selSize > 0) {
                const label = selSize === 1
                    ? `Área: ${Array.from(state.selectedAreas)[0]}`
                    : `${selSize} áreas`;
                activePill.innerHTML = `<span>${escapeHtml(label)}</span><span class="pill-x" aria-hidden="true">×</span>`;
                activePill.hidden = false;
                activePill.title = 'Quitar filtro de área';
            } else {
                activePill.hidden = true;
                activePill.innerHTML = '';
            }
        }
    }

    function renderTable() {
        const tbody = document.getElementById('areaPolyTbody');
        if (!tbody) return;

        const q = state.searchTerm.trim().toLowerCase();
        const maxCount = state.summary.topAreas.length ? state.summary.topAreas[0].count : 1;

        let rows = state.summary.items.slice();
        if (q) {
            rows = rows.filter(r =>
                r.area.toLowerCase().includes(q) || r.zone.toLowerCase().includes(q)
            );
        }

        rows.sort((a, b) => {
            if (state.sortCol === 'area') return a.area.localeCompare(b.area, 'es') * state.sortDir;
            if (state.sortCol === 'zone') return (a.zone.localeCompare(b.zone, 'es') || b.count - a.count) * state.sortDir;
            if (a.count !== b.count) return (a.count - b.count) * state.sortDir;
            return a.area.localeCompare(b.area, 'es');
        });

        const htmlRows = rows.map(r => {
            const isSel = state.selectedAreas.has(r.area);
            const zColor = ZONE_COLORS[r.zone] || ZONE_COLORS.OTRO;
            const barW = Math.max(2, Math.round((r.count / Math.max(1, maxCount)) * 100));
            return (
                `<tr class="${isSel ? 'is-selected' : ''}" data-area="${escapeHtml(r.area)}">` +
                `<td class="col-area"><span class="area-row-name">${escapeHtml(r.area)}</span></td>` +
                `<td class="col-zone"><span class="area-zone-tag" style="background:${zColor}">${escapeHtml(r.zone)}</span></td>` +
                `<td class="col-num">${r.count}</td>` +
                `<td class="col-pct">` +
                    `<div class="area-pct-wrap">` +
                        `<div class="area-pct-bar"><span style="width:${barW}%"></span></div>` +
                        `<span class="area-pct-txt">${r.pct.toFixed(1)}%</span>` +
                    `</div>` +
                `</td>` +
                `</tr>`
            );
        });

        if (!htmlRows.length && state.summary.sinAreaCount === 0) {
            htmlRows.push(
                `<tr class="area-empty-row"><td colspan="4">No hay tickets en el filtro actual.</td></tr>`
            );
        }

        tbody.innerHTML = htmlRows.join('');
        tbody.querySelectorAll('tr[data-area]').forEach(tr => {
            tr.addEventListener('click', (ev) => {
                const area = tr.dataset.area;
                const multi = ev.ctrlKey || ev.metaKey;
                triggerToggleArea(area, multi);
                if (!multi && state.selectedAreas.has(area)) {
                    zoomToArea(area);
                }
            });
        });

        const tfoot = document.getElementById('areaPolyTfoot');
        if (tfoot) {
            const isSelSin = state.selectedAreas.has(SIN_AREA_LABEL);
            const showSin = state.summary.sinAreaCount > 0 || isSelSin;
            if (showSin) {
                const barW = state.summary.total > 0 ? Math.max(2, Math.round(state.summary.sinAreaPct)) : 0;
                tfoot.innerHTML =
                    `<tr class="area-sin-area-row ${isSelSin ? 'is-selected' : ''}" data-area="${SIN_AREA_LABEL}">` +
                    `<td class="col-area">Sin área / N/A</td>` +
                    `<td class="col-zone"><span class="area-zone-tag" style="background:#94a3b8">—</span></td>` +
                    `<td class="col-num">${state.summary.sinAreaCount}</td>` +
                    `<td class="col-pct">` +
                        `<div class="area-pct-wrap">` +
                            `<div class="area-pct-bar is-muted"><span style="width:${barW}%"></span></div>` +
                            `<span class="area-pct-txt">${state.summary.sinAreaPct.toFixed(1)}%</span>` +
                        `</div>` +
                    `</td>` +
                    `</tr>`;
                const trSin = tfoot.querySelector('tr[data-area]');
                if (trSin) {
                    trSin.addEventListener('click', (ev) => {
                        triggerToggleArea(SIN_AREA_LABEL, ev.ctrlKey || ev.metaKey);
                    });
                }
            } else {
                tfoot.innerHTML = '';
            }
        }
    }

    function bindEvents() {
        const btnToggle = document.getElementById('btnToggleAreaPolygons');
        if (btnToggle) {
            btnToggle.addEventListener('click', () => setExpanded(!state.expanded, true));
        }

        const activePill = document.getElementById('areaPolyActivePill');
        if (activePill) {
            activePill.addEventListener('click', (ev) => {
                ev.stopPropagation();
                triggerClearAreas();
            });
        }

        const searchInput = document.getElementById('areaPolySearch');
        if (searchInput) {
            searchInput.addEventListener('input', (ev) => {
                state.searchTerm = ev.target.value || '';
                renderTable();
            });
        }

        const btnLima = document.getElementById('btnAreaViewLima');
        const btnZ5 = document.getElementById('btnAreaViewZ5');
        const btnAll = document.getElementById('btnAreaViewAll');
        const viewIds = ['btnAreaViewLima', 'btnAreaViewZ5', 'btnAreaViewAll'];
        if (btnLima) btnLima.addEventListener('click', () => { setActiveCtrl(viewIds, 'btnAreaViewLima'); fitMapZones(['Z1', 'Z2', 'Z3', 'Z4']); });
        if (btnZ5) btnZ5.addEventListener('click', () => { setActiveCtrl(viewIds, 'btnAreaViewZ5'); fitMapZones(['Z5']); });
        if (btnAll) btnAll.addEventListener('click', () => { setActiveCtrl(viewIds, 'btnAreaViewAll'); fitMapZones(null); });

        const btnHeat = document.getElementById('btnAreaColorHeat');
        const btnZone = document.getElementById('btnAreaColorZone');
        const colorIds = ['btnAreaColorHeat', 'btnAreaColorZone'];
        if (btnHeat) btnHeat.addEventListener('click', () => { state.colorMode = 'heat'; setActiveCtrl(colorIds, 'btnAreaColorHeat'); updateMapVisualization(); });
        if (btnZone) btnZone.addEventListener('click', () => { state.colorMode = 'zone'; setActiveCtrl(colorIds, 'btnAreaColorZone'); updateMapVisualization(); });

        const btnLblNum = document.getElementById('btnAreaLblNum');
        const btnLblCode = document.getElementById('btnAreaLblCode');
        const lblIds = ['btnAreaLblNum', 'btnAreaLblCode'];
        if (btnLblNum) btnLblNum.addEventListener('click', () => { state.labelMode = 'num'; setActiveCtrl(lblIds, 'btnAreaLblNum'); updateMapVisualization(); });
        if (btnLblCode) btnLblCode.addEventListener('click', () => { state.labelMode = 'code'; setActiveCtrl(lblIds, 'btnAreaLblCode'); updateMapVisualization(); });

        document.querySelectorAll('#areaPolyTable thead th[data-sort]').forEach(th => {
            th.addEventListener('click', () => {
                const col = th.dataset.sort;
                if (state.sortCol === col) {
                    state.sortDir *= -1;
                } else {
                    state.sortCol = col;
                    state.sortDir = (col === 'area' || col === 'zone') ? 1 : -1;
                }
                renderTable();
            });
        });
    }

    function init(callbacks) {
        if (callbacks && typeof callbacks === 'object') {
            state.callbacks = Object.assign({}, state.callbacks, callbacks);
        }
        if (state.initialized || typeof document === 'undefined') return;
        state.initialized = true;
        bindEvents();
        setExpanded(loadExpandedPreference(), false);
    }

    function render(payload) {
        const opts = payload || {};
        state.baseRecords = Array.isArray(opts.baseRecords) ? opts.baseRecords : [];
        state.filteredRecords = Array.isArray(opts.filteredRecords) ? opts.filteredRecords : state.baseRecords;
        state.selectedAreas = opts.selectedAreas instanceof Set
            ? opts.selectedAreas
            : new Set(Array.isArray(opts.selectedAreas) ? opts.selectedAreas : []);

        ensureFallbackMap(state.baseRecords);
        state.summary = summarizeByArea(state.baseRecords, state.fallbackSedMap);

        if (typeof document === 'undefined') return;
        renderHeaderExtras();
        renderTable();
        if (state.expanded) {
            updateMapVisualization();
        }
    }

    return {
        SIN_AREA_LABEL,
        normalizeSedKey,
        normalizeAreaLabel,
        extractZone,
        resolveRecordArea,
        summarizeByArea,
        init,
        render,
        getFallbackMap: () => state.fallbackSedMap
    };
}));
