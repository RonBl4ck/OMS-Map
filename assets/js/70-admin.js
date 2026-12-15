        // Lógica para Desbloqueo y Gestión Dinámica de Accesos (PIN Maestro)
        let currentAdminPin = "";
        let currentAdminUsers = [];
        let knownContractors = ['ALFACO', 'COBRA', 'DOMINION', 'INMEL', 'LARI', 'PA'];

        function syncKnownContractors(users = []) {
            const set = new Set(knownContractors.map(c => String(c || '').trim().toUpperCase()).filter(Boolean));
            const addFromRaw = (raw) => {
                if (!raw) return;
                String(raw).split(',').forEach(part => {
                    const clean = part.trim().toUpperCase();
                    if (clean && clean !== '*' && clean !== 'N/A' && clean !== 'SIN ASIGNAR') {
                        set.add(clean);
                    }
                });
            };

            if (Array.isArray(users)) {
                users.forEach(u => addFromRaw(u && u.contractor));
            }
            if (typeof window !== 'undefined') {
                const sources = [window.tdOmsRecords, window.mapLocations];
                sources.forEach(list => {
                    if (Array.isArray(list)) {
                        list.forEach(r => {
                            if (r && typeof r === 'object') {
                                addFromRaw(r.Contratista || r.contratista || r.empresa || r.EMPRESA);
                            }
                        });
                    }
                });
            }
            knownContractors = Array.from(set).sort();
        }

        function collectCurrentAdminTableRows() {
            const rows = document.querySelectorAll("#tbodyUsersConfig tr.user-config-row");
            const collected = [];
            rows.forEach(tr => {
                const user = tr.querySelector(".cfg-u-user")?.value.trim().toUpperCase() || "";
                const password = tr.querySelector(".cfg-u-pass")?.value.trim() || "";
                const contractor = tr.querySelector(".cfg-u-contractor")?.value.trim() || "";
                const role = tr.querySelector(".cfg-u-role")?.value || (user === 'PLUZ' ? 'admin' : 'contractor');
                const estado = tr.querySelector(".cfg-u-estado")?.value || 'activo';
                const isNew = tr.dataset.isNew === '1';
                collected.push({ user, password, contractor, role, estado, _isNew: isNew });
            });
            return collected;
        }

        function initConfigSecurity() {
            const pinModal = document.getElementById("configPinModalOverlay");
            const pinInput = document.getElementById("configPinInput");
            const btnSubmit = document.getElementById("btnSubmitConfigPin");
            const btnCancel = document.getElementById("btnCancelConfigPin");
            const pinErrMsg = document.getElementById("configPinErrMsg");
            const adminModal = document.getElementById("configAdminModalOverlay");
            const btnCloseAdmin = document.getElementById("btnCloseConfigAdmin");
            const btnSaveUsers = document.getElementById("btnSaveUsersConfig");
            const btnAddProfile = document.getElementById("btnAddNewUserProfile");
            const btnAddContractor = document.getElementById("btnAddNewContractorOption");
            const inputNewContractor = document.getElementById("inputNewContractorName");

            const closePinModal = (restoreFocus = true) => {
                if (!pinModal) return;
                pinModal.style.display = "none";
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(pinModal, { restoreFocus });
                }
            };

            const closeAdminModal = () => {
                if (!adminModal) return;
                adminModal.style.display = "none";
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(adminModal);
                }
            };

            if (btnCancel && pinModal) {
                btnCancel.onclick = () => closePinModal(true);
            }

            if (btnCloseAdmin && adminModal) {
                btnCloseAdmin.onclick = closeAdminModal;
            }

            if (btnAddProfile) {
                btnAddProfile.onclick = () => {
                    const tbody = document.getElementById("tbodyUsersConfig");
                    if (tbody && !tbody.querySelector("tr.user-config-row")) {
                        tbody.innerHTML = "";
                    }
                    addUserRow({ user: '', password: '', contractor: 'COBRA', role: 'contractor', estado: 'activo' }, true);
                };
            }

            if (btnAddContractor) {
                btnAddContractor.onclick = () => {
                    const rawName = inputNewContractor ? inputNewContractor.value.trim().toUpperCase() : "";
                    if (!rawName || rawName === '*') {
                        showConfigAlert("⚠️ Ingresa un nombre válido para la nueva contrata.", "error");
                        return;
                    }
                    if (!knownContractors.includes(rawName)) {
                        knownContractors.push(rawName);
                        knownContractors.sort();
                    }
                    if (inputNewContractor) inputNewContractor.value = "";
                    const currentRows = collectCurrentAdminTableRows();
                    renderAdminUsersTable(currentRows);
                    showConfigAlert(`✅ Contrata "${rawName}" agregada al catálogo.`, "success");
                };
            }

            async function submitPin() {
                const pinVal = pinInput ? pinInput.value.trim() : "";
                if (!pinVal) return;

                if (btnSubmit) {
                    btnSubmit.innerText = "Verificando...";
                    btnSubmit.disabled = true;
                }

                try {
                    const resp = await fetch('/api/get-users-admin', {
                        method: 'POST',
                        headers: { 
                            'Content-Type': 'application/json',
                            'x-config-pin': pinVal
                        },
                        body: JSON.stringify({ pin: pinVal })
                    });
                    const data = await resp.json();

                    if (resp.ok && data.success && Array.isArray(data.users)) {
                        currentAdminPin = pinVal;
                        closePinModal(false);
                        if (adminModal) {
                            adminModal.style.display = "block";
                            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                                ModalA11y.openModal(adminModal, {
                                    role: 'dialog',
                                    trigger: document.getElementById('btnOpenConfig'),
                                    initialFocus: btnCloseAdmin,
                                    onClose: closeAdminModal
                                });
                            }
                        }
                        currentAdminUsers = data.users;
                        syncKnownContractors(currentAdminUsers);
                        renderAdminUsersTable(currentAdminUsers);
                        loadDistrictAlertsAdminPanel();
                    } else {
                        if (pinErrMsg) {
                            pinErrMsg.innerText = "❌ " + (data.message || "Clave incorrecta");
                            pinErrMsg.style.display = "block";
                        }
                        if (pinInput) {
                            pinInput.value = "";
                            pinInput.focus();
                        }
                    }
                } catch (e) {
                    if (pinErrMsg) {
                        pinErrMsg.innerText = "❌ Error de conexión";
                        pinErrMsg.style.display = "block";
                    }
                } finally {
                    if (btnSubmit) {
                        btnSubmit.innerText = "Desbloquear";
                        btnSubmit.disabled = false;
                    }
                }
            }

            const pinForm = document.getElementById("configPinForm");
            if (pinForm) {
                pinForm.onsubmit = (e) => {
                    e.preventDefault();
                    submitPin();
                };
            }
            if (btnSubmit) {
                btnSubmit.onclick = (e) => {
                    e.preventDefault();
                    submitPin();
                };
            }
            if (pinInput) {
                pinInput.onkeydown = (e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        submitPin();
                    }
                };
            }

            if (btnSaveUsers) {
                btnSaveUsers.onclick = saveAdminUsers;
            }

            initDistrictAlertsAdminControls();
        }

        async function loadAdminUsers(pin) {
            const tbody = document.getElementById("tbodyUsersConfig");
            if (!tbody) return;
            tbody.innerHTML = `<tr><td colspan="6" class="admin-table-state">⏳ Cargando usuarios desde Google Sheets...</td></tr>`;

            try {
                const resp = await fetch('/api/get-users-admin', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'x-config-pin': pin
                    },
                    body: JSON.stringify({ pin: pin })
                });
                const data = await resp.json();

                if (resp.ok && data.success && Array.isArray(data.users)) {
                    currentAdminUsers = data.users;
                    syncKnownContractors(currentAdminUsers);
                    renderAdminUsersTable(currentAdminUsers);
                } else {
                    tbody.innerHTML = `<tr><td colspan="6" class="admin-table-state admin-table-state--error">❌ No se pudieron cargar los usuarios: ${data.message || 'Error'}</td></tr>`;
                }
            } catch (err) {
                tbody.innerHTML = `<tr><td colspan="6" class="admin-table-state admin-table-state--error">❌ Error de conexión al consultar usuarios</td></tr>`;
            }
        }

        function renderAdminUsersTable(users) {
            const tbody = document.getElementById("tbodyUsersConfig");
            if (!tbody) return;
            tbody.innerHTML = "";

            if (!users || users.length === 0) {
                tbody.innerHTML = `<tr><td colspan="6" class="admin-table-state">No hay usuarios disponibles.</td></tr>`;
                return;
            }

            syncKnownContractors(users);
            users.forEach((u) => {
                addUserRow(u, Boolean(u && u._isNew));
            });
        }

        function addUserRow(u, isNew = false) {
            const tbody = document.getElementById("tbodyUsersConfig");
            if (!tbody) return;

            const tr = document.createElement("tr");
            tr.className = "user-config-row";
            if (isNew) tr.dataset.isNew = "1";

            const userStr = String(u.user || '').trim().toUpperCase();
            const isPluz = !isNew && userStr === 'PLUZ';
            if (isPluz) tr.classList.add("admin-row-pluz");

            const rawRole = String(u.role || (userStr === 'PLUZ' ? 'admin' : 'contractor')).trim().toLowerCase();
            const roleVal = isPluz ? 'admin' : (rawRole === 'admin' ? 'admin' : (rawRole === 'oca' ? 'oca' : 'contractor'));
            const canSeeAllContractors = roleVal === 'admin' || roleVal === 'oca';
            const contractorRaw = String(u.contractor !== undefined ? u.contractor : ((isPluz || roleVal === 'oca') ? '*' : userStr)).trim();
            const isAllSelected = contractorRaw === '*' && canSeeAllContractors;
            const selectedSet = new Set(
                isAllSelected
                    ? []
                    : contractorRaw.split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
            );
            const normalizedHiddenVal = isAllSelected ? '*' : Array.from(selectedSet).join(',');
            const isInactive = (u.estado || '').toLowerCase() === 'inactivo';

            const userCellHtml = isPluz
                ? `<span class="admin-pluz-tag">PLUZ</span><input type="hidden" class="cfg-u-user" value="PLUZ">`
                : `<input type="text" class="cfg-u-user ops-input ops-input--compact admin-input-user" value="${escapeHtml(userStr)}" placeholder="EJ. SUPERVISOR_SUR">`;

            const contractorChipsHtml = knownContractors.map(c => {
                const checked = !isAllSelected && selectedSet.has(c) ? 'checked' : '';
                const disabled = isPluz ? 'disabled' : '';
                const disabledCls = isPluz ? ' is-disabled' : '';
                return `
                    <label class="admin-contractor-chip${disabledCls}">
                        <input type="checkbox" class="cfg-u-contractor-chk" value="${escapeHtml(c)}" ${checked} ${disabled}>
                        <span>${escapeHtml(c)}</span>
                    </label>
                `;
            }).join('');

            const allDisabledCls = isPluz ? ' is-disabled' : '';
            tr.innerHTML = `
                <td>
                    ${userCellHtml}
                </td>
                <td>
                    <select class="cfg-u-role ops-select ops-input--compact" ${isPluz ? 'disabled' : ''}>
                        <option value="contractor" ${roleVal === 'contractor' ? 'selected' : ''}>👷 Contratista</option>
                        <option value="admin" ${roleVal === 'admin' ? 'selected' : ''}>🛡️ Administrador</option>
                        <option value="oca" ${roleVal === 'oca' ? 'selected' : ''}>🔍 OCA (Solo Ejecución)</option>
                    </select>
                </td>
                <td>
                    <div class="cfg-u-contractors-box admin-contractors-box">
                        <label class="cfg-u-all-wrap admin-contractor-chip admin-contractor-chip--all${allDisabledCls}" style="display: ${canSeeAllContractors ? 'inline-flex' : 'none'};">
                            <input type="checkbox" class="cfg-u-all-contractors" ${isAllSelected ? 'checked' : ''} ${isPluz ? 'disabled' : ''}>
                            <span>🌐 Todas (*)</span>
                        </label>
                        ${contractorChipsHtml}
                    </div>
                    <input type="hidden" class="cfg-u-contractor" value="${escapeHtml(normalizedHiddenVal)}">
                </td>
                <td>
                    <input type="text" class="cfg-u-pass ops-input ops-input--compact admin-input-pass" value="${escapeHtml(u.password || '')}" placeholder="Ingresa contraseña...">
                </td>
                <td>
                    <select class="cfg-u-estado ops-select ops-input--compact admin-estado-select${isInactive ? ' is-inactive' : ''}">
                        <option value="activo" ${!isInactive ? 'selected' : ''}>🟢 Activo</option>
                        <option value="inactivo" ${isInactive ? 'selected' : ''}>🔴 Inactivo</option>
                    </select>
                </td>
                <td class="admin-td-center">
                    <button type="button" class="cfg-u-delete admin-btn-delete" ${isPluz ? 'disabled' : ''} title="${isPluz ? 'PLUZ no se puede eliminar' : 'Eliminar perfil'}">🗑️</button>
                </td>
            `;

            const estadoSelect = tr.querySelector(".cfg-u-estado");
            if (estadoSelect) {
                estadoSelect.addEventListener('change', () => {
                    estadoSelect.classList.toggle('is-inactive', estadoSelect.value === 'inactivo');
                });
            }

            const roleSelect = tr.querySelector(".cfg-u-role");
            const allWrap = tr.querySelector(".cfg-u-all-wrap");
            const allChk = tr.querySelector(".cfg-u-all-contractors");
            const chks = Array.from(tr.querySelectorAll(".cfg-u-contractor-chk"));
            const hiddenInput = tr.querySelector(".cfg-u-contractor");
            const delBtn = tr.querySelector(".cfg-u-delete");

            function syncContractorHidden() {
                const canAll = roleSelect && (roleSelect.value === 'admin' || roleSelect.value === 'oca');
                if (allChk && allChk.checked && canAll) {
                    hiddenInput.value = '*';
                    return;
                }
                const picked = chks.filter(c => c.checked).map(c => c.value);
                hiddenInput.value = picked.join(',');
            }

            if (allChk) {
                allChk.addEventListener('change', () => {
                    if (allChk.checked) {
                        chks.forEach(c => { c.checked = false; });
                    }
                    syncContractorHidden();
                });
            }

            chks.forEach(chk => {
                chk.addEventListener('change', () => {
                    if (chk.checked && allChk) {
                        allChk.checked = false;
                    }
                    syncContractorHidden();
                });
            });

            if (roleSelect) {
                roleSelect.addEventListener('change', () => {
                    const canAllRole = roleSelect.value === 'admin' || roleSelect.value === 'oca';
                    if (allWrap) {
                        allWrap.style.display = canAllRole ? 'inline-flex' : 'none';
                    }
                    if (!canAllRole && allChk) {
                        allChk.checked = false;
                    } else if (roleSelect.value === 'oca' && allChk && !chks.some(c => c.checked)) {
                        allChk.checked = true;
                    }
                    syncContractorHidden();
                });
            }

            if (delBtn && !isPluz) {
                delBtn.addEventListener('click', () => {
                    tr.remove();
                });
            }

            tbody.appendChild(tr);
        }

        async function saveAdminUsers() {
            const btnSave = document.getElementById("btnSaveUsersConfig");
            const rows = document.querySelectorAll("#tbodyUsersConfig tr.user-config-row");
            const users = [];
            const seenUsers = new Set();

            for (const tr of rows) {
                const u = tr.querySelector(".cfg-u-user")?.value.trim().toUpperCase() || "";
                const p = tr.querySelector(".cfg-u-pass")?.value.trim() || "";
                const r = tr.querySelector(".cfg-u-role")?.value || (u === 'PLUZ' ? 'admin' : 'contractor');
                const c = tr.querySelector(".cfg-u-contractor")?.value.trim() || "";
                const e = tr.querySelector(".cfg-u-estado")?.value || 'activo';

                if (!u) {
                    showConfigAlert("⚠️ Todas las filas deben tener un nombre de usuario.", "error");
                    return;
                }
                if (seenUsers.has(u)) {
                    showConfigAlert(`⚠️ El usuario "${u}" está duplicado.`, "error");
                    return;
                }
                seenUsers.add(u);

                if (!p) {
                    showConfigAlert(`⚠️ El usuario "${u}" debe tener una contraseña.`, "error");
                    return;
                }
                if (!c || (r !== 'admin' && r !== 'oca' && c === '*')) {
                    showConfigAlert(`⚠️ El usuario "${u}" debe tener al menos una contrata asignada.`, "error");
                    return;
                }

                users.push({ user: u, password: p, contractor: c, role: r, estado: e });
            }

            if (users.length === 0) {
                showConfigAlert("⚠️ Debes tener al menos un usuario con nombre y contraseña.", "error");
                return;
            }

            if (btnSave) {
                btnSave.innerText = "⏳ Guardando...";
                btnSave.disabled = true;
            }

            try {
                const resp = await fetch('/api/update-users', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        pin: currentAdminPin,
                        users: users
                    })
                });
                const data = await resp.json();

                if (resp.ok && data.success) {
                    showConfigAlert("✅ " + data.message, "success");
                    currentAdminUsers = users;
                    if (typeof window !== 'undefined' && typeof window.loadPublicLoginProfiles === 'function') {
                        window.loadPublicLoginProfiles();
                    }
                } else {
                    showConfigAlert("❌ Error al guardar: " + (data.message || "Error desconocido"), "error");
                }
            } catch (err) {
                showConfigAlert("❌ Error de red al intentar guardar: " + err.message, "error");
            } finally {
                if (btnSave) {
                    btnSave.innerText = "💾 Guardar y Actualizar Sheets";
                    btnSave.disabled = false;
                }
            }
        }

        function showConfigAlert(msg, type) {
            const alertEl = document.getElementById("configSaveAlert");
            if (!alertEl) return;
            alertEl.innerText = msg;
            alertEl.className = "ops-alert " + (type === "success" ? "ops-alert--success" : "ops-alert--error");
            alertEl.style.display = "block";
            setTimeout(() => { alertEl.style.display = "none"; }, 7000);
        }

        // =====================================================================
        // GESTIÓN DE ALERTAS GLOBALES POR DISTRITO (SOLO PLUZ ADMIN)
        // =====================================================================
        let selectedAlertDistrictMap = new Map(); // normalizedKey -> DISPLAY LABEL
        let catalogAlertDistrictMap = new Map();  // normalizedKey -> DISPLAY LABEL

        function normalizeDistrictAlertKey(val) {
            if (typeof DistrictAlertsService !== 'undefined' && typeof DistrictAlertsService.normalizeDistrictKey === 'function') {
                return DistrictAlertsService.normalizeDistrictKey(val);
            }
            return String(val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
        }

        function normalizeDistrictAlertLabel(val) {
            if (typeof DistrictAlertsService !== 'undefined' && typeof DistrictAlertsService.normalizeDistrictLabel === 'function') {
                return DistrictAlertsService.normalizeDistrictLabel(val);
            }
            const clean = String(val || '').replace(/\s+/g, ' ').trim().toUpperCase();
            return (!clean || clean === 'N/A' || clean === '--' || clean === '-') ? '' : clean;
        }

        function showDistrictAlertsAdminFeedback(msg, type) {
            const alertEl = document.getElementById("districtAlertsSaveAlert");
            if (!alertEl) return;
            alertEl.innerText = msg;
            alertEl.className = "ops-alert " + (type === "success" ? "ops-alert--success" : "ops-alert--error");
            alertEl.style.display = "block";
            setTimeout(() => { alertEl.style.display = "none"; }, 7000);
        }

        function syncDistrictCatalogFromRecords(configuredList) {
            catalogAlertDistrictMap = new Map();
            const addEntry = (raw) => {
                const label = normalizeDistrictAlertLabel(raw);
                if (!label) return;
                const key = normalizeDistrictAlertKey(label);
                if (key && !catalogAlertDistrictMap.has(key)) {
                    catalogAlertDistrictMap.set(key, label);
                }
            };

            if (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords)) {
                window.tdOmsRecords.forEach(r => addEntry(r && (r.distrito || r.Distrito2 || r.Distrito)));
            }
            if (Array.isArray(configuredList)) {
                configuredList.forEach(addEntry);
            }
            selectedAlertDistrictMap.forEach((label) => addEntry(label));
        }

        function renderDistrictAlertsAdminUi() {
            const summaryEl = document.getElementById("districtAlertsSelectedSummary");
            const gridEl = document.getElementById("districtAlertsCheckboxGrid");
            const filterInput = document.getElementById("inputFilterDistrictAlerts");
            const filterQuery = filterInput ? normalizeDistrictAlertKey(filterInput.value) : "";

            if (summaryEl) {
                const selectedEntries = Array.from(selectedAlertDistrictMap.entries())
                    .sort((a, b) => a[1].localeCompare(b[1], 'es'));
                summaryEl.innerHTML = "";
                if (selectedEntries.length === 0) {
                    const emptySpan = document.createElement("span");
                    emptySpan.className = "district-alerts-empty-hint";
                    emptySpan.textContent = "Sin distritos vigilados actualmente (marca uno o más de la lista).";
                    summaryEl.appendChild(emptySpan);
                } else {
                    const prefix = document.createElement("span");
                    prefix.className = "district-alerts-summary-label";
                    prefix.textContent = `Vigilados (${selectedEntries.length}):`;
                    summaryEl.appendChild(prefix);

                    selectedEntries.forEach(([key, label]) => {
                        const chip = document.createElement("span");
                        chip.className = "district-alert-chip";

                        const textNode = document.createElement("span");
                        textNode.textContent = label;
                        chip.appendChild(textNode);

                        const rmBtn = document.createElement("button");
                        rmBtn.type = "button";
                        rmBtn.className = "district-alert-chip-remove";
                        rmBtn.textContent = "✕";
                        rmBtn.title = `Quitar ${label}`;
                        rmBtn.setAttribute("aria-label", `Quitar ${label}`);
                        rmBtn.onclick = () => {
                            selectedAlertDistrictMap.delete(key);
                            renderDistrictAlertsAdminUi();
                        };
                        chip.appendChild(rmBtn);
                        summaryEl.appendChild(chip);
                    });
                }
            }

            if (!gridEl) return;
            const entries = Array.from(catalogAlertDistrictMap.entries())
                .sort((a, b) => a[1].localeCompare(b[1], 'es'))
                .filter(([key]) => !filterQuery || key.includes(filterQuery));

            gridEl.innerHTML = "";
            if (entries.length === 0) {
                const emptyBox = document.createElement("div");
                emptyBox.className = "admin-table-state";
                emptyBox.textContent = filterQuery
                    ? "No hay distritos que coincidan con el filtro."
                    : "No hay distritos disponibles todavía. Puedes agregar uno manualmente arriba.";
                gridEl.appendChild(emptyBox);
                return;
            }

            entries.forEach(([key, label]) => {
                const checked = selectedAlertDistrictMap.has(key);
                const optLabel = document.createElement("label");
                optLabel.className = "district-alert-option" + (checked ? " is-checked" : "");

                const cb = document.createElement("input");
                cb.type = "checkbox";
                cb.checked = checked;
                cb.value = label;
                cb.onchange = () => {
                    if (cb.checked) {
                        selectedAlertDistrictMap.set(key, label);
                    } else {
                        selectedAlertDistrictMap.delete(key);
                    }
                    renderDistrictAlertsAdminUi();
                };

                const span = document.createElement("span");
                span.textContent = label;

                optLabel.appendChild(cb);
                optLabel.appendChild(span);
                gridEl.appendChild(optLabel);
            });
        }

        async function loadDistrictAlertsAdminPanel() {
            const gridEl = document.getElementById("districtAlertsCheckboxGrid");
            if (gridEl) {
                gridEl.innerHTML = `<div class="admin-table-state">⏳ Cargando distritos configurados...</div>`;
            }
            let configured = [];
            if (typeof DistrictAlertsService !== 'undefined' && typeof DistrictAlertsService.loadConfiguredDistrictsFromApi === 'function') {
                configured = await DistrictAlertsService.loadConfiguredDistrictsFromApi({ force: true });
            }
            selectedAlertDistrictMap = new Map();
            (Array.isArray(configured) ? configured : []).forEach(d => {
                const label = normalizeDistrictAlertLabel(d);
                const key = normalizeDistrictAlertKey(label);
                if (label && key) selectedAlertDistrictMap.set(key, label);
            });
            syncDistrictCatalogFromRecords(configured);
            renderDistrictAlertsAdminUi();
        }

        function initDistrictAlertsAdminControls() {
            const filterInput = document.getElementById("inputFilterDistrictAlerts");
            const customInput = document.getElementById("inputAddCustomDistrictAlert");
            const btnAddCustom = document.getElementById("btnAddCustomDistrictAlert");
            const btnSaveAlerts = document.getElementById("btnSaveDistrictAlertsConfig");

            if (filterInput) {
                filterInput.oninput = () => renderDistrictAlertsAdminUi();
            }

            const handleAddCustomDistrict = () => {
                if (!customInput) return;
                const label = normalizeDistrictAlertLabel(customInput.value);
                const key = normalizeDistrictAlertKey(label);
                if (!label || !key) {
                    showDistrictAlertsAdminFeedback("⚠️ Ingresa un nombre de distrito válido.", "error");
                    return;
                }
                catalogAlertDistrictMap.set(key, label);
                selectedAlertDistrictMap.set(key, label);
                customInput.value = "";
                renderDistrictAlertsAdminUi();
            };

            if (btnAddCustom) {
                btnAddCustom.onclick = handleAddCustomDistrict;
            }
            if (customInput) {
                customInput.onkeydown = (e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddCustomDistrict();
                    }
                };
            }

            if (btnSaveAlerts) {
                btnSaveAlerts.onclick = async () => {
                    if (typeof DistrictAlertsService === 'undefined' || typeof DistrictAlertsService.saveConfiguredDistrictsToApi !== 'function') {
                        showDistrictAlertsAdminFeedback("❌ Servicio de alertas no disponible.", "error");
                        return;
                    }
                    const selectedList = Array.from(selectedAlertDistrictMap.values())
                        .sort((a, b) => a.localeCompare(b, 'es'));

                    btnSaveAlerts.innerText = "⏳ Guardando...";
                    btnSaveAlerts.disabled = true;

                    try {
                        const result = await DistrictAlertsService.saveConfiguredDistrictsToApi(selectedList, currentAdminPin);
                        if (result && result.success) {
                            showDistrictAlertsAdminFeedback("✅ " + (result.message || "Alertas actualizadas."), "success");
                            if (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords) && typeof DistrictAlertsService.evaluateAndRenderAlerts === 'function') {
                                DistrictAlertsService.evaluateAndRenderAlerts(window.tdOmsRecords, {
                                    currentCutRaw: window.lastUploadTimeRaw || '',
                                    previousCutRaw: window.lastPrevUploadTimeRaw || ''
                                });
                            }
                        } else {
                            showDistrictAlertsAdminFeedback("❌ " + ((result && result.message) || "No se pudieron guardar las alertas."), "error");
                        }
                    } catch (err) {
                        showDistrictAlertsAdminFeedback("❌ Error de red al guardar alertas: " + err.message, "error");
                    } finally {
                        btnSaveAlerts.innerText = "💾 Guardar Alertas en Sheets";
                        btnSaveAlerts.disabled = false;
                    }
                };
            }
        }
