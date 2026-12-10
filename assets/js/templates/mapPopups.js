/**
 * OMS Map Popups & Tooltips Templates
 * Modular HTML templates for Incident and SED popups on Leaflet map.
 * UMD / Browser friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.MapPopups = api;
        Object.assign(root, api);
        if (typeof window !== 'undefined' && window !== root) {
            window.MapPopups = api;
            Object.assign(window, api);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    function getEscapeHtml() {
        if (typeof root !== 'undefined' && typeof root.escapeHtml === 'function') return root.escapeHtml;
        if (typeof root !== 'undefined' && root.DomUtils && typeof root.DomUtils.escapeHtml === 'function') return root.DomUtils.escapeHtml;
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') return window.escapeHtml;
        return (val) => String(val || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function cleanSupText(val) {
        const s = String(val ?? '').trim();
        if (!s || /^n\/?a$/i.test(s) || s === '-' || s === '--' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') {
            return '';
        }
        return s;
    }

    /**
     * Convierte una coordenada decimal a formato sexagesimal (DMS), ej: 11°53'43.5"S
     */
    function decimalToDms(value, posHemisphere, negHemisphere) {
        const num = Number(value);
        if (!Number.isFinite(num)) return '';
        const hemisphere = num >= 0 ? posHemisphere : negHemisphere;
        const abs = Math.abs(num);
        let deg = Math.floor(abs);
        const minFloat = (abs - deg) * 60;
        let min = Math.floor(minFloat);
        let sec = Math.round((minFloat - min) * 600) / 10;

        if (sec >= 60) {
            sec = 0;
            min += 1;
        }
        if (min >= 60) {
            min = 0;
            deg += 1;
        }

        const minStr = String(min).padStart(2, '0');
        const secWhole = Math.floor(sec);
        const secFrac = Math.round((sec - secWhole) * 10);
        const secStr = `${String(secWhole).padStart(2, '0')}.${secFrac}`;
        return `${deg}°${minStr}'${secStr}"${hemisphere}`;
    }

    /**
     * Formatea latitud y longitud a DMS estándar: 11°53'43.5"S 77°01'17.4"W
     */
    function formatCoordsDms(lat, lon) {
        const latNum = Number(lat);
        const lonNum = Number(lon);
        if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return '';
        return `${decimalToDms(latNum, 'N', 'S')} ${decimalToDms(lonNum, 'E', 'W')}`;
    }

    /**
     * Resuelve estado, detalles y Jefe de Cuadrilla (JC) desde los registros de Supervisión PLUZ
     */
    function resolveSupervisorContext(ticket, supDataOverride) {
        const supData = supDataOverride !== undefined
            ? supDataOverride
            : (typeof getSupervisorDataForTicket === 'function' ? getSupervisorDataForTicket(ticket) : null);

        if (!supData || !supData.latest) {
            return {
                hasData: false,
                countHist: 0,
                fecha: '',
                opEst: '',
                critEst: '',
                opDet: '',
                critDet: '',
                jefeCuadrilla: '',
                finEstimado: ''
            };
        }

        const latest = supData.latest;
        const history = Array.isArray(supData.history) ? supData.history : [latest];
        const opEst = cleanSupText(latest.estadoOperativo || latest.estado);
        const critEst = cleanSupText(latest.estadoCritico);
        const opDet = cleanSupText(latest.detalleOperativo || latest.detalle);
        const critDet = cleanSupText(latest.detalleCritico);
        const finEstimado = cleanSupText(latest.finEstimado || latest.Fin_Estimado || latest.horaFinEstimada);

        let jefeCuadrilla = cleanSupText(latest.jefeCuadrilla || latest.jc);
        if (!jefeCuadrilla) {
            for (const entry of history) {
                const candidate = cleanSupText(entry && (entry.jefeCuadrilla || entry.jc));
                if (candidate) {
                    jefeCuadrilla = candidate;
                    break;
                }
            }
        }
        if (!jefeCuadrilla && opDet) {
            const jcMatch = opDet.match(/(?:^|\n|\|)\s*(?:jc|jefe\s+de\s+cuadrilla)\s*[:\-]\s*([^\n|]+)/i);
            if (jcMatch && jcMatch[1]) {
                jefeCuadrilla = cleanSupText(jcMatch[1]);
            }
        }

        return {
            hasData: true,
            countHist: history.length || 1,
            fecha: cleanSupText(latest.fecha),
            opEst: opEst || 'PENDIENTE',
            critEst,
            opDet,
            critDet,
            jefeCuadrilla,
            finEstimado
        };
    }

    function isCurrentUserAdminSafe() {
        if (typeof isCurrentUserAdmin === 'function') {
            return Boolean(isCurrentUserAdmin());
        }
        if (typeof sessionStorage !== 'undefined') {
            const role = sessionStorage.getItem('oms_user_role');
            return role === 'admin' || role === '*';
        }
        return true;
    }

    function isCurrentUserOcaSafe() {
        if (typeof isCurrentUserOca === 'function') {
            return Boolean(isCurrentUserOca());
        }
        if (typeof sessionStorage !== 'undefined') {
            return String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca';
        }
        return false;
    }

    function getContractorService() {
        if (typeof ContractorSupervisionService !== 'undefined' && ContractorSupervisionService) {
            return ContractorSupervisionService;
        }
        if (typeof window !== 'undefined' && window.ContractorSupervisionService) {
            return window.ContractorSupervisionService;
        }
        if (root && root.ContractorSupervisionService) {
            return root.ContractorSupervisionService;
        }
        return null;
    }

    function canEditContractorSafe() {
        const svc = getContractorService();
        return Boolean(svc && typeof svc.canEditContractorSupervision === 'function' && svc.canEditContractorSupervision());
    }

    function resolveContractorContext(ticket) {
        const svc = getContractorService();
        const data = (svc && typeof svc.getContractorDataForTicket === 'function')
            ? svc.getContractorDataForTicket(ticket)
            : null;

        if (!data || !data.latest) {
            return {
                hasData: false,
                estado: '',
                tecnico: '',
                tecnicoTelefono: '',
                descargo: '',
                codigo: '',
                fecha: '',
                ordenRuta: 0,
                countHist: 0,
                category: ''
            };
        }

        const latest = data.latest;
        const history = Array.isArray(data.history) ? data.history : [latest];
        const estado = cleanSupText(latest.estado || latest.Estado) || 'PENDIENTE';
        const tecnico = cleanSupText(latest.tecnico || latest.Tecnico || latest.jc || latest.JC);
        const tecnicoTelefono = cleanSupText(latest.tecnicoTelefono || latest.telefonoTecnico);
        const descargo = cleanSupText(latest.descargo || latest.Descargo);
        const codigo = cleanSupText(latest.codigo || latest.Codigo);
        const fecha = cleanSupText(latest.fecha || latest.Fecha || latest.fechaActualizacion);
        const rawOrdenRuta = latest.ordenRuta ?? latest.Orden_Ruta ?? latest.orden_ruta ?? '';
        const parsedOrdenRuta = parseInt(rawOrdenRuta, 10);
        const ordenRuta = (Number.isFinite(parsedOrdenRuta) && parsedOrdenRuta > 0) ? parsedOrdenRuta : 0;
        const category = (svc && typeof svc.getContractorMapStatusCategory === 'function')
            ? svc.getContractorMapStatusCategory(estado)
            : '';

        return {
            hasData: true,
            estado,
            tecnico,
            tecnicoTelefono,
            descargo,
            codigo,
            fecha,
            ordenRuta,
            countHist: history.length || 1,
            category
        };
    }

    function getTicketBulkSelectionOrderSafe(ticket) {
        const mgr = (typeof window !== 'undefined' && window.ContractorMapBulkManager)
            ? window.ContractorMapBulkManager
            : (root && root.ContractorMapBulkManager ? root.ContractorMapBulkManager : null);
        if (!mgr) return 0;
        if (typeof mgr.getTicketSelectionOrder === 'function') {
            const order = Number(mgr.getTicketSelectionOrder(ticket));
            return (Number.isFinite(order) && order > 0) ? order : 0;
        }
        if (typeof mgr.isTicketSelected === 'function' && mgr.isTicketSelected(ticket)) {
            return -1;
        }
        return 0;
    }

    /**
     * Construye el texto en formato ficha completa para WhatsApp (perfil PLUZ o contratista habilitado)
     */
    function buildIncidentWhatsappSummary(loc, supDataOverride, options = {}) {
        if (!loc) return '';
        const clean = (v, fallback = 'N/A') => {
            const s = cleanSupText(v);
            return s || fallback;
        };

        const isAdmin = isCurrentUserAdminSafe();
        const isContractorView = (options && typeof options.isContractorView === 'boolean')
            ? options.isContractorView
            : (!isAdmin && canEditContractorSafe());

        const ticket = clean(loc.ticket, 'S/N');
        const estado = clean(loc.estado, 'PENDIENTE').toUpperCase();
        const sla = loc.sla || null;
        const odm = clean(loc.odm);
        const empresa = clean(loc.empresa);
        const falla = clean(loc.falla);
        const sed = clean(loc.sed);
        const alimentador = clean(loc.alimentador);
        const suministro = clean(loc.suministro);
        const llamadas = (loc.llamadas !== undefined && loc.llamadas !== null && String(loc.llamadas).trim() !== '' && String(loc.llamadas).trim().toUpperCase() !== 'N/A')
            ? String(loc.llamadas).trim()
            : '0';
        const fechaInicio = clean(loc.fecha_inicio || loc.hora_inicio);
        const direccion = clean(loc.direccion, '');
        const distrito = clean(loc.distrito, '');
        const direccionCompleta = [direccion, distrito].filter(Boolean).join(' - ') || 'N/A';

        const sup = isContractorView ? null : resolveSupervisorContext(loc.ticket, supDataOverride);
        const contrCtx = isContractorView ? resolveContractorContext(loc.ticket) : null;
        const impInfo = isContractorView
            ? null
            : (loc.es_suministro_importante
                ? { titular: loc.suministro_importante_titular || 'CLIENTE IMPORTANTE' }
                : (typeof getSuministroImportante === 'function' ? getSuministroImportante(loc.suministro) : null));
        const isSedCrit = !isContractorView && Boolean(loc.es_top_critica || loc.es_sed_critica || loc.sed_reincidente);
        const isSuministroReinc = Boolean(loc.suministro_reincidente || (loc.suministro_count >= 2));

        const lines = [];
        lines.push(`*OMS ${ticket}* | ${estado}`);

        if (sla && (sla.elapsed !== undefined || sla.label)) {
            const slaRange = (sla.elapsed !== undefined && sla.maxHours !== undefined)
                ? `${sla.elapsed}h / ${sla.maxHours}h`
                : '';
            const slaLabel = cleanSupText(sla.label);
            const slaParts = [slaRange, slaLabel].filter(Boolean).join(' — ');
            if (slaParts) lines.push(`⏱️ *Plazo:* ${slaParts}`);
        }

        if (impInfo) {
            lines.push(`🔴 *Suministro Importante:* ${clean(impInfo.titular, 'CLIENTE IMPORTANTE')}`);
        }
        if (isSedCrit) {
            const sed7d = loc.sed_count > 0 ? ` (7D: ${loc.sed_count} fallas)` : '';
            lines.push(`🚨 *SED Crítica:* ${sed}${sed7d}`);
        }
        if (isSuministroReinc) {
            const sumDias = loc.suministro_ventana_dias || 7;
            const sumCount = loc.suministro_count || 2;
            lines.push(`⚠️ *Suministro Reincidente:* ${sumCount} fallas (${sumDias}D)`);
        }

        lines.push(`• *ODM:* ${odm}`);
        lines.push(`• *Empresa:* ${empresa}`);
        lines.push(`• *Falla:* ${falla}`);
        lines.push(`• *SED / Alim:* ${sed} / ${alimentador}`);
        lines.push(`• *Suministro:* ${suministro} | *Llamadas:* ${llamadas}`);
        lines.push(`• *Inicio:* ${fechaInicio}`);
        lines.push(`• *Dirección:* ${direccionCompleta}`);

        if (isContractorView) {
            if (contrCtx && contrCtx.hasData) {
                lines.push(`• *Estado Contratista:* ${contrCtx.estado}`);
                if (contrCtx.tecnico) {
                    lines.push(`• *Técnico (JC):* ${contrCtx.tecnico}`);
                }
            }
        } else {
            if (sup && sup.hasData) {
                const estadosPluz = [sup.opEst, sup.critEst].filter(Boolean).join(' / ');
                if (estadosPluz) lines.push(`• *Supervisión PLUZ:* ${estadosPluz}`);
                if (sup.opDet) lines.push(`• *Detalle PLUZ:* ${sup.opDet}`);
                if (sup.critDet) lines.push(`• *Detalle Crítico:* ${sup.critDet}`);
                if (sup.finEstimado) lines.push(`• *Fin Estimado:* ${sup.finEstimado}`);
            }

            lines.push(`• *Jefe de cuadrilla:*${sup && sup.jefeCuadrilla ? ` ${sup.jefeCuadrilla}` : ''}`);
        }

        const latNum = Number(loc.lat);
        const lonNum = Number(loc.lon);
        if (Number.isFinite(latNum) && Number.isFinite(lonNum)) {
            const dms = formatCoordsDms(latNum, lonNum);
            lines.push('');
            if (dms) lines.push(`📍 *Coordenadas:* ${dms}`);
            lines.push(`🗺️ https://www.google.com/maps?q=${latNum.toFixed(6)},${lonNum.toFixed(6)}`);
        }

        return lines.join('\n');
    }

    function fallbackCopyText(text) {
        if (typeof document === 'undefined' || !document.body) return false;
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (_) {
            ok = false;
        }
        document.body.removeChild(ta);
        return ok;
    }

    function findIncidentByTicket(ticket) {
        const key = String(ticket || '').trim().toLowerCase();
        if (!key) return null;

        const mm = (typeof markerMap !== 'undefined' && markerMap)
            ? markerMap
            : (typeof window !== 'undefined' ? window.markerMap : null);
        if (mm && typeof mm.get === 'function') {
            const entry = mm.get(key);
            if (entry && entry.loc) return entry.loc;
        }

        const locs = (typeof mapLocations !== 'undefined' && Array.isArray(mapLocations))
            ? mapLocations
            : (typeof window !== 'undefined' && Array.isArray(window.mapLocations) ? window.mapLocations : []);
        const foundLoc = locs.find(l => String(l && l.ticket || '').trim().toLowerCase() === key);
        if (foundLoc) return foundLoc;

        const tdRecs = (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords))
            ? tdOmsRecords
            : (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords) ? window.tdOmsRecords : []);
        return tdRecs.find(r => String(r && r.ticket || '').trim().toLowerCase() === key) || null;
    }

    /**
     * Copia la ficha del ticket al portapapeles (perfil PLUZ o contratista habilitado) y da feedback visual en el botón
     */
    async function copyIncidentSummary(ticket, btnEl) {
        const isAdmin = isCurrentUserAdminSafe();
        const canContractorEdit = canEditContractorSafe();
        if (!isAdmin && !canContractorEdit) return false;

        const loc = findIncidentByTicket(ticket);
        if (!loc) return false;

        const text = buildIncidentWhatsappSummary(loc, undefined, { isContractorView: !isAdmin });
        if (!text) return false;

        let copied = false;
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
                await navigator.clipboard.writeText(text);
                copied = true;
            } catch (_) {
                copied = fallbackCopyText(text);
            }
        } else {
            copied = fallbackCopyText(text);
        }

        if (copied && btnEl) {
            const prevText = (btnEl.dataset && btnEl.dataset.prevText) || btnEl.textContent || '📋';
            if (btnEl.dataset) btnEl.dataset.prevText = prevText;
            btnEl.textContent = '✅';
            if (btnEl.classList) btnEl.classList.add('is-copied');
            btnEl.title = '¡Copiado al portapapeles!';
            if (btnEl._copyResetTimer) clearTimeout(btnEl._copyResetTimer);
            btnEl._copyResetTimer = setTimeout(() => {
                btnEl.textContent = prevText;
                if (btnEl.classList) btnEl.classList.remove('is-copied');
                btnEl.title = 'Copiar ficha para WhatsApp';
            }, 1500);
        }

        return copied;
    }

    /**
     * Construye el HTML del popup de incidencia (Ticket / ODM)
     * @param {Object} loc Objeto con datos de la incidencia
     * @returns {string} HTML sanitizado para Leaflet Popup
     */
    function renderIncidentPopup(loc) {
        if (!loc) return '';
        const escapeHtml = getEscapeHtml();

        const isAdmin = isCurrentUserAdminSafe();
        const isOca = !isAdmin && isCurrentUserOcaSafe();
        const canContractorEdit = !isAdmin && !isOca && canEditContractorSafe();

        const stateClass = (typeof getOmsStatusClass === 'function') 
            ? getOmsStatusClass(loc.estado) 
            : String(loc.estado || '').toLowerCase();

        const numLlamadas = parseInt(loc.llamadas || 0, 10) || 0;
        const llamadasLabel = (loc.llamadas && loc.llamadas !== 'N/A') ? loc.llamadas : '0';

        const isSedCrit = isAdmin && (loc.es_top_critica || loc.es_sed_critica || loc.sed_reincidente);
        let sedBadgeHtml = '';
        if (isSedCrit) {
            const countTxt = loc.sed_count > 0 ? ` (7D: ${loc.sed_count}${loc.sed_reincidente ? ' 🚨' : ''})` : '';
            sedBadgeHtml = `<span class="oms-popup__badge oms-popup__badge--critical">🚨 CRÍTICA${countTxt}</span>`;
        } else if (isAdmin && loc.sed_count > 0) {
            sedBadgeHtml = `<span class="oms-popup__badge oms-popup__badge--info">(7D: ${loc.sed_count} fallas)</span>`;
        }

        // Tarjeta de suministro importante (Exclusivo Perfil PLUZ)
        const impInfo = isAdmin
            ? (loc.es_suministro_importante
                ? { titular: loc.suministro_importante_titular || 'CLIENTE IMPORTANTE' }
                : (typeof getSuministroImportante === 'function' ? getSuministroImportante(loc.suministro) : null))
            : null;
        let impCardHtml = '';
        if (impInfo) {
            impCardHtml = `
                <div class="oms-popup__important-strip popup-importante-card">
                    <span class="oms-popup__important-tag">🔴 IMPORTANTE</span>
                    <span class="oms-popup__important-name" title="${escapeHtml(impInfo.titular)}">${escapeHtml(impInfo.titular)}</span>
                </div>
            `;
        }

        // Historial y tarjeta de suministro reincidente (Exclusivo Perfil PLUZ)
        const isSuministroReinc = Boolean(loc.suministro_reincidente || (loc.suministro_count >= 2));
        let reincCardHtml = '';
        if (isSuministroReinc) {
            let historial = Array.isArray(loc.suministro_historial) ? [...loc.suministro_historial] : [];
            if (historial.length === 0 && loc.suministro && loc.suministro !== 'N/A') {
                const exList = (typeof root !== 'undefined' && Array.isArray(root.ejecutadosRecords))
                    ? root.ejecutadosRecords
                    : (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords) ? window.ejecutadosRecords : []);
                if (exList.length > 0) {
                    const sumNorm = String(loc.suministro).trim().toLowerCase();
                    const matched = exList.filter(e => String(e.suministro || e.Suministro || '').trim().toLowerCase() === sumNorm);
                    historial = matched.slice(-10).map(e => ({
                        t: e.ticket || e.Ticket || '',
                        f: e.fecha || e.Fecha || e.fecha_inicio || '',
                        falla: e.falla || e.Falla || '',
                        fr: e.falla_real || e.fallaReal || e['Falla Real'] || '',
                        nota: String(e.nota || e.Nota || e.nota_especifica || e['Nota específica'] || '').substring(0, 140),
                        tec: e.tecnico || e.Tecnico || e.empresa || e.Empresa || ''
                    }));
                }
            }
            const sumCount = parseInt(loc.suministro_count || (historial.length ? historial.length + 1 : 2), 10);
            const sumDias = loc.suministro_ventana_dias || 7;

            let itemsHtml = '';
            if (historial.length > 0) {
                itemsHtml = `
                    <div class="oms-popup__reinc-list">
                        ${historial.map(h => {
                            const tk = escapeHtml(h.t || h.ticket || 'S/N');
                            const fe = escapeHtml(h.f || h.fecha || '');
                            const falOms = escapeHtml(h.falla || 'N/A');
                            const falReal = escapeHtml(h.fr || h.falla_real || h.fallaReal || '');
                            const tec = escapeHtml(h.tec || h.tecnico || h.empresa || '');
                            const nota = escapeHtml(h.nota || h.comentario || '');
                            return `
                                <div class="oms-popup__reinc-item">
                                    <div class="oms-popup__reinc-head">
                                        <span class="oms-popup__reinc-ticket">#${tk}${fe ? ` · 🕒 ${fe}` : ''}</span>
                                        ${tec ? `<span class="oms-popup__reinc-tech">👷 ${tec}</span>` : ''}
                                    </div>
                                    <div class="oms-popup__reinc-tags">
                                        <span class="oms-popup__badge oms-popup__badge--info">OMS: ${falOms}</span>
                                        ${falReal ? `<span class="oms-popup__badge oms-popup__badge--warning">Real: ${falReal}</span>` : ''}
                                    </div>
                                    ${nota ? `<div class="oms-popup__reinc-note">"${nota}"</div>` : ''}
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            } else {
                itemsHtml = `<div class="oms-popup__reinc-empty">No se registran notas de cierres previos en el rango.</div>`;
            }

            reincCardHtml = `
                <details class="oms-popup__card oms-popup__card--reinc popup-reincidente-card">
                    <summary class="oms-popup__reinc-summary">
                        <span class="oms-popup__card-title oms-popup__card-title--reinc">🚨 Suministro Reincidente: ${escapeHtml(sumCount)} fallas (${escapeHtml(sumDias)}D)</span>
                        <span class="oms-popup__reinc-toggle">Historial <span class="oms-popup__reinc-chevron" aria-hidden="true">▾</span></span>
                    </summary>
                    ${itemsHtml}
                </details>
            `;
        }

        let supCardHtml = '';
        if (isAdmin) {
            const supCtx = resolveSupervisorContext(loc.ticket);
            if (supCtx.hasData) {
                const bClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass(supCtx.opEst) : 'sup-status-generic';
                const cClass = (typeof getCriticoBadgeClass === 'function') ? getCriticoBadgeClass(supCtx.critEst) : 'sup-status-normal';

                supCardHtml = `
                    <div class="oms-popup__card oms-popup__card--sup">
                        <div class="oms-popup__card-head">
                            <span class="oms-popup__card-title oms-popup__card-title--sup">🛡️ Supervisión PLUZ</span>
                            <div class="oms-popup__sup-badges">
                                <span class="sup-status-badge ${bClass}">${escapeHtml(supCtx.opEst)}</span>
                                ${supCtx.critEst ? `<span class="sup-status-badge ${cClass}">${escapeHtml(supCtx.critEst)}</span>` : ''}
                            </div>
                        </div>
                        ${supCtx.jefeCuadrilla ? `<div class="oms-popup__sup-line"><b>👷 JC:</b> ${escapeHtml(supCtx.jefeCuadrilla)}</div>` : ''}
                        ${supCtx.opDet ? `<div class="oms-popup__sup-line oms-popup__sup-line--op" title="${escapeHtml(supCtx.opDet)}"><b>Op:</b> "${escapeHtml(supCtx.opDet)}"</div>` : ''}
                        ${supCtx.critDet ? `<div class="oms-popup__sup-line oms-popup__sup-line--crit" title="${escapeHtml(supCtx.critDet)}"><b>Crit:</b> "${escapeHtml(supCtx.critDet)}"</div>` : ''}
                        <div class="oms-popup__card-foot">
                            <span class="oms-popup__sup-date">🕒 ${escapeHtml(supCtx.fecha)}</span>
                            <button type="button" class="oms-popup__link-btn" onclick="openSupervisorModal('${escapeHtml(loc.ticket)}')">Historial (${supCtx.countHist}) / ✏️ Editar</button>
                        </div>
                    </div>
                `;
            } else {
                supCardHtml = `
                    <div class="oms-popup__card oms-popup__card--sup-empty">
                        <span class="oms-popup__sup-empty-label">🛡️ Sin notas PLUZ</span>
                        <button type="button" class="oms-popup__btn oms-popup__btn--primary oms-popup__btn--compact" onclick="openSupervisorModal('${escapeHtml(loc.ticket)}')">➕ Reportar Novedad</button>
                    </div>
                `;
            }
        } else if (isOca) {
            const supCtx = resolveSupervisorContext(loc.ticket);
            const opEst = supCtx.hasData ? supCtx.opEst : (loc.estado_pluz && loc.estado_pluz !== 'SIN REGISTRO' ? loc.estado_pluz : '');
            if (opEst && opEst !== 'SIN REGISTRO') {
                const bClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass(opEst) : 'sup-status-generic';
                supCardHtml = `
                    <div class="oms-popup__card oms-popup__card--sup">
                        <div class="oms-popup__card-head">
                            <span class="oms-popup__card-title oms-popup__card-title--sup">🛡️ Estado PLUZ</span>
                            <div class="oms-popup__sup-badges">
                                <span class="sup-status-badge ${bClass}">${escapeHtml(opEst)}</span>
                            </div>
                        </div>
                        ${supCtx.jefeCuadrilla ? `<div class="oms-popup__sup-line"><b>👷 JC:</b> ${escapeHtml(supCtx.jefeCuadrilla)}</div>` : ''}
                    </div>
                `;
            }
        }

        let contractorCardHtml = '';
        if (canContractorEdit) {
            const contrCtx = resolveContractorContext(loc.ticket);
            if (contrCtx.hasData) {
                const badgeClass = (typeof getSupervisorBadgeClass === 'function')
                    ? getSupervisorBadgeClass(contrCtx.estado)
                    : 'sup-status-generic';
                const jcLineHtml = contrCtx.tecnico
                    ? `<div class="oms-popup__sup-line oms-popup__contractor-jc"><b>👷 JC Asignado:</b> <span class="oms-popup__contractor-jc-name">${escapeHtml(contrCtx.tecnico)}</span>${contrCtx.tecnicoTelefono ? ` <span class="oms-popup__contractor-jc-phone">· 📞 ${escapeHtml(contrCtx.tecnicoTelefono)}</span>` : ''}</div>`
                    : `<div class="oms-popup__sup-line oms-popup__contractor-jc is-unassigned"><b>👷 JC Asignado:</b> <span>Sin asignar</span></div>`;

                const contrSvc = getContractorService();
                const isClosedContr = Boolean(
                    contrSvc && typeof contrSvc.isTicketClosedForContractor === 'function'
                        ? contrSvc.isTicketClosedForContractor(loc.ticket)
                        : false
                );
                const contrActionLabel = isClosedContr
                    ? `🔒 Cerrado · Ver (${contrCtx.countHist})`
                    : `Historial (${contrCtx.countHist}) / ✏️ Actualizar`;

                const fsmDiscrepancy = (contrSvc && typeof contrSvc.evaluateFsmTechnicianDiscrepancy === 'function')
                    ? contrSvc.evaluateFsmTechnicianDiscrepancy(loc.ticket, contrCtx.tecnico, loc)
                    : null;
                const fsmMismatchHtml = (fsmDiscrepancy && fsmDiscrepancy.hasDiscrepancy && fsmDiscrepancy.fsmTecnico)
                    ? `<div class="oms-popup__fsm-mismatch">⚠️ Técnico distinto en FSM (SAP): <b>${escapeHtml(fsmDiscrepancy.fsmTecnico)}</b></div>`
                    : '';

                contractorCardHtml = `
                    <div class="oms-popup__card oms-popup__card--contractor">
                        <div class="oms-popup__card-head">
                            <span class="oms-popup__card-title oms-popup__card-title--contractor">👷 Seguimiento Contratista</span>
                            <span class="sup-status-badge ${badgeClass}">${escapeHtml(contrCtx.estado)}</span>
                        </div>
                        ${jcLineHtml}
                        ${fsmMismatchHtml}
                        ${contrCtx.descargo ? `<div class="oms-popup__sup-line oms-popup__sup-line--op" title="${escapeHtml(contrCtx.descargo)}"><b>Descargo:</b> "${escapeHtml(contrCtx.descargo)}"</div>` : ''}
                        <div class="oms-popup__card-foot">
                            <span class="oms-popup__sup-date">🕒 ${escapeHtml(contrCtx.fecha)}</span>
                            <button type="button" class="oms-popup__link-btn" onclick="openContractorSupModal('${escapeHtml(loc.ticket)}')">${contrActionLabel}</button>
                        </div>
                    </div>
                `;
            } else {
                contractorCardHtml = `
                    <div class="oms-popup__card oms-popup__card--contractor-empty">
                        <span class="oms-popup__sup-empty-label">👷 Sin seguimiento registrado</span>
                        <button type="button" class="oms-popup__btn oms-popup__btn--primary oms-popup__btn--compact" onclick="openContractorSupModal('${escapeHtml(loc.ticket)}')">✏️ Registrar Estado</button>
                    </div>
                `;
            }
        }

        const tecnicoFsm = cleanSupText(loc.tecnico_fsm || loc.tecnicoFsm || '');
        const sla = loc.sla || { statusClass: '', elapsed: '0', maxHours: '0', label: 'Sin plazo' };
        const sumBadgeHtml = isSuministroReinc
            ? `<span class="oms-popup__badge oms-popup__badge--warning">(${escapeHtml(loc.suministro_ventana_dias || 7)}D: ${escapeHtml(loc.suministro_count || 2)} fallas ⚠️)</span>`
            : (loc.suministro_count > 0 ? `<span class="oms-popup__badge oms-popup__badge--info">(7D: ${escapeHtml(loc.suministro_count)} fallas)</span>` : '');
        const callsBadgeHtml = numLlamadas >= 7
            ? `<span class="oms-popup__badge oms-popup__badge--critical">📞 ≥7 LLAMADAS</span>`
            : '';

        return `
            <div class="oms-popup">
                <div class="oms-popup__top">
                    <div class="oms-popup__header">
                        <h2 class="oms-popup__title">${loc.emoji || '⚡'} Ticket: <span class="oms-popup__mono">${escapeHtml(loc.ticket)}</span></h2>
                        <span class="status-badge ${stateClass}">${escapeHtml(loc.estado)}</span>
                    </div>
                    <div class="popup-sla-banner ${sla.statusClass}">
                        <span>⏱️ <b>${sla.elapsed}h / ${sla.maxHours}h</b></span>
                        <span>${escapeHtml(sla.label)}</span>
                    </div>
                </div>
                <div class="oms-popup__scroll">
                    ${impCardHtml}
                    <div class="oms-popup__grid">
                        <div class="oms-popup__cell"><span class="oms-popup__k">ODM</span><span class="oms-popup__v oms-popup__mono">${escapeHtml(loc.odm)}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">Empresa</span><span class="oms-popup__v">${escapeHtml(loc.empresa)}</span></div>
                        <div class="oms-popup__cell oms-popup__cell--full"><span class="oms-popup__k">Falla</span><span class="oms-popup__v">${escapeHtml(loc.falla)}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">SED Llave</span><span class="oms-popup__v"><span class="oms-popup__mono">${escapeHtml(loc.sed)}</span> ${sedBadgeHtml}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">Alimentador</span><span class="oms-popup__v">${escapeHtml(loc.alimentador || 'N/A')}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">Suministro</span><span class="oms-popup__v"><span class="oms-popup__mono">${escapeHtml(loc.suministro)}</span> ${sumBadgeHtml}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">Llamadas</span><span class="oms-popup__v"><span class="oms-popup__mono">${escapeHtml(llamadasLabel)}</span> ${callsBadgeHtml}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">Inicio</span><span class="oms-popup__v oms-popup__mono">${escapeHtml(loc.fecha_inicio)}</span></div>
                        <div class="oms-popup__cell"><span class="oms-popup__k">Distrito</span><span class="oms-popup__v">${escapeHtml(loc.distrito)}</span></div>
                        <div class="oms-popup__cell oms-popup__cell--full"><span class="oms-popup__k">Dirección</span><span class="oms-popup__v">${escapeHtml(loc.direccion)}</span></div>
                        ${tecnicoFsm ? `<div class="oms-popup__cell oms-popup__cell--full"><span class="oms-popup__k">Técnico (FSM)</span><span class="oms-popup__v">👷 ${escapeHtml(tecnicoFsm)}</span></div>` : ''}
                    </div>
                    ${reincCardHtml}
                    ${supCardHtml}
                    ${contractorCardHtml}
                </div>
                <div class="oms-popup__actions">
                    ${(isAdmin && (loc.es_sed_critica || loc.es_top_critica)) ? `
                    <button type="button" class="oms-popup__btn oms-popup__btn--critical" onclick="openCriticalSedPanel('${escapeHtml(loc.sed)}')">🔥 Ver Historial & Análisis</button>` : ''}
                    <a href="https://www.google.com/maps?q=${loc.lat},${loc.lon}" target="_blank" rel="noopener noreferrer" title="Ver Punto en Google Maps" class="oms-popup__btn oms-popup__btn--maps">📍 Google Maps</a>
                    <a href="https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lon}" target="_blank" rel="noopener noreferrer" title="Trazar Ruta en Google Maps" class="oms-popup__btn oms-popup__btn--primary oms-popup__btn--icon" aria-label="Trazar ruta en Google Maps">🚗</a>
                    ${(isAdmin || canContractorEdit) ? `
                    <button type="button" class="popup-copy-btn" onclick="copyIncidentSummary('${escapeHtml(loc.ticket)}', this)" title="Copiar ficha para WhatsApp" aria-label="Copiar ficha del ticket para WhatsApp">📋</button>` : ''}
                </div>
            </div>
        `;
    }

    /**
     * Construye el HTML del icono para el marcador de incidencia
     * @param {Object} loc Datos de la incidencia
     * @returns {string} HTML del badge de marcador
     */
    function renderIncidentIcon(loc) {
        if (!loc) return '';
        const escapeHtml = getEscapeHtml();
        const stateClass = (typeof getOmsStatusClass === 'function') 
            ? getOmsStatusClass(loc.estado) 
            : String(loc.estado || '').toLowerCase();
        const isExecution = stateClass === 'ejecucion';
        const isAssigned = stateClass === 'asignado';
        const sla = loc.sla || { statusClass: '', label: '' };
        const faultIconHtml = (typeof getFaultIconHtml === 'function') 
            ? getFaultIconHtml(loc.falla) 
            : '⚡';

        const isAdmin = isCurrentUserAdminSafe();
        const isOca = !isAdmin && isCurrentUserOcaSafe();
        const canContractorEdit = !isAdmin && !isOca && canEditContractorSafe();

        const isSuministroReinc = Boolean(loc.suministro_reincidente || (loc.suministro_count >= 2));
        const isSuministroImp = isAdmin && Boolean(loc.es_suministro_importante || (typeof isSuministroImportante === 'function' && isSuministroImportante(loc.suministro)));
        const sumCount = parseInt(loc.suministro_count || (isSuministroReinc ? ((loc.suministro_historial && loc.suministro_historial.length) ? loc.suministro_historial.length + 1 : 2) : 1), 10);
        const sumDias = loc.suministro_ventana_dias || 7;

        let titleText = `Ticket: ${escapeHtml(loc.ticket)} | ${escapeHtml(loc.falla)} | Plazo: ${escapeHtml(sla.label)}`;
        if (isSuministroImp) {
            const impTit = loc.suministro_importante_titular || ((typeof getSuministroImportante === 'function' && getSuministroImportante(loc.suministro)?.titular) || 'IMPORTANTE');
            titleText += ` | 🔴 S. IMPORTANTE: ${escapeHtml(impTit)}`;
        }
        if (isSuministroReinc) {
            titleText += ` | ⚠️ S. REINCIDENTE (${sumCount} fallas en ${sumDias} días)`;
        }

        let contractorPinClass = '';
        let bulkSelectedClass = '';
        let bulkOrderBadgeHtml = '';
        if (canContractorEdit) {
            const svc = getContractorService();
            const colorMode = Boolean(svc && typeof svc.isContractorMapColorModeEnabled === 'function' && svc.isContractorMapColorModeEnabled());
            const contrCtx = resolveContractorContext(loc.ticket);
            if (colorMode && contrCtx.hasData && contrCtx.category) {
                contractorPinClass = ` contr-pin-${contrCtx.category}`;
                titleText += ` | 👷 ${escapeHtml(contrCtx.estado)}${contrCtx.tecnico ? ' - ' + escapeHtml(contrCtx.tecnico) : ''}${contrCtx.ordenRuta ? ` · Ruta #${escapeHtml(contrCtx.ordenRuta)}` : ''}`;
            } else if (contrCtx.hasData && contrCtx.ordenRuta) {
                titleText += ` · Ruta #${escapeHtml(contrCtx.ordenRuta)}`;
            }
            const selectionOrder = getTicketBulkSelectionOrderSafe(loc.ticket);
            if (selectionOrder > 0) {
                bulkSelectedClass = ' is-bulk-selected';
                bulkOrderBadgeHtml = `<span class="marker-bulk-order-badge" aria-label="Orden de ruta ${escapeHtml(selectionOrder)}">${escapeHtml(selectionOrder)}</span>`;
            } else if (selectionOrder === -1) {
                bulkSelectedClass = ' is-bulk-selected';
            }
        }

        return `
            <div class="marker-sla-badge ${sla.statusClass}${isExecution ? ' is-execution' : ''}${isAssigned ? ' is-assigned' : ''}${loc.es_top_critica ? ' is-sed-critica-pulse' : ''}${isSuministroReinc ? ' is-suministro-reincidente' : ''}${isSuministroImp ? ' is-suministro-importante' : ''}${contractorPinClass}${bulkSelectedClass}" title="${titleText}">
                ${bulkOrderBadgeHtml}
                ${isSuministroImp ? '<span class="marker-imp-badge" title="Suministro Importante">IMP</span>' : ''}
                ${isSuministroReinc ? `<span class="marker-reinc-badge" title="Falla recurrente: ${escapeHtml(sumCount)} veces">x${escapeHtml(sumCount)}</span>` : ''}
                ${isExecution ? '<span class="marker-vehicle-backdrop" aria-hidden="true">🚚</span>' : ''}
                ${isAssigned ? '<span class="marker-assigned-backdrop" aria-hidden="true">👷</span>' : ''}
                <span class="marker-fault-icon">${faultIconHtml}</span>
            </div>
        `;
    }

    /**
     * Construye el HTML del popup de perímetro / nube SED
     * @param {Object} sedData Datos agregados de la SED
     * @returns {string} HTML sanitizado para Leaflet Popup de la SED
     */
    function renderSedPopup(sedData) {
        if (!sedData) return '';
        const escapeHtml = getEscapeHtml();
        const strokeColor = sedData.strokeColor ? escapeHtml(sedData.strokeColor) : '';
        const tickets = Array.isArray(sedData.tickets) ? sedData.tickets : [];
        const count = sedData.count || tickets.length;
        const isCritical = Boolean(sedData.es_critica || sedData.sed_reincidente || (sedData.sed_count > 2));
        const accentAttr = strokeColor ? ` style="--sed-accent: ${strokeColor};"` : '';

        return `
            <div class="oms-popup oms-popup--sed"${accentAttr}>
                <div class="oms-popup__header oms-popup__header--sed">
                    <h2 class="oms-popup__title oms-popup__title--sed">
                        📐 <span class="oms-popup__mono">Zona aproximada SED: ${escapeHtml(sedData.sed)}</span>
                    </h2>
                </div>
                <div class="oms-popup__meta">
                    <div class="oms-popup__row"><b class="oms-popup__label">Tickets activos:</b> <span class="oms-popup__mono">${count}</span></div>
                    <div class="oms-popup__row"><b class="oms-popup__label">Alimentador:</b> ${escapeHtml(sedData.alimentador || 'N/A')}</div>
                    <div class="oms-popup__row"><b class="oms-popup__label">Empresa:</b> ${escapeHtml(sedData.empresa || 'N/A')}</div>
                </div>
                ${isCritical ? `<div class="oms-popup__card oms-popup__card--important"><div class="oms-popup__card-title oms-popup__card-title--important">🚨 SED CRÍTICA / REINCIDENTE (${sedData.sed_count || 0} fallas en 7D)</div></div>` : ''}
                <div class="oms-popup__sed-tickets">
                    <b class="oms-popup__label">Tickets:</b>
                    <ul class="oms-popup__sed-list">
                        ${tickets.map(t => `<li>Ticket <b class="oms-popup__mono">${escapeHtml(t.ticket)}</b> - ${escapeHtml(t.falla)} (${escapeHtml(t.sla ? t.sla.label : '')})</li>`).join('')}
                    </ul>
                </div>
            </div>
        `;
    }

    return {
        renderIncidentPopup,
        renderIncidentIcon,
        renderSedPopup,
        formatCoordsDms,
        resolveSupervisorContext,
        resolveContractorContext,
        buildIncidentWhatsappSummary,
        copyIncidentSummary,
        escapeHtml: getEscapeHtml()
    };
}));
