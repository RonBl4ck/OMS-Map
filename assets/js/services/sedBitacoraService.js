/**
 * SED Bitácora Service - Bitácora Permanente por SED (Supervisión PLUZ)
 * Almacena, indexa y sincroniza observaciones técnicas acumulativas por código de SED
 * contra /api/sed-bitacora (Google Sheets pestaña BITACORA_SED + respaldo local).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.SedBitacoraService = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.SedBitacoraService = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {

    const STORAGE_KEY = 'oms_bitacora_sed_script_url';
    const SESSION_CACHE_KEY = 'oms_sed_bitacora_cache_v1';
    const SESSION_CACHE_TTL_MS = 15 * 60 * 1000;

    let entriesBySed = new Map();
    let allEntries = [];
    let isLoaded = false;
    let lastSource = '';
    let inFlightLoadPromise = null;

    function getSessionStorageSafe() {
        try {
            if (typeof sessionStorage !== 'undefined' && sessionStorage) return sessionStorage;
            if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
        } catch (_) {}
        return null;
    }

    function persistBitacoraSessionCache(entries, source, customUrl) {
        const storage = getSessionStorageSafe();
        if (!storage) return;
        try {
            storage.setItem(SESSION_CACHE_KEY, JSON.stringify({
                ts: Date.now(),
                source: source || 'sheets',
                customUrl: String(customUrl || ''),
                entries: Array.isArray(entries) ? entries : []
            }));
        } catch (_) {}
    }

    function readBitacoraSessionCache(customUrl) {
        const storage = getSessionStorageSafe();
        if (!storage) return null;
        try {
            const raw = storage.getItem(SESSION_CACHE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (
                !parsed ||
                typeof parsed.ts !== 'number' ||
                (Date.now() - parsed.ts) > SESSION_CACHE_TTL_MS ||
                String(parsed.customUrl || '') !== String(customUrl || '') ||
                !Array.isArray(parsed.entries)
            ) {
                return null;
            }
            return parsed;
        } catch (_) {
            return null;
        }
    }

    /**
     * Normaliza un código de SED removiendo prefijos "SED", espacios y valores vacíos/placeholder.
     */
    function normalizeBitacoraSed(sed) {
        if (sed === null || sed === undefined) return '';
        const raw = String(sed).trim();
        if (!raw) return '';
        if (/^(n\/?a|--|-|null|undefined|sin\s+sed)$/i.test(raw)) return '';

        const cleaned = raw
            .replace(/^sed[\s:\-_#.]*/i, '')
            .replace(/\s+/g, '')
            .toUpperCase();

        if (!cleaned || /^(N\/?A|--|-|NULL|UNDEFINED)$/.test(cleaned)) return '';
        return cleaned;
    }

    /**
     * Convierte una cadena de fecha a milisegundos para ordenamiento cronológico descendente.
     */
    function parseBitacoraTimestamp(fecha) {
        if (!fecha) return 0;
        const str = String(fecha).trim();
        if (!str) return 0;

        // YYYY-MM-DD HH:MM(:SS)?
        const ymd = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (ymd) {
            const yyyy = parseInt(ymd[1], 10);
            const mm = parseInt(ymd[2], 10) - 1;
            const dd = parseInt(ymd[3], 10);
            const hh = parseInt(ymd[4] || '0', 10);
            const mi = parseInt(ymd[5] || '0', 10);
            const ss = parseInt(ymd[6] || '0', 10);
            return Date.UTC(yyyy, mm, dd, hh, mi, ss);
        }

        // DD/MM/YYYY HH:MM(:SS)?
        const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (dmy) {
            const dd = parseInt(dmy[1], 10);
            const mm = parseInt(dmy[2], 10) - 1;
            const yyyy = parseInt(dmy[3], 10);
            const hh = parseInt(dmy[4] || '0', 10);
            const mi = parseInt(dmy[5] || '0', 10);
            const ss = parseInt(dmy[6] || '0', 10);
            return Date.UTC(yyyy, mm, dd, hh, mi, ss);
        }

        const parsed = Date.parse(str);
        return Number.isNaN(parsed) ? 0 : parsed;
    }

    function compareEntriesDesc(a, b) {
        const ta = parseBitacoraTimestamp(a && a.fecha);
        const tb = parseBitacoraTimestamp(b && b.fecha);
        if (tb !== ta) return tb - ta;
        const fa = String((a && a.fecha) || '');
        const fb = String((b && b.fecha) || '');
        if (fb !== fa) return fb.localeCompare(fa);
        return 0;
    }

    function normalizeEntry(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const sed = normalizeBitacoraSed(raw.sed || raw.SED);
        if (!sed) return null;

        const tipoFallaRaw = raw.tipoFalla !== undefined ? raw.tipoFalla : raw.Tipo_Falla;
        const tipoFalla = Array.isArray(tipoFallaRaw)
            ? tipoFallaRaw.map(x => String(x || '').trim().toUpperCase()).filter(Boolean).join(', ')
            : String(tipoFallaRaw || '').trim().toUpperCase();

        return {
            fecha: String(raw.fecha || raw.Fecha_Hora || '').trim(),
            sed: sed,
            alimentador: String(raw.alimentador || raw.Alimentador || '').trim().toUpperCase(),
            ticket: String(raw.ticket || raw.Ticket || '').trim(),
            llave: String(raw.llave || raw.Llave || '').trim().toUpperCase(),
            tipoFalla: tipoFalla,
            descripcion: String(raw.descripcion || raw.Descripcion || '').trim(),
            usuario: String(raw.usuario || raw.Usuario || 'PLUZ').trim() || 'PLUZ'
        };
    }

    /**
     * Reemplaza e indexa en memoria todos los registros de la bitácora por SED normalizada,
     * ordenando cada lista de más reciente a más antiguo por fecha.
     */
    function setSedBitacoraEntries(entries, source) {
        entriesBySed = new Map();
        const normalizedAll = [];

        if (Array.isArray(entries)) {
            for (let i = 0; i < entries.length; i++) {
                const item = normalizeEntry(entries[i]);
                if (!item) continue;
                normalizedAll.push(item);
                if (!entriesBySed.has(item.sed)) {
                    entriesBySed.set(item.sed, []);
                }
                entriesBySed.get(item.sed).push(item);
            }
        }

        normalizedAll.sort(compareEntriesDesc);
        entriesBySed.forEach((list) => {
            list.sort(compareEntriesDesc);
        });

        allEntries = normalizedAll;
        isLoaded = true;
        if (source === 'sheets' || source === 'local' || source === '') {
            lastSource = source;
        }
    }

    /**
     * Devuelve los registros de bitácora de una SED ordenados de más reciente a más antiguo.
     */
    function getSedBitacoraForSed(sed) {
        const norm = normalizeBitacoraSed(sed);
        if (!norm) return [];
        const list = entriesBySed.get(norm);
        return list ? list.slice() : [];
    }

    /**
     * Devuelve la cantidad exacta de registros en bitácora para una SED (0 si no hay registros).
     */
    function getSedBitacoraCount(sed) {
        const norm = normalizeBitacoraSed(sed);
        if (!norm) return 0;
        const list = entriesBySed.get(norm);
        return list ? list.length : 0;
    }

    /**
     * Devuelve una copia de todos los registros de la bitácora ordenados de más reciente a más antiguo.
     */
    function getAllSedBitacoraEntries() {
        return allEntries.slice().sort(compareEntriesDesc);
    }

    /**
     * Agrupa todos los registros de la bitácora por SED normalizada, ordenando entradas internas
     * y grupos de más reciente a más antiguo por fecha de último registro.
     */
    function getSedBitacoraGroupedBySed() {
        const groups = [];
        entriesBySed.forEach((list, sed) => {
            if (!Array.isArray(list) || list.length === 0) return;
            const entries = list.slice().sort(compareEntriesDesc);
            const latest = entries[0];

            let alimentador = '';
            const tiposSet = new Set();

            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                if (!entry) continue;
                if (!alimentador && entry.alimentador) {
                    const al = String(entry.alimentador).trim();
                    if (al) alimentador = al;
                }
                const rawTipo = String(entry.tipoFalla || '');
                if (rawTipo) {
                    const parts = rawTipo.split(',');
                    for (let j = 0; j < parts.length; j++) {
                        const token = parts[j].trim().toUpperCase();
                        if (token) tiposSet.add(token);
                    }
                }
            }

            groups.push({
                sed: sed,
                alimentador: alimentador,
                count: entries.length,
                latest: latest,
                entries: entries,
                tiposFalla: Array.from(tiposSet)
            });
        });

        groups.sort((a, b) => {
            const cmp = compareEntriesDesc(a.latest, b.latest);
            if (cmp !== 0) return cmp;
            return String(a.sed || '').localeCompare(String(b.sed || ''));
        });

        return groups;
    }

    /**
     * Inserta un nuevo registro en memoria sin borrar los anteriores,
     * manteniendo el orden de más reciente a más antiguo.
     */
    function appendSedBitacoraLocal(entry) {
        const item = normalizeEntry(entry);
        if (!item) return null;

        allEntries.unshift(item);
        allEntries.sort(compareEntriesDesc);

        if (!entriesBySed.has(item.sed)) {
            entriesBySed.set(item.sed, []);
        }
        const sedList = entriesBySed.get(item.sed);
        sedList.unshift(item);
        sedList.sort(compareEntriesDesc);

        isLoaded = true;
        persistBitacoraSessionCache(allEntries, lastSource || 'sheets', getCustomBitacoraScriptUrl());
        return item;
    }

    /**
     * Lee la URL personalizada del Apps Script de Bitácora SED desde localStorage (seguro en Node).
     */
    function getCustomBitacoraScriptUrl() {
        try {
            if (typeof localStorage === 'undefined' || !localStorage) return '';
            return String(localStorage.getItem(STORAGE_KEY) || '').trim();
        } catch (_) {
            return '';
        }
    }

    /**
     * Guarda o limpia la URL personalizada del Apps Script de Bitácora SED en localStorage (seguro en Node).
     */
    function setCustomBitacoraScriptUrl(url) {
        try {
            if (typeof localStorage === 'undefined' || !localStorage) return;
            const cleaned = String(url || '').trim();
            if (cleaned) {
                localStorage.setItem(STORAGE_KEY, cleaned);
            } else {
                localStorage.removeItem(STORAGE_KEY);
            }
        } catch (_) {
            // Ignorar errores de almacenamiento en entornos restringidos
        }
    }

    function getAuthContext() {
        let token = '';
        let role = 'admin';
        try {
            if (typeof sessionStorage !== 'undefined' && sessionStorage) {
                token = String(sessionStorage.getItem('oms_auth_token') || '').trim();
                role = String(sessionStorage.getItem('oms_user_role') || 'admin').trim() || 'admin';
            }
        } catch (_) {
            // Fallback seguro
        }
        return { token, role };
    }

    /**
     * Carga la bitácora completa de SEDs desde GET /api/sed-bitacora?role=admin.
     */
    async function loadSedBitacoraFromApi(force = false) {
        if (isLoaded && !force) {
            return allEntries.slice();
        }

        const customUrl = getCustomBitacoraScriptUrl();
        if (!force) {
            const cached = readBitacoraSessionCache(customUrl);
            if (cached) {
                setSedBitacoraEntries(cached.entries, cached.source || 'sheets');
                return allEntries.slice();
            }
        }

        if (typeof fetch !== 'function') {
            return allEntries.slice();
        }

        if (inFlightLoadPromise && !force) {
            return inFlightLoadPromise;
        }

        const { token, role } = getAuthContext();
        let url = `/api/sed-bitacora?role=${encodeURIComponent(role || 'admin')}`;
        if (customUrl) {
            url += `&scriptUrl=${encodeURIComponent(customUrl)}`;
        }
        if (force) {
            url += '&force=1';
        }

        const headers = {
            'Authorization': `Bearer ${token}`,
            'X-User-Role': role || 'admin'
        };

        const runFetch = (async () => {
            try {
                const resp = await fetch(url, {
                    method: 'GET',
                    headers
                });
                if (!resp || !resp.ok) {
                    return allEntries.slice();
                }
                const data = await resp.json();
                if (data && Array.isArray(data.entries)) {
                    const source = data.source === 'local' ? 'local' : 'sheets';
                    setSedBitacoraEntries(data.entries, source);
                    persistBitacoraSessionCache(allEntries, source, customUrl);
                    return allEntries.slice();
                }
            } catch (err) {
                console.warn('⚠️ Error cargando Bitácora SED desde /api/sed-bitacora:', err);
            } finally {
                if (inFlightLoadPromise === runFetch) {
                    inFlightLoadPromise = null;
                }
            }
            return allEntries.slice();
        })();

        if (!force) {
            inFlightLoadPromise = runFetch;
        }
        return runFetch;
    }

    /**
     * Guarda una nueva observación en POST /api/sed-bitacora y actualiza el store local.
     */
    async function saveSedBitacoraEntry({ sed, alimentador, ticket, llave, tipoFalla, descripcion } = {}) {
        const normSed = normalizeBitacoraSed(sed);
        const { token, role } = getAuthContext();
        const customUrl = getCustomBitacoraScriptUrl();

        const payload = {
            sed: normSed,
            alimentador: String(alimentador || '').trim().toUpperCase(),
            ticket: String(ticket || '').trim(),
            llave: String(llave || '').trim().toUpperCase(),
            tipoFalla: Array.isArray(tipoFalla)
                ? tipoFalla.map(x => String(x || '').trim().toUpperCase()).filter(Boolean)
                : String(tipoFalla || '').trim().toUpperCase(),
            descripcion: String(descripcion || '').trim(),
            role: role || 'admin'
        };

        if (customUrl) {
            payload.scriptUrl = customUrl;
        }

        const resp = await fetch('/api/sed-bitacora', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
                'X-User-Role': role || 'admin'
            },
            body: JSON.stringify(payload)
        });

        const data = await resp.json();

        if (resp.ok && data && data.success) {
            const source = data.syncedToSheets ? 'sheets' : 'local';
            if (Array.isArray(data.entries) && data.entries.length > 0) {
                setSedBitacoraEntries(data.entries, source);
                persistBitacoraSessionCache(allEntries, source, customUrl);
            } else if (data.entry) {
                appendSedBitacoraLocal(data.entry);
                lastSource = source;
                persistBitacoraSessionCache(allEntries, source, customUrl);
            }
        }

        return data;
    }

    function isSedBitacoraLoaded() {
        return isLoaded;
    }

    function getSedBitacoraStatus() {
        return {
            loaded: isLoaded,
            source: lastSource,
            totalEntries: allEntries.length,
            customUrl: getCustomBitacoraScriptUrl()
        };
    }

    return {
        STORAGE_KEY,
        normalizeBitacoraSed,
        setSedBitacoraEntries,
        getSedBitacoraForSed,
        getSedBitacoraCount,
        getAllSedBitacoraEntries,
        getSedBitacoraGroupedBySed,
        appendSedBitacoraLocal,
        getCustomBitacoraScriptUrl,
        setCustomBitacoraScriptUrl,
        loadSedBitacoraFromApi,
        saveSedBitacoraEntry,
        isSedBitacoraLoaded,
        getSedBitacoraStatus
    };
}));
