        const techKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const techTodayKey = () => { const value = new Date(); return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`; };
        const techDateValue = value => {
            if (!value) return null;
            if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
            const str = String(value).trim();
            if (!str) return null;
            const matchIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
            if (matchIso) {
                return new Date(+matchIso[1], +matchIso[2] - 1, +matchIso[3], +(matchIso[4] || 0), +(matchIso[5] || 0), +(matchIso[6] || 0));
            }
            const matchLat = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
            if (matchLat) {
                return new Date(+matchLat[3], +matchLat[2] - 1, +matchLat[1], +(matchLat[4] || 0), +(matchLat[5] || 0), +(matchLat[6] || 0));
            }
            const fallback = new Date(str);
            return Number.isNaN(fallback.getTime()) ? null : fallback;
        };
        const isSameTechDay = (value, targetDate = new Date()) => {
            const date = techDateValue(value);
            if (!date) return false;
            return date.getFullYear() === targetDate.getFullYear() &&
                   date.getMonth() === targetDate.getMonth() &&
                   date.getDate() === targetDate.getDate();
        };
        const techDurationLabel = seconds => { const safe = Math.max(0, Math.floor(seconds || 0)); return `${Math.floor(safe / 3600)}h ${String(Math.floor((safe % 3600) / 60)).padStart(2, '0')}m`; };
        const techSecondsSinceLast = row => {
            const seconds = Number(row['Segundos desde último trabajo']);
            return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
        };
        function techActivityStatus(seconds) {
            if (seconds > 4 * 3600) return { key: 'alert', label: 'Sin cierre >4h' };
            if (seconds > 2 * 3600) return { key: 'attention', label: 'Atención requerida' };
            return { key: 'recent', label: 'Activo recientemente' };
        }
        const TECH_FILTER_FIELDS = {'día':'techDate', Empresa:'techCompany', 'Tecnico visible':'techName', Skill:'techSkill', 'Zona / SET':'techZone', 'Estado de orden':'techState'};
        const TECH_FILTER_LABELS = {techDate:'Fecha', techCompany:'Empresa', techName:'Técnico', techSkill:'Skill', techZone:'Zona / SET', techState:'Estado'};
        let techFilterControls = {};
        let techChartMode = 'hierarchy';
        let currentTechSortCol = 'dia';
        let currentTechSortDir = 'desc';
        function techPickField(row, keys) {
            if (!row || typeof row !== 'object') return '';
            for (const key of keys) {
                if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
                    return String(row[key]).trim();
                }
            }
            const rowKeys = Object.keys(row);
            for (const key of keys) {
                const lower = key.toLowerCase();
                const found = rowKeys.find(rk => rk.toLowerCase() === lower);
                if (found && row[found] !== undefined && row[found] !== null && String(row[found]).trim() !== '') {
                    return String(row[found]).trim();
                }
            }
            return '';
        }
        function formatTechLocalIso(date) {
            if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
            const y = date.getFullYear();
            const m = String(date.getMonth() + 1).padStart(2, '0');
            const d = String(date.getDate()).padStart(2, '0');
            const hh = String(date.getHours()).padStart(2, '0');
            const mm = String(date.getMinutes()).padStart(2, '0');
            const ss = String(date.getSeconds()).padStart(2, '0');
            return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
        }
        function getEjecutadosForTecnicos() {
            if (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords)) {
                return window.ejecutadosRecords;
            }
            if (typeof ejecutadosRecords !== 'undefined' && Array.isArray(ejecutadosRecords)) {
                return ejecutadosRecords;
            }
            if (typeof omsStore !== 'undefined' && typeof omsStore.get === 'function') {
                const stored = omsStore.get('ejecutadosRecords');
                if (Array.isArray(stored)) return stored;
            }
            return [];
        }
        function buildUnassignedTechRows(baseTechRecords, ejecutadosList) {
            const assignedTicketKeys = new Set();
            (Array.isArray(baseTechRecords) ? baseTechRecords : []).forEach(row => {
                parseTechTickets(row).forEach(ticket => {
                    const key = techSearchKey(ticket?.ticket);
                    if (key) assignedTicketKeys.add(key);
                });
            });

            const seenUnmatchedKeys = new Set();
            const groups = new Map();

            (Array.isArray(ejecutadosList) ? ejecutadosList : []).forEach(row => {
                const restorationRaw = techPickField(row, [
                    'Hora de restauración', 'Hora de restauracion', 'Hora de restauracin',
                    'Fecha de restauración', 'Fecha de restauracion', 'Fecha Cierre'
                ]);
                const finDate = techDateValue(restorationRaw);
                if (!finDate) return;

                const ticketVal = techPickField(row, ['Ticket', 'ticket', 'INCIDENCIA', 'Incidencia']);
                const ticketKey = techSearchKey(ticketVal);
                if (ticketKey) {
                    if (assignedTicketKeys.has(ticketKey) || seenUnmatchedKeys.has(ticketKey)) return;
                    seenUnmatchedKeys.add(ticketKey);
                }

                const dia = `${finDate.getFullYear()}-${String(finDate.getMonth() + 1).padStart(2, '0')}-${String(finDate.getDate()).padStart(2, '0')}`;
                const empresa = techPickField(row, ['Empresa', 'Contratista', 'CONTRATISTA', 'empresa', 'Pto.tbjo.responsable']) || 'Sin empresa';
                const groupKey = `${dia}|${techKey(empresa) || empresa.toUpperCase()}`;

                const inicioRaw = techPickField(row, ['Hora de inicio', 'Hora de Inicio', 'Fecha Inicio', 'Fecha de Inicio', 'inicio']);
                const inicioDate = techDateValue(inicioRaw);
                let duracion = techPickField(row, ['Duración', 'Duracion', 'duracion']);
                if (inicioDate && finDate && finDate.getTime() >= inicioDate.getTime()) {
                    duracion = techDurationLabel((finDate.getTime() - inicioDate.getTime()) / 1000);
                } else if (!duracion) {
                    duracion = '--';
                }

                const estado = techPickField(row, ['Estado', 'Estado de orden', 'estado', 'Situación', 'Situacion']) || 'Sin estado';
                const zona = techPickField(row, ['Zona', 'Zona / SET', 'SET', 'zona']);

                const detail = {
                    ticket: ticketVal,
                    odm: techPickField(row, ['ODM', 'odm', 'Orden', 'Nro ODM']),
                    tipo: techPickField(row, ['Tipo de falla', 'Tipo de Falla', 'Tipo de Equipo probable de falla', 'Tipo', 'tipo']),
                    sed: techPickField(row, ['SED', 'sed', 'Subestación', 'Subestacion']),
                    distrito: techPickField(row, ['Distrito', 'distrito']),
                    inicio: inicioRaw,
                    fin: restorationRaw,
                    duracion,
                    estado,
                    nota: techPickField(row, ['Nota', 'nota', 'Observación', 'Observacion', 'Observaciones', 'Comentario', 'Comentarios'])
                };

                if (!groups.has(groupKey)) {
                    groups.set(groupKey, {
                        dia,
                        empresa,
                        minDate: finDate,
                        maxDate: finDate,
                        zonaCounts: new Map(),
                        states: new Map(),
                        tickets: []
                    });
                }
                const group = groups.get(groupKey);
                if (finDate.getTime() < group.minDate.getTime()) group.minDate = finDate;
                if (finDate.getTime() > group.maxDate.getTime()) group.maxDate = finDate;
                if (zona) group.zonaCounts.set(zona, (group.zonaCounts.get(zona) || 0) + 1);
                if (estado) {
                    const stKey = techKey(estado) || estado.toUpperCase();
                    if (!group.states.has(stKey)) group.states.set(stKey, estado);
                }
                group.tickets.push(detail);
            });

            const result = [];
            groups.forEach(group => {
                let topZona = '--';
                let topZonaCount = 0;
                group.zonaCounts.forEach((count, zonaName) => {
                    if (count > topZonaCount) {
                        topZonaCount = count;
                        topZona = zonaName;
                    }
                });
                const uniqueStates = [...group.states.values()];
                const orderState = uniqueStates.length === 1
                    ? uniqueStates[0]
                    : (uniqueStates.length > 1 ? 'Mixto (OMS)' : 'Sin estado');

                result.push({
                    'día': group.dia,
                    'Tecnico visible': 'Sin asignar',
                    Skill: 'Sin técnico FSM',
                    Empresa: group.empresa,
                    'Zona / SET': topZona,
                    'Estado de orden': orderState,
                    'Primer trabajo': formatTechLocalIso(group.minDate),
                    'Último trabajo': formatTechLocalIso(group.maxDate),
                    'Cantidad de trabajos': group.tickets.length,
                    'Segundos desde último trabajo': 0,
                    'Tickets_Detalle': JSON.stringify(group.tickets),
                    __isSynthetic: true
                });
            });

            return result;
        }
        function techAllowedRecords() {
            const contractor = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_assigned_contractor') : null) || '*';
            const allowed = contractor.split(',').map(s => techKey(s.trim())).filter(Boolean);
            const baseList = Array.isArray(tecnicosRecords) ? tecnicosRecords : [];
            const baseAllowed = baseList.filter(row => contractor === '*' || allowed.includes(techKey(row.Empresa)));
            const execAllowed = getEjecutadosForTecnicos().filter(row => {
                if (contractor === '*') return true;
                const emp = techPickField(row, ['Empresa', 'Contratista', 'CONTRATISTA', 'empresa', 'Pto.tbjo.responsable']);
                return allowed.includes(techKey(emp));
            });
            return baseAllowed.concat(buildUnassignedTechRows(baseAllowed, execAllowed));
        }
        function techFilterValues() {
            return Object.fromEntries(Object.values(TECH_FILTER_FIELDS).map(id => {
                const ctrl = techFilterControls[id];
                return [id, ctrl?.isAllSelected() ? [] : (ctrl?.getSelected() || [])];
            }));
        }
        function techMatchesFilters(row, values, excludedId = '') {
            return Object.entries(TECH_FILTER_FIELDS).every(([field, id]) => {
                const selected = values[id];
                return id === excludedId || matchesMultiSelection(row[field], selected);
            });
        }
        function refreshTechFilterOptions() {
            const allowed = techAllowedRecords();
            const selections = techFilterValues();
            Object.entries(TECH_FILTER_FIELDS).forEach(([field, id]) => {
                techFilterControls[id]?.setOptions(getFacetedFilterValues(allowed, field, TECH_FILTER_FIELDS, selections, id));
            });
        }
        function applyTechFilters() {
            refreshTechFilterOptions();
            renderTecnicos();
        }
        function initializeTechFilters() {
            const allowed = techAllowedRecords();
            techFilterControls = {};
            Object.entries(TECH_FILTER_FIELDS).forEach(([field, id]) => {
                techFilterControls[id] = initMultiSelect(id, TECH_FILTER_LABELS[id], allowed.map(row => String(row[field] || '')).filter(Boolean), applyTechFilters);
            });
            // Por defecto filtrar por el día actual (o el día más reciente si hoy no tiene registros)
            const dateOptions = techFilterControls.techDate ? [...new Set(allowed.map(row => String(row['día'] || '')).filter(Boolean))] : [];
            const today = new Date();
            const todayOptions = dateOptions.filter(opt => isSameTechDay(opt, today));
            if (todayOptions.length > 0) {
                techFilterControls.techDate.setSelected(todayOptions, false);
            } else if (dateOptions.length > 0) {
                const sortedDates = [...dateOptions].sort((a, b) => (techDateValue(b)?.getTime() || 0) - (techDateValue(a)?.getTime() || 0));
                if (sortedDates[0]) {
                    techFilterControls.techDate.setSelected([sortedDates[0]], false);
                }
            }
            refreshTechFilterOptions();
        }

        function toggleTechChartMode() {
            techChartMode = techChartMode === 'technicians' ? 'hierarchy' : 'technicians';
            const button = document.getElementById('btnTechChartMode');
            if (button) {
                button.textContent = techChartMode === 'technicians' ? 'Vista jerárquica' : 'Vista por técnicos';
                button.setAttribute('aria-pressed', String(techChartMode === 'technicians'));
            }
            renderTecnicos();
        }
        function techSortValue(row, key) {
            const values = {dia: row['día'], tecnico: row['Tecnico visible'], skill: row.Skill, empresa: row.Empresa, zona: row['Zona / SET'], estado: row['Estado de orden'], primer: techDateValue(row['Primer trabajo'])?.getTime() || 0, ultimo: techDateValue(row['Último trabajo'])?.getTime() || 0, trabajos: Number(row['Cantidad de trabajos']) || 0, tiempo: techSecondsSinceLast(row), alerta: techSecondsSinceLast(row) > 4 * 3600 ? 1 : 0};
            return values[key] ?? '';
        }
        function updateTechSortHeaderIcons() {
            document.querySelectorAll('[data-tech-sort]').forEach(header => {
                const key = header.dataset.techSort, label = header.dataset.label;
                header.innerHTML = `${escapeHtml(label)} <span style="opacity:${key === currentTechSortCol ? '1' : '.35'}">${key === currentTechSortCol ? (currentTechSortDir === 'asc' ? '▲' : '▼') : '↕'}</span>`;
            });
        }
        function sortTecnicosTable(key) {
            if (currentTechSortCol === key) currentTechSortDir = currentTechSortDir === 'asc' ? 'desc' : 'asc';
            else { currentTechSortCol = key; currentTechSortDir = 'asc'; }
            renderTecnicos();
        }
        function getVisibleTechRecords() {
            const query = String(document.getElementById('inputFilterTecnicos')?.value || '').trim().toLowerCase();
            const filters = techFilterValues();
            return techAllowedRecords().filter(row => {
                if (query && !Object.values(row).join(' ').toLowerCase().includes(query)) return false;
                return techMatchesFilters(row, filters);
            });
        }
        function techChartScope() {
            const filters = techFilterValues();
            const companies = filters.techCompany || [];
            const skills = filters.techSkill || [];
            if (techChartMode === 'technicians' || skills.length) return { field:'Tecnico visible', label:'técnico', title:'Cierres por técnico', subtitle:skills.length ? `Skill: ${skills.join(', ')}` : 'Comparación general de técnicos' };
            if (companies.length) return { field:'Skill', label:'skill', title:'Cierres por skill', subtitle:companies.join(', ') };
            return { field:'Empresa', label:'empresa', title:'Cierres por contratista', subtitle:'Vista general' };
        }
        function renderTechCharts(records) {
            const target = document.getElementById('techCharts');
            if (!target) return;
            const scope = techChartScope();
            if (!records.length) {
                target.innerHTML = `<section class="tech-chart-card" style="grid-column:1 / -1"><h3 class="tech-chart-title">${escapeHtml(scope.title)}</h3><p class="tech-chart-subtitle">No hay registros para los filtros seleccionados.</p></section>`;
                return;
            }
            const grouped = new Map();
            records.forEach(row => {
                const label = String(row[scope.field] || `Sin ${scope.label}`);
                grouped.set(label, (grouped.get(label) || 0) + (Number(row['Cantidad de trabajos']) || 0));
            });
            const rows = [...grouped.entries()].map(([label, value]) => ({label, value})).sort((a,b) => b.value - a.value || a.label.localeCompare(b.label, 'es'));
            const average = rows.reduce((sum, row) => sum + row.value, 0) / rows.length;
            const maxValue = Math.max(1, ...rows.map(row => row.value), average);
            const width = 680, left = 172, right = 40, top = 25, rowHeight = 25, height = Math.max(210, top + rows.length * rowHeight + 24), plotWidth = width - left - right;
            const avgX = left + (average / maxValue) * plotWidth;
            const bars = rows.map((row, index) => {
                const y = top + index * rowHeight + 4, barWidth = Math.max(1, (row.value / maxValue) * plotWidth);
                const label = row.label.length > 25 ? `${row.label.slice(0, 24)}…` : row.label;
                const color = row.value < average ? '#fbc140' : '#6cab5e';
                return `<text x="${left - 9}" y="${y + 12}" text-anchor="end" font-size="11" font-weight="600" fill="#334155">${escapeHtml(label)}</text><rect x="${left}" y="${y}" width="${barWidth}" height="15" rx="4" fill="${color}"><title>${escapeHtml(row.label)}: ${row.value} cierres</title></rect><text x="${Math.min(width - right + 3, left + barWidth + 6)}" y="${y + 12}" font-size="10" font-weight="700" fill="#334155">${row.value}</text>`;
            }).join('');
            const realRecords = records.filter(row => !row.__isSynthetic);
            const totalJobs = records.reduce((sum,row) => sum + (Number(row['Cantidad de trabajos']) || 0), 0);
            let closed = 0, restored = 0, forced = 0, other = 0;
            const addStateCount = (stateText, weight) => {
                const st = String(stateText || '').toLowerCase();
                if (st.includes('forzos')) forced += weight;
                else if (st.includes('cerrad')) closed += weight;
                else if (st.includes('restaur')) restored += weight;
                else other += weight;
            };
            records.forEach(row => {
                if (row.__isSynthetic) {
                    const tickets = parseTechTickets(row);
                    if (tickets.length) {
                        tickets.forEach(ticket => addStateCount(ticket?.estado, 1));
                    } else {
                        addStateCount(row['Estado de orden'], Number(row['Cantidad de trabajos']) || 0);
                    }
                } else {
                    addStateCount(row['Estado de orden'], Number(row['Cantidad de trabajos']) || 0);
                }
            });
            const outcomes = [
                {label:'Cerrados', value:closed, color:'#6cab5e'},
                {label:'Restaurados', value:restored, color:'#3c5a9f'},
                ...(forced ? [{label:'Cierre Forzoso', value:forced, color:'#d97706'}] : []),
                ...(other ? [{label:'Otros estados', value:other, color:'#94a3b8'}] : [])
            ];
            const outcomeHtml = outcomes.map(item => {
                const pct = totalJobs ? (item.value / totalJobs * 100).toFixed(1) : '0.0';
                return `<div style="border-left:4px solid ${item.color};background:#f8fafc;border-radius:7px;padding:10px 11px"><div style="font-size:11px;font-weight:800;color:#475569">${item.label}</div><div style="font-size:23px;font-weight:800;color:#0f172a;margin-top:2px">${item.value}</div><div style="font-size:11px;color:#64748b">${pct}% de trabajos</div></div>`;
            }).join('');
            const activityCounts = realRecords.reduce((summary, row) => {
                summary[techActivityStatus(techSecondsSinceLast(row)).key] += 1;
                return summary;
            }, { recent: 0, attention: 0, alert: 0 });
            const activityHtml = [
                { key:'recent', label:'Activos recientemente', color:'#6cab5e' },
                { key:'attention', label:'Atención requerida', color:'#f0ad2f' },
                { key:'alert', label:'Sin cierre >4h', color:'#ef5b66' }
            ].map(item => `<div class="tech-activity-summary" style="--activity-color:${item.color}"><strong>${activityCounts[item.key]}</strong><span>${item.label}</span></div>`).join('');
            target.innerHTML = `
                <section class="tech-chart-card">
                    <h3 class="tech-chart-title">${escapeHtml(scope.title)} <span class="tech-average-legend"><i></i>Promedio: ${average.toFixed(1)}</span></h3>
                    <p class="tech-chart-subtitle">${escapeHtml(scope.subtitle)} · ${rows.length} ${scope.label}${rows.length === 1 ? '' : 's'} · barras ámbar bajo el promedio</p>
                    <div class="tech-chart-scroll"><svg viewBox="0 0 ${width} ${height}" style="display:block;width:100%;min-width:560px;height:${height}px" role="img" aria-label="${escapeHtml(scope.title)}"><line x1="${avgX}" y1="${top - 8}" x2="${avgX}" y2="${height - 14}" stroke="#fbc140" stroke-width="2" stroke-dasharray="5 4"/>${bars}</svg></div>
                </section>
                <section class="tech-chart-card">
                    <h3 class="tech-chart-title">Resumen operativo</h3>
                    <p class="tech-chart-subtitle">${escapeHtml(scope.subtitle)} · actividad reciente y resultado de los cierres</p>
                    <div class="tech-activity-grid">${activityHtml}</div>
                    <div style="background:var(--pluz-blue);color:#fff;border-radius:8px;padding:14px 15px;margin:12px 0 10px"><div style="font-size:11px;font-weight:700;opacity:.88;text-transform:uppercase">Trabajos registrados</div><div style="font-size:31px;font-weight:800;line-height:1.1">${totalJobs}</div></div>
                    <div style="height:14px;width:0;border-left:12px solid transparent;border-right:12px solid transparent;border-top:14px solid var(--pluz-blue);margin:-10px auto 10px"></div>
                    <div style="display:grid;gap:8px">${outcomeHtml}</div>
                </section>`;
        }
        let currentActiveTechRow = null;
        let currentActiveTechTickets = [];

        function parseTechTickets(row) {
            if (!row) return [];
            let raw = row.Tickets_Detalle || row.tickets || row.tickets_json || [];
            if (typeof raw === 'string') {
                try {
                    raw = JSON.parse(raw);
                } catch (e) {
                    raw = [];
                }
            }
            return Array.isArray(raw) ? raw : [];
        }

        function techSearchKey(value) {
            return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        }

        function findTechTicketMatches(rows, query) {
            const needle = techSearchKey(query);
            if (!needle) return [];
            const matches = [];
            (rows || []).forEach(row => {
                parseTechTickets(row).forEach(ticket => {
                    if (techSearchKey(ticket.ticket).includes(needle) || techSearchKey(ticket.odm).includes(needle)) matches.push({row, ticket});
                });
            });
            return matches;
        }

        function techTicketNoteText(ticket) {
            const note = String(ticket?.nota || '').trim();
            return note || 'Sin nota específica registrada.';
        }

        function renderTechGlobalSearchResults() {
            const input = document.getElementById('inputFilterTecnicos');
            const target = document.getElementById('techGlobalSearchResults');
            if (!input || !target) return;
            const query = input.value.trim();
            const matches = techSearchKey(query).length >= 4 ? findTechTicketMatches(techAllowedRecords(), query).slice(0, 12) : [];
            if (!matches.length) {
                target.classList.remove('show');
                target.innerHTML = '';
                return;
            }
            target.innerHTML = matches.map((match, index) => `
                <button type="button" class="tech-search-result" role="option" onclick="openTechGlobalSearchResult(${index})">
                    <strong>Ticket ${escapeHtml(match.ticket.ticket || '--')}</strong> · ODM ${escapeHtml(match.ticket.odm || '--')}
                    <span style="display:block;margin-top:2px;font-size:10.5px;color:#64748b">${escapeHtml(match.row['Tecnico visible'] || 'Sin técnico')} · ${escapeHtml(match.row.Empresa || 'Sin empresa')} · ${escapeHtml(match.row['día'] || '')}</span>
                </button>`).join('');
            target.classList.add('show');
        }

        function openTechGlobalSearchResult(index) {
            const query = document.getElementById('inputFilterTecnicos')?.value || '';
            const match = findTechTicketMatches(techAllowedRecords(), query).slice(0, 12)[index];
            if (!match) return;
            document.getElementById('techGlobalSearchResults')?.classList.remove('show');
            openTechDetailModal(match.row);
            const detailInput = document.getElementById('inputFilterTechDetail');
            if (detailInput) {
                detailInput.value = match.ticket.ticket || match.ticket.odm || query;
                renderTechDetailTable();
            }
            const ticketIndex = currentTechTimelineTickets.findIndex(ticket => ticket === match.ticket || (String(ticket.ticket) === String(match.ticket.ticket) && String(ticket.odm) === String(match.ticket.odm)));
            showTechTimelineNote(ticketIndex >= 0 ? ticketIndex : 0);
        }

        function openTechDetailByIndex(index) {
            const records = getVisibleTechRecords();
            records.sort((a, b) => {
                const valueA = techSortValue(a, currentTechSortCol), valueB = techSortValue(b, currentTechSortCol);
                const numberA = Number(valueA), numberB = Number(valueB);
                const result = Number.isFinite(numberA) && Number.isFinite(numberB) && String(valueA).trim() !== '' && String(valueB).trim() !== '' ? numberA - numberB : String(valueA).localeCompare(String(valueB), 'es', {numeric:true, sensitivity:'base'});
                return result * (currentTechSortDir === 'asc' ? 1 : -1);
            });
            const row = records[index];
            if (!row) return;
            openTechDetailModal(row);
        }

        function openTechDetailModal(row) {
            currentActiveTechRow = row;
            currentActiveTechTickets = parseTechTickets(row);
            const selectedNote = document.getElementById('techTimelineNote');
            if (selectedNote) {
                selectedNote.style.display = 'none';
                selectedNote.innerHTML = '';
            }

            // Título e Insignias del Encabezado
            const nameEl = document.getElementById('techDetailName');
            const empEl = document.getElementById('techDetailBadgeEmpresa');
            const skillEl = document.getElementById('techDetailBadgeSkill');
            const zonaEl = document.getElementById('techDetailBadgeZona');
            const fechaEl = document.getElementById('techDetailBadgeFecha');

            if (nameEl) nameEl.innerText = row['Tecnico visible'] || 'Técnico';
            if (empEl) empEl.innerText = row.Empresa || 'Sin empresa';
            if (skillEl) skillEl.innerText = row.Skill || 'Sin skill';
            if (zonaEl) zonaEl.innerText = row['Zona / SET'] || 'Zona / SET';
            if (fechaEl) fechaEl.innerText = row['día'] || '--';

            // Cálculo y Visualización de KPIs de la Jornada
            const totalJobs = Number(row['Cantidad de trabajos']) || currentActiveTechTickets.length;
            const firstDate = techDateValue(row['Primer trabajo']);
            const lastDate = techDateValue(row['Último trabajo']);
            const hourFmt = d => d ? d.toLocaleTimeString('es-PE', {hour:'2-digit', minute:'2-digit'}) : '--';

            const kpiJobs = document.getElementById('techDetailKpiJobs');
            const kpiFirst = document.getElementById('techDetailKpiFirst');
            const kpiLast = document.getElementById('techDetailKpiLast');
            const kpiSpan = document.getElementById('techDetailKpiSpan');
            const kpiPace = document.getElementById('techDetailKpiPace');

            if (kpiJobs) kpiJobs.innerText = totalJobs;
            if (kpiFirst) kpiFirst.innerText = hourFmt(firstDate);
            if (kpiLast) kpiLast.innerText = hourFmt(lastDate);

            if (firstDate && lastDate && lastDate >= firstDate) {
                const spanSecs = (lastDate.getTime() - firstDate.getTime()) / 1000;
                if (kpiSpan) kpiSpan.innerText = techDurationLabel(spanSecs);
                const paceSecs = totalJobs > 1 ? spanSecs / (totalJobs - 1) : 0;
                if (kpiPace) kpiPace.innerText = paceSecs > 0 ? techDurationLabel(paceSecs) : '--';
            } else {
                if (kpiSpan) kpiSpan.innerText = '--';
                if (kpiPace) kpiPace.innerText = '--';
            }

            // Renderizar Cronología y Tabla de Tickets
            renderTechDetailTimeline(currentActiveTechTickets, firstDate, lastDate);

            const inputFilter = document.getElementById('inputFilterTechDetail');
            if (inputFilter) inputFilter.value = '';
            renderTechDetailTable();

            // Abrir Modal
            const overlay = document.getElementById('techDetailModalOverlay');
            if (overlay) overlay.style.display = 'flex';
        }

        function closeTechDetailModal() {
            const overlay = document.getElementById('techDetailModalOverlay');
            if (overlay) overlay.style.display = 'none';
        }

        function renderTechDetailTimeline(tickets, firstDate, lastDate) {
            const track = document.getElementById('techTimelineTrack');
            const legend = document.getElementById('techTimelineLegend');
            if (!track) return;

            if (!tickets || tickets.length === 0) {
                track.innerHTML = '<div style="color: #64748b; font-size: 12px; padding: 8px;">No hay desglose de tickets en este registro (se actualizará en el siguiente ciclo).</div>';
                if (legend) legend.innerText = '';
                return;
            }

            if (legend) {
                legend.innerText = `${tickets.length} trabajos registrados · Haz clic en un cierre para ver su nota`;
            }

            const sorted = [...tickets].sort((a, b) => {
                const dateA = techDateValue(a.fin || a.inicio)?.getTime() || 0;
                const dateB = techDateValue(b.fin || b.inicio)?.getTime() || 0;
                return dateA - dateB;
            });
            currentTechTimelineTickets = sorted;

            let html = '';
            let prevDate = null;

            sorted.forEach((item, idx) => {
                const itemDate = techDateValue(item.fin || item.inicio);
                const timeStr = itemDate ? itemDate.toLocaleTimeString('es-PE', {hour:'2-digit', minute:'2-digit'}) : (item.fin || item.inicio || '--');

                // Intervalo con el trabajo anterior
                if (prevDate && itemDate) {
                    const gapSecs = (itemDate.getTime() - prevDate.getTime()) / 1000;
                    if (gapSecs > 0) {
                        const isAlert = gapSecs > 4 * 3600;
                        const isWarning = gapSecs > 2.5 * 3600;
                        const gapClass = isAlert ? 'tech-timeline-gap gap-alert' : 'tech-timeline-gap';
                        const icon = isAlert ? '⚠️ ' : (isWarning ? '⏳ ' : '⏱️ ');
                        html += `<div class="${gapClass}" title="Intervalo de inactividad: ${techDurationLabel(gapSecs)}">${icon}${techDurationLabel(gapSecs)}</div>`;
                    }
                }

                html += `
                    <button type="button" class="tech-timeline-item" onclick="showTechTimelineNote(${idx})" title="Clic para ver la nota del ticket ${escapeHtml(item.ticket)}">
                        <div style="font-weight: 800; color: var(--pluz-blue); display: flex; align-items: center; gap: 4px;">
                            <span>#${idx + 1}</span> <span>${escapeHtml(timeStr)}</span>
                        </div>
                        <div style="font-weight: 600; color: #0f172a; font-size: 11px;">
                            T: ${escapeHtml(item.ticket || '--')}
                        </div>
                        <div style="color: #64748b; font-size: 9.5px; max-width: 110px; overflow: hidden; text-overflow: ellipsis;">
                            ${escapeHtml(item.sed || item.distrito || 'SED/Distrito')}
                        </div>
                    </button>
                `;

                prevDate = itemDate;
            });

            track.innerHTML = html;
        }

        let currentTechTimelineTickets = [];
        function showTechTimelineNote(index) {
            const target = document.getElementById('techTimelineNote');
            const ticket = currentTechTimelineTickets[index] || currentActiveTechTickets[index];
            if (!target || !ticket) return;
            const mapBtn = ticket.ticket ? `<button type="button" class="ticket-map-link" style="margin-left: 8px; vertical-align: middle;" onclick="navigateToTicketOnMap('${escapeHtml(ticket.ticket)}')">🗺️ Ver en Mapa</button>` : '';
            target.innerHTML = `<strong>Ticket ${escapeHtml(ticket.ticket || '--')} · ODM ${escapeHtml(ticket.odm || '--')}</strong> ${mapBtn}<br>${escapeHtml(techTicketNoteText(ticket))}`;
            target.style.display = 'block';
        }

        function renderTechDetailTable() {
            const body = document.getElementById('techDetailTableBody');
            const count = document.getElementById('techDetailTableCount');
            const input = document.getElementById('inputFilterTechDetail');
            if (!body) return;

            const query = String(input ? input.value : '').trim().toLowerCase();
            let rows = currentActiveTechTickets.filter(item => {
                if (!query) return true;
                return Object.values(item).some(val => String(val || '').toLowerCase().includes(query));
            });

            if (count) count.innerText = rows.length;

            if (!rows.length) {
                body.innerHTML = `<tr><td colspan="11" style="padding: 18px; text-align: center; color: #64748b;">${currentActiveTechTickets.length ? 'No hay tickets que coincidan con la búsqueda.' : 'No hay detalle de tickets en este registro.'}</td></tr>`;
                return;
            }

            body.innerHTML = rows.map((item, idx) => {
                const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
                const st = String(item.estado || '').toLowerCase();
                const stateColor = st.includes('cerrad') ? '#047857' : (st.includes('restaur') ? '#2563eb' : '#475569');
                return `
                    <tr style="background: ${bg};">
                        <td data-label="#" style="font-weight: 700; color: #64748b;">${idx + 1}</td>
                        <td data-label="Ticket" style="white-space: nowrap;">
                            <div class="ticket-cell">
                                <span class="ticket-number">${escapeHtml(item.ticket || '--')}</span>
                                ${item.ticket ? `<button type="button" class="btn-ticket-pin" onclick="navigateToTicketOnMap('${escapeHtml(item.ticket)}')" title="Localizar ticket #${escapeHtml(item.ticket)} en el mapa" aria-label="Localizar ticket #${escapeHtml(item.ticket)} en el mapa">📍</button>` : ''}
                            </div>
                        </td>
                        <td data-label="ODM" style="white-space: nowrap; font-weight: 600; color: #334155;">${escapeHtml(item.odm || '--')}</td>
                        <td data-label="Tipo de falla" style="white-space: nowrap;"><span style="background: #e0f2fe; color: #0369a1; padding: 2px 6px; border-radius: 4px; font-weight: 600; font-size: 10px;">${escapeHtml(item.tipo || 'Sin tipo')}</span></td>
                        <td data-label="SED" style="white-space: nowrap; font-weight: 600; color: #0f766e;">
                            ${item.sed && item.sed !== '--' ? (
                                (typeof isTopCriticalSed === 'function' && isTopCriticalSed(item.sed))
                                    ? `<button type="button" class="sed-critical-link" onclick="if(typeof openCriticalSedPanel==='function'&&isCurrentUserAdmin()) openCriticalSedPanel('${escapeHtml(item.sed)}')" title="SED Crítica Top 4 (Click para ver análisis)">${escapeHtml(item.sed)} 🚨</button>`
                                    : escapeHtml(item.sed)
                            ) : '--'}
                        </td>
                        <td data-label="Distrito" style="white-space: nowrap;">${escapeHtml(item.distrito || '--')}</td>
                        <td data-label="Inicio" style="white-space: nowrap; font-size: 10.5px;">${escapeHtml(item.inicio || '--')}</td>
                        <td data-label="Restauración / fin" style="white-space: nowrap; font-size: 10.5px; font-weight: 600;">${escapeHtml(item.fin || '--')}</td>
                        <td data-label="Duración" style="white-space: nowrap; font-weight: 700; color: #0f172a;">${escapeHtml(item.duracion || '--')}</td>
                        <td data-label="Estado" style="white-space: nowrap;"><span style="color: ${stateColor}; font-weight: 700;">${escapeHtml(item.estado || '--')}</span></td>
                        <td data-label="Nota" style="min-width: 200px; color: #475569; font-size: 10.5px; line-height: 1.3;">${escapeHtml(item.nota || '')}</td>
                    </tr>
                `;
            }).join('');
        }

        function renderTecnicos() {
            const body = document.getElementById('tecnicosTableBody');
            const records = getVisibleTechRecords();
            records.sort((a, b) => {
                const valueA = techSortValue(a, currentTechSortCol), valueB = techSortValue(b, currentTechSortCol);
                const numberA = Number(valueA), numberB = Number(valueB);
                const result = Number.isFinite(numberA) && Number.isFinite(numberB) && String(valueA).trim() !== '' && String(valueB).trim() !== '' ? numberA - numberB : String(valueA).localeCompare(String(valueB), 'es', {numeric:true, sensitivity:'base'});
                return result * (currentTechSortDir === 'asc' ? 1 : -1);
            });
            const realRecords = records.filter(row => !row.__isSynthetic);
            const durations = realRecords.map(techSecondsSinceLast);
            const alerts = durations.filter(seconds => seconds > 4 * 3600).length;
            document.getElementById('techKpiActive').innerText = new Set(realRecords.map(row => row['Tecnico visible'])).size;
            document.getElementById('techKpiJobs').innerText = records.reduce((sum,row) => sum + (Number(row['Cantidad de trabajos']) || 0), 0);
            document.getElementById('techKpiAlerts').innerText = alerts;
            document.getElementById('techKpiAverage').innerText = durations.length ? techDurationLabel(durations.reduce((a,b)=>a+b,0)/durations.length) : '--';
            renderTechCharts(records);
            updateTechSortHeaderIcons();
            body.innerHTML = records.length ? records.map((row, idx) => {
                const isSynthetic = Boolean(row.__isSynthetic);
                const seconds = isSynthetic ? 0 : techSecondsSinceLast(row);
                const activity = techActivityStatus(seconds);
                const first = techDateValue(row['Primer trabajo']); const last = techDateValue(row['Último trabajo']);
                const hour = value => value ? value.toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit'}) : '--';
                const sinceLastCell = isSynthetic ? '--' : techDurationLabel(seconds);
                const activityBadge = isSynthetic
                    ? '<span class="tech-activity-status" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;">Solo OMS</span>'
                    : `<span class="tech-activity-status tech-activity-status--${activity.key}">${activity.label}</span>`;
                return `<tr class="tech-row-clickable" onclick="openTechDetailByIndex(${idx})" title="Ver cierres y cronología de ${escapeHtml(row['Tecnico visible'])}"><td data-label="Fecha">${escapeHtml(row['día'])}</td><td data-label="Técnico"><strong>${escapeHtml(row['Tecnico visible'])}</strong></td><td data-label="Skill">${escapeHtml(row.Skill)}</td><td data-label="Empresa">${escapeHtml(row.Empresa)}</td><td data-label="Zona / SET">${escapeHtml(row['Zona / SET'])}</td><td data-label="Estado">${escapeHtml(row['Estado de orden'])}</td><td data-label="Primer cierre">${hour(first)}</td><td data-label="Último cierre">${hour(last)}</td><td data-label="Trabajos" style="text-align:center;font-weight:700;">${escapeHtml(row['Cantidad de trabajos'])}</td><td data-label="Desde último cierre">${sinceLastCell}</td><td data-label="Estado de actividad">${activityBadge}</td></tr>`;
            }).join('') : '<tr><td colspan="11" style="padding:18px;text-align:center">No hay registros para el filtro actual.</td></tr>';
        }

        if (typeof window !== 'undefined') {
            window.onEjecutadosRecordsUpdatedForTecnicos = function() {
                if (typeof tecnicosLoaded !== 'undefined' && tecnicosLoaded) {
                    refreshTechFilterOptions();
                    if (typeof document !== 'undefined' && document.body?.dataset?.primaryView === 'tracking') {
                        renderTecnicos();
                    }
                }
            };
        }

        async function loadTecnicos(options = {}) {
            const forceReload = Boolean(options && options.forceReload);
            const silent = Boolean(options && options.silent);
            const status = document.getElementById('techStatus');
            if (tecnicosLoaded && !forceReload) return renderTecnicos();
            try {
                if (!silent && status) status.innerText = 'Cargando seguimiento técnico…';
                if (GOOGLE_SHEET_TECNICOS_URL) {
                    const separator = GOOGLE_SHEET_TECNICOS_URL.includes('?') ? '&' : '?';
                    const response = await fetch(GOOGLE_SHEET_TECNICOS_URL + separator + '_nocache=' + Date.now());
                    if (!response.ok) throw new Error('No se pudo leer la hoja publicada.');
                    const parsedData = Papa.parse(await response.text(), {header:true, skipEmptyLines:true}).data || [];
                    const contractor = sessionStorage.getItem('oms_assigned_contractor') || '*';
                    const allowed = contractor.split(',').map(s => techKey(s.trim())).filter(Boolean);
                    tecnicosRecords = contractor === '*'
                        ? parsedData
                        : parsedData.filter(row => allowed.includes(techKey(row.Empresa)));
                    if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                        omsStore.setState({ tecnicosRecords });
                    }
                } else {
                    throw new Error('No existe URL publicada para SEGUIMIENTO_TECNICOS.');
                }
                const wasAlreadyLoaded = tecnicosLoaded;
                tecnicosLoaded = true;
                if (!wasAlreadyLoaded) {
                    initializeTechFilters();
                } else {
                    refreshTechFilterOptions();
                }
                const updated = tecnicosRecords[0]?.FECHA_ACTUALIZACION_SISTEMA || '--';
                if (status) status.innerText = `${tecnicosRecords.length} registros · Actualizado: ${updated}`;
                const isTrackingVisible = typeof document !== 'undefined' && document.body?.dataset?.primaryView === 'tracking';
                if (!silent || isTrackingVisible) {
                    renderTecnicos();
                }
                if (typeof window !== 'undefined' && typeof window.onTecnicosRecordsUpdated === 'function') {
                    window.onTecnicosRecordsUpdated(tecnicosRecords, { isRefresh: forceReload, silent });
                }
                if (!techRefreshTimer) {
                    techRefreshTimer = setInterval(() => {
                        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                        const view = typeof document !== 'undefined' ? document.getElementById('seguimientoView') : null;
                        if (view && view.classList && view.classList.contains('hidden')) return;
                        renderTecnicos();
                    }, 60000);
                }
            } catch (error) {
                if (!silent && status) status.innerText = 'No se pudo cargar SEGUIMIENTO_TECNICOS desde Google Sheets.';
                console.error(error);
            }
        }
