/**
 * Contractor Map Bulk Manager - Selección y asignación masiva en Mapa OMS para Contratistas
 * Permite seleccionar múltiples tickets en el mapa (clic individual, recuadro o Shift+Arrastrar),
 * actualizar la leyenda de estado contratista y guardar asignaciones masivas vía ContractorSupervisionService.
 * UMD / Browser friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ContractorMapBulkManager = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.ContractorMapBulkManager = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    const DISPATCH_ONLY_STATES = new Set([
        'PENDIENTE',
        'EN CAMINO',
        'EN EJECUCION',
        'IMPEDIDO',
        'DERIVADO'
    ]);

    let bulkSelectMode = false;
    let boxSelectMode = false;
    let sinAsignarFilterActive = false;
    const selectedTickets = new Set();
    const selectedDisplayMap = new Map();

    let _domEventsInitialized = false;
    let _boundMapInstance = null;
    let _boxDragActive = false;
    let _boxDragFromShift = false;
    let _boxStartLatLng = null;
    let _boxRect = null;
    let _cachedTurns = [];

    function cleanVal(raw) {
        if (raw === null || raw === undefined || raw === '') return '';
        const s = String(raw).trim();
        return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
    }

    function normalizeKey(ticket) {
        return String(ticket || '').trim().toLowerCase();
    }

    function normalizeNameForMatch(name) {
        return String(name || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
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
        return String(val || '').replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function getContractorService() {
        if (typeof window !== 'undefined' && window.ContractorSupervisionService) {
            return window.ContractorSupervisionService;
        }
        if (root && root.ContractorSupervisionService) {
            return root.ContractorSupervisionService;
        }
        return null;
    }

    function getMarkerMap() {
        if (typeof window !== 'undefined' && window.markerMap instanceof Map) {
            return window.markerMap;
        }
        if (root && root.markerMap instanceof Map) {
            return root.markerMap;
        }
        return null;
    }

    function getMarkersGroup() {
        if (typeof window !== 'undefined' && window.markersGroup) {
            return window.markersGroup;
        }
        if (root && root.markersGroup) {
            return root.markersGroup;
        }
        return null;
    }

    function getLeafletMap() {
        if (typeof window !== 'undefined' && window.leafletMap) {
            return window.leafletMap;
        }
        if (root && root.leafletMap) {
            return root.leafletMap;
        }
        return null;
    }

    function getTdOmsRecords() {
        if (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)) {
            return window.tdOmsRecords;
        }
        if (root && Array.isArray(root.tdOmsRecords)) {
            return root.tdOmsRecords;
        }
        return [];
    }

    function getMapLocations() {
        if (typeof window !== 'undefined' && Array.isArray(window.mapLocations)) {
            return window.mapLocations;
        }
        if (root && Array.isArray(root.mapLocations)) {
            return root.mapLocations;
        }
        return [];
    }

    function getMapCtrlEstado() {
        if (typeof window !== 'undefined' && window.mapCtrlEstado) {
            return window.mapCtrlEstado;
        }
        if (root && root.mapCtrlEstado) {
            return root.mapCtrlEstado;
        }
        return null;
    }

    function getMapCtrlEstadoContratista() {
        if (typeof window !== 'undefined' && window.mapCtrlEstadoContratista) {
            return window.mapCtrlEstadoContratista;
        }
        if (root && root.mapCtrlEstadoContratista) {
            return root.mapCtrlEstadoContratista;
        }
        return null;
    }

    function callApplyMapFilters() {
        if (typeof window !== 'undefined' && typeof window.applyMapFilters === 'function') {
            window.applyMapFilters();
            return;
        }
        if (root && typeof root.applyMapFilters === 'function') {
            root.applyMapFilters();
            return;
        }
        if (typeof applyMapFilters === 'function') {
            applyMapFilters();
        }
    }

    function getOmsStatusClassSafe(status) {
        if (typeof window !== 'undefined' && typeof window.getOmsStatusClass === 'function') {
            return window.getOmsStatusClass(status);
        }
        if (root && typeof root.getOmsStatusClass === 'function') {
            return root.getOmsStatusClass(status);
        }
        if (typeof DomUtils !== 'undefined' && typeof DomUtils.getOmsStatusClass === 'function') {
            return DomUtils.getOmsStatusClass(status);
        }
        const normalized = String(status || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        if (normalized.includes('pendient')) return 'pendiente';
        if (normalized.includes('por fuera') || normalized.includes('asignado_fuera')) return 'asignado_fuera';
        if (normalized.includes('asignad')) return 'asignado';
        if (normalized.includes('ejecuc')) return 'ejecucion';
        if (normalized.includes('ejecutad') || normalized.includes('finaliz') || normalized.includes('cerrad') || normalized.includes('restaur')) return 'ejecutado';
        return 'otros';
    }

    function resolvePendienteOption(ctrlEstado) {
        const candidates = [];
        if (ctrlEstado && typeof ctrlEstado.getOptions === 'function') {
            const opts = ctrlEstado.getOptions();
            if (Array.isArray(opts)) candidates.push(...opts);
        }
        if (candidates.length === 0) {
            const locs = getMapLocations();
            for (let i = 0; i < locs.length; i++) {
                if (locs[i] && locs[i].estado) candidates.push(locs[i].estado);
            }
            if (ctrlEstado && typeof ctrlEstado.getSelected === 'function') {
                const sel = ctrlEstado.getSelected();
                if (Array.isArray(sel)) candidates.push(...sel);
            }
            if (typeof document !== 'undefined') {
                const container = document.getElementById('mapMultiEstado');
                if (container && typeof container.querySelectorAll === 'function') {
                    container.querySelectorAll('input[type="checkbox"][value]').forEach((cb) => {
                        if (cb && cb.value && cb.value !== '__ALL__') candidates.push(cb.value);
                    });
                }
            }
        }
        for (let i = 0; i < candidates.length; i++) {
            const opt = String(candidates[i] || '').trim();
            if (opt && getOmsStatusClassSafe(opt) === 'pendiente') {
                return opt;
            }
        }
        return 'Pendiente';
    }

    function syncSinAsignarButtonState(forceState) {
        if (typeof forceState === 'boolean') {
            sinAsignarFilterActive = forceState;
        }
        if (typeof document !== 'undefined') {
            const btn = document.getElementById('btnFilterSinAsignarMap');
            if (btn) {
                if (btn.classList) {
                    if (sinAsignarFilterActive) btn.classList.add('active');
                    else btn.classList.remove('active');
                }
                if (typeof btn.setAttribute === 'function') {
                    btn.setAttribute('aria-pressed', String(sinAsignarFilterActive));
                }
            }
        }
        return sinAsignarFilterActive;
    }

    function toggleSinAsignarFilter(forceState) {
        const nextState = (typeof forceState === 'boolean') ? forceState : !sinAsignarFilterActive;
        const ctrlEstado = getMapCtrlEstado();
        const ctrlContr = getMapCtrlEstadoContratista();

        if (nextState) {
            const pendOpt = resolvePendienteOption(ctrlEstado);
            if (ctrlEstado && typeof ctrlEstado.setSelected === 'function') {
                ctrlEstado.setSelected([pendOpt], false);
            }
            if (ctrlContr && typeof ctrlContr.setSelected === 'function') {
                ctrlContr.setSelected(['SIN ESTADO'], false);
            }
            syncSinAsignarButtonState(true);
            callApplyMapFilters();
            return true;
        }

        if (ctrlEstado && typeof ctrlEstado.reset === 'function') {
            ctrlEstado.reset();
        }
        if (ctrlContr && typeof ctrlContr.reset === 'function') {
            ctrlContr.reset();
        }
        syncSinAsignarButtonState(false);
        callApplyMapFilters();
        return false;
    }

    function getOperaLogService() {
        if (typeof window !== 'undefined' && window.OperaLogService) {
            return window.OperaLogService;
        }
        if (root && root.OperaLogService) {
            return root.OperaLogService;
        }
        return null;
    }

    function notifyUser(message, type) {
        if (typeof window !== 'undefined' && typeof window.showAppNotification === 'function') {
            window.showAppNotification(message, type || 'info');
        } else if (root && typeof root.showAppNotification === 'function') {
            root.showAppNotification(message, type || 'info');
        }
    }

    function refreshMarkers(tickets) {
        if (typeof window !== 'undefined') {
            if (window.MarkersManager && typeof window.MarkersManager.refreshContractorMarkers === 'function') {
                window.MarkersManager.refreshContractorMarkers(tickets);
                return;
            }
            if (typeof window.refreshContractorMarkers === 'function') {
                window.refreshContractorMarkers(tickets);
                return;
            }
        }
        if (root) {
            if (root.MarkersManager && typeof root.MarkersManager.refreshContractorMarkers === 'function') {
                root.MarkersManager.refreshContractorMarkers(tickets);
                return;
            }
            if (typeof root.refreshContractorMarkers === 'function') {
                root.refreshContractorMarkers(tickets);
            }
        }
    }

    function canEdit() {
        const svc = getContractorService();
        return Boolean(svc && typeof svc.canEditContractorSupervision === 'function' && svc.canEditContractorSupervision());
    }

    function extractTurnsArray(res) {
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.rows)) return res.rows;
        return [];
    }

    function getTurnJcName(turn) {
        if (!turn || typeof turn !== 'object') return '';
        return cleanVal(turn.nombres || turn.jc || turn.JC || turn.nombre || turn.Nombre || turn.jefeCuadrilla).toUpperCase();
    }

    function resolveDisplayTicket(key) {
        const k = normalizeKey(key);
        if (!k) return '';
        if (selectedDisplayMap.has(k)) return selectedDisplayMap.get(k);
        const mm = getMarkerMap();
        if (mm && mm.has(k)) {
            const entry = mm.get(k);
            if (entry && entry.loc && entry.loc.ticket) return String(entry.loc.ticket).trim();
        }
        return String(key || '').trim();
    }

    function updateBulkBarUi() {
        if (typeof document === 'undefined') return;
        const bar = document.getElementById('contractorMapBulkBar');
        const countEl = document.getElementById('contractorBulkCount');
        const btnOpen = document.getElementById('btnOpenContractorBulkModal');
        const btnClear = document.getElementById('btnContractorClearSelection');
        const btnToggle = document.getElementById('btnToggleContractorBulkMap');
        const btnBox = document.getElementById('btnContractorBoxSelect');

        if (bar) {
            bar.hidden = !bulkSelectMode;
            bar.style.display = bulkSelectMode ? 'flex' : 'none';
            if (bar.classList) bar.classList.toggle('is-active', bulkSelectMode);
        }
        if (countEl) {
            countEl.textContent = String(selectedTickets.size);
        }
        if (btnOpen) {
            btnOpen.disabled = selectedTickets.size === 0;
        }
        if (btnClear) {
            btnClear.disabled = selectedTickets.size === 0;
        }
        if (btnToggle) {
            if (btnToggle.classList) btnToggle.classList.toggle('active', bulkSelectMode);
            btnToggle.setAttribute('aria-pressed', String(bulkSelectMode));
        }
        if (btnBox) {
            if (btnBox.classList) btnBox.classList.toggle('active', boxSelectMode);
            btnBox.setAttribute('aria-pressed', String(boxSelectMode));
        }
    }

    function clearBoxDragVisual() {
        const map = getLeafletMap();
        if (_boxRect && map && typeof map.removeLayer === 'function') {
            try { map.removeLayer(_boxRect); } catch (_) {}
        }
        _boxRect = null;
        _boxDragActive = false;
        _boxStartLatLng = null;
        if (_boxDragFromShift) {
            _boxDragFromShift = false;
            if (!boxSelectMode && map && map.dragging && typeof map.dragging.enable === 'function') {
                map.dragging.enable();
            }
        }
    }

    function bindMapBoxSelectEvents() {
        const map = getLeafletMap();
        if (!map || typeof map.on !== 'function' || _boundMapInstance === map) return;
        _boundMapInstance = map;

        const finishBoxSelection = () => {
            if (!_boxDragActive) return;
            const rect = _boxRect;
            const wasFromShift = _boxDragFromShift;
            let bounds = null;
            if (rect && typeof rect.getBounds === 'function') {
                bounds = rect.getBounds();
            }
            clearBoxDragVisual();
            if (bounds) {
                selectMarkersInBounds(bounds);
            }
            if (!wasFromShift && boxSelectMode) {
                toggleBoxSelectMode(false);
            }
        };

        map.on('mousedown', (e) => {
            if (!bulkSelectMode) return;
            const isShiftDrag = Boolean(e && e.originalEvent && e.originalEvent.shiftKey);
            if (!boxSelectMode && !isShiftDrag) return;
            if (!e || !e.latlng) return;

            if (isShiftDrag && !boxSelectMode) {
                _boxDragFromShift = true;
                if (map.dragging && typeof map.dragging.disable === 'function') {
                    map.dragging.disable();
                }
            }

            _boxDragActive = true;
            _boxStartLatLng = e.latlng;

            if (_boxRect && typeof map.removeLayer === 'function') {
                try { map.removeLayer(_boxRect); } catch (_) {}
            }

            if (typeof L !== 'undefined' && typeof L.rectangle === 'function') {
                _boxRect = L.rectangle([_boxStartLatLng, _boxStartLatLng], {
                    color: '#3c5a9f',
                    weight: 2,
                    dashArray: '5, 5',
                    fillColor: '#3c5a9f',
                    fillOpacity: 0.16,
                    interactive: false
                }).addTo(map);
            }
        });

        map.on('mousemove', (e) => {
            if (!_boxDragActive || !_boxStartLatLng || !e || !e.latlng) return;
            if (_boxRect && typeof _boxRect.setBounds === 'function' && typeof L !== 'undefined' && typeof L.latLngBounds === 'function') {
                _boxRect.setBounds(L.latLngBounds(_boxStartLatLng, e.latlng));
            }
        });

        map.on('mouseup', finishBoxSelection);

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('mouseup', finishBoxSelection);
        }
    }

    function isBulkSelectMode() {
        return bulkSelectMode;
    }

    function notifyJcAreasBulkMode(isBulkActive) {
        if (typeof window !== 'undefined' && window.JcAreasManager && typeof window.JcAreasManager.syncBulkModeInteractivity === 'function') {
            window.JcAreasManager.syncBulkModeInteractivity(Boolean(isBulkActive));
        } else if (root && root.JcAreasManager && typeof root.JcAreasManager.syncBulkModeInteractivity === 'function') {
            root.JcAreasManager.syncBulkModeInteractivity(Boolean(isBulkActive));
        }
    }

    function toggleBulkSelectMode(force) {
        const nextState = (typeof force === 'boolean') ? force : !bulkSelectMode;
        if (nextState && !canEdit()) {
            bulkSelectMode = false;
            updateBulkBarUi();
            notifyJcAreasBulkMode(false);
            return false;
        }

        if (!nextState) {
            if (boxSelectMode) {
                toggleBoxSelectMode(false);
            } else {
                clearBoxDragVisual();
            }
            bulkSelectMode = false;
            clearSelection();
            updateBulkBarUi();
            notifyJcAreasBulkMode(false);
            return false;
        }

        bulkSelectMode = true;
        bindMapBoxSelectEvents();
        updateBulkBarUi();
        notifyJcAreasBulkMode(true);
        return true;
    }

    function isBoxSelectMode() {
        return boxSelectMode;
    }

    function toggleBoxSelectMode(force) {
        const nextState = (typeof force === 'boolean') ? force : !boxSelectMode;
        if (nextState && !canEdit()) {
            boxSelectMode = false;
            updateBulkBarUi();
            return false;
        }
        if (nextState && !bulkSelectMode) {
            bulkSelectMode = true;
            notifyJcAreasBulkMode(true);
        }

        boxSelectMode = nextState;
        const map = getLeafletMap();
        if (map) {
            bindMapBoxSelectEvents();
            const container = typeof map.getContainer === 'function' ? map.getContainer() : null;
            if (container && container.classList) {
                container.classList.toggle('map-box-select-active', boxSelectMode);
            }
            if (map.dragging) {
                if (boxSelectMode && typeof map.dragging.disable === 'function') {
                    map.dragging.disable();
                } else if (!boxSelectMode && typeof map.dragging.enable === 'function') {
                    map.dragging.enable();
                }
            }
        }
        if (!boxSelectMode) {
            clearBoxDragVisual();
        }
        updateBulkBarUi();
        return boxSelectMode;
    }

    function isTicketSelected(ticket) {
        const key = normalizeKey(ticket);
        if (!key) return false;
        return selectedTickets.has(key);
    }

    function getTicketSelectionOrder(ticket) {
        const key = normalizeKey(ticket);
        if (!key || !selectedTickets.has(key)) return 0;
        let idx = 1;
        for (const itemKey of selectedTickets) {
            if (itemKey === key) return idx;
            idx++;
        }
        return 0;
    }

    function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
        const R = 6371000;
        const p1 = lat1 * Math.PI / 180;
        const p2 = lat2 * Math.PI / 180;
        const dp = (lat2 - lat1) * Math.PI / 180;
        const dl = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function rebuildSelectedOrder(orderedKeys) {
        const nextKeys = [];
        const seen = new Set();
        for (let i = 0; i < orderedKeys.length; i++) {
            const k = normalizeKey(orderedKeys[i]);
            if (k && selectedTickets.has(k) && !seen.has(k)) {
                seen.add(k);
                nextKeys.push(k);
            }
        }
        selectedTickets.clear();
        nextKeys.forEach((k) => selectedTickets.add(k));
        updateBulkBarUi();
        renderModalTicketChips();
        const displayList = getSelectedTickets();
        if (displayList.length > 0) {
            refreshMarkers(displayList);
        }
        return displayList;
    }

    function moveSelectedTicket(ticket, delta) {
        const key = normalizeKey(ticket);
        const step = Number(delta);
        if (!key || !selectedTickets.has(key) || !Number.isFinite(step) || step === 0) {
            return getSelectedTickets();
        }
        const keys = Array.from(selectedTickets);
        const curIdx = keys.indexOf(key);
        if (curIdx < 0) return getSelectedTickets();
        const targetIdx = Math.max(0, Math.min(keys.length - 1, curIdx + (step < 0 ? -1 : 1)));
        if (targetIdx === curIdx) return getSelectedTickets();
        keys.splice(curIdx, 1);
        keys.splice(targetIdx, 0, key);
        return rebuildSelectedOrder(keys);
    }

    function resolveTicketCoords(key, markerMapRef) {
        const mm = markerMapRef || getMarkerMap();
        if (mm && typeof mm.get === 'function') {
            const entry = mm.get(key);
            if (entry && entry.loc) {
                const rawLat = entry.loc.lat;
                const rawLon = entry.loc.lon;
                if (rawLat !== '' && rawLat !== null && rawLat !== undefined && rawLon !== '' && rawLon !== null && rawLon !== undefined) {
                    const lat = Number(rawLat);
                    const lon = Number(rawLon);
                    if (Number.isFinite(lat) && Number.isFinite(lon)) {
                        return { lat, lon };
                    }
                }
            }
        }
        const locs = (typeof window !== 'undefined' && Array.isArray(window.mapLocations))
            ? window.mapLocations
            : (root && Array.isArray(root.mapLocations) ? root.mapLocations : []);
        for (let i = 0; i < locs.length; i++) {
            const loc = locs[i];
            if (!loc) continue;
            if (normalizeKey(loc.ticket) === key) {
                if (loc.lat !== '' && loc.lat !== null && loc.lat !== undefined && loc.lon !== '' && loc.lon !== null && loc.lon !== undefined) {
                    const lat = Number(loc.lat);
                    const lon = Number(loc.lon);
                    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
                }
            }
        }
        return null;
    }

    function sortSelectedTicketsByProximity(markerMapRef) {
        const keys = Array.from(selectedTickets);
        if (keys.length <= 2) return getSelectedTickets();

        const withCoords = [];
        const withoutCoords = [];
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const coords = resolveTicketCoords(k, markerMapRef);
            if (coords) {
                withCoords.push({ key: k, lat: coords.lat, lon: coords.lon });
            } else {
                withoutCoords.push(k);
            }
        }

        if (withCoords.length <= 1) {
            return rebuildSelectedOrder([...withCoords.map(x => x.key), ...withoutCoords]);
        }

        const ordered = [withCoords.shift()];
        while (withCoords.length > 0) {
            const curr = ordered[ordered.length - 1];
            let bestIdx = 0;
            let bestDist = Infinity;
            for (let i = 0; i < withCoords.length; i++) {
                const cand = withCoords[i];
                const dist = haversineDistanceMeters(curr.lat, curr.lon, cand.lat, cand.lon);
                if (dist < bestDist) {
                    bestDist = dist;
                    bestIdx = i;
                }
            }
            ordered.push(withCoords.splice(bestIdx, 1)[0]);
        }

        return rebuildSelectedOrder([...ordered.map(x => x.key), ...withoutCoords]);
    }

    function isTicketClosedLocked(ticket) {
        const svc = getContractorService();
        if (!svc) return false;
        if (typeof svc.isTicketClosedForContractor === 'function') {
            return Boolean(svc.isTicketClosedForContractor(ticket));
        }
        if (typeof svc.getContractorDataForTicket === 'function' && typeof svc.isClosureState === 'function') {
            const data = svc.getContractorDataForTicket(ticket);
            return Boolean(data && data.latest && svc.isClosureState(data.latest.estado));
        }
        return false;
    }

    function toggleTicketSelection(ticket) {
        const key = normalizeKey(ticket);
        if (!key) return false;
        const display = String(ticket || '').trim();
        if (isTicketClosedLocked(display)) {
            if (selectedTickets.has(key)) {
                selectedTickets.delete(key);
                selectedDisplayMap.delete(key);
                updateBulkBarUi();
                refreshMarkers([display]);
            }
            notifyUser(`🔒 El ticket #${display} ya está cerrado (EJECUTADO / C. CAMPO) y no se puede editar.`, 'warning');
            return false;
        }
        let selectedNow = false;
        if (selectedTickets.has(key)) {
            selectedTickets.delete(key);
            selectedDisplayMap.delete(key);
            selectedNow = false;
        } else {
            selectedTickets.add(key);
            selectedDisplayMap.set(key, display);
            selectedNow = true;
        }
        updateBulkBarUi();
        if (!selectedNow) {
            const remaining = getSelectedTickets();
            refreshMarkers(remaining.length > 0 ? [display, ...remaining] : [display]);
        } else {
            refreshMarkers([display]);
        }
        return selectedNow;
    }

    function clearSelection() {
        const previous = Array.from(selectedTickets).map((k) => resolveDisplayTicket(k));
        selectedTickets.clear();
        selectedDisplayMap.clear();
        updateBulkBarUi();
        if (previous.length > 0) {
            refreshMarkers(previous);
        }
        return previous.length;
    }

    function getSelectedTickets() {
        return Array.from(selectedTickets).map((k) => resolveDisplayTicket(k));
    }

    function boundsContainsPoint(bounds, lat, lon) {
        if (!bounds || typeof bounds !== 'object') return false;
        if (typeof bounds.contains === 'function') {
            try {
                return Boolean(bounds.contains([lat, lon]));
            } catch (_) {
                return false;
            }
        }
        const south = Number(bounds.south);
        const north = Number(bounds.north);
        const west = Number(bounds.west);
        const east = Number(bounds.east);
        if (!Number.isFinite(south) || !Number.isFinite(north) || !Number.isFinite(west) || !Number.isFinite(east)) {
            return false;
        }
        return lat >= south && lat <= north && lon >= west && lon <= east;
    }

    function selectMarkersInBounds(bounds, markerMapRef, markersGroupRef) {
        const mm = markerMapRef || getMarkerMap();
        const mg = (arguments.length >= 3) ? markersGroupRef : getMarkersGroup();
        if (!mm || typeof mm.forEach !== 'function' || !bounds) return 0;

        const matchedTickets = [];
        mm.forEach((entry, key) => {
            if (!entry || !entry.loc) return;
            if (mg && typeof mg.hasLayer === 'function') {
                if (!entry.marker || !mg.hasLayer(entry.marker)) return;
            }
            const lat = Number(entry.loc.lat);
            const lon = Number(entry.loc.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
            if (!boundsContainsPoint(bounds, lat, lon)) return;

            const displayTicket = String(entry.loc.ticket || key || '').trim();
            const normKey = normalizeKey(displayTicket);
            if (!normKey) return;
            if (isTicketClosedLocked(displayTicket)) return;
            selectedTickets.add(normKey);
            selectedDisplayMap.set(normKey, displayTicket);
            matchedTickets.push(displayTicket);
        });

        if (matchedTickets.length > 0) {
            updateBulkBarUi();
            refreshMarkers(matchedTickets);
        }
        return matchedTickets.length;
    }

    function findMatchingTurn(tecnico, turnsList) {
        const target = normalizeNameForMatch(tecnico);
        if (!target || !Array.isArray(turnsList) || turnsList.length === 0) return null;
        const prepared = turnsList
            .map((turn) => {
                const jcName = getTurnJcName(turn);
                if (!jcName) return null;
                const normName = normalizeNameForMatch(jcName);
                return { turn, jcName, normName, tokens: normName.split(' ').filter(Boolean) };
            })
            .filter(Boolean);

        const exact = prepared.find((p) => p.normName === target);
        if (exact) return exact.turn;

        const targetTokens = target.split(' ').filter(Boolean);
        if (targetTokens.length === 0) return null;
        const candidates = prepared.filter((p) => targetTokens.every((tok) => p.tokens.includes(tok)));
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => {
            const aStarts = a.normName.startsWith(target) ? 0 : 1;
            const bStarts = b.normName.startsWith(target) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
            return a.normName.length - b.normName.length;
        });
        return candidates[0].turn;
    }

    function pickField(obj, keys) {
        if (!obj || typeof obj !== 'object') return '';
        for (let i = 0; i < keys.length; i++) {
            const v = cleanVal(obj[keys[i]]);
            if (v) return v;
        }
        return '';
    }

    function buildBatchEntriesFromSelection(options) {
        const opts = options && typeof options === 'object' ? options : {};
        let rawKeys;
        if (Array.isArray(opts.selectedKeys)) {
            rawKeys = opts.selectedKeys;
        } else if (opts.selectedKeys instanceof Set) {
            rawKeys = Array.from(opts.selectedKeys);
        } else {
            rawKeys = Array.from(selectedTickets);
        }

        const estadoVal = cleanVal(opts.estado).toUpperCase();
        const tecnicoVal = cleanVal(opts.tecnico).toUpperCase();
        const mm = opts.markerMapRef || getMarkerMap();
        const tdRecords = Array.isArray(opts.tdOmsRecordsRef) ? opts.tdOmsRecordsRef : getTdOmsRecords();
        const turnsList = Array.isArray(opts.turns) ? opts.turns : _cachedTurns;

        const tdByKey = new Map();
        if (Array.isArray(tdRecords)) {
            for (let i = 0; i < tdRecords.length; i++) {
                const rec = tdRecords[i];
                if (!rec || typeof rec !== 'object') continue;
                const recKey = normalizeKey(rec.ticket || rec.Ticket || rec.TICKET);
                if (recKey && !tdByKey.has(recKey)) {
                    tdByKey.set(recKey, rec);
                }
            }
        }

        const assignRouteOrder = Boolean(opts.assignRouteOrder);

        let resolvedTecnico = tecnicoVal;
        let tecnicoTelefono = '';
        let tecnicoInfo = '';
        if (tecnicoVal) {
            const svc = getContractorService();
            let smartMatch = null;
            if (svc && typeof svc.resolveJcTurnSmart === 'function') {
                smartMatch = svc.resolveJcTurnSmart(tecnicoVal, turnsList);
            }
            if (smartMatch) {
                resolvedTecnico = cleanVal(smartMatch.nombres || tecnicoVal).toUpperCase();
                tecnicoTelefono = cleanVal(smartMatch.tecnicoTelefono || smartMatch.celular);
                tecnicoInfo = cleanVal(smartMatch.tecnicoInfo || [cleanVal(smartMatch.frente).toUpperCase(), cleanVal(smartMatch.skill).toUpperCase()].filter(Boolean).join(' · '));
            } else {
                const matchedTurn = findMatchingTurn(tecnicoVal, turnsList);
                if (matchedTurn) {
                    const matchedName = getTurnJcName(matchedTurn);
                    if (matchedName) resolvedTecnico = matchedName;
                    const rawPhone = cleanVal(matchedTurn.celular || matchedTurn.Celular || matchedTurn.telefono || matchedTurn.Telefono);
                    const operaSvc = getOperaLogService();
                    if (rawPhone && operaSvc && typeof operaSvc.formatPhoneForCopy === 'function') {
                        const formatted = operaSvc.formatPhoneForCopy(rawPhone);
                        tecnicoTelefono = (formatted && formatted.display) ? formatted.display : rawPhone;
                    } else {
                        tecnicoTelefono = rawPhone;
                    }
                    const frente = cleanVal(matchedTurn.frente || matchedTurn.Frente).toUpperCase();
                    const skill = cleanVal(matchedTurn.skill || matchedTurn.Skill).toUpperCase();
                    tecnicoInfo = [frente, skill].filter(Boolean).join(' · ');
                }
            }
        }

        const seen = new Set();
        const entries = [];

        for (let i = 0; i < rawKeys.length; i++) {
            const rawKey = rawKeys[i];
            const k = normalizeKey(rawKey);
            if (!k || seen.has(k)) continue;
            seen.add(k);

            const mmEntry = (mm && typeof mm.get === 'function') ? mm.get(k) : null;
            const loc = (mmEntry && mmEntry.loc) ? mmEntry.loc : null;
            const tdRec = tdByKey.get(k) || null;

            const ticketVal = cleanVal(
                (loc && loc.ticket) ||
                (tdRec && (tdRec.ticket || tdRec.Ticket)) ||
                selectedDisplayMap.get(k) ||
                rawKey
            );
            if (!ticketVal) continue;

            const odm = pickField(loc, ['odm', 'ODM']) || pickField(tdRec, ['odm', 'ODM']);
            const sed = pickField(loc, ['sed', 'SED', 'Sed']) || pickField(tdRec, ['sed', 'SED', 'Sed']);
            const suministro = pickField(loc, ['suministro', 'Suministro', 'SUMINISTRO']) || pickField(tdRec, ['suministro', 'Suministro', 'SUMINISTRO']);
            const intervalo = pickField(loc, ['intervalo', 'Intervalo', 'INTERVALO']) || pickField(tdRec, ['intervalo', 'Intervalo', 'INTERVALO']);

            const entryObj = {
                ticket: ticketVal,
                odm,
                sed,
                suministro,
                intervalo,
                estado: estadoVal,
                tecnico: resolvedTecnico,
                tecnicoTelefono,
                tecnicoInfo
            };
            if (assignRouteOrder) {
                entryObj.ordenRuta = entries.length + 1;
            }
            entries.push(entryObj);
        }

        return entries;
    }

    function isClosureStateBlocked(estadoVal) {
        const norm = cleanVal(estadoVal).toUpperCase().replace(/\s+/g, ' ');
        if (norm === 'C. CAMPO' || norm === 'C.CAMPO' || norm === 'EJECUTADO') {
            return true;
        }
        const svc = getContractorService();
        if (svc && typeof svc.isClosureState === 'function' && svc.isClosureState(norm)) {
            return true;
        }
        return false;
    }

    function buildOmsRecordsLookup(omsRecordsRef) {
        const lookup = new Map();
        const addList = (list) => {
            if (!Array.isArray(list)) return;
            for (let i = 0; i < list.length; i++) {
                const rec = list[i];
                if (!rec || typeof rec !== 'object') continue;
                const k = normalizeKey(rec.ticket || rec.Ticket || rec.TICKET);
                if (k && !lookup.has(k)) {
                    lookup.set(k, rec);
                }
            }
        };
        if (omsRecordsRef instanceof Map) {
            omsRecordsRef.forEach((val, key) => {
                const k = normalizeKey(key || (val && (val.ticket || val.Ticket || val.TICKET)));
                if (k && val && !lookup.has(k)) lookup.set(k, val);
            });
            return lookup;
        }
        if (Array.isArray(omsRecordsRef)) {
            addList(omsRecordsRef);
            return lookup;
        }
        addList(getTdOmsRecords());
        addList(getMapLocations());
        return lookup;
    }

    function getSapFsmInfoSafe(displayTicket, omsRec) {
        const svc = getContractorService();
        if (svc && typeof svc.getSapFsmAssignmentInfo === 'function') {
            return svc.getSapFsmAssignmentInfo(displayTicket, omsRec);
        }
        if (!omsRec || typeof omsRec !== 'object') {
            return { isAssigned: false, omsEstado: '', fsmTecnico: '', summary: '' };
        }
        const rawFsmTec = cleanVal(
            omsRec.tecnico_fsm ||
            omsRec.tecnicoFsm ||
            omsRec.Tecnico ||
            omsRec['Técnico'] ||
            omsRec.TECNICO ||
            omsRec.tecnico
        );
        const fsmTecnico = /^sin\s*asignar$/i.test(rawFsmTec) ? '' : rawFsmTec;
        const omsEstado = cleanVal(omsRec.estado || omsRec.Estados || omsRec.Estado || omsRec.WO_STATUS_NAME);
        const normEstado = omsEstado
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        const statusClass = getOmsStatusClassSafe(omsEstado);
        const isPorFuera = normEstado.includes('por fuera') || normEstado.includes('asignado_fuera');
        const isAssigned = !isPorFuera && (
            statusClass === 'asignado' ||
            statusClass === 'ejecucion' ||
            normEstado.includes('escalado asignado') ||
            Boolean(fsmTecnico)
        );
        const summary = isAssigned
            ? `${omsEstado || 'Asignado'}${fsmTecnico ? ` · Técnico: ${fsmTecnico}` : ''}`
            : '';
        return { isAssigned, omsEstado, fsmTecnico, summary };
    }

    function detectAlreadyAssignedConflicts(ticketKeys, targetTecnico, contractorRecordsMapRef, omsRecordsRef) {
        let keysList = [];
        if (Array.isArray(ticketKeys)) {
            keysList = ticketKeys;
        } else if (ticketKeys instanceof Set) {
            keysList = Array.from(ticketKeys);
        }
        if (keysList.length === 0) return [];

        const targetNorm = normalizeNameForMatch(targetTecnico);
        const svc = getContractorService();
        const useMapRef = Boolean(contractorRecordsMapRef && typeof contractorRecordsMapRef.get === 'function');
        const omsByKey = buildOmsRecordsLookup(omsRecordsRef);
        const seen = new Set();
        const conflicts = [];

        const isSameTech = (nameA, nameB) => {
            if (svc && typeof svc.matchTechnicianNames === 'function') {
                return Boolean(svc.matchTechnicianNames(nameA, nameB));
            }
            return normalizeNameForMatch(nameA) === normalizeNameForMatch(nameB);
        };

        for (let i = 0; i < keysList.length; i++) {
            const rawTicket = keysList[i];
            const normKey = normalizeKey(rawTicket);
            if (!normKey || seen.has(normKey)) continue;
            seen.add(normKey);

            const displayTicket = resolveDisplayTicket(rawTicket) || String(rawTicket || '').trim();
            let latest = null;

            if (useMapRef) {
                const rec = contractorRecordsMapRef.get(normKey)
                    || contractorRecordsMapRef.get(displayTicket)
                    || contractorRecordsMapRef.get(String(rawTicket || '').trim())
                    || null;
                latest = rec ? (rec.latest || rec) : null;
            } else if (svc && typeof svc.getContractorDataForTicket === 'function') {
                const data = svc.getContractorDataForTicket(displayTicket);
                latest = data && data.latest ? data.latest : null;
            }

            let addedSystemConflict = false;
            if (latest && cleanVal(latest.tecnico)) {
                const currentJc = cleanVal(latest.tecnico);
                if (!targetNorm || !isSameTech(currentJc, targetTecnico)) {
                    const sysConflict = {
                        ticket: displayTicket,
                        key: normKey,
                        currentTecnico: currentJc,
                        currentEstado: cleanVal(latest.estado) || 'PENDIENTE'
                    };
                    Object.defineProperty(sysConflict, 'source', {
                        value: 'sistema',
                        enumerable: false,
                        configurable: true,
                        writable: true
                    });
                    conflicts.push(sysConflict);
                    addedSystemConflict = true;
                }
            }

            if (!addedSystemConflict && omsByKey.has(normKey)) {
                const omsRec = omsByKey.get(normKey);
                const sapInfo = getSapFsmInfoSafe(displayTicket, omsRec);
                if (sapInfo && sapInfo.isAssigned) {
                    const fsmTecnico = cleanVal(sapInfo.fsmTecnico);
                    const omsEstado = cleanVal(sapInfo.omsEstado);
                    const matchesFsm = Boolean(targetNorm && fsmTecnico && isSameTech(fsmTecnico, targetTecnico));
                    if (!matchesFsm) {
                        conflicts.push({
                            ticket: displayTicket,
                            key: normKey,
                            currentTecnico: fsmTecnico || 'Asignado en FSM (SAP)',
                            currentEstado: omsEstado || 'ASIGNADO',
                            fsmEstado: omsEstado || 'ASIGNADO',
                            source: 'fsm'
                        });
                    }
                }
            }
        }

        return conflicts;
    }

    function showReassignConflictModal({ conflicts, targetTecnico, onSkipAssigned, onReassignAll, onCancel } = {}) {
        if (typeof document === 'undefined') return false;
        const overlay = document.getElementById('contractorBulkConflictOverlay');
        if (!overlay) return false;

        const summaryEl = document.getElementById('contractorBulkConflictSummary');
        const listEl = document.getElementById('contractorBulkConflictList');
        const btnSkip = document.getElementById('btnConflictSkipAssigned');
        const btnReassign = document.getElementById('btnConflictReassignAll');
        const btnCancel = document.getElementById('btnConflictCancel');
        const btnClose = document.getElementById('btnCloseContractorBulkConflict');

        const safeConflicts = Array.isArray(conflicts) ? conflicts : [];
        const targetLabel = cleanVal(targetTecnico).toUpperCase();

        if (summaryEl) {
            summaryEl.textContent = targetLabel
                ? `${safeConflicts.length} ticket(s) ya tienen un Técnico (JC) asignado diferente a ${targetLabel}. ¿Qué deseas hacer?`
                : `${safeConflicts.length} ticket(s) ya tienen un Técnico (JC) asignado. ¿Qué deseas hacer?`;
        }

        if (listEl) {
            listEl.innerHTML = safeConflicts.map((c) => {
                const safeTicket = escapeHtmlSafe(c.ticket);
                const safeJc = escapeHtmlSafe(c.currentTecnico);
                const safeEst = escapeHtmlSafe(c.currentEstado || 'PENDIENTE');
                const originBadge = c.source === 'fsm'
                    ? '<span class="contractor-conflict-origin contractor-conflict-origin--fsm">🔵 FSM (SAP)</span>'
                    : (c.source === 'sistema'
                        ? '<span class="contractor-conflict-origin contractor-conflict-origin--sys">🟠 Sistema</span>'
                        : '');
                return `<div class="contractor-conflict-row"><span class="contractor-conflict-ticket">#${safeTicket}</span>${originBadge}<span class="contractor-conflict-jc">👷 ${safeJc}</span><span class="contractor-conflict-estado">${safeEst}</span></div>`;
            }).join('');
        }

        const hideModal = () => {
            overlay.hidden = true;
            overlay.style.display = 'none';
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                ModalA11y.closeModal(overlay, { setInertOnClose: true });
            } else if (typeof overlay.setAttribute === 'function') {
                overlay.setAttribute('aria-hidden', 'true');
                overlay.setAttribute('inert', '');
            }
            overlay.onclick = null;
            if (btnSkip) btnSkip.onclick = null;
            if (btnReassign) btnReassign.onclick = null;
            if (btnCancel) btnCancel.onclick = null;
            if (btnClose) btnClose.onclick = null;
        };

        if (btnSkip) {
            btnSkip.onclick = () => {
                hideModal();
                if (typeof onSkipAssigned === 'function') onSkipAssigned();
            };
        }
        if (btnReassign) {
            btnReassign.onclick = () => {
                hideModal();
                if (typeof onReassignAll === 'function') onReassignAll();
            };
        }
        if (btnCancel) {
            btnCancel.onclick = () => {
                hideModal();
                if (typeof onCancel === 'function') onCancel();
            };
        }
        if (btnClose) {
            btnClose.onclick = () => {
                hideModal();
                if (typeof onCancel === 'function') onCancel();
            };
        }
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                hideModal();
                if (typeof onCancel === 'function') onCancel();
            }
        };

        overlay.hidden = false;
        overlay.style.display = 'flex';
        if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
            ModalA11y.openModal(overlay, {
                role: 'dialog',
                initialFocus: btnCancel || btnReassign,
                onClose: () => {
                    hideModal();
                    if (typeof onCancel === 'function') onCancel();
                }
            });
        }
        return true;
    }

    function updateModalEstadoChips(estadoVal) {
        if (typeof document === 'undefined') return;
        const container = document.getElementById('contractorBulkEstadoChips');
        if (!container) return;
        const norm = cleanVal(estadoVal).toUpperCase();
        container.querySelectorAll('[data-val]').forEach((btn) => {
            const val = cleanVal(btn.getAttribute('data-val')).toUpperCase();
            const isAct = Boolean(norm) && val === norm;
            if (btn.classList) btn.classList.toggle('active', isAct);
            if (typeof btn.setAttribute === 'function') {
                btn.setAttribute('aria-pressed', String(isAct));
            }
        });
    }

    function renderModalTicketChips() {
        if (typeof document === 'undefined') return;
        const countEl = document.getElementById('contractorBulkModalCount');
        const chipsEl = document.getElementById('contractorBulkTicketChips');
        const tickets = getSelectedTickets();

        if (countEl) {
            countEl.textContent = String(tickets.length);
        }
        if (chipsEl) {
            chipsEl.innerHTML = tickets.map((t, idx) => {
                const safe = escapeHtmlSafe(t);
                const disableUp = idx === 0 ? ' disabled' : '';
                const disableDown = idx === tickets.length - 1 ? ' disabled' : '';
                return `<span class="contractor-bulk-chip" data-ticket="${safe}"><span class="contractor-bulk-chip__order">#${idx + 1}</span><span>${safe}</span><button type="button" class="contractor-bulk-chip__move" data-move-ticket="${safe}" data-move-dir="-1" title="Subir en ruta" aria-label="Subir ticket ${safe}"${disableUp}>↑</button><button type="button" class="contractor-bulk-chip__move" data-move-ticket="${safe}" data-move-dir="1" title="Bajar en ruta" aria-label="Bajar ticket ${safe}"${disableDown}>↓</button><button type="button" class="contractor-bulk-chip__remove" data-remove-ticket="${safe}" title="Quitar ticket" aria-label="Quitar ticket ${safe}">×</button></span>`;
            }).join('');
        }
    }

    function hideBulkJcDropdown() {
        if (typeof document === 'undefined') return;
        const dd = document.getElementById('contractorBulkJcDropdown');
        if (dd) {
            dd.hidden = true;
            if (dd.style) dd.style.display = '';
        }
    }

    function renderBulkJcDropdown(query) {
        if (typeof document === 'undefined') return;
        const dd = document.getElementById('contractorBulkJcDropdown');
        if (!dd) return;
        const svc = getContractorService();
        const candidates = (svc && typeof svc.getJcCandidates === 'function') ? svc.getJcCandidates(query || '') : [];
        if (!Array.isArray(candidates) || candidates.length === 0) {
            const isLoading = Boolean(svc && typeof svc.isOperaLogLoading === 'function' && svc.isOperaLogLoading());
            if (typeof dd.setAttribute === 'function') dd.setAttribute('role', 'status');
            dd.innerHTML = isLoading
                ? '<div class="sup-jc-empty">⏳ Cargando cuadrillas en turno de OperaLog...</div>'
                : '<div class="sup-jc-empty">Sin coincidencias en OperaLog. Puedes escribir el JC manualmente.</div>';
            dd.hidden = false;
            if (dd.style) dd.style.display = '';
            return;
        }

        const assignedCompany = (typeof sessionStorage !== 'undefined')
            ? cleanVal(sessionStorage.getItem('oms_assigned_contractor')).toUpperCase()
            : '';
        const groupLabel = assignedCompany && assignedCompany !== '*'
            ? `En turno — ${escapeHtmlSafe(assignedCompany)}`
            : 'En turno BT';
        const formatPhone = (rawPhone) => {
            if (typeof OperaLogService !== 'undefined' && typeof OperaLogService.formatPhoneForCopy === 'function') {
                return OperaLogService.formatPhoneForCopy(rawPhone).display;
            }
            return cleanVal(rawPhone);
        };

        if (typeof dd.setAttribute === 'function') dd.setAttribute('role', 'listbox');
        dd.innerHTML = `<div class="sup-jc-group-title" role="presentation">${groupLabel} (${candidates.length})</div>` + candidates.map((item) => {
            const jc = getTurnJcName(item);
            const frente = cleanVal(item.frente);
            const skill = cleanVal(item.skill);
            const phoneDisplay = formatPhone(item.celular);
            return `
                <button type="button" class="sup-jc-option" role="option" data-jc="${escapeHtmlSafe(jc)}">
                    <div class="sup-jc-option-top">
                        <span class="sup-jc-option-name">${escapeHtmlSafe(jc)}</span>
                    </div>
                    <div class="sup-jc-option-meta">
                        ${frente ? `<span class="sup-jc-badge sup-jc-badge-frente">${escapeHtmlSafe(frente)}</span>` : ''}
                        ${skill ? `<span class="sup-jc-badge sup-jc-badge-skill">${escapeHtmlSafe(skill)}</span>` : ''}
                        ${phoneDisplay ? `<span class="sup-jc-phone-val">📞 ${escapeHtmlSafe(phoneDisplay)}</span>` : ''}
                    </div>
                </button>
            `;
        }).join('');
        dd.hidden = false;
        if (dd.style) dd.style.display = '';
    }

    function openBulkAssignModal() {
        if (selectedTickets.size === 0) {
            notifyUser('⚠️ Selecciona al menos un ticket en el mapa para asignar en lote.', 'warning');
            return false;
        }
        if (typeof document === 'undefined') return false;

        const overlay = document.getElementById('contractorMapBulkModalOverlay');
        const inEstado = document.getElementById('contractorBulkInputEstado');
        const inTecnico = document.getElementById('contractorBulkInputTecnico');
        const chkAssignRoute = document.getElementById('chkContractorBulkAssignRoute');
        const feedback = document.getElementById('contractorBulkFeedback');

        renderModalTicketChips();

        if (chkAssignRoute) {
            chkAssignRoute.checked = true;
        }
        if (inEstado) {
            inEstado.value = 'PENDIENTE';
        }
        updateModalEstadoChips('PENDIENTE');

        if (inTecnico) {
            inTecnico.value = '';
        }
        if (feedback) {
            feedback.textContent = '';
            feedback.hidden = true;
            feedback.className = 'sup-save-feedback';
            if (feedback.style) {
                feedback.style.color = '';
                feedback.style.display = '';
            }
        }
        hideBulkJcDropdown();

        const svc = getContractorService();
        if (svc && typeof svc.loadContractorOperaLogTurns === 'function') {
            Promise.resolve(svc.loadContractorOperaLogTurns(false))
                .then((res) => {
                    const rows = extractTurnsArray(res);
                    if (rows.length > 0) _cachedTurns = rows;
                    const dd = document.getElementById('contractorBulkJcDropdown');
                    const isFocused = Boolean(inTecnico && document.activeElement === inTecnico);
                    const isDropdownOpen = Boolean(dd && !dd.hidden && dd.style && dd.style.display !== 'none');
                    if (isFocused || isDropdownOpen) {
                        renderBulkJcDropdown(inTecnico ? inTecnico.value : '');
                    }
                })
                .catch(() => {});
        }

        if (overlay) {
            overlay.hidden = false;
            overlay.style.display = 'flex';
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                ModalA11y.openModal(overlay, {
                    role: 'dialog',
                    initialFocus: inEstado || document.getElementById('btnCloseContractorBulkModal'),
                    onClose: closeBulkAssignModal
                });
            }
        }
        return true;
    }

    function closeBulkAssignModal() {
        hideBulkJcDropdown();
        if (typeof document !== 'undefined') {
            const overlay = document.getElementById('contractorMapBulkModalOverlay');
            if (overlay) {
                overlay.hidden = true;
                overlay.style.display = 'none';
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(overlay, { setInertOnClose: true });
                } else if (typeof overlay.setAttribute === 'function') {
                    overlay.setAttribute('aria-hidden', 'true');
                    overlay.setAttribute('inert', '');
                }
            }
        }
    }

    function refreshContractorLegendCounts(markerMapRef, markersGroupRef) {
        const counts = {
            sinTomar: 0,
            pendiente: 0,
            encurso: 0,
            impedido: 0,
            derivado: 0,
            cerrado: 0
        };

        const mm = markerMapRef || getMarkerMap();
        const mg = (arguments.length >= 2) ? markersGroupRef : getMarkersGroup();
        const svc = getContractorService();

        if (mm && typeof mm.forEach === 'function') {
            mm.forEach((entry, key) => {
                if (!entry) return;
                if (mg && typeof mg.hasLayer === 'function') {
                    if (!entry.marker || !mg.hasLayer(entry.marker)) return;
                }
                const ticket = (entry.loc && entry.loc.ticket) ? entry.loc.ticket : key;
                const data = (svc && typeof svc.getContractorDataForTicket === 'function')
                    ? svc.getContractorDataForTicket(ticket)
                    : null;
                const estado = data && data.latest ? data.latest.estado : '';
                const category = (svc && typeof svc.getContractorMapStatusCategory === 'function')
                    ? svc.getContractorMapStatusCategory(estado)
                    : '';

                if (category === 'pendiente' || category === 'encurso' || category === 'impedido' || category === 'derivado' || category === 'cerrado') {
                    counts[category]++;
                } else {
                    counts.sinTomar++;
                }
            });
        }

        if (typeof document !== 'undefined') {
            const mapIds = [
                ['contrLegendSinTomar', counts.sinTomar],
                ['contrLegendPendiente', counts.pendiente],
                ['contrLegendEnCurso', counts.encurso],
                ['contrLegendImpedido', counts.impedido],
                ['contrLegendDerivado', counts.derivado],
                ['contrLegendCerrado', counts.cerrado]
            ];
            mapIds.forEach(([id, value]) => {
                const el = document.getElementById(id);
                if (el) el.textContent = String(value);
            });
        }

        return counts;
    }

    function syncContractorMapToolbarVisibility() {
        const editable = canEdit();
        if (typeof document !== 'undefined') {
            const btnSinAsignar = document.getElementById('btnFilterSinAsignarMap');
            const btnToggle = document.getElementById('btnToggleContractorBulkMap');
            const legendSection = document.getElementById('contractorMapLegendSection');
            const chkColor = document.getElementById('chkContractorColorMode');
            const estadoContrFilter = document.getElementById('mapMultiEstadoContratista');
            const jcContrFilter = document.getElementById('mapMultiJcContratista');
            const btnJcAreas = document.getElementById('btnToggleJcAreasMap');

            if (btnSinAsignar) {
                btnSinAsignar.style.display = editable ? '' : 'none';
            }
            if (btnToggle) {
                btnToggle.style.display = editable ? '' : 'none';
            }
            if (btnJcAreas) {
                btnJcAreas.style.display = editable ? '' : 'none';
            }
            if (legendSection) {
                legendSection.style.display = editable ? '' : 'none';
            }
            if (estadoContrFilter) {
                estadoContrFilter.style.display = editable ? '' : 'none';
            }
            if (jcContrFilter) {
                jcContrFilter.style.display = editable ? '' : 'none';
            }
            if (chkColor) {
                const svc = getContractorService();
                chkColor.checked = Boolean(
                    svc &&
                    typeof svc.isContractorMapColorModeEnabled === 'function' &&
                    svc.isContractorMapColorModeEnabled()
                );
            }
        }
        if (!editable && sinAsignarFilterActive) {
            syncSinAsignarButtonState(false);
        }
        if (!editable && bulkSelectMode) {
            toggleBulkSelectMode(false);
        }
        if (
            !editable &&
            typeof window !== 'undefined' &&
            window.JcAreasManager &&
            typeof window.JcAreasManager.toggleJcAreas === 'function' &&
            window.JcAreasManager.isJcAreasVisible &&
            window.JcAreasManager.isJcAreasVisible()
        ) {
            window.JcAreasManager.toggleJcAreas(false);
        }
        return editable;
    }

    function initContractorMapBulkEvents() {
        if (_domEventsInitialized || typeof document === 'undefined') return;
        _domEventsInitialized = true;

        const btnSinAsignar = document.getElementById('btnFilterSinAsignarMap');
        const btnLimpiar = document.getElementById('btnLimpiar');
        const btnToggle = document.getElementById('btnToggleContractorBulkMap');
        const chkColor = document.getElementById('chkContractorColorMode');
        const btnBox = document.getElementById('btnContractorBoxSelect');
        const btnClear = document.getElementById('btnContractorClearSelection');
        const btnOpenModal = document.getElementById('btnOpenContractorBulkModal');
        const btnCloseMode = document.getElementById('btnCloseContractorBulkMode');

        const overlay = document.getElementById('contractorMapBulkModalOverlay');
        const btnCloseModal = document.getElementById('btnCloseContractorBulkModal');
        const ticketChips = document.getElementById('contractorBulkTicketChips');
        const estadoChips = document.getElementById('contractorBulkEstadoChips');
        const inEstado = document.getElementById('contractorBulkInputEstado');
        const inTecnico = document.getElementById('contractorBulkInputTecnico');
        const btnRefreshJc = document.getElementById('btnRefreshContractorBulkJc');
        const ddJc = document.getElementById('contractorBulkJcDropdown');
        const form = document.getElementById('contractorBulkForm');
        const btnSave = document.getElementById('btnSaveContractorBulk');
        const feedback = document.getElementById('contractorBulkFeedback');

        if (btnSinAsignar) {
            btnSinAsignar.addEventListener('click', () => toggleSinAsignarFilter());
        }
        if (btnLimpiar) {
            btnLimpiar.addEventListener('click', () => syncSinAsignarButtonState(false));
        }
        if (btnToggle) {
            btnToggle.addEventListener('click', () => toggleBulkSelectMode());
        }
        if (chkColor) {
            chkColor.addEventListener('change', () => {
                const svc = getContractorService();
                if (svc && typeof svc.setContractorMapColorModeEnabled === 'function') {
                    svc.setContractorMapColorModeEnabled(Boolean(chkColor.checked));
                }
            });
        }
        if (btnBox) {
            btnBox.addEventListener('click', () => toggleBoxSelectMode());
        }
        if (btnClear) {
            btnClear.addEventListener('click', () => clearSelection());
        }
        if (btnOpenModal) {
            btnOpenModal.addEventListener('click', () => openBulkAssignModal());
        }
        if (btnCloseMode) {
            btnCloseMode.addEventListener('click', () => toggleBulkSelectMode(false));
        }
        if (btnCloseModal) {
            btnCloseModal.addEventListener('click', () => closeBulkAssignModal());
        }
        if (overlay) {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) closeBulkAssignModal();
            });
        }

        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.hasOpenModal === 'function' && ModalA11y.hasOpenModal()) {
                return;
            }
            const conflictOverlay = document.getElementById('contractorBulkConflictOverlay');
            if (conflictOverlay && conflictOverlay.style.display && conflictOverlay.style.display !== 'none') {
                const btnCancel = document.getElementById('btnConflictCancel');
                if (btnCancel && typeof btnCancel.click === 'function') {
                    btnCancel.click();
                } else {
                    conflictOverlay.style.display = 'none';
                }
                return;
            }
            if (overlay && overlay.style.display && overlay.style.display !== 'none') {
                closeBulkAssignModal();
            } else if (boxSelectMode) {
                toggleBoxSelectMode(false);
            } else if (bulkSelectMode) {
                toggleBulkSelectMode(false);
            }
        });

        if (ticketChips) {
            ticketChips.addEventListener('click', (e) => {
                const moveBtn = e.target && e.target.closest ? e.target.closest('[data-move-ticket]') : null;
                if (moveBtn) {
                    const ticket = moveBtn.getAttribute('data-move-ticket');
                    const dir = Number(moveBtn.getAttribute('data-move-dir') || 0);
                    if (ticket && dir) {
                        moveSelectedTicket(ticket, dir);
                    }
                    return;
                }
                const removeBtn = e.target && e.target.closest ? e.target.closest('[data-remove-ticket]') : null;
                if (!removeBtn) return;
                const ticket = removeBtn.getAttribute('data-remove-ticket');
                if (!ticket) return;
                toggleTicketSelection(ticket);
                if (selectedTickets.size === 0) {
                    closeBulkAssignModal();
                } else {
                    renderModalTicketChips();
                }
            });
        }

        const btnSortProximity = document.getElementById('btnContractorBulkSortProximity');
        if (btnSortProximity) {
            btnSortProximity.addEventListener('click', () => {
                sortSelectedTicketsByProximity();
                notifyUser('🧭 Ruta ordenada por cercanía GPS desde el ticket #1.', 'info');
            });
        }

        if (estadoChips && inEstado) {
            estadoChips.addEventListener('click', (e) => {
                const chipBtn = e.target && e.target.closest ? e.target.closest('[data-val]') : null;
                if (!chipBtn) return;
                const val = cleanVal(chipBtn.getAttribute('data-val')).toUpperCase();
                inEstado.value = val;
                updateModalEstadoChips(val);
            });
            inEstado.addEventListener('input', () => {
                updateModalEstadoChips(inEstado.value);
            });
        }

        if (inTecnico && ddJc) {
            inTecnico.addEventListener('focus', () => {
                const svc = getContractorService();
                const current = (svc && typeof svc.getJcCandidates === 'function') ? svc.getJcCandidates(inTecnico.value) : [];
                if (current.length > 0) {
                    renderBulkJcDropdown(inTecnico.value);
                } else if (svc && typeof svc.loadContractorOperaLogTurns === 'function') {
                    Promise.resolve(svc.loadContractorOperaLogTurns(false)).then((res) => {
                        const rows = extractTurnsArray(res);
                        if (rows.length > 0) _cachedTurns = rows;
                        if (document.activeElement === inTecnico) {
                            renderBulkJcDropdown(inTecnico.value);
                        }
                    }).catch(() => {});
                }
            });
            inTecnico.addEventListener('input', () => {
                renderBulkJcDropdown(inTecnico.value);
            });
            ddJc.addEventListener('mousedown', (e) => {
                const opt = e.target && e.target.closest ? e.target.closest('.sup-jc-option') : null;
                if (!opt) return;
                e.preventDefault();
                inTecnico.value = opt.getAttribute('data-jc') || '';
                hideBulkJcDropdown();
            });
            document.addEventListener('click', (e) => {
                if (!inTecnico.contains(e.target) && !ddJc.contains(e.target)) {
                    hideBulkJcDropdown();
                }
            });
        }

        if (btnRefreshJc) {
            btnRefreshJc.addEventListener('click', async () => {
                const svc = getContractorService();
                if (!svc || typeof svc.loadContractorOperaLogTurns !== 'function') return;
                btnRefreshJc.disabled = true;
                const origText = btnRefreshJc.textContent;
                btnRefreshJc.textContent = '⏳';
                try {
                    const res = await svc.loadContractorOperaLogTurns(true);
                    if (res && res.ok) {
                        const rows = extractTurnsArray(res);
                        if (rows.length > 0) _cachedTurns = rows;
                        if (inTecnico) renderBulkJcDropdown(inTecnico.value);
                        if (feedback && feedback.textContent && feedback.textContent.includes('OperaLog')) {
                            feedback.textContent = '';
                            feedback.hidden = true;
                            feedback.className = 'sup-save-feedback';
                            if (feedback.style) {
                                feedback.style.color = '';
                                feedback.style.display = 'none';
                            }
                        }
                    } else if (feedback) {
                        feedback.textContent = '⚠️ OperaLog no respondió a tiempo. Reintenta actualizar los JC.';
                        feedback.hidden = false;
                        feedback.className = 'sup-save-feedback sup-save-feedback--error';
                        if (feedback.style) {
                            feedback.style.color = '';
                            feedback.style.display = '';
                        }
                    }
                } finally {
                    btnRefreshJc.disabled = false;
                    btnRefreshJc.textContent = origText;
                }
            });
        }

        if (form) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const showBulkError = (msg) => {
                    if (!feedback) return;
                    feedback.textContent = msg;
                    feedback.hidden = false;
                    feedback.className = 'sup-save-feedback sup-save-feedback--error';
                    if (feedback.style) {
                        feedback.style.color = '';
                        feedback.style.display = '';
                    }
                };

                const svc = getContractorService();
                if (!svc || typeof svc.saveContractorBatchLog !== 'function') {
                    showBulkError('⚠️ Servicio de supervisión contratista no disponible.');
                    return;
                }

                const estadoVal = cleanVal(inEstado ? inEstado.value : '').toUpperCase();
                const tecnicoVal = cleanVal(inTecnico ? inTecnico.value : '').toUpperCase();

                if (selectedTickets.size === 0 || !estadoVal) {
                    showBulkError('⚠️ Debes tener al menos un ticket seleccionado y un estado válido.');
                    return;
                }

                if (isClosureStateBlocked(estadoVal)) {
                    showBulkError('Los estados C. CAMPO y EJECUTADO requieren código, hora de restauración y descargo individual; regístralos desde el pop-up o la tabla.');
                    return;
                }

                const turnsForLookup = _cachedTurns.length > 0
                    ? _cachedTurns
                    : (typeof svc.getJcCandidates === 'function' ? svc.getJcCandidates('') : []);

                const chkAssignRoute = document.getElementById('chkContractorBulkAssignRoute');
                const assignRouteOrder = chkAssignRoute ? Boolean(chkAssignRoute.checked) : true;

                const selectedKeysArr = Array.from(selectedTickets);
                const entries = buildBatchEntriesFromSelection({
                    selectedKeys: selectedKeysArr,
                    estado: estadoVal,
                    tecnico: tecnicoVal,
                    turns: turnsForLookup,
                    assignRouteOrder
                });

                if (entries.length === 0) {
                    showBulkError('⚠️ No se encontraron tickets válidos para actualizar.');
                    return;
                }

                const executeBatchSave = (entriesToSave) => {
                    if (btnSave) btnSave.disabled = true;

                    const savePromise = Promise.resolve(svc.saveContractorBatchLog(entriesToSave));
                    const count = entriesToSave.length;

                    clearSelection();
                    closeBulkAssignModal();
                    notifyUser(`✅ ${count} ticket(s) actualizados a ${estadoVal} (sincronizando con Sheets...)`, 'success');

                    if (btnSave) btnSave.disabled = false;

                    savePromise.then((result) => {
                        if (!result || !result.success) {
                            notifyUser(`⚠️ No se pudo sincronizar el lote con Google Sheets: ${(result && result.message) || 'error'}`, 'warning');
                        }
                    }).catch((err) => {
                        notifyUser(`⚠️ Error de red al sincronizar lote: ${(err && err.message) || 'desconocido'}`, 'warning');
                    });
                };

                const conflicts = detectAlreadyAssignedConflicts(selectedKeysArr, tecnicoVal);
                if (conflicts.length > 0) {
                    const conflictKeys = new Set(conflicts.map((c) => c.key));
                    const shown = showReassignConflictModal({
                        conflicts,
                        targetTecnico: tecnicoVal,
                        onSkipAssigned: () => {
                            const remaining = entries.filter((entry) => !conflictKeys.has(normalizeKey(entry.ticket)));
                            if (remaining.length === 0) {
                                notifyUser('Todos los tickets seleccionados ya tenían JC asignado. No se realizaron cambios.', 'info');
                                return;
                            }
                            executeBatchSave(remaining);
                        },
                        onReassignAll: () => {
                            executeBatchSave(entries);
                        },
                        onCancel: () => {}
                    });
                    if (shown) return;
                }

                executeBatchSave(entries);
            });
        }

        syncContractorMapToolbarVisibility();
        updateBulkBarUi();
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => initContractorMapBulkEvents());
        } else {
            initContractorMapBulkEvents();
        }
    }

    return {
        DISPATCH_ONLY_STATES,
        isBulkSelectMode,
        toggleBulkSelectMode,
        isBoxSelectMode,
        toggleBoxSelectMode,
        isTicketSelected,
        getTicketSelectionOrder,
        toggleTicketSelection,
        moveSelectedTicket,
        sortSelectedTicketsByProximity,
        clearSelection,
        getSelectedTickets,
        selectMarkersInBounds,
        buildBatchEntriesFromSelection,
        detectAlreadyAssignedConflicts,
        showReassignConflictModal,
        renderBulkJcDropdown,
        openBulkAssignModal,
        closeBulkAssignModal,
        refreshContractorLegendCounts,
        syncContractorMapToolbarVisibility,
        toggleSinAsignarFilter,
        syncSinAsignarButtonState,
        initContractorMapBulkEvents
    };
}));
