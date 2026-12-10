/**
 * OMS DOM & UI Utilities
 * Safe HTML escaping, debouncing, optimized property retrieval with normalization cache,
 * multi-select components, status styling, and UI notifications.
 * UMD / Vanilla friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.DomUtils = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.DomUtils = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    const escapeHtml = (val) => String(val || '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[c]));

    const normKeyCache = new Map();
    function normalizeKey(str) {
        if (!str) return '';
        let cached = normKeyCache.get(str);
        if (cached !== undefined) return cached;
        cached = String(str).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (normKeyCache.size > 3000) normKeyCache.clear();
        normKeyCache.set(str, cached);
        return cached;
    }

    function getProp(obj, ...keys) {
        if (!obj) return 'N/A';
        // 1. Direct fast lookup
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (key !== undefined && key !== null) {
                const val = obj[key];
                if (val !== undefined && val !== null) {
                    const s = String(val).trim();
                    if (s !== '') return s;
                }
            }
        }
        // 2. Normalized fallback
        const objKeys = Object.keys(obj);
        for (let i = 0; i < keys.length; i++) {
            const target = keys[i];
            if (target === undefined || target === null) continue;
            const normTarget = normalizeKey(target);
            const foundKey = objKeys.find(k => normalizeKey(k) === normTarget);
            if (foundKey && obj[foundKey] !== undefined && obj[foundKey] !== null) {
                const s = String(obj[foundKey]).trim();
                if (s !== '') return s;
            }
        }
        return 'N/A';
    }

    function debounce(callback, wait = 120) {
        let timer = null;
        return function debounced(...args) {
            clearTimeout(timer);
            timer = setTimeout(() => callback.apply(this, args), wait);
        };
    }
    const debounceUi = debounce;

    const OMS_STATUS_COLORS = Object.freeze({
        pendiente: '#E63946',
        asignado_fuera: '#FBC140',
        asignado: '#3C5A9F',
        ejecucion: '#6CAB5E',
        ejecutado: '#94A3B8',
        otros: '#C1CBD6'
    });

    const OMS_STATUS_ORDER = Object.freeze({
        pendiente: 0,
        asignado_fuera: 1,
        asignado: 2,
        ejecucion: 3,
        ejecutado: 4,
        otros: 5
    });

    function getOmsStatusClass(status) {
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

    function getOmsStatusColor(status) {
        return OMS_STATUS_COLORS[getOmsStatusClass(status)];
    }

    function sortOmsStatuses(a, b) {
        const rankA = OMS_STATUS_ORDER[getOmsStatusClass(a)] ?? 5;
        const rankB = OMS_STATUS_ORDER[getOmsStatusClass(b)] ?? 5;
        if (rankA !== rankB) return rankA - rankB;
        return String(a || '').localeCompare(String(b || ''), 'es');
    }

    function getEmoji(falla) {
        const f = String(falla || '').trim().toUpperCase();
        if (f.includes("RED SUBTERRANEA") || f.includes("RED SUBTERRÁNEA") || f.includes("CNX SUBTERRANEA") || f.includes("CNX SUBTERRÁNEA") || f.includes("SUBTERRANEA") || f.includes("SUBTERRÁNEA") || f.includes("ORM") || f.includes("OBRA")) return "⛏️";
        if (f.includes("RED AEREA") || f.includes("RED AÉREA") || f.includes("CNX AEREA") || f.includes("CNX AÉREA") || f.includes("LÍNEA AÉREA BT") || f.includes("LINEA AEREA BT")) return "⚡";
        if (f.includes("CNX SUBTERRANEA") || f.includes("CNX SUBTERRÁNEA")) return "🕳️";
        if (f.includes("SUMINISTRO")) return "🏠";
        if (f.includes("FUSIBLE")) return "🔌";
        if (f.includes("POSTE")) return "🪵";
        return "📍";
    }

    function getFaultIconSvg(fallaStr) {
        const f = String(fallaStr || '').trim().toUpperCase();
        if (f.includes("RED SUBTERRANEA") || f.includes("RED SUBTERRÁNEA") || f.includes("CNX SUBTERRANEA") || f.includes("CNX SUBTERRÁNEA") || f.includes("SUBTERRANEA") || f.includes("SUBTERRÁNEA") || f.includes("ORM") || f.includes("OBRA")) {
            return "assets/icons/subterranea.svg?v=20260913-map-legend";
        }
        if (f.includes("RED AEREA") || f.includes("RED AÉREA") || f.includes("CNX AEREA") || f.includes("CNX AÉREA") || f.includes("LÍNEA AÉREA BT") || f.includes("LINEA AEREA BT")) {
            return "assets/icons/red_aerea.svg?v=20260913-map-legend";
        }
        if (f.includes("SUMINISTRO")) {
            return "assets/icons/suministro.svg?v=20260913-map-legend";
        }
        if (f.includes("FUSIBLE")) {
            return "assets/icons/fusible.svg?v=20260913-map-legend";
        }
        if (f.includes("POSTE")) {
            return "assets/icons/poste.svg?v=20260913-map-legend";
        }
        return null;
    }

    function getFaultIconHtml(falla) {
        const svgUrl = getFaultIconSvg(falla);
        if (svgUrl) {
            let alt = "Falla";
            if (svgUrl.includes("subterranea")) alt = "Subterránea / ORM";
            else if (svgUrl.includes("red_aerea")) alt = "Red Aérea";
            else if (svgUrl.includes("suministro")) alt = "Suministro";
            else if (svgUrl.includes("fusible")) alt = "Fusible";
            else if (svgUrl.includes("poste")) alt = "Poste";
            return `<img src="${svgUrl}" alt="${alt}" class="fault-icon-img">`;
        }
        return `<span class="fault-icon-emoji">${getEmoji(falla)}</span>`;
    }

    function matchesMultiSelection(value, selectedValues) {
        const selected = Array.isArray(selectedValues) ? selectedValues : [];
        return selected.length === 0 || selected.includes(String(value || ''));
    }

    function getFacetedFilterValues(records, field, filterFields, selections, excludedId) {
        const available = (records || []).filter(row => Object.entries(filterFields).every(([otherField, controlId]) => {
            return controlId === excludedId || matchesMultiSelection(row[otherField], selections[controlId] || []);
        })).map(row => String(row[field] || '')).filter(Boolean);
        return [...new Set(available)].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    }

    function syncMultiselectAria(btn, menu, isOpen) {
        if (!btn) return;
        const expanded = Boolean(isOpen);
        btn.setAttribute("aria-expanded", String(expanded));
        if (expanded && menu && menu.id) {
            btn.setAttribute("aria-controls", menu.id);
        } else if (typeof btn.removeAttribute === "function") {
            btn.removeAttribute("aria-controls");
        }
    }

    function closeSiblingMultiselectMenus(exceptMenu) {
        if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
        document.querySelectorAll(".multiselect-dropdown-menu.show").forEach(m => {
            if (m === exceptMenu) return;
            m.classList.remove("show");
            const container = m.parentElement || (typeof m.closest === "function" ? m.closest(".custom-multiselect") : null);
            const trigger = container && typeof container.querySelector === "function"
                ? container.querySelector(".multiselect-btn")
                : document.querySelector(`[aria-controls="${m.id}"]`);
            syncMultiselectAria(trigger, m, false);
        });
    }

    // === COMPONENTE MULTI-SELECT CHECKBOX ===
    function initMultiSelect(containerId, titlePrefix, valuesList, onChangeCallback, labelFormatter = value => value, config = {}) {
        if (typeof document === 'undefined') return null;
        const container = document.getElementById(containerId);
        if (!container) return null;
        container.innerHTML = "";
        container.className = "custom-multiselect";

        const isSearchable = Boolean(config && config.searchable);
        const searchPlaceholder = (config && config.searchPlaceholder) ? String(config.searchPlaceholder) : "Buscar...";
        const pinnedTopValues = Array.isArray(config && config.pinnedTopValues)
            ? config.pinnedTopValues.filter(Boolean)
            : [];
        const pinnedTopSet = new Set(pinnedTopValues);
        const pinnedIndependentFromAll = Boolean(config && config.pinnedIndependentFromAll && pinnedTopSet.size > 0);
        const selectAllLabel = (config && config.selectAllLabel) ? String(config.selectAllLabel) : "(Seleccionar todos)";
        const optionLabels = (config && config.optionLabels && typeof config.optionLabels === 'object') ? config.optionLabels : null;
        const formatOptionLabel = (val) => {
            if (optionLabels && Object.prototype.hasOwnProperty.call(optionLabels, val)) {
                return String(optionLabels[val]);
            }
            return labelFormatter(val);
        };

        const resolveSortDias = (typeof root !== 'undefined' && root.sortDias) || (typeof sortDias === 'function' ? sortDias : null);
        const resolveSortIntervals = (typeof root !== 'undefined' && root.sortIntervals) || (typeof sortIntervals === 'function' ? sortIntervals : null);

        const isDiaFilter = titlePrefix === "Día" || titlePrefix === "Dia";
        const sortFn = (titlePrefix === "Intervalo" && resolveSortIntervals) ? resolveSortIntervals 
                     : (isDiaFilter && resolveSortDias ? resolveSortDias 
                     : (a, b) => String(a).localeCompare(String(b), 'es'));
        let initialOptions = [...new Set(valuesList)].filter(Boolean).sort(sortFn);
        let options = [...initialOptions];
        let selectedVals = new Set(options);
        let intendedSelectedVals = new Set(options);
        let isAllSelectedState = true;

        const btn = document.createElement("button");
        btn.className = "multiselect-btn";
        btn.type = "button";
        btn.setAttribute("aria-expanded", "false");

        const menu = document.createElement("div");
        menu.className = "multiselect-dropdown-menu";
        menu.id = `${containerId}Menu`;
        menu.setAttribute("role", "group");
        menu.setAttribute("aria-label", `Opciones de ${titlePrefix}`);

        menu.addEventListener("click", (e) => {
            e.stopPropagation();
        });

        function updateBtnLabel() {
            if (options.length === 0) {
                btn.innerText = `${titlePrefix}: (Sin datos)`;
            } else if (isAllSelectedState || selectedVals.size === options.length) {
                btn.innerText = `${titlePrefix}: Todos (${options.length})`;
            } else if (selectedVals.size === 0) {
                btn.innerText = `${titlePrefix}: 0 selec.`;
            } else if (selectedVals.size === 1) {
                btn.innerText = `${titlePrefix}: ${formatOptionLabel(Array.from(selectedVals)[0])}`;
            } else {
                btn.innerText = `${titlePrefix}: ${selectedVals.size} selec.`;
            }
        }

        let searchInput = null;
        if (isSearchable) {
            const searchBox = document.createElement("div");
            searchBox.className = "multiselect-search-box";
            searchInput = document.createElement("input");
            searchInput.type = "search";
            searchInput.className = "multiselect-search-input";
            searchInput.placeholder = searchPlaceholder;
            searchInput.setAttribute("aria-label", searchPlaceholder);
            searchInput.setAttribute("autocomplete", "off");
            searchBox.appendChild(searchInput);
            menu.appendChild(searchBox);
        }

        let pinnedOptionList = null;
        let pinnedDivider = null;
        if (pinnedTopSet.size > 0) {
            pinnedOptionList = document.createElement("div");
            pinnedOptionList.className = "multiselect-pinned-list";
            menu.appendChild(pinnedOptionList);
            pinnedDivider = document.createElement("div");
            pinnedDivider.className = "multiselect-divider";
            menu.appendChild(pinnedDivider);
        }

        const allItem = document.createElement("label");
        allItem.className = "multiselect-item";
        allItem.style.fontWeight = "bold";
        const allCb = document.createElement("input");
        allCb.type = "checkbox";
        allCb.checked = true;
        allItem.appendChild(allCb);
        allItem.appendChild(document.createTextNode(selectAllLabel));
        menu.appendChild(allItem);

        const divider = document.createElement("div");
        divider.className = "multiselect-divider";
        menu.appendChild(divider);

        const optionList = document.createElement("div");
        menu.appendChild(optionList);
        let optionItems = [];

        function getNormalizedQuery() {
            return searchInput ? normalizeKey(searchInput.value) : '';
        }

        function getAllControlledItems() {
            return pinnedIndependentFromAll
                ? optionItems.filter(entry => !entry.isPinned)
                : optionItems;
        }

        function syncAllCheckbox() {
            const query = getNormalizedQuery();
            const controlled = getAllControlledItems();
            if (query) {
                const visible = controlled.filter(entry => entry.item.style.display !== 'none');
                allCb.checked = visible.length > 0 && visible.every(entry => entry.cb.checked);
            } else if (pinnedIndependentFromAll) {
                allCb.checked = controlled.length > 0 && controlled.every(entry => entry.cb.checked);
            } else {
                allCb.checked = isAllSelectedState || (options.length > 0 && selectedVals.size === options.length);
            }
        }

        function applySearchFilter() {
            const query = getNormalizedQuery();
            optionItems.forEach(entry => {
                if (entry.isPinned) {
                    entry.item.style.display = '';
                    return;
                }
                entry.item.style.display = (!query || entry.searchKey.includes(query)) ? '' : 'none';
            });
            syncAllCheckbox();
        }

        function clearSearch() {
            if (searchInput && searchInput.value !== '') {
                searchInput.value = '';
            }
            applySearchFilter();
        }

        if (searchInput) {
            searchInput.addEventListener("input", () => {
                applySearchFilter();
            });
            searchInput.addEventListener("keydown", (event) => {
                if (event.key === "Escape" && searchInput.value) {
                    event.stopPropagation();
                    clearSearch();
                }
            });
        }

        function renderOptions() {
            if (pinnedOptionList) pinnedOptionList.innerHTML = "";
            optionList.innerHTML = "";
            const pinnedVals = pinnedTopValues.filter(v => options.includes(v));
            const regularVals = options.filter(v => !pinnedTopSet.has(v));
            const orderedVals = pinnedVals.concat(regularVals);

            if (pinnedOptionList && pinnedDivider) {
                const hasPinned = pinnedVals.length > 0;
                pinnedOptionList.style.display = hasPinned ? '' : 'none';
                pinnedDivider.style.display = hasPinned ? '' : 'none';
            }

            optionItems = orderedVals.map(val => {
                const isPinned = pinnedTopSet.has(val);
                const item = document.createElement("label");
                item.className = isPinned ? "multiselect-item multiselect-item--pinned" : "multiselect-item";
                const cb = document.createElement("input");
                cb.type = "checkbox";
                cb.value = val;
                cb.checked = selectedVals.has(val);
                const labelText = formatOptionLabel(val);
                cb.addEventListener("change", () => {
                    if (cb.checked) {
                        selectedVals.add(val);
                        intendedSelectedVals.add(val);
                    } else {
                        selectedVals.delete(val);
                        intendedSelectedVals.delete(val);
                    }
                    isAllSelectedState = options.length > 0 && selectedVals.size === options.length;
                    syncAllCheckbox();
                    updateBtnLabel();
                    onChangeCallback(Array.from(selectedVals));
                });
                item.appendChild(cb);
                item.appendChild(document.createTextNode(labelText));
                if (isPinned && pinnedOptionList) {
                    pinnedOptionList.appendChild(item);
                } else {
                    optionList.appendChild(item);
                }
                return {
                    item,
                    cb,
                    val,
                    isPinned,
                    searchKey: normalizeKey(`${labelText} ${val}`)
                };
            });
            applySearchFilter();
            updateBtnLabel();
        }

        allCb.addEventListener("change", () => {
            const checkAll = allCb.checked;
            const query = getNormalizedQuery();
            const controlled = getAllControlledItems();
            if (query) {
                const visible = controlled.filter(entry => entry.item.style.display !== 'none');
                visible.forEach(entry => {
                    entry.cb.checked = checkAll;
                    if (checkAll) {
                        selectedVals.add(entry.val);
                        intendedSelectedVals.add(entry.val);
                    } else {
                        selectedVals.delete(entry.val);
                        intendedSelectedVals.delete(entry.val);
                    }
                });
                isAllSelectedState = options.length > 0 && selectedVals.size === options.length;
            } else if (pinnedIndependentFromAll) {
                controlled.forEach(entry => {
                    entry.cb.checked = checkAll;
                    if (checkAll) {
                        selectedVals.add(entry.val);
                        intendedSelectedVals.add(entry.val);
                    } else {
                        selectedVals.delete(entry.val);
                        intendedSelectedVals.delete(entry.val);
                    }
                });
                isAllSelectedState = options.length > 0 && selectedVals.size === options.length;
            } else {
                selectedVals.clear();
                intendedSelectedVals.clear();
                isAllSelectedState = checkAll;
                optionItems.forEach(entry => {
                    entry.cb.checked = checkAll;
                    if (checkAll) {
                        selectedVals.add(entry.val);
                        intendedSelectedVals.add(entry.val);
                    }
                });
            }
            updateBtnLabel();
            onChangeCallback(Array.from(selectedVals));
        });

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            closeSiblingMultiselectMenus(menu);
            menu.classList.toggle("show");
            const isOpen = menu.classList.contains("show");
            syncMultiselectAria(btn, menu, isOpen);
            if (searchInput) {
                if (isOpen) {
                    setTimeout(() => searchInput.focus(), 0);
                } else {
                    clearSearch();
                }
            }
        });

        menu.addEventListener("keydown", event => {
            if (event.key !== "Escape") return;
            menu.classList.remove("show");
            syncMultiselectAria(btn, menu, false);
            if (searchInput) clearSearch();
            btn.focus();
        });

        container.appendChild(btn);
        container.appendChild(menu);
        renderOptions();

        return {
            getSelected: () => Array.from(selectedVals),
            isAllSelected: () => isAllSelectedState || (options.length > 0 && selectedVals.size === options.length),
            reset: () => {
                if (searchInput) searchInput.value = '';
                options = [...initialOptions];
                selectedVals = new Set(options);
                intendedSelectedVals = new Set(options);
                isAllSelectedState = true;
                allCb.checked = true;
                renderOptions();
            },
            setSelected: (newSelectedVals, triggerChange = true) => {
                const list = Array.isArray(newSelectedVals) ? newSelectedVals : [newSelectedVals];
                selectedVals = new Set(list.filter(v => options.includes(v)));
                intendedSelectedVals = new Set(selectedVals);
                isAllSelectedState = options.length > 0 && selectedVals.size === options.length;
                optionItems.forEach(entry => {
                    entry.cb.checked = selectedVals.has(entry.val);
                });
                syncAllCheckbox();
                updateBtnLabel();
                if (triggerChange && typeof onChangeCallback === 'function') {
                    onChangeCallback(Array.from(selectedVals));
                }
            },
            setOptions: nextValues => {
                const nextList = [...new Set(nextValues || [])].filter(Boolean).sort(sortFn);
                options = nextList;
                if (isAllSelectedState) {
                    selectedVals = new Set(options);
                    intendedSelectedVals = new Set(options);
                } else {
                    selectedVals = new Set([...intendedSelectedVals].filter(value => options.includes(value)));
                }
                renderOptions();
            },
            setBaseOptions: baseValues => {
                initialOptions = [...new Set(baseValues || [])].filter(Boolean).sort(sortFn);
            }
        };
    }

    function showAppNotification(message, type = 'info', duration = 4000) {
        if (typeof document === 'undefined') return;
        let toast = document.getElementById('appNotificationToast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'appNotificationToast';
            toast.className = 'app-notification-toast';
            document.body.appendChild(toast);
        }
        const icon = type === 'warning' ? '⚠️' : (type === 'success' ? '✅' : 'ℹ️');
        toast.innerHTML = `
            <span class="app-toast-icon">${icon}</span>
            <div class="app-toast-message">${escapeHtml(message)}</div>
            <button type="button" class="app-toast-close" onclick="this.parentElement.classList.remove('open')">✕</button>
        `;
        toast.classList.remove('open');
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
                toast.classList.add('open');
            });
        } else {
            toast.classList.add('open');
        }
        const targetWin = typeof window !== 'undefined' ? window : root;
        if (targetWin._appNotificationTimer) clearTimeout(targetWin._appNotificationTimer);
        targetWin._appNotificationTimer = setTimeout(() => {
            toast.classList.remove('open');
        }, duration);
    }

    return {
        escapeHtml,
        normalizeKey,
        getProp,
        debounce,
        debounceUi,
        OMS_STATUS_COLORS,
        OMS_STATUS_ORDER,
        getOmsStatusClass,
        getOmsStatusColor,
        sortOmsStatuses,
        getEmoji,
        getFaultIconSvg,
        getFaultIconHtml,
        matchesMultiSelection,
        getFacetedFilterValues,
        syncMultiselectAria,
        closeSiblingMultiselectMenus,
        initMultiSelect,
        showAppNotification
    };
}));
