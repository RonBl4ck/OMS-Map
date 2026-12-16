/**
 * DistrictAlertsService - Alertas persistentes de nuevos pendientes por distrito (PLUZ)
 * OMS Map / Pluz Energía
 *
 * Módulo UMD compatible con Node.js y navegador (window.DistrictAlertsService).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.DistrictAlertsService = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.DistrictAlertsService = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {

    const DISMISSED_STORAGE_KEY = 'oms_dismissed_district_alerts_v1';
    const CONFIG_BACKUP_STORAGE_KEY = 'oms_district_alerts_config_backup';
    const SESSION_CACHE_KEY = 'oms_config_data_district_alerts';
    const CACHE_TTL_MS = 30 * 60 * 1000;

    let _configuredDistricts = [];
    let _lastAlertsState = [];
    let _dismissedCutId = '';
    let _dismissedDistricts = new Set();

    if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
        try { localStorage.removeItem(DISMISSED_STORAGE_KEY); } catch (_) {}
    }

    function cleanText(val) {
        if (val === null || val === undefined) return '';
        return String(val).replace(/\s+/g, ' ').trim();
    }

    function normalizeDistrictKey(val) {
        const cleaned = cleanText(val);
        if (!cleaned) return '';
        return cleaned
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
    }

    function normalizeDistrictLabel(val) {
        const cleaned = cleanText(val).toUpperCase();
        if (!cleaned || cleaned === 'N/A' || cleaned === '--' || cleaned === '-') return '';
        return cleaned;
    }

    function normalizeDistrictsList(rawList) {
        let items = rawList;
        if (typeof items === 'string') {
            items = items.split(/[\r\n,;]+/);
        }
        if (!Array.isArray(items)) return [];

        const seen = new Set();
        const result = [];
        for (let i = 0; i < items.length; i++) {
            const label = normalizeDistrictLabel(items[i]);
            if (!label) continue;
            const key = normalizeDistrictKey(label);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            result.push(label);
        }
        return result;
    }

    function extractTimeHHMM(raw) {
        const str = cleanText(raw);
        if (!str) return '';
        const dateTimeMatch = str.match(/(?:\d{1,4}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\s+)(\d{1,2}):(\d{2})(?::\d{2})?/);
        if (dateTimeMatch) {
            return `${dateTimeMatch[1].padStart(2, '0')}:${dateTimeMatch[2]}`;
        }
        const timeOnlyMatch = str.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
        if (timeOnlyMatch) {
            return `${timeOnlyMatch[1].padStart(2, '0')}:${timeOnlyMatch[2]}`;
        }
        return '';
    }

    function isNewInCut(row) {
        if (!row || typeof row !== 'object') return false;
        if (row.es_nuevo_corte === true) return true;
        const raw = row.ES_NUEVO_CORTE !== undefined
            ? row.ES_NUEVO_CORTE
            : (row.es_nuevo_corte !== undefined ? row.es_nuevo_corte : row.Es_Nuevo_Corte);
        if (raw === true || raw === 1) return true;
        const norm = normalizeDistrictKey(raw);
        return norm === 'SI' || norm === 'TRUE' || norm === '1' || norm === 'YES';
    }

    function getRowDistrictLabel(row) {
        if (!row || typeof row !== 'object') return '';
        return normalizeDistrictLabel(
            row.distrito || row.Distrito2 || row.Distrito || row.DISTRITO2 || row.DISTRITO || ''
        );
    }

    function getRowCutTimestamp(row, isPrevious = false) {
        if (!row || typeof row !== 'object') return '';
        if (isPrevious) {
            return cleanText(
                row.fecha_actualizacion_anterior ||
                row.FECHA_ACTUALIZACION_ANTERIOR ||
                row.Fecha_Actualizacion_Anterior ||
                ''
            );
        }
        return cleanText(
            row.fecha_actualizacion_sistema ||
            row.FECHA_ACTUALIZACION_SISTEMA ||
            row.Fecha_Actualizacion_Sistema ||
            ''
        );
    }

    function formatDistrictAlertMessage({ fromTime, toTime, count, districtLabel }) {
        const safeCount = Number(count) || 0;
        const qtyPhrase = safeCount === 1
            ? 'apareció 1 pendiente'
            : `aparecieron ${safeCount} pendientes`;
        const cleanDist = normalizeDistrictLabel(districtLabel) || cleanText(districtLabel);

        if (fromTime && toTime) {
            return `Desde las ${fromTime} hasta las ${toTime}, ${qtyPhrase} en ${cleanDist}`;
        }
        if (toTime) {
            return `En la actualización de las ${toTime}, ${qtyPhrase} en ${cleanDist}`;
        }
        return `En la última actualización, ${qtyPhrase} en ${cleanDist}`;
    }

    function buildDistrictAlerts(records, configuredDistricts, options = {}) {
        const safeRecords = Array.isArray(records) ? records : [];
        const safeConfig = normalizeDistrictsList(configuredDistricts);
        if (safeConfig.length === 0 || safeRecords.length === 0) {
            return [];
        }

        let currentCutRaw = cleanText(options.currentCutRaw);
        let previousCutRaw = cleanText(options.previousCutRaw);

        for (let i = 0; i < safeRecords.length && (!currentCutRaw || !previousCutRaw); i++) {
            const rec = safeRecords[i];
            if (!currentCutRaw) currentCutRaw = getRowCutTimestamp(rec, false);
            if (!previousCutRaw) previousCutRaw = getRowCutTimestamp(rec, true);
        }

        const fromTime = extractTimeHHMM(previousCutRaw);
        const toTime = extractTimeHHMM(currentCutRaw);
        const cutId = currentCutRaw || (toTime ? `cut_${toTime}` : 'cut_unknown');

        const configuredOrder = [];
        const configuredMap = new Map();
        for (let i = 0; i < safeConfig.length; i++) {
            const label = safeConfig[i];
            const key = normalizeDistrictKey(label);
            if (!key || configuredMap.has(key)) continue;
            configuredOrder.push(key);
            configuredMap.set(key, {
                districtKey: key,
                districtLabel: label,
                tickets: []
            });
        }

        for (let i = 0; i < safeRecords.length; i++) {
            const row = safeRecords[i];
            if (!isNewInCut(row)) continue;
            const rowDistLabel = getRowDistrictLabel(row);
            const rowDistKey = normalizeDistrictKey(rowDistLabel);
            if (!rowDistKey || !configuredMap.has(rowDistKey)) continue;
            configuredMap.get(rowDistKey).tickets.push(row);
        }

        const alerts = [];
        for (let i = 0; i < configuredOrder.length; i++) {
            const group = configuredMap.get(configuredOrder[i]);
            if (!group || group.tickets.length === 0) continue;
            const count = group.tickets.length;
            alerts.push({
                districtKey: group.districtKey,
                districtLabel: group.districtLabel,
                count,
                tickets: group.tickets,
                cutId,
                fromTime,
                toTime,
                message: formatDistrictAlertMessage({
                    fromTime,
                    toTime,
                    count,
                    districtLabel: group.districtLabel
                })
            });
        }

        return alerts;
    }

    function readStorageJson(storageObj, key) {
        if (!storageObj || typeof storageObj.getItem !== 'function') return null;
        try {
            const raw = storageObj.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function writeStorageJson(storageObj, key, value) {
        if (!storageObj || typeof storageObj.setItem !== 'function') return;
        try {
            storageObj.setItem(key, JSON.stringify(value));
        } catch (_) {}
    }

    function getDismissedDistrictsForCut(cutId, storageObj) {
        const cleanCut = cleanText(cutId);
        if (!cleanCut) return new Set();

        if (storageObj) {
            const saved = readStorageJson(storageObj, DISMISSED_STORAGE_KEY);
            if (!saved || cleanText(saved.cutId) !== cleanCut || !Array.isArray(saved.districts)) {
                return new Set();
            }
            return new Set(saved.districts.map(normalizeDistrictKey).filter(Boolean));
        }

        if (_dismissedCutId !== cleanCut) {
            return new Set();
        }
        return new Set(_dismissedDistricts);
    }

    function dismissDistrictForCut(cutId, districtKey, storageObj) {
        const cleanCut = cleanText(cutId);
        const cleanDistKey = normalizeDistrictKey(districtKey);
        if (!cleanCut || !cleanDistKey) return new Set();

        if (storageObj) {
            const currentSet = getDismissedDistrictsForCut(cleanCut, storageObj);
            currentSet.add(cleanDistKey);
            writeStorageJson(storageObj, DISMISSED_STORAGE_KEY, {
                cutId: cleanCut,
                districts: Array.from(currentSet)
            });
            return currentSet;
        }

        if (_dismissedCutId !== cleanCut) {
            _dismissedCutId = cleanCut;
            _dismissedDistricts = new Set();
        }
        _dismissedDistricts.add(cleanDistKey);
        return new Set(_dismissedDistricts);
    }

    function resetSessionDismissals() {
        _dismissedCutId = '';
        _dismissedDistricts = new Set();
    }

    function isAdminUser() {
        if (typeof isCurrentUserAdmin === 'function') {
            return Boolean(isCurrentUserAdmin());
        }
        if (typeof sessionStorage !== 'undefined') {
            return String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'admin';
        }
        return false;
    }

    function getConfiguredDistricts() {
        return _configuredDistricts.slice();
    }

    function setConfiguredDistricts(list) {
        _configuredDistricts = normalizeDistrictsList(list);
        if (typeof localStorage !== 'undefined') {
            writeStorageJson(localStorage, CONFIG_BACKUP_STORAGE_KEY, _configuredDistricts);
        }
        return _configuredDistricts.slice();
    }

    async function loadConfiguredDistrictsFromApi(options = {}) {
        if (!isAdminUser()) {
            _configuredDistricts = [];
            return [];
        }

        const force = Boolean(options && options.force);
        if (!force && typeof sessionStorage !== 'undefined') {
            const cached = readStorageJson(sessionStorage, SESSION_CACHE_KEY);
            if (cached && Array.isArray(cached.districts) && cached.ts && (Date.now() - cached.ts) < CACHE_TTL_MS) {
                _configuredDistricts = normalizeDistrictsList(cached.districts);
                return _configuredDistricts.slice();
            }
        }

        const fetchFn = (typeof fetchWithTimeout === 'function')
            ? (url, opts) => fetchWithTimeout(url, opts, 10000)
            : (typeof fetch === 'function' ? fetch : null);

        if (fetchFn) {
            try {
                const token = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_auth_token') : '') || '';
                const role = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : '') || 'admin';
                const url = `/api/district-alerts?role=${encodeURIComponent(role)}${force ? '&force=1' : ''}`;
                const resp = await fetchFn(url, {
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'x-user-role': role
                    }
                });
                if (resp && resp.ok) {
                    const data = await resp.json();
                    if (data && Array.isArray(data.districts)) {
                        const normalized = setConfiguredDistricts(data.districts);
                        if (typeof sessionStorage !== 'undefined') {
                            writeStorageJson(sessionStorage, SESSION_CACHE_KEY, { ts: Date.now(), districts: normalized });
                        }
                        return normalized;
                    }
                }
            } catch (err) {
                console.warn('⚠️ No se pudieron cargar alertas de distritos desde /api/district-alerts:', err);
            }
        }

        if (typeof localStorage !== 'undefined') {
            const backup = readStorageJson(localStorage, CONFIG_BACKUP_STORAGE_KEY);
            if (Array.isArray(backup)) {
                _configuredDistricts = normalizeDistrictsList(backup);
                return _configuredDistricts.slice();
            }
        }

        return _configuredDistricts.slice();
    }

    async function saveConfiguredDistrictsToApi(districts, pin) {
        if (!isAdminUser()) {
            return { success: false, message: 'Solo el perfil PLUZ puede modificar alertas globales.' };
        }
        const fetchFn = (typeof fetch === 'function') ? fetch : null;
        if (!fetchFn) {
            return { success: false, message: 'fetch no disponible' };
        }

        const normalized = normalizeDistrictsList(districts);
        const token = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_auth_token') : '') || '';
        const role = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : '') || 'admin';
        const cleanPin = cleanText(pin);

        const resp = await fetchFn('/api/district-alerts', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
                'x-user-role': role,
                'x-config-pin': cleanPin
            },
            body: JSON.stringify({
                districts: normalized,
                pin: cleanPin
            })
        });

        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data && data.success) {
            const savedList = setConfiguredDistricts(Array.isArray(data.districts) ? data.districts : normalized);
            if (typeof sessionStorage !== 'undefined') {
                writeStorageJson(sessionStorage, SESSION_CACHE_KEY, { ts: Date.now(), districts: savedList });
            }
            return {
                success: true,
                syncedToSheets: Boolean(data.syncedToSheets),
                districts: savedList,
                message: data.message || 'Alertas guardadas correctamente.'
            };
        }

        return {
            success: false,
            message: (data && data.message) || 'No se pudieron guardar las alertas de distritos.'
        };
    }

    function clearDistrictAlertsUi() {
        _lastAlertsState = [];
        if (typeof document === 'undefined') return;
        const container = document.getElementById('districtAlertsStack');
        if (container) {
            container.innerHTML = '';
            container.hidden = true;
        }
    }

    function ensureAlertsStackContainer() {
        if (typeof document === 'undefined' || !document.body) return null;
        let container = document.getElementById('districtAlertsStack');
        if (!container) {
            container = document.createElement('div');
            container.id = 'districtAlertsStack';
            container.className = 'district-alerts-stack';
            container.setAttribute('role', 'region');
            container.setAttribute('aria-label', 'Alertas de nuevos pendientes por distrito');
            container.setAttribute('aria-live', 'polite');
            document.body.appendChild(container);
        }
        return container;
    }

    function escapeHtmlText(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function renderAlertCards(alerts) {
        if (typeof document === 'undefined') return;
        const container = ensureAlertsStackContainer();
        if (!container) return;

        container.innerHTML = '';
        if (!Array.isArray(alerts) || alerts.length === 0) {
            container.hidden = true;
            return;
        }

        container.hidden = false;

        alerts.forEach(alert => {
            const card = document.createElement('div');
            card.className = 'district-alert-card';
            card.dataset.district = alert.districtKey;
            card.dataset.cutId = alert.cutId;
            card.setAttribute('role', 'status');

            const safeDistrict = escapeHtmlText(alert.districtLabel);
            const safeMsg = escapeHtmlText(alert.message);

            card.innerHTML = `
                <div class="district-alert-card-head">
                    <div class="district-alert-card-badge">
                        <span aria-hidden="true">🔔</span>
                        <span>${safeDistrict}</span>
                        <span class="district-alert-count-pill">+${alert.count}</span>
                    </div>
                    <button type="button" class="district-alert-close-btn" title="Cerrar aviso de ${safeDistrict}" aria-label="Cerrar alerta de ${safeDistrict}">✕</button>
                </div>
                <div class="district-alert-card-body">${safeMsg}</div>
                <div class="district-alert-card-actions">
                    <button type="button" class="district-alert-focus-btn">📍 Ver en mapa</button>
                </div>
            `;

            const closeBtn = card.querySelector('.district-alert-close-btn');
            if (closeBtn) {
                closeBtn.addEventListener('click', () => {
                    dismissDistrictForCut(alert.cutId, alert.districtKey);
                    card.remove();
                    if (container.children.length === 0) {
                        container.hidden = true;
                    }
                });
            }

            const focusBtn = card.querySelector('.district-alert-focus-btn');
            if (focusBtn) {
                focusBtn.addEventListener('click', () => {
                    if (typeof window !== 'undefined' && typeof window.focusMapOnDistrictNewTickets === 'function') {
                        window.focusMapOnDistrictNewTickets(alert.tickets, alert.districtLabel);
                    }
                });
            }

            container.appendChild(card);
        });
    }

    function evaluateAndRenderAlerts(records, options = {}) {
        if (!isAdminUser()) {
            clearDistrictAlertsUi();
            return [];
        }

        const configured = options.configuredDistricts
            ? normalizeDistrictsList(options.configuredDistricts)
            : _configuredDistricts;

        const allAlerts = buildDistrictAlerts(records, configured, options);
        if (allAlerts.length === 0) {
            clearDistrictAlertsUi();
            return [];
        }

        const cutId = allAlerts[0].cutId;
        const dismissed = getDismissedDistrictsForCut(cutId);
        const visibleAlerts = allAlerts.filter(a => !dismissed.has(a.districtKey));

        _lastAlertsState = visibleAlerts;
        renderAlertCards(visibleAlerts);
        return visibleAlerts;
    }

    return {
        DISMISSED_STORAGE_KEY,
        CONFIG_BACKUP_STORAGE_KEY,
        normalizeDistrictKey,
        normalizeDistrictLabel,
        normalizeDistrictsList,
        extractTimeHHMM,
        isNewInCut,
        formatDistrictAlertMessage,
        buildDistrictAlerts,
        getDismissedDistrictsForCut,
        dismissDistrictForCut,
        resetSessionDismissals,
        getConfiguredDistricts,
        setConfiguredDistricts,
        loadConfiguredDistrictsFromApi,
        saveConfiguredDistrictsToApi,
        evaluateAndRenderAlerts,
        clearDistrictAlertsUi,
        getLastRenderedAlerts: () => _lastAlertsState.slice()
    };
}));
