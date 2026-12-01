/**
 * CerradosService - Procesamiento de tickets cerrados OMS/FSM y detección de actualizaciones
 * Exclusivo para supervisión PLUZ en OMS Map.
 *
 * Módulo UMD compatible con Node.js y navegador (window.CerradosService).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.CerradosService = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.CerradosService = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {

    function cleanText(val) {
        if (val === null || val === undefined) return '';
        const s = String(val).trim();
        if (!s || /^nan$/i.test(s) || /^null$/i.test(s) || /^undefined$/i.test(s) || s === '--') return '';
        return s;
    }

    function normalizeKey(val) {
        return cleanText(val).toLowerCase().replace(/\s+/g, '');
    }

    function getProp(row, ...keys) {
        if (!row || typeof row !== 'object') return '';
        for (const k of keys) {
            const v = cleanText(row[k]);
            if (v) return v;
        }
        const rowKeys = Object.keys(row);
        for (const k of keys) {
            const lower = k.toLowerCase();
            const found = rowKeys.find(rk => rk.toLowerCase() === lower);
            if (found) {
                const v = cleanText(row[found]);
                if (v) return v;
            }
        }
        return '';
    }

    function parseDateValue(value) {
        if (!value) return null;
        if (value instanceof Date) {
            return Number.isNaN(value.getTime()) ? null : value;
        }
        const str = cleanText(value);
        if (!str) return null;

        const matchIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
        if (matchIso) {
            const d = new Date(+matchIso[1], +matchIso[2] - 1, +matchIso[3], +(matchIso[4] || 0), +(matchIso[5] || 0), +(matchIso[6] || 0));
            return Number.isNaN(d.getTime()) ? null : d;
        }

        const matchLat = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
        if (matchLat) {
            const d = new Date(+matchLat[3], +matchLat[2] - 1, +matchLat[1], +(matchLat[4] || 0), +(matchLat[5] || 0), +(matchLat[6] || 0));
            return Number.isNaN(d.getTime()) ? null : d;
        }

        const fallback = new Date(str);
        return Number.isNaN(fallback.getTime()) ? null : fallback;
    }

    function toIsoDateKey(date) {
        if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }

    function toDmyDateKey(date) {
        if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
        return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
    }

    function extractFallaOmsFromExec(row) {
        return getProp(
            row,
            'Tipo de Equipo probable de falla',
            'Tipo de equipo probable de falla',
            'Tipo de Falla',
            'Tipo de falla',
            'Falla OMS',
            'Falla',
            'Tipo'
        );
    }

    function extractFallaRealFromExec(row) {
        return getProp(
            row,
            'Falla Real',
            'falla_real',
            'Objeto Técnico',
            'Objeto Tecnico',
            'Objeto Tcnico'
        );
    }

    function formatDisplayDateTime(date) {
        if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '--';
        const dd = String(date.getDate()).padStart(2, '0');
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const yyyy = date.getFullYear();
        const hh = String(date.getHours()).padStart(2, '0');
        const min = String(date.getMinutes()).padStart(2, '0');
        return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    }

    function formatDisplayTime(date) {
        if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '--';
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }

    function parseDurationToSeconds(durationStr, inicioDate = null, finDate = null) {
        const str = cleanText(durationStr).toLowerCase();
        if (str) {
            const hm = str.match(/(\d+)\s*h(?:\s*(\d+)\s*m)?/);
            if (hm) {
                return (parseInt(hm[1], 10) || 0) * 3600 + (parseInt(hm[2], 10) || 0) * 60;
            }
            const mins = str.match(/^(\d+)\s*m/);
            if (mins) {
                return (parseInt(mins[1], 10) || 0) * 60;
            }
        }
        if (inicioDate && finDate && finDate.getTime() >= inicioDate.getTime()) {
            return Math.floor((finDate.getTime() - inicioDate.getTime()) / 1000);
        }
        return 0;
    }

    function formatDurationFromSeconds(seconds) {
        const safe = Math.max(0, Math.floor(Number(seconds) || 0));
        const h = Math.floor(safe / 3600);
        const m = Math.floor((safe % 3600) / 60);
        return `${h}h ${String(m).padStart(2, '0')}m`;
    }

    function parseTechTicketsRaw(row) {
        if (!row || typeof row !== 'object') return [];
        let raw = row.Tickets_Detalle || row.tickets || row.tickets_json || [];
        if (typeof raw === 'string') {
            try {
                raw = JSON.parse(raw);
            } catch (_) {
                raw = [];
            }
        }
        return Array.isArray(raw) ? raw : [];
    }

    function indexEjecutados(ejecutadosRecords) {
        const byTicket = new Map();
        const byOdm = new Map();
        if (!Array.isArray(ejecutadosRecords)) return { byTicket, byOdm };

        for (let i = 0; i < ejecutadosRecords.length; i++) {
            const r = ejecutadosRecords[i];
            if (!r || typeof r !== 'object') continue;
            const tKey = normalizeKey(getProp(r, 'Ticket', 'ticket', 'INCIDENCIA', 'Incidencia', 'Aviso', 'aviso'));
            const oKey = normalizeKey(getProp(r, 'ODM', 'odm', 'Orden', 'orden'));
            if (tKey && !byTicket.has(tKey)) byTicket.set(tKey, r);
            if (oKey && !byOdm.has(oKey)) byOdm.set(oKey, r);
        }
        return { byTicket, byOdm };
    }

    function extractBaseTimestamp(tecnicosRecords) {
        if (!Array.isArray(tecnicosRecords) || tecnicosRecords.length === 0) return '';
        let bestRaw = '';
        let bestTs = -1;
        for (let i = 0; i < tecnicosRecords.length; i++) {
            const raw = cleanText(tecnicosRecords[i]?.FECHA_ACTUALIZACION_SISTEMA);
            if (!raw) continue;
            const d = parseDateValue(raw);
            const ts = d ? d.getTime() : 0;
            if (!bestRaw || ts > bestTs) {
                bestRaw = raw;
                bestTs = ts;
            }
        }
        return bestRaw;
    }

    /**
     * Construye la lista unificada de tickets cerrados (OMS BASE_EJECUTADOS + enriquecimiento FSM SEGUIMIENTO_TECNICOS).
     * Garantiza cuadre 1:1 con Balance Diario y mantiene técnico, skill, duración y nota declarada de FSM.
     */
    function buildClosedTicketsList(tecnicosRecords, ejecutadosRecords = []) {
        const safeTech = Array.isArray(tecnicosRecords) ? tecnicosRecords : [];
        const safeExec = Array.isArray(ejecutadosRecords) ? ejecutadosRecords : [];
        const baseTimestamp = extractBaseTimestamp(safeTech) || extractBaseTimestamp(safeExec);
        const execIndex = indexEjecutados(safeExec);
        const matchedExecSet = new Set();
        const dedupMap = new Map();

        for (let i = 0; i < safeTech.length; i++) {
            const row = safeTech[i];
            if (!row || typeof row !== 'object') continue;

            const tecnico = cleanText(row['Tecnico visible'] || row.Tecnico || row.tecnico) || 'Sin técnico';
            const skill = cleanText(row.Skill || row.skill) || 'Sin skill';
            const empresa = cleanText(row.Empresa || row.empresa || row.Contratista) || 'Sin empresa';
            const zona = cleanText(row['Zona / SET'] || row.Zona || row.zona) || '--';
            const rowDia = cleanText(row['día'] || row.dia || row.Fecha);
            const rowEstado = cleanText(row['Estado de orden'] || row.estado);

            const details = parseTechTicketsRaw(row);
            for (let j = 0; j < details.length; j++) {
                const item = details[j];
                if (!item || typeof item !== 'object') continue;

                const ticket = cleanText(item.ticket || item.Ticket);
                const odm = cleanText(item.odm || item.ODM);
                const inicioRaw = cleanText(item.inicio || item.Inicio);
                const finRaw = cleanText(item.fin || item.Fin);

                // Complemento de BASE_EJECUTADOS (OMS)
                const execMatch = (ticket && execIndex.byTicket.get(normalizeKey(ticket)))
                    || (odm && execIndex.byOdm.get(normalizeKey(odm)))
                    || null;
                if (execMatch) matchedExecSet.add(execMatch);

                const omsInicioRaw = execMatch ? getProp(execMatch, 'Hora de inicio', 'Hora de Inicio', 'Fecha Inicio', 'Fecha de Creación') : '';
                const omsFinRaw = execMatch ? getProp(execMatch, 'Hora de restauración', 'Hora de restauracion', 'Hora de restauracin', 'Fecha de restauración', 'Fecha Cierre') : '';

                const effectiveInicioRaw = inicioRaw || omsInicioRaw;
                const effectiveFinRaw = finRaw || omsFinRaw;
                const inicioDate = parseDateValue(effectiveInicioRaw);
                const finDate = parseDateValue(effectiveFinRaw);
                const finTimestamp = finDate ? finDate.getTime() : 0;
                const inicioTimestamp = inicioDate ? inicioDate.getTime() : 0;

                const dia = rowDia || toIsoDateKey(finDate) || toIsoDateKey(inicioDate) || '';
                const diaDmy = toDmyDateKey(finDate) || toDmyDateKey(parseDateValue(rowDia)) || toDmyDateKey(inicioDate) || '';
                const finHour = finDate ? finDate.getHours() : null;

                const sed = cleanText(item.sed || item.SED) || (execMatch ? getProp(execMatch, 'SED', 'Cod_Sed', 'COD_SED') : '');
                const distrito = cleanText(item.distrito || item.Distrito) || (execMatch ? getProp(execMatch, 'Distrito', 'DISTRITO') : '');
                const tipo = cleanText(item.tipo || item.Tipo) || (execMatch ? extractFallaOmsFromExec(execMatch) : '') || 'Sin tipo';
                const estado = cleanText(item.estado || item.Estado) || rowEstado || (execMatch ? getProp(execMatch, 'Estado', 'estado') : '') || 'Cerrado';
                const duracionSegundos = parseDurationToSeconds(item.duracion, inicioDate, finDate);
                const duracion = cleanText(item.duracion) || (duracionSegundos > 0 ? formatDurationFromSeconds(duracionSegundos) : '--');

                const suministro = execMatch ? getProp(execMatch, 'Suministro', 'suministro', 'SUMINISTRO') : '';
                const alimentador = execMatch ? getProp(execMatch, 'Alimentador', 'alimentador', 'ALIMENTADOR') : '';
                const fallaOms = (execMatch ? extractFallaOmsFromExec(execMatch) : '') || tipo;
                const fallaRealRaw = execMatch ? extractFallaRealFromExec(execMatch) : '';
                const fallaReal = (fallaRealRaw && fallaRealRaw.toUpperCase() !== tipo.toUpperCase()) ? fallaRealRaw : '';
                const tipoFallaReal = fallaReal || fallaRealRaw || tipo;

                const notaTech = cleanText(item.nota || item.Nota);
                const notaExec = execMatch ? getProp(execMatch, 'Nota específica', 'Nota especifica', 'nota_especifica', 'nota', 'Observaciones') : '';
                const nota = notaTech || notaExec || '';

                const latNum = execMatch ? parseFloat(getProp(execMatch, 'Latitud', 'latitud', 'Lat', 'lat')) : NaN;
                const lonNum = execMatch ? parseFloat(getProp(execMatch, 'Longitud', 'longitud', 'Lon', 'lon', 'lng')) : NaN;
                const hasCoords = Number.isFinite(latNum) && Number.isFinite(lonNum);

                const key = normalizeKey(ticket)
                    || normalizeKey(odm)
                    || normalizeKey(`${tecnico}|${effectiveFinRaw || effectiveInicioRaw}|${sed}`);

                const record = {
                    key,
                    ticket,
                    odm,
                    dia,
                    diaDmy,
                    finHour,
                    source: execMatch ? 'OMS+FSM' : 'FSM',
                    tecnico,
                    skill,
                    empresa,
                    zona,
                    sed: sed || '--',
                    distrito: distrito || '--',
                    suministro: suministro || '',
                    alimentador: alimentador || '',
                    tipo,
                    fallaOms,
                    fallaReal,
                    tipoFallaReal,
                    estado,
                    inicio: effectiveInicioRaw || '--',
                    fin: effectiveFinRaw || '--',
                    finDisplay: finDate ? formatDisplayDateTime(finDate) : (effectiveFinRaw || '--'),
                    finTime: finDate ? formatDisplayTime(finDate) : '--',
                    inicioDisplay: inicioDate ? formatDisplayDateTime(inicioDate) : (effectiveInicioRaw || '--'),
                    finTimestamp,
                    inicioTimestamp,
                    duracion,
                    duracionSegundos,
                    nota,
                    lat: hasCoords ? latNum : null,
                    lon: hasCoords ? lonNum : null
                };

                const existing = dedupMap.get(key);
                if (!existing) {
                    dedupMap.set(key, record);
                } else {
                    const shouldReplace =
                        record.finTimestamp > existing.finTimestamp ||
                        (record.finTimestamp === existing.finTimestamp && record.nota.length > existing.nota.length);
                    if (shouldReplace) {
                        dedupMap.set(key, record);
                    }
                }
            }
        }

        // Segunda pasada: incorporar cierres OMS (BASE_EJECUTADOS) sin match en FSM para cuadre 1:1 con Balance Diario
        for (let i = 0; i < safeExec.length; i++) {
            const execRow = safeExec[i];
            if (!execRow || typeof execRow !== 'object' || matchedExecSet.has(execRow)) continue;

            const ticket = getProp(execRow, 'Ticket', 'ticket', 'INCIDENCIA', 'Incidencia', 'Aviso', 'aviso');
            const odm = getProp(execRow, 'ODM', 'odm', 'Orden', 'orden');
            const inicioRaw = getProp(execRow, 'Hora de inicio', 'Hora de Inicio', 'Fecha Inicio', 'Fecha de Creación', 'Fecha de Creacion', 'Fecha');
            const finRaw = getProp(execRow, 'Hora de restauración', 'Hora de restauracion', 'Hora de restauracin', 'Fecha de restauración', 'Fecha de restauracion', 'Fecha de Ejecución', 'Fecha de ejecucion', 'Fecha Cierre', 'Fecha cierre');
            const inicioDate = parseDateValue(inicioRaw);
            const finDate = parseDateValue(finRaw);
            if (!ticket && !odm && !finDate) continue;

            const finTimestamp = finDate ? finDate.getTime() : 0;
            const inicioTimestamp = inicioDate ? inicioDate.getTime() : 0;
            const dia = toIsoDateKey(finDate) || toIsoDateKey(inicioDate) || '';
            const diaDmy = toDmyDateKey(finDate) || toDmyDateKey(inicioDate) || '';
            const finHour = finDate ? finDate.getHours() : null;

            const empresa = getProp(execRow, 'Contratista', 'Empresa', 'EMPRESA', 'CONTRATISTA', 'Pto.tbjo.responsable') || 'Sin empresa';
            const zona = getProp(execRow, 'Zona / SET', 'Zona', 'ZONA', 'SET', 'Subestacion de Transmision') || '--';
            const sed = getProp(execRow, 'SED', 'Cod_Sed', 'COD_SED', 'sed') || '--';
            const distrito = getProp(execRow, 'Distrito', 'DISTRITO', 'distrito') || '--';
            const suministro = getProp(execRow, 'Suministro', 'suministro', 'SUMINISTRO');
            const alimentador = getProp(execRow, 'Alimentador', 'alimentador', 'ALIMENTADOR');
            const fallaOms = extractFallaOmsFromExec(execRow) || 'Sin tipo';
            const fallaRealRaw = extractFallaRealFromExec(execRow);
            const fallaReal = (fallaRealRaw && fallaRealRaw.toUpperCase() !== fallaOms.toUpperCase()) ? fallaRealRaw : '';
            const tipoFallaReal = fallaReal || fallaRealRaw || fallaOms;
            const estado = getProp(execRow, 'Estado', 'Estado de orden', 'estado') || 'Cerrado';
            const nota = getProp(execRow, 'Nota específica', 'Nota especifica', 'nota_especifica', 'nota', 'Observaciones');
            const duracionSegundos = parseDurationToSeconds(getProp(execRow, 'Duración', 'Duracion', 'duracion'), inicioDate, finDate);
            const duracion = duracionSegundos > 0 ? formatDurationFromSeconds(duracionSegundos) : '--';

            const latNum = parseFloat(getProp(execRow, 'Latitud', 'latitud', 'Lat', 'lat'));
            const lonNum = parseFloat(getProp(execRow, 'Longitud', 'longitud', 'Lon', 'lon', 'lng'));
            const hasCoords = Number.isFinite(latNum) && Number.isFinite(lonNum);

            const key = normalizeKey(ticket)
                || normalizeKey(odm)
                || normalizeKey(`OMS|${finRaw || inicioRaw}|${sed}`);
            if (!key || dedupMap.has(key)) continue;

            dedupMap.set(key, {
                key,
                ticket,
                odm,
                dia,
                diaDmy,
                finHour,
                source: 'OMS',
                tecnico: 'Sin técnico FSM',
                skill: 'Solo OMS',
                empresa,
                zona,
                sed,
                distrito,
                suministro: suministro || '',
                alimentador: alimentador || '',
                tipo: fallaOms,
                fallaOms,
                fallaReal,
                tipoFallaReal,
                estado,
                inicio: inicioRaw || '--',
                fin: finRaw || '--',
                finDisplay: finDate ? formatDisplayDateTime(finDate) : (finRaw || '--'),
                finTime: finDate ? formatDisplayTime(finDate) : '--',
                inicioDisplay: inicioDate ? formatDisplayDateTime(inicioDate) : (inicioRaw || '--'),
                finTimestamp,
                inicioTimestamp,
                duracion,
                duracionSegundos,
                nota: nota || '',
                lat: hasCoords ? latNum : null,
                lon: hasCoords ? lonNum : null
            });
        }

        const tickets = Array.from(dedupMap.values()).sort((a, b) => {
            if (b.finTimestamp !== a.finTimestamp) return b.finTimestamp - a.finTimestamp;
            if (b.inicioTimestamp !== a.inicioTimestamp) return b.inicioTimestamp - a.inicioTimestamp;
            return String(b.ticket || b.odm).localeCompare(String(a.ticket || a.odm), 'es', { numeric: true });
        });

        return { tickets, baseTimestamp };
    }

    /**
     * Compara un corte anterior guardado contra la lista actual de tickets cerrados.
     * Solo reporta actualización cuando existen tickets nuevos reales respecto al baseline previo.
     */
    function diffClosedSnapshots(prevBaseline, currentTickets, currentBaseTimestamp = '', options = {}) {
        const safeTickets = Array.isArray(currentTickets) ? currentTickets : [];
        const maxAgeMs = Number.isFinite(options.maxAgeMs) ? options.maxAgeMs : 12 * 60 * 60 * 1000;
        const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
        const requireTimestampChange = Boolean(options.requireTimestampChange);

        const currentKeys = safeTickets.map(t => t.key).filter(Boolean);

        // Primera carga sin referencia previa o referencia expirada (>12h)
        if (!prevBaseline || !Array.isArray(prevBaseline.keys) || prevBaseline.keys.length === 0) {
            return {
                hasUpdate: false,
                isInitialBaseline: true,
                timestampChanged: false,
                newTickets: [],
                newKeys: [],
                currentKeys,
                baseTimestamp: currentBaseTimestamp,
                summaryByCompany: []
            };
        }

        if (prevBaseline.savedAt && (nowMs - Number(prevBaseline.savedAt)) > maxAgeMs) {
            return {
                hasUpdate: false,
                isInitialBaseline: true,
                timestampChanged: false,
                newTickets: [],
                newKeys: [],
                currentKeys,
                baseTimestamp: currentBaseTimestamp,
                summaryByCompany: []
            };
        }

        const prevTs = cleanText(prevBaseline.baseTimestamp);
        const currTs = cleanText(currentBaseTimestamp);
        const timestampChanged = Boolean(currTs && prevTs && currTs !== prevTs);

        // Si el corte de la base es exactamente el mismo y no aumentó la cantidad, no hubo actualización
        if (!timestampChanged && prevTs && currTs && prevBaseline.totalCount === safeTickets.length) {
            return {
                hasUpdate: false,
                isInitialBaseline: false,
                timestampChanged: false,
                newTickets: [],
                newKeys: [],
                currentKeys,
                baseTimestamp: currTs,
                summaryByCompany: []
            };
        }

        if (requireTimestampChange && !timestampChanged) {
            return {
                hasUpdate: false,
                isInitialBaseline: false,
                timestampChanged: false,
                newTickets: [],
                newKeys: [],
                currentKeys,
                baseTimestamp: currTs,
                summaryByCompany: []
            };
        }

        const prevSet = new Set(prevBaseline.keys);
        const newTickets = safeTickets.filter(t => t && t.key && !prevSet.has(t.key));

        if (newTickets.length === 0) {
            return {
                hasUpdate: false,
                isInitialBaseline: false,
                timestampChanged,
                newTickets: [],
                newKeys: [],
                currentKeys,
                baseTimestamp: currTs,
                summaryByCompany: []
            };
        }

        const byCompanyMap = new Map();
        for (let i = 0; i < newTickets.length; i++) {
            const emp = newTickets[i].empresa || 'Sin empresa';
            byCompanyMap.set(emp, (byCompanyMap.get(emp) || 0) + 1);
        }
        const summaryByCompany = Array.from(byCompanyMap.entries())
            .map(([empresa, count]) => ({ empresa, count }))
            .sort((a, b) => b.count - a.count || a.empresa.localeCompare(b.empresa, 'es'));

        return {
            hasUpdate: true,
            isInitialBaseline: false,
            timestampChanged,
            newTickets,
            newKeys: newTickets.map(t => t.key),
            currentKeys,
            baseTimestamp: currTs,
            summaryByCompany
        };
    }

    /**
     * Genera un objeto baseline completo para guardar en localStorage sin truncar keys activas.
     */
    function createBaselineSnapshot(tickets, baseTimestamp = '', nowMs = Date.now()) {
        const safeTickets = Array.isArray(tickets) ? tickets : [];
        const keys = safeTickets.map(t => t.key).filter(Boolean);
        return {
            baseTimestamp: cleanText(baseTimestamp),
            totalCount: safeTickets.length,
            savedAt: nowMs,
            keys
        };
    }

    return {
        cleanText,
        normalizeKey,
        parseDateValue,
        toIsoDateKey,
        toDmyDateKey,
        formatDisplayDateTime,
        formatDisplayTime,
        parseDurationToSeconds,
        formatDurationFromSeconds,
        parseTechTicketsRaw,
        extractBaseTimestamp,
        buildClosedTicketsList,
        diffClosedSnapshots,
        createBaselineSnapshot
    };
}));
