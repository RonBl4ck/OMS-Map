/**
 * Modals Manager - Gestión de Modales de Supervisión y Carga Masiva
 * Controla apertura, cierre, sincronización de vista previa y eventos del
 * modal individual de supervisión y del modal de actualización masiva PLUZ.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ModalsManager = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.ModalsManager = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    let currentSupervisorTicket = null;
    let currentSupervisorEmpresa = '';
    let currentSupervisorSed = '';
    let currentSupervisorAlimentador = '';
    let currentHeroJcName = '';
    let operaLogJcEventsBound = false;
    let sedBitacoraEventsBound = false;

    function getCurrentSupervisorTicket() {
        return currentSupervisorTicket;
    }

    function setCurrentSupervisorTicket(t) {
        currentSupervisorTicket = t;
    }

    function getOperaLogSvc() {
        if (typeof OperaLogService !== 'undefined') return OperaLogService;
        if (typeof window !== 'undefined' && window.OperaLogService) return window.OperaLogService;
        if (root && root.OperaLogService) return root.OperaLogService;
        return null;
    }

    function getSedBitacoraSvc() {
        if (typeof SedBitacoraService !== 'undefined') return SedBitacoraService;
        if (typeof window !== 'undefined' && window.SedBitacoraService) return window.SedBitacoraService;
        if (root && root.SedBitacoraService) return root.SedBitacoraService;
        return null;
    }

    function copyPhoneNumber(digits, btnEl) {
        if (!digits) return;
        const onSuccess = () => {
            if (!btnEl) return;
            const prev = btnEl.textContent;
            btnEl.textContent = '✓';
            btnEl.classList.add('is-copied');
            setTimeout(() => {
                btnEl.textContent = prev || '📋';
                btnEl.classList.remove('is-copied');
            }, 1400);
        };
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(digits).then(onSuccess).catch(() => {});
            return;
        }
        try {
            const ta = document.createElement('textarea');
            ta.value = digits;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            onSuccess();
        } catch (_) {}
    }

    function buildJcContactMarkup(match, esc) {
        if (!match) return '';
        const svc = getOperaLogSvc();
        const phone = svc ? svc.formatPhoneForCopy(match.celular) : { display: String(match.celular || '').trim(), digits: String(match.celular || '').replace(/\D+/g, '') };
        const frenteHtml = match.frente ? `<span class="sup-jc-badge sup-jc-badge-frente">${esc(match.frente)}</span>` : '';
        const skillHtml = match.skill ? `<span class="sup-jc-badge sup-jc-badge-skill">${esc(match.skill)}</span>` : '';
        const phoneHtml = phone.display
            ? `<span class="sup-jc-phone-val">📞 ${esc(phone.display)}</span><button type="button" class="sup-jc-copy-btn" data-copy-phone="${esc(phone.digits)}" title="Copiar celular" aria-label="Copiar celular">📋</button>`
            : '';
        return `${frenteHtml}${skillHtml}${phoneHtml}`;
    }

    function updateJcContactCard(jcName) {
        if (typeof document === 'undefined') return;
        const card = document.getElementById('supJcContactCard');
        if (!card) return;
        const svc = getOperaLogSvc();
        if (!svc) {
            card.hidden = true;
            card.innerHTML = '';
            return;
        }
        const match = svc.findMatchByJcName(jcName, currentSupervisorEmpresa);
        if (!match) {
            card.hidden = true;
            card.innerHTML = '';
            return;
        }
        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        const inner = buildJcContactMarkup(match, esc);
        if (!inner) {
            card.hidden = true;
            card.innerHTML = '';
            return;
        }
        card.innerHTML = `<span class="sup-jc-contact-name">👷 ${esc(match.nombres)}</span><div class="sup-jc-contact-meta">${inner}</div>`;
        card.hidden = false;
    }

    function updateHeroJcOperaLogMeta() {
        if (typeof document === 'undefined') return;
        const metaEl = document.getElementById('supHeroJcMeta');
        if (!metaEl || !currentHeroJcName) return;
        const svc = getOperaLogSvc();
        if (!svc) return;
        const match = svc.findMatchByJcName(currentHeroJcName, currentSupervisorEmpresa);
        if (!match) {
            metaEl.innerHTML = '';
            return;
        }
        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        metaEl.innerHTML = buildJcContactMarkup(match, esc);
    }

    function hideJcDropdown() {
        if (typeof document === 'undefined') return;
        const dd = document.getElementById('supJcDropdown');
        if (dd) dd.hidden = true;
    }

    function renderJcDropdown(query) {
        if (typeof document === 'undefined') return;
        const dd = document.getElementById('supJcDropdown');
        if (!dd) return;
        const svc = getOperaLogSvc();
        if (!svc) {
            dd.hidden = true;
            return;
        }
        const { sameCompany, otherCompanies } = svc.getFieldCandidates({
            contratista: currentSupervisorEmpresa,
            query: query || ''
        });
        if (sameCompany.length === 0 && otherCompanies.length === 0) {
            dd.hidden = true;
            dd.innerHTML = '';
            return;
        }
        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        const renderItem = (row, showCompany) => {
            const phone = svc.formatPhoneForCopy(row.celular);
            return `
                <button type="button" class="sup-jc-option" role="option" data-jc-name="${esc(row.nombres)}">
                    <div class="sup-jc-option-top">
                        <span class="sup-jc-option-name">${esc(row.nombres)}</span>
                        ${showCompany && row.contratista ? `<span class="sup-jc-option-company">${esc(row.contratista)}</span>` : ''}
                    </div>
                    <div class="sup-jc-option-meta">
                        ${row.frente ? `<span class="sup-jc-badge sup-jc-badge-frente">${esc(row.frente)}</span>` : ''}
                        ${row.skill ? `<span class="sup-jc-badge sup-jc-badge-skill">${esc(row.skill)}</span>` : ''}
                        ${phone.display ? `<span class="sup-jc-phone-val">📞 ${esc(phone.display)}</span>` : ''}
                    </div>
                </button>
            `;
        };

        let htmlParts = '';
        if (sameCompany.length > 0) {
            const label = currentSupervisorEmpresa ? `En turno — ${esc(currentSupervisorEmpresa)}` : 'En turno BT';
            htmlParts += `<div class="sup-jc-group-title">${label} (${sameCompany.length})</div>`;
            htmlParts += sameCompany.map(r => renderItem(r, false)).join('');
        }
        if (otherCompanies.length > 0) {
            htmlParts += `<div class="sup-jc-group-title">Otras contratas BT (${otherCompanies.length})</div>`;
            htmlParts += otherCompanies.map(r => renderItem(r, true)).join('');
        }
        dd.innerHTML = htmlParts;
        dd.hidden = false;
    }

    /**
     * Resalta el chip de estado operativo seleccionado
     */
    function updateSupervisorOperativoChipSelection(selectedState) {
        if (typeof document === 'undefined') return;
        const chips = document.querySelectorAll("#supQuickOperativoChips .sup-chip-btn");
        const clean = String(selectedState || '').trim().toUpperCase();
        chips.forEach(btn => {
            const val = String(btn.getAttribute("data-val") || '').trim().toUpperCase();
            const isMatch = val && (
                clean === val ||
                (val === 'C. CAMPO' && (clean === 'C.CAMPO' || clean === 'C. CAMPO' || clean.includes('CERRADO') || clean.includes('CAMPO')))
            );
            if (isMatch) {
                btn.classList.add("active");
            } else {
                btn.classList.remove("active");
            }
        });
    }

    /**
     * Resalta el chip de criticidad seleccionado
     */
    function updateSupervisorCriticoChipSelection(selectedState) {
        if (typeof document === 'undefined') return;
        const chips = document.querySelectorAll("#supQuickCriticoChips .sup-chip-btn");
        const clean = String(selectedState || '').trim().toUpperCase();
        chips.forEach(btn => {
            const val = String(btn.getAttribute("data-val") || '').trim().toUpperCase();
            if (clean === val) {
                btn.classList.add("active");
            } else {
                btn.classList.remove("active");
            }
        });
    }

    /**
     * Renderiza la línea de tiempo de novedades registradas para un ticket
     */
    function renderSupervisorTimeline(ticket) {
        if (typeof document === 'undefined') return;
        const container = document.getElementById("supTimelineContainer");
        const countEl = document.getElementById("supTimelineCount");
        if (!container) return;

        const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(ticket) : null;
        const history = (supData && Array.isArray(supData.history)) ? supData.history : [];

        if (countEl) countEl.textContent = history.length;

        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        const getBadgeClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass : (typeof SupervisorService !== 'undefined' ? SupervisorService.getSupervisorBadgeClass : () => 'sup-status-generic');
        const getCritBadge = (typeof getCriticoBadgeClass === 'function') ? getCriticoBadgeClass : (typeof SupervisorService !== 'undefined' ? SupervisorService.getCriticoBadgeClass : () => 'sup-status-normal');
        const fmtShort = (typeof formatShortDate === 'function') ? formatShortDate : (v => v);

        if (history.length === 0) {
            container.innerHTML = `
                <div class="sup-timeline-empty">
                    🛡️ Aún no hay registros de supervisión para el ticket #${esc(ticket)}.<br>
                    Selecciona un estado y escribe una novedad arriba para comenzar la bitácora.
                </div>
            `;
            return;
        }

        const clean = (typeof cleanSupVal === 'function') ? cleanSupVal : (v => (!v || /^n\/?a$/i.test(String(v).trim()) || String(v).trim() === '--' || String(v).trim() === 'null') ? '' : String(v).trim());
        const cleanTk = String(ticket || '').trim().toLowerCase();
        const ticketRec = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) ? tdOmsRecords.find(r => String(r.ticket || '').trim().toLowerCase() === cleanTk) : null) ||
                          (typeof mapLocations !== 'undefined' && Array.isArray(mapLocations) ? mapLocations.find(l => String(l.ticket || '').trim().toLowerCase() === cleanTk) : null) || null;

        container.innerHTML = history.map((entry, idx) => {
            const isLatest = idx === 0;
            const opEst = clean(entry.estadoOperativo || entry.estado) || 'PENDIENTE';
            const critEst = clean(entry.estadoCritico);
            const opBadgeClass = getBadgeClass(opEst);
            const critBadgeClass = critEst ? getCritBadge(critEst) : '';
            const jcVal = clean(entry.jefeCuadrilla);
            const opDet = clean(entry.detalleOperativo || entry.detalle);
            const critDet = clean(entry.detalleCritico);

            let cardModifier = '';
            const opNorm = String(opEst).toLowerCase();
            const critNorm = String(critEst).toLowerCase();
            if (critNorm.includes('crit')) cardModifier = 'is-critico';
            else if (critNorm.includes('quant')) cardModifier = 'is-quantico';
            else if (critNorm.includes('vencid')) cardModifier = 'is-vencido';
            else if (opNorm.includes('impedid')) cardModifier = 'is-impedido';
            else if (opNorm.includes('derivad')) cardModifier = 'is-derivado';
            else if (opNorm.includes('ejecuc')) cardModifier = 'is-en-ejecucion';
            else if (opNorm.includes('camino')) cardModifier = 'is-en-camino';
            else if (opNorm.includes('normaliz') || opNorm.includes('cerrad') || opNorm.includes('campo')) cardModifier = 'is-normalizado';

            let finEstHtml = '';
            if (entry.finEstimado) {
                if (isLatest && ticketRec && typeof getSupervisorFinEstimadoInfo === 'function') {
                    const fInfo = getSupervisorFinEstimadoInfo(ticketRec);
                    if (fInfo && fInfo.isOverdue) {
                        finEstHtml = `
                            <div class="sup-timeline-eta sup-timeline-eta--overdue">
                                <span>⚠️</span>
                                <span>Fin Estimado VENCIDO: <b>${esc(fInfo.fullLabel)}</b> (${esc(fInfo.timeLabel)})</span>
                            </div>
                        `;
                    } else if (fInfo) {
                        finEstHtml = `
                            <div class="sup-timeline-eta sup-timeline-eta--ok">
                                ⏱️ Fin Estimado: <b>${esc(fInfo.fullLabel)}</b>
                            </div>
                        `;
                    }
                }
                if (!finEstHtml) {
                    finEstHtml = `
                        <div class="sup-timeline-eta sup-timeline-eta--warn">
                            ⏱️ Fin Estimado: <span>${esc(fmtShort(entry.finEstimado) || entry.finEstimado)}</span>
                        </div>
                    `;
                }
            }

            return `
                <div class="sup-timeline-card ${cardModifier} ${isLatest ? 'is-latest-entry' : ''}">
                    <div class="sup-timeline-card-head">
                        <div class="sup-timeline-badges">
                            ${isLatest ? `<span class="sup-timeline-latest-badge">📌 ÚLTIMA</span>` : ''}
                            <span class="sup-status-badge ${opBadgeClass}">⚙️ ${esc(opEst)}</span>
                            ${critEst ? `<span class="sup-status-badge ${critBadgeClass}">⚡ ${esc(critEst)}</span>` : ''}
                        </div>
                        <span class="sup-timeline-time">🕒 ${esc(entry.fecha || '')}</span>
                    </div>
                    ${jcVal ? `
                        <div class="sup-timeline-jc">
                            JC: <span class="sup-timeline-jc-val">${esc(jcVal)}</span>
                        </div>
                    ` : ''}
                    ${finEstHtml}
                    ${opDet ? `
                        <div class="sup-timeline-det">
                            <b>Operativo:</b> ${esc(opDet)}
                        </div>
                    ` : ''}
                    ${critDet ? `
                        <div class="sup-timeline-det sup-timeline-det--crit">
                            <b>Criticidad:</b> ${esc(critDet)}
                        </div>
                    ` : ''}
                    <div class="sup-timeline-author">
                        Registrado por: <b>${esc(entry.usuario || 'PLUZ')}</b>
                    </div>
                </div>
            `;
        }).join("");
    }

    /**
     * Renderiza el panel derecho de Bitácora Permanente por SED
     */
    function renderSedBitacoraPanel(sed) {
        if (typeof document === 'undefined') return;
        const sedCodeEl = document.getElementById('supBitacoraSedCode');
        const countEl = document.getElementById('supBitacoraSedCount');
        const historyEl = document.getElementById('supBitacoraHistoryContainer');
        const bdStatusEl = document.getElementById('supBitacoraBdStatus');

        const svc = getSedBitacoraSvc();
        const esc = (typeof escapeHtml === 'function')
            ? escapeHtml
            : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));

        const normSed = svc && typeof svc.normalizeBitacoraSed === 'function'
            ? svc.normalizeBitacoraSed(sed)
            : String(sed || '').trim().replace(/^sed[\s:\-_#.]*/i, '').replace(/\s+/g, '').toUpperCase();

        const entries = (svc && normSed && typeof svc.getSedBitacoraForSed === 'function')
            ? svc.getSedBitacoraForSed(normSed)
            : [];

        if (sedCodeEl) sedCodeEl.textContent = normSed || 'Sin SED';
        if (countEl) countEl.textContent = String(entries.length);

        if (bdStatusEl && svc && typeof svc.getSedBitacoraStatus === 'function') {
            const st = svc.getSedBitacoraStatus();
            const sourceLabel = st.source === 'sheets'
                ? 'Google Sheets (sincronizado)'
                : (st.source === 'local' ? 'Respaldo local (sin sync Sheets)' : 'Pendiente de carga');
            const urlTag = st.customUrl ? ' • URL personalizada activa' : '';
            bdStatusEl.textContent = `Estado: ${sourceLabel} (${st.totalEntries} registros)${urlTag}`;
        }

        if (!historyEl) return;

        if (!normSed) {
            historyEl.innerHTML = `
                <div style="text-align: center; padding: 18px 10px; color: #92400e; font-size: 11px; background: #ffffff; border-radius: 6px; border: 1px dashed #fcd34d;">
                    ℹ️ Este ticket no tiene un código de SED válido asociado.
                </div>
            `;
            return;
        }

        if (entries.length === 0) {
            historyEl.innerHTML = `
                <div style="text-align: center; padding: 20px 10px; color: #92400e; font-size: 11px; background: #ffffff; border-radius: 6px; border: 1px dashed #fcd34d;">
                    ⚡ Aún no hay antecedentes permanentes para la SED <b>${esc(normSed)}</b>.<br>
                    Registra arriba llave, tipo de falla o notas técnicas para futuros tickets.
                </div>
            `;
            return;
        }

        historyEl.innerHTML = entries.map(entry => {
            const llaveHtml = entry.llave
                ? `<span class="sup-sed-llave-badge">🔑 ${esc(entry.llave)}</span>`
                : '';
            const fallas = String(entry.tipoFalla || '')
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);
            const fallasHtml = fallas
                .map(f => `<span class="sup-sed-falla-tag">${esc(f)}</span>`)
                .join('');
            const ticketTag = entry.ticket ? `Ticket #${esc(entry.ticket)}` : 'Registro directo SED';

            return `
                <div class="sup-sed-history-card">
                    <div class="sup-sed-history-top">
                        <div class="sup-sed-history-tags">
                            ${llaveHtml}
                            ${fallasHtml}
                        </div>
                        <span class="sup-sed-history-date">🕒 ${esc(entry.fecha || '')}</span>
                    </div>
                    ${entry.descripcion ? `<div class="sup-sed-history-desc">${esc(entry.descripcion)}</div>` : ''}
                    <div class="sup-sed-history-footer">
                        <span>${ticketTag}</span>
                        <span>Por: <b>${esc(entry.usuario || 'PLUZ')}</b></span>
                    </div>
                </div>
            `;
        }).join('');
    }

    function syncSedBitacoraContext({ ticket, sed, alimentador } = {}) {
        if (ticket) {
            currentSupervisorTicket = String(ticket).trim();
            if (typeof globalThis !== 'undefined') globalThis.currentSupervisorTicket = currentSupervisorTicket;
            if (typeof window !== 'undefined') window.currentSupervisorTicket = currentSupervisorTicket;
        }
        currentSupervisorSed = String(sed || '').trim();
        currentSupervisorAlimentador = String(alimentador || '').trim();

        initSedBitacoraEvents();
        resetSedBitacoraForm();
        renderSedBitacoraPanel(currentSupervisorSed);

        const svc = getSedBitacoraSvc();
        if (svc && typeof svc.isSedBitacoraLoaded === 'function' && !svc.isSedBitacoraLoaded() && typeof svc.loadSedBitacoraFromApi === 'function') {
            const sedAtOpen = currentSupervisorSed;
            svc.loadSedBitacoraFromApi(false)
                .then(() => {
                    if (currentSupervisorSed === sedAtOpen) {
                        renderSedBitacoraPanel(sedAtOpen);
                    }
                })
                .catch(() => {});
        }
    }

    function resetSedBitacoraForm() {
        if (typeof document === 'undefined') return;
        const inLlave = document.getElementById('supBitacoraLlave');
        const inDesc = document.getElementById('supBitacoraDescripcion');
        const feedback = document.getElementById('supBitacoraFeedback');
        const chips = document.querySelectorAll('#supBitacoraFallaChips .sup-sed-falla-chip');

        if (inLlave) inLlave.value = '';
        if (inDesc) inDesc.value = '';
        if (feedback) {
            feedback.hidden = true;
            feedback.textContent = '';
            feedback.className = 'sup-bitacora-feedback';
        }
        chips.forEach(btn => {
            btn.classList.remove('active');
            btn.setAttribute('aria-pressed', 'false');
        });
    }

    /**
     * Abre el modal de supervisión individual para un ticket
     */
    function openSupervisorModal(ticket) {
        if (typeof isCurrentUserAdmin === 'function' && !isCurrentUserAdmin()) return;
        const cleanTicket = String(ticket || '').trim();
        if (!cleanTicket) return;

        currentSupervisorTicket = cleanTicket;
        if (typeof globalThis !== 'undefined') globalThis.currentSupervisorTicket = cleanTicket;
        if (typeof window !== 'undefined') window.currentSupervisorTicket = cleanTicket;

        const rec = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) ? tdOmsRecords.find(r => String(r.ticket || '').trim().toLowerCase() === cleanTicket.toLowerCase()) : null) ||
                    (typeof mapLocations !== 'undefined' && Array.isArray(mapLocations) ? mapLocations.find(l => String(l.ticket || '').trim().toLowerCase() === cleanTicket.toLowerCase()) : null) || {};

        if (typeof document === 'undefined') return;

        const modal = document.getElementById("supervisorModalOverlay");
        const tNum = document.getElementById("supModalTicketNum");
        const bEmp = document.getElementById("supModalBadgeEmpresa");
        const bEst = document.getElementById("supModalBadgeEstadoOms");
        const sSed = document.getElementById("supModalSed");
        const sAli = document.getElementById("supModalAlimentador");
        const sFal = document.getElementById("supModalFalla");
        
        const inJc = document.getElementById("supInputJefeCuadrilla");
        const inFinEst = document.getElementById("supInputFinEstimado");
        const inEstOp = document.getElementById("supInputEstadoOperativo");
        const inDetOp = document.getElementById("supInputDetalleOperativo");
        const inEstCrit = document.getElementById("supInputEstadoCritico");
        const inDetCrit = document.getElementById("supInputDetalleCritico");
        const feedback = document.getElementById("supSaveFeedback");

        const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(cleanTicket) : null;
        const supLatest = supData ? supData.latest : null;
        const clean = (typeof cleanSupVal === 'function') ? cleanSupVal : (v => (!v || /^n\/?a$/i.test(String(v).trim()) || String(v).trim() === '--' || String(v).trim() === 'null') ? '' : String(v).trim());
        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]));
        const getBadgeClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass : (typeof SupervisorService !== 'undefined' ? SupervisorService.getSupervisorBadgeClass : () => 'sup-status-generic');
        const getCritBadge = (typeof getCriticoBadgeClass === 'function') ? getCriticoBadgeClass : (typeof SupervisorService !== 'undefined' ? SupervisorService.getCriticoBadgeClass : () => 'sup-status-normal');

        if (tNum) tNum.textContent = cleanTicket;
        currentSupervisorEmpresa = clean(rec.empresa) || clean(supLatest ? supLatest.empresa : '') || '';
        currentSupervisorSed = clean(rec.sed) || clean(supLatest ? supLatest.sed : '') || '';
        currentSupervisorAlimentador = clean(rec.alimentador) || clean(supLatest ? supLatest.alimentador : '') || '';
        currentHeroJcName = clean(supLatest ? supLatest.jefeCuadrilla : '');
        if (bEmp) bEmp.textContent = currentSupervisorEmpresa || 'N/A';
        if (bEst) bEst.textContent = clean(rec.estado) || (supLatest ? clean(supLatest.estadoOperativo || supLatest.estado) : '') || 'PENDIENTE';
        if (sSed) sSed.textContent = currentSupervisorSed || 'N/A';
        if (sAli) sAli.textContent = currentSupervisorAlimentador || 'N/A';
        if (sFal) sFal.textContent = clean(rec.falla) || 'Sin falla especificada';

        if (feedback) {
            feedback.hidden = true;
            feedback.textContent = '';
            feedback.className = 'sup-save-feedback';
        }
        const fmtDateTimeLocal = (typeof formatForDateTimeLocal === 'function') ? formatForDateTimeLocal : (v => v);
        if (inFinEst) inFinEst.value = (supLatest && supLatest.finEstimado) ? fmtDateTimeLocal(supLatest.finEstimado) : '';

        // Hero Card oculto: la última novedad ahora se destaca directamente arriba de la Línea de Tiempo
        const heroEl = document.getElementById("supHeroLatestContainer");
        if (heroEl) {
            heroEl.hidden = true;
            heroEl.innerHTML = "";
        }

        const contractorCardEl = document.getElementById("supContractorReportCard");
        if (contractorCardEl) {
            const cardHtml = (typeof window !== 'undefined' && window.ContractorSupervisionService && typeof window.ContractorSupervisionService.renderPluzModalContractorCardHtml === 'function')
                ? window.ContractorSupervisionService.renderPluzModalContractorCardHtml(cleanTicket)
                : '';
            contractorCardEl.innerHTML = cardHtml;
            contractorCardEl.hidden = !cardHtml;
        }

        if (inJc) inJc.value = clean(supLatest ? supLatest.jefeCuadrilla : '');
        hideJcDropdown();
        updateJcContactCard(inJc ? inJc.value : '');
        updateHeroJcOperaLogMeta();
        const opSvc = getOperaLogSvc();
        if (opSvc && typeof opSvc.loadTodayTurns === 'function') {
            opSvc.loadTodayTurns(false).then(() => {
                if (currentSupervisorTicket !== cleanTicket) return;
                updateJcContactCard(inJc ? inJc.value : '');
                updateHeroJcOperaLogMeta();
            }).catch(() => {});
        }
        if (inEstOp) inEstOp.value = clean(supLatest ? (supLatest.estadoOperativo || supLatest.estado) : '') || 'PENDIENTE';
        if (inDetOp) inDetOp.value = '';
        if (inEstCrit) inEstCrit.value = clean(supLatest ? supLatest.estadoCritico : '');
        if (inDetCrit) inDetCrit.value = clean(supLatest ? supLatest.detalleCritico : '');

        updateSupervisorOperativoChipSelection(inEstOp ? inEstOp.value : '');
        updateSupervisorCriticoChipSelection(inEstCrit ? inEstCrit.value : '');
        renderSupervisorTimeline(cleanTicket);

        // Bitácora Permanente de SED (columna derecha)
        resetSedBitacoraForm();
        const bdConfigEl = document.getElementById('supBitacoraBdConfig');
        if (bdConfigEl) bdConfigEl.hidden = true;
        renderSedBitacoraPanel(currentSupervisorSed);
        const sedSvc = getSedBitacoraSvc();
        if (sedSvc && typeof sedSvc.isSedBitacoraLoaded === 'function' && !sedSvc.isSedBitacoraLoaded() && typeof sedSvc.loadSedBitacoraFromApi === 'function') {
            const targetSed = currentSupervisorSed;
            sedSvc.loadSedBitacoraFromApi(false).then(() => {
                if (currentSupervisorTicket !== cleanTicket) return;
                renderSedBitacoraPanel(targetSed);
            }).catch(() => {});
        }

        if (modal) {
            modal.style.display = "flex";
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
                ModalA11y.openModal(modal, {
                    role: 'dialog',
                    initialFocus: inDetOp,
                    focusDelay: 100,
                    canClose: () => {
                        const dd = document.getElementById('supJcDropdown');
                        if (dd && !dd.hidden) {
                            hideJcDropdown();
                            return false;
                        }
                        return true;
                    },
                    onClose: closeSupervisorModal
                });
            } else {
                setTimeout(() => {
                    if (inDetOp) inDetOp.focus();
                }, 100);
            }
        }
    }

    /**
     * Cierra el modal de supervisión individual
     */
    function closeSupervisorModal() {
        if (typeof document !== 'undefined') {
            hideJcDropdown();
            const bdConfigEl = document.getElementById('supBitacoraBdConfig');
            if (bdConfigEl) bdConfigEl.hidden = true;
            const modal = document.getElementById("supervisorModalOverlay");
            if (modal) {
                modal.style.display = "none";
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                    ModalA11y.closeModal(modal);
                }
            }
        }
        currentSupervisorTicket = null;
        currentSupervisorEmpresa = '';
        currentSupervisorSed = '';
        currentSupervisorAlimentador = '';
        currentHeroJcName = '';
        if (typeof globalThis !== 'undefined') globalThis.currentSupervisorTicket = null;
        if (typeof window !== 'undefined') window.currentSupervisorTicket = null;
    }

    /**
     * Marca el chip de estado operativo seleccionado en el modal masivo de PLUZ
     */
    function setBulkPluzSelectedEstado(estadoVal = 'EN EJECUCION') {
        if (typeof document === 'undefined') return;
        const container = document.getElementById('bulkPluzEstadoChips');
        if (!container) return;
        const target = String(estadoVal || 'EN EJECUCION').trim().toUpperCase();
        const btns = container.querySelectorAll('.sup-chip-btn');
        btns.forEach(btn => {
            const val = String(btn.getAttribute('data-val') || '').trim().toUpperCase();
            const isMatch = val === target;
            btn.classList.toggle('active', isMatch);
            btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
        });
    }

    /**
     * Abre el modal masivo de PLUZ
     */
    function openBulkPluzModal() {
        if (typeof isCurrentUserAdmin === 'function' && !isCurrentUserAdmin()) return;
        if (typeof document === 'undefined') return;
        const modal = document.getElementById('bulkPluzModalOverlay');
        if (!modal) return;

        const inputTickets = document.getElementById('bulkPluzTicketsInput');
        const alertEl = document.getElementById('bulkPluzAlert');
        const previewContainer = document.getElementById('bulkPluzPreviewContainer');
        const previewList = document.getElementById('bulkPluzPreviewList');

        if (inputTickets) inputTickets.value = '';
        if (previewList) previewList.innerHTML = '';
        if (previewContainer) previewContainer.hidden = true;
        if (alertEl) {
            alertEl.hidden = true;
            alertEl.textContent = '';
            alertEl.className = 'ops-alert';
        }

        setBulkPluzSelectedEstado('EN EJECUCION');
        updateBulkPluzCounter();
        modal.style.display = 'flex';
        if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.openModal === 'function') {
            ModalA11y.openModal(modal, {
                role: 'dialog',
                initialFocus: inputTickets,
                focusDelay: 80,
                onClose: closeBulkPluzModal
            });
        } else if (inputTickets) {
            setTimeout(() => inputTickets.focus(), 80);
        }
    }

    /**
     * Cierra el modal masivo de PLUZ
     */
    function closeBulkPluzModal() {
        if (typeof document === 'undefined') return;
        const modal = document.getElementById('bulkPluzModalOverlay');
        if (modal) {
            modal.style.display = 'none';
            if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.closeModal === 'function') {
                ModalA11y.closeModal(modal);
            }
        }
    }

    /**
     * Actualiza el contador y vista previa de tickets pegados en el modal masivo
     */
    function updateBulkPluzCounter() {
        if (typeof document === 'undefined') return;
        const inputTickets = document.getElementById('bulkPluzTicketsInput');
        const countEl = document.getElementById('bulkPluzDetectionCount');
        const matchedEl = document.getElementById('bulkPluzMatchedCount');
        const previewContainer = document.getElementById('bulkPluzPreviewContainer');
        const previewList = document.getElementById('bulkPluzPreviewList');
        const previewSummary = document.getElementById('bulkPluzPreviewSummary');
        if (!countEl) return;

        const raw = inputTickets ? inputTickets.value : '';
        const parseBulkWithJc = (typeof parseBulkTicketsWithJc === 'function')
            ? parseBulkTicketsWithJc
            : (typeof SupervisorService !== 'undefined' ? SupervisorService.parseBulkTicketsWithJc : () => []);
        const getLimaToday = (typeof getLimaTodayStr === 'function')
            ? getLimaTodayStr
            : (typeof SupervisorService !== 'undefined' ? SupervisorService.getLimaTodayStr : () => '');

        const items = parseBulkWithJc(raw);
        const total = items.length;

        const activeSet = new Set();
        if (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords)) {
            tdOmsRecords.forEach(r => {
                const tk = String(r.ticket || '').trim().toLowerCase();
                if (tk) activeSet.add(tk);
            });
        }

        let matched = 0;
        let assignedJcCount = 0;
        let assignedFinCount = 0;
        items.forEach(it => {
            if (activeSet.has(it.ticket.toLowerCase())) matched++;
            if (it.jc) assignedJcCount++;
            if (it.finEstimado) assignedFinCount++;
        });

        let details = [];
        if (assignedJcCount > 0) details.push(`${assignedJcCount} con JC`);
        if (assignedFinCount > 0) details.push(`${assignedFinCount} con Hora Límite`);
        const detailStr = details.length > 0 ? ` (${details.join(', ')})` : '';

        countEl.textContent = `🔍 ${total} ticket${total === 1 ? '' : 's'} detectado${total === 1 ? '' : 's'}${detailStr}`;
        if (matchedEl) {
            matchedEl.textContent = `(${matched} activo${matched === 1 ? '' : 's'} en OMS)`;
        }

        if (previewContainer && previewList) {
            if (total === 0) {
                previewContainer.hidden = true;
                previewList.innerHTML = '';
            } else {
                previewContainer.hidden = false;
                if (previewSummary) {
                    previewSummary.textContent = `${total} total | ${assignedJcCount} con JC | ${assignedFinCount} con Hora Límite | ${matched} en OMS`;
                }
                const limaToday = getLimaToday();
                previewList.innerHTML = items.map(it => {
                    const inOms = activeSet.has(it.ticket.toLowerCase());
                    const omsBadge = inOms
                        ? `<span class="bulk-preview-oms bulk-preview-oms--in">OMS ✓</span>`
                        : `<span class="bulk-preview-oms bulk-preview-oms--out">no en vista</span>`;
                    const jcBadge = it.jc
                        ? `<span class="bulk-preview-jc">👷 ${it.jc}</span>`
                        : `<span class="bulk-preview-muted">(Sin JC)</span>`;
                    
                    let finBadge = `<span class="bulk-preview-muted">(Sin hora límite)</span>`;
                    if (it.finEstimado) {
                        let displayTime = '';
                        if (it.finEstimado.startsWith(limaToday)) {
                            displayTime = it.finEstimado.slice(11, 16);
                        } else {
                            const parts = it.finEstimado.split(' ');
                            const dateParts = (parts[0] || '').split('-');
                            const timePart = parts[1] || '';
                            if (dateParts.length === 3) {
                                displayTime = `${dateParts[2]}/${dateParts[1]} ${timePart.slice(0, 5)}`;
                            } else {
                                displayTime = it.finEstimado;
                            }
                        }
                        finBadge = `<span class="bulk-preview-fin">⏱️ Fin Est: ${displayTime}</span>`;
                    }

                    return `
                        <div class="bulk-preview-row">
                            <div class="bulk-preview-left">
                                <span class="bulk-preview-ticket">#${it.ticket}</span>
                                ${omsBadge}
                            </div>
                            <div class="bulk-preview-right">
                                ${jcBadge}
                                ${finBadge}
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
    }

    /**
     * Vincula listeners de eventos de modales
     */
    function initSupervisorModalEvents() {
        if (typeof document === 'undefined') return;

        const btnClose = document.getElementById("btnCloseSupervisorModal");
        const modal = document.getElementById("supervisorModalOverlay");
        const btnSave = document.getElementById("btnSaveSupervisorLog");
        const inEstOp = document.getElementById("supInputEstadoOperativo");
        const inDetOp = document.getElementById("supInputDetalleOperativo");
        const inEstCrit = document.getElementById("supInputEstadoCritico");
        const inDetCrit = document.getElementById("supInputDetalleCritico");

        if (btnClose) {
            btnClose.onclick = closeSupervisorModal;
        }

        if (modal) {
            modal.onclick = (e) => {
                if (e.target === modal) closeSupervisorModal();
            };
        }

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('keydown', (e) => {
                if (typeof ModalA11y !== 'undefined' && typeof ModalA11y.hasOpenModal === 'function' && ModalA11y.hasOpenModal()) {
                    return;
                }
                const mBulk = document.getElementById('bulkPluzModalOverlay');
                if (e.key === 'Escape' && mBulk && mBulk.style.display !== 'none') {
                    closeBulkPluzModal();
                }
                if (e.key === 'Escape' && modal && modal.style.display !== 'none') {
                    const dd = document.getElementById('supJcDropdown');
                    if (dd && !dd.hidden) {
                        hideJcDropdown();
                        return;
                    }
                    closeSupervisorModal();
                }
            });
        }

        if (btnSave) {
            btnSave.onclick = () => {
                if (typeof saveSupervisorLog === 'function') saveSupervisorLog();
                else if (typeof SupervisorService !== 'undefined' && SupervisorService.saveSupervisorLog) SupervisorService.saveSupervisorLog();
            };
        }

        [inDetOp, inDetCrit].forEach(el => {
            if (el) {
                el.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        if (typeof saveSupervisorLog === 'function') saveSupervisorLog();
                        else if (typeof SupervisorService !== 'undefined' && SupervisorService.saveSupervisorLog) SupervisorService.saveSupervisorLog();
                    }
                });
            }
        });

        // Chips de Estado Operativo
        const opChips = document.querySelectorAll("#supQuickOperativoChips .sup-chip-btn");
        opChips.forEach(btn => {
            btn.addEventListener('click', () => {
                const val = btn.getAttribute("data-val") || "";
                if (inEstOp) inEstOp.value = val;
                updateSupervisorOperativoChipSelection(val);
            });
        });

        if (inEstOp) {
            inEstOp.addEventListener('input', () => {
                updateSupervisorOperativoChipSelection(inEstOp.value);
            });
        }

        // Chips de Criticidad
        const critChips = document.querySelectorAll("#supQuickCriticoChips .sup-chip-btn");
        critChips.forEach(btn => {
            btn.addEventListener('click', () => {
                const val = btn.getAttribute("data-val") || "";
                if (inEstCrit) inEstCrit.value = val;
                updateSupervisorCriticoChipSelection(val);
            });
        });

        if (inEstCrit) {
            inEstCrit.addEventListener('input', () => {
                updateSupervisorCriticoChipSelection(inEstCrit.value);
            });
        }

        // Combobox JC + Copiar celular desde OperaLog (Solo lectura BT)
        initOperaLogJcEvents();

        // Eventos de la Bitácora Permanente de SED (columna derecha)
        initSedBitacoraEvents();

        // Checkbox Filtro Quántico / Crítico en la barra superior
        const chkQC = document.getElementById("checkFilterQuanticoCritico");
        if (chkQC) {
            chkQC.addEventListener('change', () => {
                if (typeof refreshDashboard === 'function') refreshDashboard();
            });
        }

        // Botón Exportar Tabla Filtrada
        const btnExpTable = document.getElementById("btnExportFilteredTable");
        if (btnExpTable) {
            btnExpTable.addEventListener('click', () => {
                if (typeof exportFilteredTdOmsTable === 'function') exportFilteredTdOmsTable();
            });
        }

        // Eventos para el Modal Masivo de PLUZ
        const btnOpenBulk = document.getElementById('btnOpenBulkPluzEnEjecucion');
        const btnCloseBulk = document.getElementById('btnCloseBulkPluzModal');
        const btnCancelBulk = document.getElementById('btnCancelBulkPluzModal');
        const modalBulk = document.getElementById('bulkPluzModalOverlay');
        const inputBulkTickets = document.getElementById('bulkPluzTicketsInput');
        const btnSubmitBulk = document.getElementById('btnSubmitBulkPluz');
        const bulkEstadoChips = document.getElementById('bulkPluzEstadoChips');

        if (btnOpenBulk) btnOpenBulk.addEventListener('click', openBulkPluzModal);
        if (btnCloseBulk) btnCloseBulk.addEventListener('click', closeBulkPluzModal);
        if (btnCancelBulk) btnCancelBulk.addEventListener('click', closeBulkPluzModal);
        if (modalBulk) {
            modalBulk.addEventListener('click', (e) => {
                if (e.target === modalBulk) closeBulkPluzModal();
            });
        }
        if (bulkEstadoChips) {
            bulkEstadoChips.addEventListener('click', (e) => {
                const btn = e.target.closest('.sup-chip-btn');
                if (!btn) return;
                setBulkPluzSelectedEstado(btn.getAttribute('data-val'));
            });
        }
        if (inputBulkTickets) {
            inputBulkTickets.addEventListener('input', updateBulkPluzCounter);
            inputBulkTickets.addEventListener('paste', () => setTimeout(updateBulkPluzCounter, 50));
        }
        if (btnSubmitBulk) {
            btnSubmitBulk.addEventListener('click', () => {
                if (typeof executeBulkPluzEnEjecucion === 'function') executeBulkPluzEnEjecucion();
                else if (typeof SupervisorService !== 'undefined' && SupervisorService.executeBulkPluzEnEjecucion) SupervisorService.executeBulkPluzEnEjecucion();
            });
        }
    }

    function syncSupervisorOperaLogContext({ ticket = '', empresa = '', heroJcName = '', inputJcValue = '' } = {}) {
        currentSupervisorTicket = ticket || currentSupervisorTicket;
        currentSupervisorEmpresa = String(empresa || '').trim();
        currentHeroJcName = String(heroJcName || '').trim();
        hideJcDropdown();
        updateJcContactCard(inputJcValue);
        updateHeroJcOperaLogMeta();
        const opSvc = getOperaLogSvc();
        if (opSvc && typeof opSvc.loadTodayTurns === 'function') {
            opSvc.loadTodayTurns(false).then(() => {
                if (ticket && currentSupervisorTicket !== ticket) return;
                const inJc = typeof document !== 'undefined' ? document.getElementById('supInputJefeCuadrilla') : null;
                updateJcContactCard(inJc ? inJc.value : inputJcValue);
                updateHeroJcOperaLogMeta();
                if (inJc && document.activeElement === inJc) {
                    renderJcDropdown(inJc.value);
                }
            }).catch(() => {});
        }
    }

    function initOperaLogJcEvents() {
        if (typeof document === 'undefined' || operaLogJcEventsBound) return;
        operaLogJcEventsBound = true;

        const modal = document.getElementById('supervisorModalOverlay');
        const inJcField = document.getElementById('supInputJefeCuadrilla');
        const jcDropdown = document.getElementById('supJcDropdown');
        const btnRefreshOperaLog = document.getElementById('btnRefreshOperaLogJc');

        if (inJcField) {
            inJcField.addEventListener('focus', () => {
                const svc = getOperaLogSvc();
                if (!svc) return;
                if (svc.getCachedRows().length > 0) {
                    renderJcDropdown(inJcField.value);
                } else {
                    svc.loadTodayTurns(false).then(() => {
                        if (document.activeElement === inJcField) {
                            renderJcDropdown(inJcField.value);
                        }
                    }).catch(() => {});
                }
            });
            inJcField.addEventListener('input', () => {
                renderJcDropdown(inJcField.value);
                updateJcContactCard(inJcField.value);
            });
        }

        if (jcDropdown) {
            jcDropdown.addEventListener('mousedown', (e) => {
                const opt = e.target.closest('.sup-jc-option');
                if (!opt) return;
                e.preventDefault();
                const name = opt.getAttribute('data-jc-name') || '';
                if (inJcField) inJcField.value = name;
                hideJcDropdown();
                updateJcContactCard(name);
            });
        }

        if (btnRefreshOperaLog) {
            btnRefreshOperaLog.addEventListener('click', () => {
                const svc = getOperaLogSvc();
                if (!svc) return;
                btnRefreshOperaLog.disabled = true;
                btnRefreshOperaLog.textContent = '⏳';
                svc.loadTodayTurns(true).then(() => {
                    updateJcContactCard(inJcField ? inJcField.value : '');
                    updateHeroJcOperaLogMeta();
                    if (inJcField) {
                        inJcField.focus();
                        renderJcDropdown(inJcField.value);
                    }
                }).finally(() => {
                    btnRefreshOperaLog.disabled = false;
                    btnRefreshOperaLog.textContent = '🔄 OperaLog';
                });
            });
        }

        if (modal) {
            modal.addEventListener('click', (e) => {
                const copyBtn = e.target.closest('[data-copy-phone]');
                if (copyBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    copyPhoneNumber(copyBtn.getAttribute('data-copy-phone') || '', copyBtn);
                    return;
                }
                if (!e.target.closest('.sup-jc-combobox') && !e.target.closest('#btnRefreshOperaLogJc')) {
                    hideJcDropdown();
                }
            });
        }
    }

    function setSedBitacoraFeedback(msg, isError) {
        if (typeof document === 'undefined') return;
        const feedback = document.getElementById('supBitacoraFeedback');
        if (!feedback) return;
        feedback.textContent = msg;
        feedback.className = `sup-bitacora-feedback ${isError ? 'sup-feedback--error' : 'sup-feedback--success'}`;
        feedback.hidden = !msg;
    }

    function initSedBitacoraEvents() {
        if (typeof document === 'undefined' || sedBitacoraEventsBound) return;
        sedBitacoraEventsBound = true;

        const chipsWrap = document.getElementById('supBitacoraFallaChips');
        const btnSaveBitacora = document.getElementById('btnSaveSedBitacora');
        const inLlave = document.getElementById('supBitacoraLlave');
        const inDesc = document.getElementById('supBitacoraDescripcion');

        const btnToggleBd = document.getElementById('btnToggleSedBitacoraConfig');
        const bdConfigBox = document.getElementById('supBitacoraBdConfig');
        const inScriptUrl = document.getElementById('inputSedBitacoraScriptUrl');
        const btnSaveBd = document.getElementById('btnSaveSedBitacoraConfig');
        const btnResetBd = document.getElementById('btnResetSedBitacoraConfig');

        if (chipsWrap) {
            chipsWrap.addEventListener('click', (e) => {
                const chip = e.target.closest('.sup-sed-falla-chip');
                if (!chip) return;
                const willBeActive = !chip.classList.contains('active');
                chip.classList.toggle('active', willBeActive);
                chip.setAttribute('aria-pressed', willBeActive ? 'true' : 'false');
            });
        }

        const handleSaveBitacora = async () => {
            const svc = getSedBitacoraSvc();
            if (!svc || typeof svc.saveSedBitacoraEntry !== 'function') {
                setSedBitacoraFeedback('❌ Servicio de Bitácora SED no disponible.', true);
                return;
            }

            const normSed = typeof svc.normalizeBitacoraSed === 'function'
                ? svc.normalizeBitacoraSed(currentSupervisorSed)
                : String(currentSupervisorSed || '').trim();
            if (!normSed) {
                setSedBitacoraFeedback('⚠️ Este ticket no tiene código de SED válido.', true);
                return;
            }

            const llave = inLlave ? String(inLlave.value || '').trim() : '';
            const descripcion = inDesc ? String(inDesc.value || '').trim() : '';
            const selectedFallas = [];
            if (chipsWrap) {
                chipsWrap.querySelectorAll('.sup-sed-falla-chip.active').forEach(btn => {
                    const val = String(btn.getAttribute('data-falla') || '').trim();
                    if (val) selectedFallas.push(val);
                });
            }

            if (!llave && selectedFallas.length === 0 && !descripcion) {
                setSedBitacoraFeedback('⚠️ Ingresa llave, tipo de falla o descripción.', true);
                return;
            }

            const originalBtnText = btnSaveBitacora ? btnSaveBitacora.textContent : '';
            if (btnSaveBitacora) {
                btnSaveBitacora.disabled = true;
                btnSaveBitacora.textContent = '⏳ Guardando...';
            }
            setSedBitacoraFeedback('', false);

            try {
                const res = await svc.saveSedBitacoraEntry({
                    sed: normSed,
                    alimentador: currentSupervisorAlimentador,
                    ticket: currentSupervisorTicket || '',
                    llave,
                    tipoFalla: selectedFallas,
                    descripcion
                });

                if (res && res.success) {
                    resetSedBitacoraForm();
                    renderSedBitacoraPanel(normSed);
                    setSedBitacoraFeedback(
                        res.syncedToSheets
                            ? '✅ Guardado en Bitácora SED (Sheets).'
                            : '⚠️ Guardado localmente (pendiente de sync Sheets).',
                        false
                    );
                } else {
                    setSedBitacoraFeedback(`❌ ${(res && res.message) || 'No se pudo guardar.'}`, true);
                }
            } catch (err) {
                setSedBitacoraFeedback(`❌ Error de red: ${(err && err.message) || 'sin conexión'}`, true);
            } finally {
                if (btnSaveBitacora) {
                    btnSaveBitacora.disabled = false;
                    btnSaveBitacora.textContent = originalBtnText || '💾 Guardar en SED';
                }
            }
        };

        if (btnSaveBitacora) {
            btnSaveBitacora.addEventListener('click', handleSaveBitacora);
        }

        if (inDesc) {
            inDesc.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleSaveBitacora();
                }
            });
        }

        if (btnToggleBd && bdConfigBox) {
            btnToggleBd.addEventListener('click', () => {
                bdConfigBox.hidden = !bdConfigBox.hidden;
                if (isHidden) {
                    const svc = getSedBitacoraSvc();
                    if (inScriptUrl && svc && typeof svc.getCustomBitacoraScriptUrl === 'function') {
                        inScriptUrl.value = svc.getCustomBitacoraScriptUrl();
                    }
                    renderSedBitacoraPanel(currentSupervisorSed);
                }
            });
        }

        if (btnSaveBd) {
            btnSaveBd.addEventListener('click', async () => {
                const svc = getSedBitacoraSvc();
                if (!svc) return;
                const url = inScriptUrl ? String(inScriptUrl.value || '').trim() : '';
                if (typeof svc.setCustomBitacoraScriptUrl === 'function') {
                    svc.setCustomBitacoraScriptUrl(url);
                }
                if (typeof svc.loadSedBitacoraFromApi === 'function') {
                    await svc.loadSedBitacoraFromApi(true);
                }
                renderSedBitacoraPanel(currentSupervisorSed);
                setSedBitacoraFeedback(url ? '✅ URL de BD guardada y recargada.' : '✅ Usando BD por defecto.', false);
            });
        }

        if (btnResetBd) {
            btnResetBd.addEventListener('click', async () => {
                const svc = getSedBitacoraSvc();
                if (!svc) return;
                if (inScriptUrl) inScriptUrl.value = '';
                if (typeof svc.setCustomBitacoraScriptUrl === 'function') {
                    svc.setCustomBitacoraScriptUrl('');
                }
                if (typeof svc.loadSedBitacoraFromApi === 'function') {
                    await svc.loadSedBitacoraFromApi(true);
                }
                renderSedBitacoraPanel(currentSupervisorSed);
                setSedBitacoraFeedback('✅ Conexión restaurada por defecto.', false);
            });
        }
    }

    return {
        openSupervisorModal,
        closeSupervisorModal,
        openBulkPluzModal,
        closeBulkPluzModal,
        setBulkPluzSelectedEstado,
        updateSupervisorOperativoChipSelection,
        updateSupervisorCriticoChipSelection,
        renderSupervisorTimeline,
        renderSedBitacoraPanel,
        updateBulkPluzCounter,
        initSupervisorModalEvents,
        initOperaLogJcEvents,
        initSedBitacoraEvents,
        syncSupervisorOperaLogContext,
        syncSedBitacoraContext,
        hideJcDropdown,
        getCurrentSupervisorTicket,
        setCurrentSupervisorTicket
    };
}));
