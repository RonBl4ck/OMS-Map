/**
 * assets/js/46-contratista-view.js
 * Vista dedicada de Supervisión Contratista — Registros Activos
 * Muestra únicamente los registros activos en `window.contractorRecordsMap`
 * con aislamiento estricto por empresa para usuarios contratistas y vista global para admin PLUZ.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ContratistaView = api;
        root.renderContratistaView = api.renderContratistaView;
        if (typeof window !== 'undefined' && window !== root) {
            window.ContratistaView = api;
            window.renderContratistaView = api.renderContratistaView;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {

    let contratistaEventsBound = false;
    let lastVisibleEntries = [];

    const EN_CURSO_STATES = new Set([
        'EN CAMINO',
        'EN EJECUCION',
        'PENDIENTE',
        'IMPEDIDO'
    ]);

    const EJECUTADO_STATES = new Set([
        'EJECUTADO',
        'C. CAMPO',
        'C.CAMPO'
    ]);

    function normalizeText(val) {
        return String(val === null || val === undefined ? '' : val)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .toUpperCase();
    }

    function cleanVal(raw) {
        if (raw === null || raw === undefined || raw === '') return '';
        const s = String(raw).trim();
        return (/^n\/?a$/i.test(s) || s === '--' || s === 'null' || s === 'undefined') ? '' : s;
    }

    function escapeHtmlSafe(val) {
        if (typeof root !== 'undefined' && typeof root.escapeHtml === 'function') {
            return root.escapeHtml(val);
        }
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(val);
        }
        return String(val === null || val === undefined ? '' : val).replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[c]));
    }

    function getBadgeClassSafe(status) {
        if (typeof root !== 'undefined' && typeof root.getSupervisorBadgeClass === 'function') {
            return root.getSupervisorBadgeClass(status);
        }
        if (typeof window !== 'undefined' && typeof window.getSupervisorBadgeClass === 'function') {
            return window.getSupervisorBadgeClass(status);
        }
        const s = normalizeText(status).toLowerCase();
        if (s.includes('camino')) return 'sup-status-en-camino';
        if (s.includes('sitio')) return 'sup-status-en-sitio';
        if (s.includes('ejecuc')) return 'sup-status-en-ejecucion';
        if (s.includes('pendient')) return 'sup-status-pendiente';
        if (s.includes('impedid')) return 'sup-status-impedido';
        if (s.includes('derivad')) return 'sup-status-derivado';
        if (s.includes('ejecutad') || s.includes('normaliz') || s.includes('resuelt') || s.includes('cerrad') || s.includes('campo')) {
            return 'sup-status-normalizado';
        }
        return 'sup-status-generic';
    }

    function parseFechaTimestamp(fechaStr) {
        const s = cleanVal(fechaStr);
        if (!s) return 0;
        const isoLike = s.includes('T') ? s : s.replace(' ', 'T');
        const ts = Date.parse(isoLike);
        if (!Number.isNaN(ts)) return ts;
        // Fallback para formato DD/MM/YYYY HH:mm(:ss)
        const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (m) {
            const d = new Date(
                Number(m[3]),
                Number(m[2]) - 1,
                Number(m[1]),
                Number(m[4] || 0),
                Number(m[5] || 0),
                Number(m[6] || 0)
            ).getTime();
            if (!Number.isNaN(d)) return d;
        }
        return 0;
    }

    /**
     * Extrae y filtra los registros activos visibles desde `recordsMap`.
     * Función pura para facilitar pruebas unitarias y reutilización.
     */
    function getVisibleContractorEntries({
        recordsMap,
        role = '',
        assignedContractor = '',
        estadoFilter = '',
        empresaFilter = '',
        query = ''
    } = {}) {
        if (!recordsMap || typeof recordsMap.values !== 'function') return [];

        const normRole = String(role || '').trim().toLowerCase();
        const isAdmin = normRole === 'admin';
        const normAssigned = String(assignedContractor || '').trim().toUpperCase();
        const normEstado = normalizeText(estadoFilter);
        const normEmpresa = String(empresaFilter || '').trim().toUpperCase();
        const normQuery = normalizeText(query);

        const entries = [];
        for (const rec of recordsMap.values()) {
            const latest = rec && rec.latest ? rec.latest : null;
            if (!latest || typeof latest !== 'object') continue;

            const rowEmpresa = String(latest.empresa || '').trim().toUpperCase();

            // Seguridad / aislamiento estricto por contratista
            if (!isAdmin) {
                if (!normAssigned || normAssigned === '*') continue;
                if (rowEmpresa !== normAssigned) continue;
            } else if (normEmpresa && normEmpresa !== 'ALL') {
                if (rowEmpresa !== normEmpresa) continue;
            }

            if (normEstado && normEstado !== 'ALL') {
                if (normalizeText(latest.estado) !== normEstado) continue;
            }

            if (normQuery) {
                const haystack = normalizeText([
                    latest.ticket,
                    latest.odm,
                    latest.tecnico,
                    latest.tecnicoTelefono,
                    latest.tecnicoInfo,
                    latest.codigo,
                    latest.descargo,
                    latest.sed,
                    latest.suministro
                ].filter(Boolean).join(' '));
                if (!haystack.includes(normQuery)) continue;
            }

            entries.push(latest);
        }

        entries.sort((a, b) => {
            const diff = parseFechaTimestamp(b.fecha) - parseFechaTimestamp(a.fecha);
            if (diff !== 0) return diff;
            return String(b.fecha || '').localeCompare(String(a.fecha || ''));
        });

        return entries;
    }

    /**
     * Calcula los 4 KPIs operativos de la vista Contratista.
     */
    function computeContractorKpis(entries) {
        const list = Array.isArray(entries) ? entries : [];
        let enCurso = 0;
        let ejecutados = 0;
        let conDescargo = 0;

        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (!row) continue;
            const st = normalizeText(row.estado);
            if (EN_CURSO_STATES.has(st)) enCurso++;
            if (EJECUTADO_STATES.has(st)) ejecutados++;
            if (cleanVal(row.codigo) && cleanVal(row.descargo)) conDescargo++;
        }

        return {
            total: list.length,
            enCurso,
            ejecutados,
            conDescargo
        };
    }

    function escapeCsvCell(value) {
        const str = String(value === null || value === undefined ? '' : value);
        if (/[",\r\n]/.test(str)) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    function buildContratistaCsvContent(entries) {
        const headers = [
            'Ticket',
            'ODM',
            'Empresa',
            'Estado',
            'Técnico (JC)',
            'Teléfono Técnico',
            'Info Técnico',
            'Código',
            'Hora Restauración',
            'Descargo',
            'SED',
            'Suministro',
            'Intervalo',
            'Actualización',
            'Usuario'
        ];
        const rows = (Array.isArray(entries) ? entries : []).map(r => [
            cleanVal(r.ticket),
            cleanVal(r.odm),
            cleanVal(r.empresa),
            cleanVal(r.estado),
            cleanVal(r.tecnico),
            cleanVal(r.tecnicoTelefono),
            cleanVal(r.tecnicoInfo),
            cleanVal(r.codigo),
            cleanVal(r.horaRestauracion),
            cleanVal(r.descargo),
            cleanVal(r.sed),
            cleanVal(r.suministro),
            cleanVal(r.intervalo),
            cleanVal(r.fecha),
            cleanVal(r.usuario)
        ].map(escapeCsvCell).join(','));

        return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    }

    function exportContratistaCsv(entries) {
        const list = Array.isArray(entries) ? entries : lastVisibleEntries;
        if (!list || list.length === 0) {
            if (typeof alert === 'function') {
                alert('No hay registros activos visibles para exportar.');
            }
            return false;
        }

        const csvContent = buildContratistaCsvContent(list);
        if (typeof Blob === 'undefined' || typeof document === 'undefined' || typeof URL === 'undefined') {
            return csvContent;
        }

        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const dateTag = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const filename = `supervision_contratista_activos_${dateTag}.csv`;

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    }

    function syncSelectOptions(selectEl, values, allLabel) {
        if (!selectEl) return;
        const prevVal = selectEl.value || '';
        const sorted = Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b));
        const optionsHtml = [`<option value="">${escapeHtmlSafe(allLabel)}</option>`]
            .concat(sorted.map(v => `<option value="${escapeHtmlSafe(v)}">${escapeHtmlSafe(v)}</option>`))
            .join('');
        selectEl.innerHTML = optionsHtml;
        if (prevVal && sorted.includes(prevVal)) {
            selectEl.value = prevVal;
        } else {
            selectEl.value = '';
        }
    }

    function bindContratistaEventsOnce() {
        if (contratistaEventsBound || typeof document === 'undefined') return;
        const overlay = document.getElementById('contratistaOverlay');
        if (!overlay) return;
        contratistaEventsBound = true;

        const searchInput = document.getElementById('inputContratistaSearch');
        const estadoSelect = document.getElementById('selectContratistaEstado');
        const empresaSelect = document.getElementById('selectContratistaEmpresa');
        const btnExport = document.getElementById('btnExportContratistaCsv');

        if (searchInput) {
            const onSearch = typeof debounceUi === 'function'
                ? debounceUi(() => renderContratistaView(), 120)
                : () => renderContratistaView();
            searchInput.addEventListener('input', onSearch);
        }
        if (estadoSelect) {
            estadoSelect.addEventListener('change', () => renderContratistaView());
        }
        if (empresaSelect) {
            empresaSelect.addEventListener('change', () => renderContratistaView());
        }
        if (btnExport) {
            btnExport.addEventListener('click', () => exportContratistaCsv(lastVisibleEntries));
        }
    }

    function renderContratistaView() {
        if (typeof document === 'undefined') return [];
        bindContratistaEventsOnce();

        const recordsMap = (typeof window !== 'undefined' && window.contractorRecordsMap instanceof Map)
            ? window.contractorRecordsMap
            : (root && root.contractorRecordsMap instanceof Map ? root.contractorRecordsMap : new Map());

        const storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
        const role = String(storage ? (storage.getItem('oms_user_role') || '') : '').trim().toLowerCase();
        const assignedContractor = String(storage ? (storage.getItem('oms_assigned_contractor') || '') : '').trim();
        const isAdmin = role === 'admin';

        const svc = (typeof window !== 'undefined' && window.ContractorSupervisionService)
            ? window.ContractorSupervisionService
            : (root && root.ContractorSupervisionService ? root.ContractorSupervisionService : null);
        const canEdit = Boolean(svc && typeof svc.canEditContractorSupervision === 'function' && svc.canEditContractorSupervision());

        const searchInput = document.getElementById('inputContratistaSearch');
        const estadoSelect = document.getElementById('selectContratistaEstado');
        const empresaSelect = document.getElementById('selectContratistaEmpresa');
        const empresaWrap = document.getElementById('contratistaEmpresaFilterWrap');

        if (empresaWrap) {
            empresaWrap.style.display = isAdmin ? '' : 'none';
        } else if (empresaSelect) {
            empresaSelect.style.display = isAdmin ? '' : 'none';
        }

        // Poblar filtros dinámicos con el universo permitido para el usuario
        const scopedAll = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor
        });

        syncSelectOptions(
            estadoSelect,
            scopedAll.map(r => cleanVal(r.estado).toUpperCase()),
            'Todos los estados'
        );

        if (isAdmin) {
            syncSelectOptions(
                empresaSelect,
                scopedAll.map(r => cleanVal(r.empresa).toUpperCase()),
                'Todas las empresas'
            );
        }

        const estadoFilter = estadoSelect ? estadoSelect.value : '';
        const empresaFilter = (isAdmin && empresaSelect) ? empresaSelect.value : '';
        const query = searchInput ? searchInput.value : '';

        const entries = getVisibleContractorEntries({
            recordsMap,
            role,
            assignedContractor,
            estadoFilter,
            empresaFilter,
            query
        });

        lastVisibleEntries = entries;

        // Actualizar KPIs
        const kpis = computeContractorKpis(entries);
        const elTotal = document.getElementById('contrKpiTotal');
        const elEnCurso = document.getElementById('contrKpiEnCurso');
        const elEjecutados = document.getElementById('contrKpiEjecutados');
        const elConDescargo = document.getElementById('contrKpiConDescargo');
        const elCount = document.getElementById('contratistaFilteredCount');

        if (elTotal) elTotal.textContent = String(kpis.total);
        if (elEnCurso) elEnCurso.textContent = String(kpis.enCurso);
        if (elEjecutados) elEjecutados.textContent = String(kpis.ejecutados);
        if (elConDescargo) elConDescargo.textContent = String(kpis.conDescargo);
        if (elCount) elCount.textContent = String(entries.length);

        const tbody = document.getElementById('contratistaTableBody');
        if (!tbody) return entries;

        if (entries.length === 0) {
            const emptyMsg = scopedAll.length === 0
                ? 'Aún no existen registros activos de supervisión del contratista.'
                : 'No se encontraron registros que coincidan con los filtros aplicados.';
            tbody.innerHTML = `
                <tr>
                    <td colspan="13" class="td-empty-cell">${escapeHtmlSafe(emptyMsg)}</td>
                </tr>
            `;
            return entries;
        }

        tbody.innerHTML = entries.map(row => {
            const ticket = cleanVal(row.ticket);
            const escTicket = escapeHtmlSafe(ticket);
            const estado = cleanVal(row.estado) || 'PENDIENTE';
            const badgeClass = getBadgeClassSafe(estado);
            const descargo = cleanVal(row.descargo);

            let actionHtml = '<span class="sup-cell-muted">—</span>';
            if (canEdit) {
                actionHtml = `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn" onclick="openContractorSupModal('${escTicket}')" title="Editar seguimiento y descargo del ticket ${escTicket}">✏️ Editar</button>`;
            } else if (isAdmin) {
                actionHtml = `<button type="button" class="ops-btn ops-btn-secondary ops-btn-sm contr-action-btn" onclick="openSupervisorModal('${escTicket}')" title="Abrir ticket ${escTicket} en Supervisión PLUZ">🛡️ Ver en PLUZ</button>`;
            }

            const tecnicoName = cleanVal(row.tecnico);
            const tecnicoTel = cleanVal(row.tecnicoTelefono);
            const tecnicoInfo = cleanVal(row.tecnicoInfo);
            const telDigits = tecnicoTel.replace(/\D+/g, '');
            const tecnicoCellHtml = tecnicoName
                ? `
                    <div class="sup-cell-jc">${escapeHtmlSafe(tecnicoName)}</div>
                    ${tecnicoTel ? `<div class="sup-cell-jc-phone"><span>📞 ${escapeHtmlSafe(tecnicoTel)}</span>${telDigits ? `<button type="button" class="sup-jc-copy-btn sup-jc-copy-btn-xs" onclick="event.stopPropagation(); if(typeof OperaLogService!=='undefined') OperaLogService.copyPhoneNumber('${escapeHtmlSafe(telDigits)}', this);" title="Copiar celular" aria-label="Copiar celular">📋</button>` : ''}</div>` : ''}
                    ${tecnicoInfo ? `<div class="contractor-sup-meta">${escapeHtmlSafe(tecnicoInfo)}</div>` : ''}
                `
                : '<span class="sup-cell-muted">--</span>';

            return `
                <tr>
                    <td class="td-cell-mono"><strong>${escTicket || '--'}</strong></td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.odm) || '--')}</td>
                    <td><span class="tech-tag-badge tech-tag-empresa">${escapeHtmlSafe(cleanVal(row.empresa) || '--')}</span></td>
                    <td><span class="sup-status-badge ${badgeClass}">${escapeHtmlSafe(estado)}</span></td>
                    <td>${tecnicoCellHtml}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.codigo) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.horaRestauracion) || '--')}</td>
                    <td class="contratista-descargo-cell" title="${escapeHtmlSafe(descargo)}">${descargo ? escapeHtmlSafe(descargo) : '<span class="sup-cell-muted">Sin descargo</span>'}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.sed) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.suministro) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.intervalo) || '--')}</td>
                    <td class="td-cell-mono">${escapeHtmlSafe(cleanVal(row.fecha) || '--')}</td>
                    <td class="td-cell-center">${actionHtml}</td>
                </tr>
            `;
        }).join('');

        return entries;
    }

    return {
        getVisibleContractorEntries,
        computeContractorKpis,
        buildContratistaCsvContent,
        exportContratistaCsv,
        renderContratistaView
    };
}));
