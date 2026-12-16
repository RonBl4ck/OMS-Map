/**
 * assets/js/22-seguimiento-dia.js
 * Controlador de Interfaz y Gráficos para "Seguimiento y Productividad Diaria" en OMS Map.
 * 
 * Filosofía de Diseño Emil Kowalski:
 * - Micro-interacciones limpias y fluidas (180ms cubic-bezier(0.23, 1, 0.32, 1)).
 * - Estados táctiles sutiles (:active { transform: scale(0.97); }).
 * - Tabular numbers (font-variant-numeric: tabular-nums) para evitar saltos de layout.
 * - Paleta intencional de alto contraste y legibilidad operativa.
 * - Limpieza estricta de instancias de Chart.js para evitar fugas de memoria.
 * - Soporte dual: Vista General 7 Días y Vista Diaria con Gráfico de Cascada (Waterfall).
 * - Monitor dual de recurrencia: Subestaciones (SEDs) y Suministros.
 */
(function (global) {
    'use strict';

    // Paleta oficial PLUZ (DESIGN.md - Official Palette Rule)
    const PALETTE = {
        ingresos: '#3c5a9f',            // Azul PLUZ (--pluz-blue)
        ingresosBorder: '#2e4885',      // Azul PLUZ hover (--pluz-blue-hover)
        ingresosAlpha: 'rgba(60, 90, 159, 0.88)',
        ingresosLight: '#edf2fa',       // --pluz-blue-subtle
        cierres: '#6cab5e',             // Verde PLUZ (--pluz-green)
        cierresBorder: '#2f6b25',       // Verde PLUZ texto accesible (--pluz-green-text)
        cierresAlpha: 'rgba(108, 171, 94, 0.88)',
        cierresLight: '#eef7ec',        // --pluz-green-subtle
        cierresBosque: '#2f6b25',       // Verde profundo accesible AA (6.46:1 sobre blanco)
        backlog: '#d97706',             // Ámbar operativo (--plazo-warning)
        backlogAlpha: 'rgba(217, 119, 6, 0.88)',
        backlogLight: '#fef3c7',        // --plazo-warning-subtle
        critico: '#e63946',             // Rojo PLUZ (--plazo-overdue)
        criticoAlpha: 'rgba(230, 57, 70, 0.88)',
        criticoLight: '#fdecee',        // --plazo-overdue-subtle
        waterfallInicial: '#546377',    // Neutro muted accesible (--ink-muted)
        waterfallFinal: '#111c38',      // Azul oscuro PLUZ (--pluz-dark)
        cardBg: '#ffffff',
        border: '#dfe5ef',              // --border-default
        gridLine: '#edf0f5',            // Líneas de grilla Chart.js
        textMain: '#17213a',            // --ink-primary
        textSecondary: '#475569',       // --ink-secondary
        textMuted: '#546377'            // --ink-muted (AA sobre blanco y sutil)
    };

    // Estado interno del componente
    const state = {
        selectedDate: '7D',            // Por defecto: '7D' (Vista General 7 Días)
        selectedContractor: 'ALL',
        selectedWorkType: 'ALL',
        selectedFallas: [],            // Multi-select Falla (OMS): [] = Todas
        selectedFallasReales: [],      // Multi-select Falla Real: [] = Todas
        startHour: 0,
        endHour: 24,
        searchQuery7D: '',
        recurrenceTab: 'SEDS',         // 'SEDS' o 'SUMINISTROS'
        limit7D: 20,
        expanded7D: false,
        closedAccordionOpen: true,     // Acordeón Cerrados abierto por defecto (admin PLUZ)
        recurrenceAccordionOpen: null, // null -> auto (cerrado para admin, abierto para contratistas)
        shellMounted: false,
        shellIsAdmin: null,
        fallaControl: null,
        fallaRealControl: null,
        lastFallasSignature: '',
        lastFallasRealesSignature: '',
        containerEl: null,
        charts: {
            chartA: null,              // Gráfico Principal (Evolución 7D o Balance Horario)
            chartB: null               // Gráfico Secundario (Cierres Contratistas o Waterfall)
        }
    };

    /**
     * Inyecta los estilos CSS optimizados con micro-interacciones Emil Kowalski.
     */
    function injectStyles() {
        // Estilos consolidados en assets/css/20-dashboard.css (tokens PLUZ + Emil Kowalski)
    }

    /**
     * Extrae registros crudos disponibles en store o variables globales de OMS Map.
     */
    function getRawRecords() {
        let pendientes = [];
        if (typeof window !== 'undefined' && Array.isArray(window.rawData) && window.rawData.length > 0) {
            pendientes = window.rawData;
        } else if (typeof window !== 'undefined' && Array.isArray(window.tdOmsRecords) && window.tdOmsRecords.length > 0) {
            pendientes = window.tdOmsRecords;
        } else if (typeof rawData !== 'undefined' && Array.isArray(rawData) && rawData.length > 0) {
            pendientes = rawData;
        } else if (typeof tdOmsRecords !== 'undefined' && Array.isArray(tdOmsRecords) && tdOmsRecords.length > 0) {
            pendientes = tdOmsRecords;
        } else if (typeof omsStore !== 'undefined' && typeof omsStore.get === 'function') {
            pendientes = omsStore.get('rawData') || omsStore.get('tdOmsRecords') || [];
        } else if (typeof window !== 'undefined' && window.omsStore && typeof window.omsStore.get === 'function') {
            pendientes = window.omsStore.get('rawData') || window.omsStore.get('tdOmsRecords') || [];
        }

        let ejecutados = [];
        if (typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords) && window.ejecutadosRecords.length > 0) {
            ejecutados = window.ejecutadosRecords;
        } else if (typeof ejecutadosRecords !== 'undefined' && Array.isArray(ejecutadosRecords) && ejecutadosRecords.length > 0) {
            ejecutados = ejecutadosRecords;
        } else if (typeof omsStore !== 'undefined' && typeof omsStore.get === 'function') {
            ejecutados = omsStore.get('ejecutadosRecords') || [];
        } else if (typeof window !== 'undefined' && window.omsStore && typeof window.omsStore.get === 'function') {
            ejecutados = window.omsStore.get('ejecutadosRecords') || [];
        }

        return {
            pendientes: Array.isArray(pendientes) ? pendientes : [],
            ejecutados: Array.isArray(ejecutados) ? ejecutados : []
        };
    }

    /**
     * Parsea fechas en formato D/M/YYYY canónico.
     */
    function parseDateToDmy(val) {
        if (!val) return null;
        if (val instanceof Date) {
            if (Number.isNaN(val.getTime())) return null;
            return `${val.getDate()}/${val.getMonth() + 1}/${val.getFullYear()}`;
        }
        const str = String(val).trim();
        if (!str) return null;

        // DD/MM/YYYY o D/M/YYYY
        let match = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (match) {
            return `${parseInt(match[1], 10)}/${parseInt(match[2], 10)}/${parseInt(match[3], 10)}`;
        }
        // YYYY-MM-DD o YYYY/MM/DD
        match = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (match) {
            return `${parseInt(match[3], 10)}/${parseInt(match[2], 10)}/${parseInt(match[1], 10)}`;
        }
        const d = new Date(str);
        if (!Number.isNaN(d.getTime())) {
            return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
        }
        return null;
    }

    /**
     * Extrae hora (0..23) de un valor de fecha/hora.
     */
    function parseHour(val) {
        if (!val) return null;
        if (val instanceof Date) return val.getHours();
        const str = String(val).trim();
        const match = str.match(/(?:T|\s)(\d{1,2}):(\d{2})/);
        if (match) return parseInt(match[1], 10);
        const d = new Date(str);
        return Number.isNaN(d.getTime()) ? null : d.getHours();
    }

    /**
     * Helper para obtener la lista de días disponibles.
     */
    function getDaysList(ejecutados, pendientes) {
        const service = window.SeguimientoDiaService || (typeof SeguimientoDiaService !== 'undefined' ? SeguimientoDiaService : null);
        if (service && typeof service.getAvailableDays === 'function') {
            try {
                const res = service.getAvailableDays(ejecutados, pendientes);
                if (Array.isArray(res) && res.length > 0) {
                    return res.map(item => (typeof item === 'object' && item.date) ? item.date : String(item));
                }
            } catch (err) {
                console.warn('[SeguimientoDia] Error al llamar getAvailableDays en service:', err);
            }
        }

        // Fallback local
        const daySet = new Set();
        const addRecordDate = (rec, fields) => {
            for (const f of fields) {
                if (rec[f]) {
                    const dmy = parseDateToDmy(rec[f]);
                    if (dmy) { daySet.add(dmy); break; }
                }
            }
        };

        const execFields = ['Hora de restauración', 'Fecha de ejecucion', 'Fecha de Ejecución', 'Fecha', 'FECHA_EJECUCION', 'Fecha cierre'];
        const pendFields = ['Hora de inicio', 'Fecha de creación', 'Fecha Creación', 'Fecha', 'FECHA_REGISTRO', 'Fecha inicio'];

        ejecutados.forEach(r => addRecordDate(r, execFields));
        pendientes.forEach(r => addRecordDate(r, pendFields));

        const list = Array.from(daySet);
        list.sort((a, b) => {
            const [da, ma, ya] = a.split('/').map(Number);
            const [db, mb, yb] = b.split('/').map(Number);
            const ta = new Date(ya, ma - 1, da).getTime();
            const tb = new Date(yb, mb - 1, db).getTime();
            return tb - ta;
        });

        if (list.length === 0) {
            const today = new Date();
            list.push(`${today.getDate()}/${today.getMonth() + 1}/${today.getFullYear()}`);
        }
        return list;
    }

    /**
     * Obtiene lista de contratistas disponibles.
     */
    function getContractorsList(ejecutados, pendientes) {
        const set = new Set();
        const check = r => {
            const c = r['Contratista'] || r['Empresa'] || r['EMPRESA'] || r['CONTRATISTA'] || r['Pto.tbjo.responsable'];
            if (c) {
                const clean = String(c).trim();
                if (clean && clean !== '-' && clean !== 'null' && clean !== 'undefined' && clean !== 'N/A') {
                    set.add(clean);
                }
            }
        };
        ejecutados.forEach(check);
        pendientes.forEach(check);
        return Array.from(set).sort();
    }

    /**
     * Helper para extraer SED canónica de un registro.
     */
    function extractSedFromRow(row) {
        if (!row || typeof row !== 'object') return '';
        const keys = ['SED', 'Cod_Sed', 'COD_SED', 'sed', 'Subestacion', 'SE', 'SED_CANONICA'];
        for (const k of keys) {
            if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
                const val = String(row[k]).trim().toUpperCase();
                if (val !== 'SIN SED' && val !== 'DESCONOCIDO' && val !== '-' && val !== 'NULL' && val !== '0' && val !== 'N/A') {
                    return val;
                }
            }
        }
        return '';
    }

    /**
     * Helper para extraer código o número de Suministro de un registro.
     */
    function extractSuministroFromRow(row) {
        if (!row || typeof row !== 'object') return '';
        const keys = ['Suministro', 'SUMINISTRO', 'suministro', 'Objeto Técnico', 'Objeto Tecnico', 'objeto_tecnico', 'OBJETO_TECNICO', 'Cliente', 'CLIENTE', 'cliente', 'Inscripcion', 'INSCRIPCION', 'inscripcion', 'NIS', 'nis', 'Nis_Rad', 'nis_rad', 'Numero de Cliente', 'COD_CLIENTE'];
        for (const k of keys) {
            if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
                const val = String(row[k]).trim();
                if (val !== '0' && val !== 'N/A' && val !== '-' && val !== 'null') {
                    return val;
                }
            }
        }
        return '';
    }

    /**
     * Helper para extraer distrito.
     */
    function extractDistritoFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Distrito'] || row['distrito'] || row['DISTRITO'] || row['Distrito / Comuna'] || row['Zona'] || '-';
    }

    /**
     * Helper para extraer alimentador / CT.
     */
    function extractAlimentadorFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Alimentador'] || row['alimentador'] || row['ALIMENTADOR'] || row['CT'] || '-';
    }

    /**
     * Helper para extraer Falla OMS / Tipo de falla.
     */
    function extractFallaFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Falla'] || row['falla'] || row['FALLA'] || row['Falla OMS'] || row['falla_odm2'] || row['Falla ODM2'] || row['Tipo de Equipo probable de falla'] || row['tipo_falla'] || row['Tipo de Falla'] || row['Tipo Falla'] || '-';
    }

    /**
     * Helper para extraer Falla Real.
     */
    function extractFallaRealFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Falla Real'] || row['falla_real'] || row['fallaReal'] || row['FALLA_REAL'] || row['falla_real_odm2'] || row['Objeto Técnico'] || row['Objeto Tcnico'] || row['Alcance'] || '-';
    }

    /**
     * Helper para extraer Ticket / Incidencia.
     */
    function extractTicketFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['ticket'] || row['Ticket'] || row['Nro. Ticket'] || row['Numero de averia'] || row['Número de avería'] || row['INCIDENCIA'] || row['Incidencia'] || row['id'] || '-';
    }

    /**
     * Helper para extraer Fecha de restauración o inicio.
     */
    function extractFechaFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Hora de restauración'] || row['Hora de restauracion'] || row['fecha_restauracion'] || row['Hora de inicio'] || row['fecha_inicio'] || row['Fecha Inicio'] || '-';
    }

    /**
     * Helper para extraer Técnico o Cuadrilla.
     */
    function extractTecnicoFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Técnico'] || row['tecnico'] || row['Tecnico'] || row['Contratista'] || row['Empresa'] || row['EMPRESA'] || '-';
    }

    /**
     * Helper para extraer Nota específica / Observaciones.
     */
    function extractNotaFromRow(row) {
        if (!row || typeof row !== 'object') return '-';
        return row['Nota específica'] || row['nota_especifica'] || row['nota'] || row['Nota'] || row['Observaciones'] || row['Comentario'] || row['observaciones'] || '-';
    }

    /**
     * Estandariza y normaliza categorías de fallas para evitar duplicidades
     * (unificando 'CNX AEREA' con 'CNX-AEREA', y mapeando objetos técnicos a familias estándar).
     */
    function normalizeFaultCategory(val) {
        if (!val) return '';
        let s = String(val).trim().toUpperCase();
        if (s === '-' || s === 'NULL' || s === 'UNDEFINED' || s === 'N/A' || s === 'NAN' || s === 'NONE' || s.length <= 1) return '';

        // Eliminar tildes/acentos
        s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

        // Unificar separadores y espacios a guion estándar
        s = s.replace(/[\s_/\\-]+/g, '-').replace(/^-+|-+$/g, '');

        if (!s || s === 'A' || s === '0') return '';

        // Conexión Subterránea / Acometida Subterránea
        if (s.includes('ACOMETIDA-SUBTERRANEA') || s.includes('CNX-SUBTERRANEA') || s.includes('CONEXION-SUBTERRANEA')) {
            return 'CNX-SUBTERRANEA';
        }

        // Conexión Aérea / Acometida Aérea / Bornes / Conector / Caja Toma / Conexión BT / Banco de Medidores
        if (s.includes('ACOMETIDA-AEREA') || s.includes('CNX-AEREA') || s.includes('CONEXION-AEREA') ||
            s.includes('CONEXION') || s.includes('CNX') ||
            s === 'ACOMETIDA' || s.includes('BORNE') || s.includes('CONECTOR') || s.includes('BANCO-DE-MEDIDOR') ||
            s.includes('CORTACIRCUITO') || s.includes('CAJA-TOMA') || s.includes('FUSIBLE-SUMINISTRO')) {
            return 'CNX-AEREA';
        }

        // Red Subterránea (cables subterráneos, empalmes, terminales)
        if (s.includes('RED-SUBTERRANEA') || s.includes('NKY') || s.includes('NYY') || s.includes('UNIPOLAR-COBRE') ||
            s.includes('EMPALME') || s.includes('TERMINAL')) {
            return 'RED-SUBTERRANEA';
        }

        // Red Aérea (cables aéreos, aluminio, autosoportado, pasante)
        if (s.includes('RED-AEREA') || s.includes('LINEA-AEREA') || s.includes('AUTOSOPORTADO') ||
            s.includes('ALUMINIO') || s.includes('COMUNICACION') || s === 'CABLE' || s.startsWith('CABLE-')) {
            return 'RED-AEREA';
        }

        // Fusible
        if (s.includes('FUSIBLE') || s.includes('PIZARRA') || s.includes('LOZA') || s.includes('BASE-UNIPOLAR')) {
            return 'FUSIBLE';
        }

        // Llave / Interruptor / Tablero
        if (s.includes('LLAVE') || s.includes('TERMOMAGNETIC') || s.includes('TABLERO') ||
            s.includes('INTERRUPTOR') || s.includes('BARRA') || s.includes('REDUCTOR') || s.includes('OTROS-SED')) {
            return 'LLAVE';
        }

        // Seccionador
        if (s.includes('SECCIONADOR') || s.includes('CUTOUT')) return 'SECCIONADOR';

        // Poste / Pastoral
        if (s.includes('POSTE') || s.includes('PASTORAL')) return 'POSTE';

        // Transformador
        if (s.includes('TRAFO') || s.includes('TRANSFORMADOR')) return 'TRANSFORMADOR';

        // Alumbrado Público
        if (s.includes('ALUMBRADO')) return 'ALUMBRADO-PUBLICO';

        // Domicilio / Cliente / Medidor / Defecto interno
        if (s.includes('TODO-NORMAL') || s === 'DOMICILIO' || s.includes('INTERIOR') || s.includes('SUMINISTRO-SP') ||
            s.includes('CLIENTE') || s.includes('INSTALACION') || s.includes('MEDIDOR') || s.includes('DEFECTO') ||
            s.includes('NO-SE-UBICA') || s.includes('LUNA') || s.includes('MICA') || s.includes('CHAPA') ||
            s.includes('TAPA') || s.includes('INCONCLUSO') || s === 'OTROS') {
            return 'DOMICILIO';
        }

        return s;
    }

    /**
     * Obtiene lista de tipos de falla (Falla OMS) disponibles sin duplicados estandarizados.
     */
    function getFallasList(ejecutados, pendientes) {
        const set = new Set();
        const check = r => {
            const raw = extractFallaFromRow(r);
            if (raw && raw !== '-' && raw !== 'null' && raw !== 'undefined' && raw !== 'N/A') {
                const norm = normalizeFaultCategory(raw);
                if (norm) set.add(norm);
            }
        };
        ejecutados.forEach(check);
        pendientes.forEach(check);
        return Array.from(set).sort();
    }

    /**
     * Obtiene lista de fallas reales disponibles sin duplicados estandarizados.
     */
    function getFallasRealesList(ejecutados, pendientes) {
        const set = new Set();
        const check = r => {
            const raw = extractFallaRealFromRow(r);
            if (raw && raw !== '-' && raw !== 'null' && raw !== 'undefined' && raw !== 'N/A') {
                const norm = normalizeFaultCategory(raw);
                if (norm) set.add(norm);
            }
        };
        ejecutados.forEach(check);
        pendientes.forEach(check);
        return Array.from(set).sort();
    }

    /**
     * Clasificación estricta de fallas a nivel de red para SEDs.
     * Excluye fallas individuales de cliente/conexión/acometida y
     * acepta exclusivamente fallas de red (FUSIBLE a más).
     * @param {Object} record
     * @returns {boolean}
     */
    function isNetworkLevelFaultForSed(record) {
        if (!record || typeof record !== 'object') return false;

        const getVal = (...keys) => {
            for (const k of keys) {
                if (record[k] !== undefined && record[k] !== null && String(record[k]).trim() !== '') {
                    return String(record[k]).trim();
                }
            }
            return '';
        };

        const fallaReal = getVal('falla_real', 'Falla Real', 'fallaReal', 'FALLA_REAL', 'falla_real_odm2').toUpperCase();
        const falla = getVal('falla', 'Falla', 'FALLA', 'falla_odm2', 'Falla ODM2', 'tipo_falla', 'Tipo de Falla', 'Tipo Falla').toUpperCase();
        const alcance = getVal('alcance', 'Alcance', 'ALCANCE', 'tipo_red', 'Tipo de Red').toUpperCase();

        const afectacionRaw = record['afectacion'] ?? record['Afectacion'] ?? record['AFECTACION'] ??
                              record['Clientes Afectados'] ?? record['clientes_afectados'] ??
                              record['cant_clientes'] ?? record['Afectación'] ?? record['Clientes_Afectados'] ?? null;
        const afectacion = (afectacionRaw !== null && afectacionRaw !== '' && !isNaN(Number(afectacionRaw))) 
            ? Number(afectacionRaw) : null;

        const EXCLUDE_WORDS = [
            'SUMINISTRO', 'DOMICILIO', 'CNX', 'CONEXION', 'CONEXION BT',
            'ACOMETIDA', 'MEDIDOR', 'BORNERA', 'INTERIOR', 'CLIENTE', 'SIN SERVICIO'
        ];

        const INCLUDE_WORDS = [
            'FUSIBLE', 'LLAVE', 'RED-AEREA', 'RED_AEREA', 'RED AEREA',
            'RED-SUBTERRANEA', 'RED_SUBTERRANEA', 'RED SUBTERRANEA',
            'DAM', 'POSTE', 'TRAFO', 'SUBESTACION', 'CONDUCTOR', 'CABLE', 'FASE', 'MT'
        ];

        const containsAny = (str, list) => {
            if (!str) return false;
            return list.some(w => str.includes(w));
        };

        // 1. Exclusión prioritaria por falla_real
        if (fallaReal) {
            if (containsAny(fallaReal, EXCLUDE_WORDS)) return false;
            if (containsAny(fallaReal, INCLUDE_WORDS)) return true;
        }

        // 2. Si alcance es SUMINISTRO y afectación <= 1
        if (alcance.includes('SUMINISTRO') && (afectacion === null || afectacion <= 1)) {
            return false;
        }

        // 3. Evaluar falla / tipo_falla
        if (falla) {
            if (containsAny(falla, EXCLUDE_WORDS)) return false;
            if (containsAny(falla, INCLUDE_WORDS)) return true;
        }

        // 4. Si el alcance es SED o afectación > 1 (falla masiva BT o red)
        if (alcance.includes('SED') || (afectacion !== null && afectacion > 1)) {
            return true;
        }

        return false;
    }

    /**
     * Calcula productividad diaria o semanal a través del servicio o fallback integrado.
     */
    function computeDailyProductivity(pendientes, ejecutados, options) {
        const isWeek = options.date === '7D';
        const service = window.SeguimientoDiaService || (typeof SeguimientoDiaService !== 'undefined' ? SeguimientoDiaService : null);
        const optsWithHours = Object.assign({
            startHour: state.startHour,
            endHour: state.endHour
        }, options);

        if (service && typeof service.calculateDailyProductivity === 'function') {
            try {
                const res = service.calculateDailyProductivity(pendientes, ejecutados, optsWithHours);
                if (res) {
                    return normalizeProductivityResult(res, isWeek, pendientes, ejecutados, optsWithHours);
                }
            } catch (err) {
                console.warn('[SeguimientoDia] Error en calculateDailyProductivity del servicio:', err);
            }
        }

        return computeLocalProductivity(pendientes, ejecutados, optsWithHours);
    }

    /**
     * Normaliza la respuesta del servicio completando campos esperados.
     */
    function normalizeProductivityResult(raw, isWeek, pendientes, ejecutados, options) {
        const ingresosTotal = raw.ingresosTotal ?? raw.totalIngresos ?? 0;
        const cierresTotal = raw.cierresTotal ?? raw.totalCierres ?? 0;
        const cierresIntradia = raw.cierresIntradia ?? 0;
        const cierresBacklog = raw.cierresBacklog ?? (cierresTotal - cierresIntradia);
        const ttrPromedioHoras = raw.ttrPromedioHoras ?? raw.ttrPromedio ?? 0;

        // Balance Neto: Ingresos - Cierres (Demanda > Cierres es positivo)
        const balanceNeto = (raw.balanceNeto !== undefined && raw.balanceNeto !== null)
            ? raw.balanceNeto
            : (ingresosTotal - cierresTotal);

        const pctIntradia = cierresTotal > 0 ? Math.round((cierresIntradia / cierresTotal) * 1000) / 10 : 0;
        const pctBacklog = cierresTotal > 0 ? Math.round((cierresBacklog / cierresTotal) * 1000) / 10 : 0;

        if (isWeek) {
            // MODO 7D (Semanal)
            let dailyBreakdown = raw.dailyBreakdown;
            if (!Array.isArray(dailyBreakdown) || dailyBreakdown.length === 0) {
                dailyBreakdown = generateDailyBreakdownFallback(pendientes, ejecutados, options);
            }

            let contractorBreakdown = raw.contractorBreakdown;
            if (!Array.isArray(contractorBreakdown) || contractorBreakdown.length === 0) {
                contractorBreakdown = generateContractorBreakdownFallback(ejecutados, options);
            }

            return {
                isWeekOverview: true,
                ingresosTotal,
                cierresTotal,
                cierresIntradia,
                cierresBacklog,
                pctIntradia,
                pctBacklog,
                balanceNeto,
                ttrPromedioHoras,
                dailyBreakdown,
                contractorBreakdown
            };
        } else {
            // MODO DÍA ESPECÍFICO
            let hourlyDistribution = raw.hourlyDistribution || raw.hourly;
            if (!Array.isArray(hourlyDistribution)) {
                hourlyDistribution = generateHourlyFallback(pendientes, ejecutados, options);
            }

            let waterfall = raw.waterfall;
            if (!waterfall || typeof waterfall !== 'object') {
                // Cálculo estimado de Waterfall si no vino en el objeto
                const inicial = Math.max(0, cierresBacklog + 20); // Inventario inicial estimado
                const final = Math.max(0, inicial + ingresosTotal - cierresIntradia - cierresBacklog);
                waterfall = {
                    inicial,
                    ingresos: ingresosTotal,
                    cierresIntradia,
                    cierresBacklog,
                    final
                };
            }

            let contractorBreakdown = raw.contractorBreakdown;
            if (!Array.isArray(contractorBreakdown)) {
                contractorBreakdown = [];
            }

            return {
                isWeekOverview: false,
                ingresosTotal,
                cierresTotal,
                cierresIntradia,
                cierresBacklog,
                pctIntradia,
                pctBacklog,
                balanceNeto,
                ttrPromedioHoras,
                hourlyDistribution,
                waterfall,
                contractorBreakdown
            };
        }
    }

    /**
     * Fallback local para calcular métricas de productividad.
     */
    function computeLocalProductivity(pendientes, ejecutados, options) {
        const isWeek = options.date === '7D';
        const targetDate = options.date;
        const contractor = (options.contractor && options.contractor !== 'ALL' && options.contractor !== '*') 
            ? String(options.contractor).toUpperCase() : null;
        const startHour = (options.startHour !== undefined && options.startHour !== null) ? Number(options.startHour) : 0;
        const endHour = (options.endHour !== undefined && options.endHour !== null) ? Number(options.endHour) : 24;
        const isHourInRange = (h) => {
            if (h === null || h === undefined || isNaN(h)) return true;
            if (startHour <= 0 && endHour >= 24) return true;
            const maxH = endHour >= 24 ? 23 : endHour;
            return h >= startHour && h <= maxH;
        };

        const matchContractor = r => {
            if (!contractor) return true;
            const c = String(r['Contratista'] || r['Empresa'] || r['EMPRESA'] || r['CONTRATISTA'] || '').toUpperCase();
            return c.includes(contractor);
        };

        if (isWeek) {
            const dailyBreakdown = generateDailyBreakdownFallback(pendientes, ejecutados, options);
            const contractorBreakdown = generateContractorBreakdownFallback(ejecutados, options);

            let sumIngresos = 0;
            let sumCierres = 0;
            dailyBreakdown.forEach(d => {
                sumIngresos += d.ingresos || 0;
                sumCierres += d.cierres || 0;
            });

            return {
                isWeekOverview: true,
                ingresosTotal: sumIngresos,
                cierresTotal: sumCierres,
                cierresIntradia: Math.round(sumCierres * 0.65),
                cierresBacklog: Math.round(sumCierres * 0.35),
                pctIntradia: 65,
                pctBacklog: 35,
                balanceNeto: sumIngresos - sumCierres,
                ttrPromedioHoras: 4.2,
                dailyBreakdown,
                contractorBreakdown
            };
        } else {
            let ingresosTotal = 0;
            let cierresTotal = 0;
            let cierresIntradia = 0;
            let cierresBacklog = 0;
            let sumDurationHours = 0;
            let countDuration = 0;

            const hourlyDist = Array.from({ length: 24 }, (_, hour) => ({ hour, ingresos: 0, cierres: 0 }));

            const contractorMap = new Map();
            const recordContractor = (row, type) => {
                const rawC = row['Contratista'] || row['Empresa'] || row['EMPRESA'] || row['CONTRATISTA'] || 'Sin Contratista';
                const cName = String(rawC).trim();
                if (!cName || cName === '-' || cName === 'null') return;
                const key = cName.toUpperCase();
                if (!contractorMap.has(key)) {
                    contractorMap.set(key, { contractor: cName, ingresos: 0, cierres: 0, balance: 0 });
                }
                const entry = contractorMap.get(key);
                if (type === 'ingreso') entry.ingresos++;
                else if (type === 'cierre') entry.cierres++;
            };

            pendientes.forEach(r => {
                if (!matchContractor(r)) return;
                const fRaw = r['Hora de inicio'] || r['Fecha de creación'] || r['Fecha Creación'] || r['Fecha'];
                const dmy = parseDateToDmy(fRaw);
                if (dmy === targetDate) {
                    const h = parseHour(fRaw);
                    if (isHourInRange(h)) {
                        ingresosTotal++;
                        recordContractor(r, 'ingreso');
                        if (h !== null && h >= 0 && h < 24) hourlyDist[h].ingresos++;
                    }
                }
            });

            ejecutados.forEach(r => {
                if (!matchContractor(r)) return;
                const fCloseRaw = r['Hora de restauración'] || r['Fecha de ejecucion'] || r['Fecha de Ejecución'] || r['Fecha'];
                const dmyClose = parseDateToDmy(fCloseRaw);

                const fOpenRaw = r['Hora de inicio'] || r['Fecha de creación'] || r['Fecha Creación'] || r['Fecha'];
                const dmyOpen = parseDateToDmy(fOpenRaw);
                if (dmyOpen && dmyOpen === targetDate) {
                    const hOpen = parseHour(fOpenRaw);
                    if (isHourInRange(hOpen)) {
                        recordContractor(r, 'ingreso');
                    }
                }

                if (dmyClose === targetDate) {
                    const h = parseHour(fCloseRaw);
                    if (isHourInRange(h)) {
                        cierresTotal++;
                        recordContractor(r, 'cierre');
                        if (h !== null && h >= 0 && h < 24) hourlyDist[h].cierres++;

                        if (dmyOpen && dmyOpen === targetDate) {
                            cierresIntradia++;
                        } else {
                            cierresBacklog++;
                        }
                    }
                    if (h !== null && h >= 0 && h < 24) hourlyDist[h].cierres++;

                    const durVal = r['Duración'] || r['DURACION'] || r['TTR'];
                    if (durVal) {
                        const parsed = parseFloat(durVal);
                        if (!Number.isNaN(parsed) && parsed > 0) {
                            sumDurationHours += parsed;
                            countDuration++;
                        }
                    }
                }
            });

            const inicial = Math.max(0, cierresBacklog + 25);
            const final = Math.max(0, inicial + ingresosTotal - cierresIntradia - cierresBacklog);
            const ttrPromedioHoras = countDuration > 0 ? Math.round((sumDurationHours / countDuration) * 10) / 10 : 3.8;

            const contractorBreakdown = Array.from(contractorMap.values()).map(item => {
                item.balance = item.ingresos - item.cierres;
                return item;
            }).sort((a, b) => {
                const volA = a.ingresos + a.cierres;
                const volB = b.ingresos + b.cierres;
                if (volB !== volA) return volB - volA;
                return b.ingresos - a.ingresos;
            });

            return {
                isWeekOverview: false,
                ingresosTotal,
                cierresTotal,
                cierresIntradia,
                cierresBacklog,
                pctIntradia: cierresTotal > 0 ? Math.round((cierresIntradia / cierresTotal) * 100) : 0,
                pctBacklog: cierresTotal > 0 ? Math.round((cierresBacklog / cierresTotal) * 100) : 0,
                balanceNeto: ingresosTotal - cierresTotal,
                ttrPromedioHoras,
                hourlyDistribution: hourlyDist,
                waterfall: {
                    inicial,
                    ingresos: ingresosTotal,
                    cierresIntradia,
                    cierresBacklog,
                    final
                },
                contractorBreakdown
            };
        }
    }

    /**
     * Fallback para desglose diario de los últimos 7 días.
     */
    function generateDailyBreakdownFallback(pendientes, ejecutados, options) {
        const availableDays = getDaysList(ejecutados, pendientes).slice(0, 8).reverse();
        const contractor = (options.contractor && options.contractor !== 'ALL' && options.contractor !== '*') 
            ? String(options.contractor).toUpperCase() : null;

        const matchContractor = r => {
            if (!contractor) return true;
            const c = String(r['Contratista'] || r['Empresa'] || r['EMPRESA'] || r['CONTRATISTA'] || '').toUpperCase();
            return c.includes(contractor);
        };

        return availableDays.map(dmy => {
            let ingresos = 0;
            let cierres = 0;

            pendientes.forEach(r => {
                if (!matchContractor(r)) return;
                const fRaw = r['Hora de inicio'] || r['Fecha de creación'] || r['Fecha'];
                if (parseDateToDmy(fRaw) === dmy && isHourInRange(parseHour(fRaw))) ingresos++;
            });

            ejecutados.forEach(r => {
                if (!matchContractor(r)) return;
                const fCloseRaw = r['Hora de restauración'] || r['Fecha de ejecucion'] || r['Fecha'];
                if (parseDateToDmy(fCloseRaw) === dmy && isHourInRange(parseHour(fCloseRaw))) cierres++;
            });

            const parts = dmy.split('/');
            const shortLabel = parts.length >= 2 ? `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}` : dmy;

            return {
                date: dmy,
                label: shortLabel,
                ingresos,
                cierres
            };
        });
    }

    /**
     * Fallback para producción por contratista en los últimos 7 días.
     */
    function generateContractorBreakdownFallback(ejecutados, options) {
        const contractorMap = new Map();
        ejecutados.forEach(r => {
            const rawC = r['Contratista'] || r['Empresa'] || r['EMPRESA'] || r['CONTRATISTA'] || 'Sin Contratista';
            const cName = String(rawC).trim();
            if (!cName || cName === '-' || cName === 'null') return;
            contractorMap.set(cName, (contractorMap.get(cName) || 0) + 1);
        });

        const list = Array.from(contractorMap.entries()).map(([contractor, count]) => ({
            contractor,
            cierres: count
        }));

        list.sort((a, b) => b.cierres - a.cierres);
        return list.slice(0, 8);
    }

    /**
     * Fallback para distribución horaria de un día.
     */
    function generateHourlyFallback(pendientes, ejecutados, options) {
        return Array.from({ length: 24 }, (_, hour) => ({ hour, ingresos: 0, cierres: 0 }));
    }

    /**
     * Obtiene registros de SEDs o Suministros recurrentes en los últimos 7 días.
     */
    function computeRecurrentItems(pendientes, ejecutados, options, tab) {
        if (tab === 'SUMINISTROS') {
            return computeLocalRecurrentSuministros(pendientes, ejecutados, options);
        } else {
            return computeLocalRecurrentSeds(pendientes, ejecutados, options);
        }
    }

    /**
     * Normaliza un item de SED recurrente.
     */
    function normalizeSedItem(item) {
        if (!item) return null;
        const sed = String(item.sed || item.sedCode || item.codigoSed || '').trim();
        const distrito = item.distrito || item.district || '-';
        const alimentador = item.alimentador || item.ct || '-';
        const total7D = Number(item.total7D ?? item.eventos7D ?? item.total ?? 0);
        const pendientesActivos = Number(item.pendientesActivos ?? (item.tienePendiente ? 1 : 0));
        const pendingTickets = Array.isArray(item.pendingTickets) ? item.pendingTickets : [];
        const fallasRealesBreakdown = item.fallasRealesBreakdown || '';
        const closures = Array.isArray(item.closures) ? item.closures : [];

        return {
            sed,
            distrito,
            alimentador,
            total7D,
            pendientesActivos,
            pendingTickets,
            fallasRealesBreakdown,
            closures
        };
    }

    /**
     * Normaliza un item de Suministro recurrente.
     */
    function normalizeSuministroItem(item) {
        if (!item) return null;
        const suministro = String(item.suministro || item.cliente || item.nis || item.id || '').trim();
        const sed = String(item.sed || item.sedCode || '').trim();
        const distrito = item.distrito || '-';
        const alimentador = item.alimentador || '-';
        const total7D = Number(item.total7D ?? item.eventos7D ?? item.total ?? 0);
        const pendientesActivos = Number(item.pendientesActivos ?? (item.tienePendiente ? 1 : 0));
        const pendingTickets = Array.isArray(item.pendingTickets) ? item.pendingTickets : [];
        const fallaReal = item.fallaReal || item.falla_real || '-';
        const closures = Array.isArray(item.closures) ? item.closures : [];

        return {
            suministro,
            sed,
            distrito,
            alimentador,
            total7D,
            pendientesActivos,
            pendingTickets,
            fallaReal,
            falla_real: fallaReal,
            closures
        };
    }

    /**
     * Fallback local para SEDs recurrentes en 7D con filtrado estricto a nivel de red y recopilación de cierres previos.
     */
    function computeLocalRecurrentSeds(pendientes, ejecutados, options) {
        const opts = options || {};
        const contractor = (opts.contractor && opts.contractor !== 'ALL' && opts.contractor !== '*') 
            ? String(opts.contractor).toUpperCase() : null;

        const matchContractor = r => {
            if (!contractor) return true;
            const c = String(r['Contratista'] || r['Empresa'] || r['EMPRESA'] || r['CONTRATISTA'] || '').toUpperCase();
            return c.includes(contractor);
        };

        const sedMap = new Map();

        const processRecord = (r, isPending) => {
            if (!matchContractor(r)) return;
            // FILTRADO ESTRICTO DE RED (excluye suministros/conexiones/acometidas)
            if (!isNetworkLevelFaultForSed(r)) return;

            const sed = extractSedFromRow(r);
            if (!sed) return;

            if (!sedMap.has(sed)) {
                sedMap.set(sed, {
                    sed,
                    distrito: extractDistritoFromRow(r),
                    alimentador: extractAlimentadorFromRow(r),
                    total7D: 0,
                    pendientesActivos: 0,
                    pendingTickets: [],
                    fallasRealesMap: new Map(),
                    fallasRealesBreakdown: '',
                    closures: []
                });
            }
            const item = sedMap.get(sed);
            item.total7D++;
            if (isPending) {
                item.pendientesActivos++;
                const tId = extractTicketFromRow(r);
                const tClean = String(tId || '').trim();
                if (tClean && tClean !== '-' && !item.pendingTickets.includes(tClean)) {
                    item.pendingTickets.push(tClean);
                }
            }

            const frRaw = extractFallaRealFromRow(r);
            const fr = (frRaw && frRaw !== '-') ? frRaw : (extractFallaFromRow(r) !== '-' ? extractFallaFromRow(r) : 'RED');
            const frKey = fr ? normalizeFaultCategory(fr) : 'RED';
            if (frKey) {
                item.fallasRealesMap.set(frKey, (item.fallasRealesMap.get(frKey) || 0) + 1);
            }

            if (!isPending) {
                const tId = r['Ticket'] || r['ticket'] || r['Nro. Ticket'] || r['ODM'] || '';
                const fClose = r['Hora de restauración'] || r['Fecha de ejecucion'] || r['Hora de inicio'] || r['Fecha'] || '';
                const tec = r['Tecnico'] || r['Técnico'] || r['Contratista'] || r['Empresa'] || '';
                const falOms = extractFallaFromRow(r);
                const nota = r['Nota específica'] || r['Nota especifica'] || r['Observaciones'] || r['Detalle'] || '';
                const llave = r['Sed-Llave'] || r['sed_llave'] || r['Llave'] || r['Alimentador BT'] || extractAlimentadorFromRow(r) || '-';

                item.closures.push({
                    ticket: String(tId).trim(),
                    fecha: String(fClose).trim().slice(0, 16),
                    tecnico: String(tec).trim() || 'Sin asignar',
                    llave: String(llave).trim(),
                    falla: String(falOms).trim() || 'RED',
                    falla_real: frKey,
                    fallaReal: frKey,
                    nota: String(nota).trim() || 'Sin nota de cierre'
                });
            }
        };

        pendientes.forEach(r => processRecord(r, true));
        ejecutados.forEach(r => processRecord(r, false));

        sedMap.forEach(item => {
            const sortedFr = Array.from(item.fallasRealesMap.entries()).sort((a, b) => b[1] - a[1]);
            item.fallasRealesBreakdown = sortedFr.map(([fName, count]) => `${fName}: ${count}`).join(', ');
        });

        const result = Array.from(sedMap.values());
        result.sort((a, b) => {
            const aHasPending = a.pendientesActivos > 0 ? 1 : 0;
            const bHasPending = b.pendientesActivos > 0 ? 1 : 0;
            if (aHasPending !== bHasPending) return bHasPending - aHasPending;
            return b.total7D - a.total7D;
        });

        return result;
    }

    /**
     * Fallback local para Suministros recurrentes en 7D con agrupación de cierres anteriores y Falla Real.
     */
    function computeLocalRecurrentSuministros(pendientes, ejecutados, options) {
        const opts = options || {};
        const contractor = (opts.contractor && opts.contractor !== 'ALL' && opts.contractor !== '*') 
            ? String(opts.contractor).toUpperCase() : null;

        const matchContractor = r => {
            if (!contractor) return true;
            const c = String(r['Contratista'] || r['Empresa'] || r['EMPRESA'] || r['CONTRATISTA'] || '').toUpperCase();
            return c.includes(contractor);
        };

        const sumMap = new Map();

        const getOrCreateSuministroItem = (r, suministro, sed) => {
            if (!sumMap.has(suministro)) {
                sumMap.set(suministro, {
                    suministro,
                    sed: sed || '-',
                    distrito: extractDistritoFromRow(r),
                    alimentador: extractAlimentadorFromRow(r),
                    total7D: 0,
                    pendientesActivos: 0,
                    pendingTickets: [],
                    falla: '-',
                    fallaReal: '-',
                    falla_real: '-',
                    closures: []
                });
            }
            const item = sumMap.get(suministro);
            if ((!item.sed || item.sed === '-') && sed) item.sed = sed;
            const frRaw = extractFallaRealFromRow(r);
            const fr = (frRaw && frRaw !== '-') ? (normalizeFaultCategory(frRaw) || frRaw) : '-';
            if (fr && fr !== '-' && (!item.fallaReal || item.fallaReal === '-')) {
                item.fallaReal = fr;
                item.falla_real = fr;
            }
            const f = extractFallaFromRow(r);
            if (f && f !== '-' && (!item.falla || item.falla === '-')) {
                item.falla = f;
            }
            return item;
        };

        // Procesar pendientes
        pendientes.forEach(r => {
            if (!matchContractor(r)) return;
            const suministro = extractSuministroFromRow(r);
            if (!suministro) return;
            const sed = extractSedFromRow(r);

            const item = getOrCreateSuministroItem(r, suministro, sed);
            item.total7D++;
            item.pendientesActivos++;

            const tId = extractTicketFromRow(r);
            const tClean = String(tId || '').trim();
            if (tClean && tClean !== '-' && !item.pendingTickets.includes(tClean)) {
                item.pendingTickets.push(tClean);
            }

            // Si contiene HISTORIAL_SUMINISTRO_JSON en pendientes
            if (r['HISTORIAL_SUMINISTRO_JSON']) {
                try {
                    const parsed = typeof r['HISTORIAL_SUMINISTRO_JSON'] === 'string'
                        ? JSON.parse(r['HISTORIAL_SUMINISTRO_JSON'])
                        : r['HISTORIAL_SUMINISTRO_JSON'];
                    const items = Array.isArray(parsed) ? parsed : (parsed.items || []);
                    items.forEach(h => {
                        const tk = h.t || h.ticket;
                        if (tk && !item.closures.some(c => c.ticket === tk)) {
                            item.closures.push({
                                ticket: tk,
                                fecha: h.f || h.fecha || '-',
                                tecnico: h.tec || h.tecnico || '-',
                                falla: h.falla || '-',
                                falla_real: h.fr || h.falla_real || h.fallaReal || '-',
                                fallaReal: h.fr || h.falla_real || h.fallaReal || '-',
                                nota: h.nota || '-'
                            });
                        }
                    });
                } catch (e) { /* ignore parse error */ }
            }
        });

        // Procesar ejecutados (cierres previos)
        ejecutados.forEach(r => {
            if (!matchContractor(r)) return;
            const suministro = extractSuministroFromRow(r);
            if (!suministro) return;
            const sed = extractSedFromRow(r);

            const item = getOrCreateSuministroItem(r, suministro, sed);
            item.total7D++;

            const tk = extractTicketFromRow(r);
            const fecha = extractFechaFromRow(r);
            const tecnico = extractTecnicoFromRow(r);
            const falla = extractFallaFromRow(r);
            const frRaw = extractFallaRealFromRow(r);
            const fallaReal = (frRaw && frRaw !== '-') ? (normalizeFaultCategory(frRaw) || frRaw) : '-';
            const nota = extractNotaFromRow(r);

            if (fallaReal && fallaReal !== '-') {
                item.fallaReal = fallaReal;
                item.falla_real = fallaReal;
            }

            // Evitar duplicar el mismo ticket en closures
            if (!item.closures.some(c => c.ticket === tk && tk !== '-')) {
                item.closures.push({
                    ticket: tk,
                    fecha: fecha,
                    tecnico: tecnico,
                    falla: falla,
                    falla_real: fallaReal,
                    fallaReal: fallaReal,
                    nota: nota
                });
            }
        });

        const result = Array.from(sumMap.values());
        result.sort((a, b) => {
            const aHasPending = a.pendientesActivos > 0 ? 1 : 0;
            const bHasPending = b.pendientesActivos > 0 ? 1 : 0;
            if (aHasPending !== bHasPending) return bHasPending - aHasPending;
            return b.total7D - a.total7D;
        });

        return result;
    }

    /**
     * Hace zoom y enfoque en la SED solicitada en el mapa.
     */
    function focusSedOnMap(sedCode) {
        if (!sedCode || sedCode === '-') return;
        const cleanSed = String(sedCode).trim();

        if (typeof window.focusOnSed === 'function') {
            try {
                window.focusOnSed(cleanSed);
                return;
            } catch (err) {
                console.warn('[SeguimientoDia] Error en window.focusOnSed:', err);
            }
        }

        window.dispatchEvent(new CustomEvent('oms:focus-sed', {
            detail: { sed: cleanSed },
            bubbles: true
        }));

        if (typeof window.openCriticalSedPanel === 'function') {
            try {
                window.openCriticalSedPanel(cleanSed);
                return;
            } catch (e) { /* ignore */ }
        }

        const searchInput = document.getElementById('searchControl') || 
                            document.getElementById('inputAddressSearch') ||
                            document.getElementById('inputFilterTecnicos');
        if (searchInput) {
            searchInput.value = cleanSed;
            searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
    }

    /**
     * Destruye limpiamente las instancias de Chart.js previas para evitar memory leaks.
     */
    function destroyCharts() {
        if (state.charts.chartA) {
            try {
                state.charts.chartA.destroy();
            } catch (e) {
                console.warn('[SeguimientoDia] Error al destruir chartA:', e);
            }
            state.charts.chartA = null;
        }

        if (state.charts.chartB) {
            try {
                state.charts.chartB.destroy();
            } catch (e) {
                console.warn('[SeguimientoDia] Error al destruir chartB:', e);
            }
            state.charts.chartB = null;
        }
    }

    /**
     * Construye o refresca los gráficos según el modo seleccionado (7D vs Día Específico).
     */
    function renderDynamicCharts(productivity) {
        if (typeof Chart === 'undefined') {
            console.warn('[SeguimientoDia] Chart.js no se encuentra disponible globalmente.');
            return;
        }

        destroyCharts();

        const canvasA = document.getElementById('chartSeguimientoA');
        const canvasB = document.getElementById('chartSeguimientoB');
        if (!canvasA || !canvasB) return;

        const isWeek = productivity.isWeekOverview;

        if (isWeek) {
            // ==========================================
            // MODO 7D: VISTA GENERAL ÚLTIMOS 7 DÍAS
            // ==========================================

            // GRÁFICO A: Evolución Diaria (Ingresos vs Cierres)
            const breakdown = productivity.dailyBreakdown || [];
            const labelsA = breakdown.map(d => d.label || d.date);
            const ingresosData = breakdown.map(d => d.ingresos || 0);
            const cierresData = breakdown.map(d => d.cierres || 0);

            const ctxA = canvasA.getContext('2d');
            state.charts.chartA = new Chart(ctxA, {
                type: 'bar',
                data: {
                    labels: labelsA,
                    datasets: [
                        {
                            label: 'Ingresos',
                            data: ingresosData,
                            backgroundColor: PALETTE.ingresos,
                            borderColor: PALETTE.ingresosBorder,
                            borderWidth: 1,
                            borderRadius: 4,
                            barPercentage: 0.8,
                            categoryPercentage: 0.75
                        },
                        {
                            label: 'Cierres',
                            data: cierresData,
                            backgroundColor: PALETTE.cierres,
                            borderColor: PALETTE.cierresBorder,
                            borderWidth: 1,
                            borderRadius: 4,
                            barPercentage: 0.8,
                            categoryPercentage: 0.75
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: { duration: 250, easing: 'easeOutQuart' },
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: {
                            position: 'top',
                            align: 'end',
                            labels: {
                                boxWidth: 10,
                                boxHeight: 10,
                                usePointStyle: true,
                                pointStyle: 'circle',
                                font: { size: 11, weight: '600' },
                                color: PALETTE.textSecondary
                            }
                        },
                        tooltip: {
                            backgroundColor: 'rgba(17, 28, 56, 0.95)',
                            titleColor: '#f8fafc',
                            bodyColor: '#e2e8f0',
                            borderColor: 'rgba(255, 255, 255, 0.12)',
                            borderWidth: 1,
                            padding: 10,
                            cornerRadius: 8,
                            boxPadding: 4,
                            callbacks: {
                                footer: function (items) {
                                    if (!items || items.length < 2) return '';
                                    const ing = items[0].parsed.y || 0;
                                    const cie = items[1].parsed.y || 0;
                                    const diff = ing - cie;
                                    return `Balance neto: ${diff > 0 ? '+' + diff : diff}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: { color: PALETTE.textMuted, font: { size: 11 } }
                        },
                        y: {
                            beginAtZero: true,
                            grace: '14%',
                            grid: { color: PALETTE.gridLine },
                            ticks: { color: PALETTE.textMuted, font: { size: 11 }, precision: 0 }
                        }
                    }
                },
                plugins: [{
                    id: 'evolucion7DValueLabels',
                    afterDatasetsDraw(chart) {
                        const { ctx } = chart;
                        chart.data.datasets.forEach((dataset, datasetIdx) => {
                            const meta = chart.getDatasetMeta(datasetIdx);
                            if (!meta || meta.hidden) return;

                            ctx.save();
                            ctx.font = '700 11px Inter, system-ui, -apple-system, sans-serif';
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'bottom';

                            meta.data.forEach((bar, idx) => {
                                const val = dataset.data[idx];
                                if (val === undefined || val === null || val === 0) return;

                                const text = String(val);
                                const x = bar.x;
                                const y = Math.min(bar.y, bar.base) - 3;

                                ctx.fillStyle = datasetIdx === 0 ? PALETTE.ingresosBorder : PALETTE.cierresBosque;
                                ctx.fillText(text, x, y);
                            });
                            ctx.restore();
                        });
                    }
                }]
            });

            // GRÁFICO B: Cierres por Contratista en la Semana
            const contractors = productivity.contractorBreakdown || [];
            const labelsB = contractors.map(c => c.contractor || 'Sin Nombre');
            const dataB = contractors.map(c => c.cierres ?? c.count ?? 0);

            const ctxB = canvasB.getContext('2d');
            state.charts.chartB = new Chart(ctxB, {
                type: 'bar',
                data: {
                    labels: labelsB,
                    datasets: [
                        {
                            label: 'Cierres en la Semana',
                            data: dataB,
                            backgroundColor: PALETTE.cierres,
                            borderColor: PALETTE.cierresBorder,
                            borderWidth: 1,
                            borderRadius: 4,
                            barPercentage: 0.75
                        }
                    ]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: { duration: 250, easing: 'easeOutQuart' },
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: 'rgba(17, 28, 56, 0.95)',
                            titleColor: '#f8fafc',
                            bodyColor: '#e2e8f0',
                            borderColor: 'rgba(255, 255, 255, 0.12)',
                            borderWidth: 1,
                            padding: 10,
                            cornerRadius: 8,
                            callbacks: {
                                label: function (ctx) {
                                    return ` Cierres acumulados: ${ctx.parsed.x || 0} tickets`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            beginAtZero: true,
                            grace: '12%',
                            grid: { color: PALETTE.gridLine },
                            ticks: { color: PALETTE.textMuted, font: { size: 11 }, precision: 0 }
                        },
                        y: {
                            grid: { display: false },
                            ticks: { color: PALETTE.textMain, font: { size: 11, weight: '600' } }
                        }
                    }
                },
                plugins: [{
                    id: 'contractorWeeklyBarLabels',
                    afterDatasetsDraw(chart) {
                        const { ctx } = chart;
                        const meta = chart.getDatasetMeta(0);
                        if (!meta || !meta.data) return;
                        ctx.save();
                        ctx.font = '700 11px Inter, system-ui, -apple-system, sans-serif';
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'middle';
                        meta.data.forEach((bar, idx) => {
                            const val = dataB[idx];
                            if (val === undefined || val === null) return;
                            ctx.fillStyle = val === 0 ? PALETTE.textMuted : PALETTE.textMain;
                            ctx.fillText(String(val), Math.max(bar.x, chart.chartArea.left) + 6, bar.y);
                        });
                        ctx.restore();
                    }
                }]
            });

        } else {
            // ==========================================
            // MODO DÍA ESPECÍFICO: COMPARATIVO CONTRATISTAS / HORARIO + EVOLUCIÓN DIARIA
            // ==========================================

            const isSingleDayAllContractors = (!state.selectedContractor || state.selectedContractor === 'ALL');

            if (isSingleDayAllContractors) {
                // ========================================================
                // GRÁFICO A (1 DÍA + TODAS): Casos Ingresados vs. Cerrados por Contratista
                // ========================================================
                const rawContractors = (productivity.contractorBreakdown || []).filter(c => (c.ingresos > 0 || c.cierres > 0));
                const contractorsList = rawContractors.length > 0 ? rawContractors : (productivity.contractorBreakdown || []);
                const labelsA = contractorsList.map(c => c.contractor || 'Sin Nombre');
                const ingData = contractorsList.map(c => c.ingresos || 0);
                const cieData = contractorsList.map(c => c.cierres || 0);

                const ctxA = canvasA.getContext('2d');
                state.charts.chartA = new Chart(ctxA, {
                    type: 'bar',
                    data: {
                        labels: labelsA,
                        datasets: [
                            {
                                label: 'Ingresos del Día',
                                data: ingData,
                                backgroundColor: PALETTE.ingresosAlpha,
                                borderColor: PALETTE.ingresosBorder,
                                borderWidth: 1,
                                borderRadius: 4,
                                barPercentage: 0.8,
                                categoryPercentage: 0.75
                            },
                            {
                                label: 'Cierres del Día',
                                data: cieData,
                                backgroundColor: PALETTE.cierresAlpha,
                                borderColor: PALETTE.cierresBorder,
                                borderWidth: 1,
                                borderRadius: 4,
                                barPercentage: 0.8,
                                categoryPercentage: 0.75
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 250, easing: 'easeOutQuart' },
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: {
                                position: 'top',
                                align: 'end',
                                labels: {
                                    boxWidth: 10,
                                    boxHeight: 10,
                                    usePointStyle: true,
                                    pointStyle: 'circle',
                                    font: { size: 11, weight: '600' },
                                    color: PALETTE.textSecondary
                                }
                            },
                            tooltip: {
                                backgroundColor: 'rgba(17, 28, 56, 0.95)',
                                titleColor: '#f8fafc',
                                bodyColor: '#e2e8f0',
                                borderColor: 'rgba(255, 255, 255, 0.12)',
                                borderWidth: 1,
                                padding: 10,
                                cornerRadius: 8,
                                callbacks: {
                                    footer: function (items) {
                                        if (!items || items.length < 2) return '';
                                        const ing = items[0].parsed.y || 0;
                                        const cie = items[1].parsed.y || 0;
                                        const diff = ing - cie;
                                        return `Balance neto empresa: ${diff > 0 ? '+' + diff : diff}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: {
                                grid: { display: false },
                                ticks: {
                                    color: PALETTE.textMain,
                                    font: { size: 11, weight: '600' }
                                }
                            },
                            y: {
                                beginAtZero: true,
                                grace: '8%',
                                grid: { color: PALETTE.gridLine },
                                ticks: { color: PALETTE.textMuted, font: { size: 11 }, precision: 0 }
                            }
                        }
                    },
                    plugins: [{
                        id: 'contractorBarLabels',
                        afterDatasetsDraw(chart) {
                            const { ctx } = chart;
                            chart.data.datasets.forEach((dataset, datasetIdx) => {
                                const meta = chart.getDatasetMeta(datasetIdx);
                                if (!meta || !meta.data) return;
                                meta.data.forEach((bar, idx) => {
                                    const val = dataset.data[idx];
                                    if (val === undefined || val === null || val === 0) return;
                                    const text = String(val);
                                    const barHeight = Math.abs(bar.base - bar.y);
                                    ctx.save();
                                    ctx.font = '600 11px Inter, system-ui, -apple-system, sans-serif';
                                    ctx.textAlign = 'center';
                                    if (barHeight >= 18) {
                                        ctx.fillStyle = '#ffffff';
                                        ctx.textBaseline = 'middle';
                                        ctx.fillText(text, bar.x, (bar.y + bar.base) / 2);
                                    } else {
                                        ctx.fillStyle = PALETTE.textMain;
                                        ctx.textBaseline = 'bottom';
                                        ctx.fillText(text, bar.x, bar.y - 3);
                                    }
                                    ctx.restore();
                                });
                            });
                        }
                    }]
                });
            } else {
                // ========================================================
                // GRÁFICO A (1 DÍA + EMPRESA ESPECÍFICA): Balance Horario (00:00 - 23:00)
                // ========================================================
                const hourly = productivity.hourlyDistribution || [];
                const labelsA = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);
                const ingHourly = new Array(24).fill(0);
                const cieHourly = new Array(24).fill(0);

                hourly.forEach((h, idx) => {
                    const hourIndex = (h && typeof h.hour === 'number') ? h.hour : idx;
                    if (hourIndex >= 0 && hourIndex < 24) {
                        ingHourly[hourIndex] = h.ingresos || 0;
                        cieHourly[hourIndex] = h.cierres || 0;
                    }
                });

                const ctxA = canvasA.getContext('2d');
                state.charts.chartA = new Chart(ctxA, {
                    type: 'bar',
                    data: {
                        labels: labelsA,
                        datasets: [
                            {
                                label: 'Ingresos del Día',
                                data: ingHourly,
                                backgroundColor: PALETTE.ingresosAlpha,
                                borderColor: PALETTE.ingresosBorder,
                                borderWidth: 1,
                                borderRadius: 4,
                                barPercentage: 0.85,
                                categoryPercentage: 0.8
                            },
                            {
                                label: 'Cierres del Día',
                                data: cieHourly,
                                backgroundColor: PALETTE.cierresAlpha,
                                borderColor: PALETTE.cierresBorder,
                                borderWidth: 1,
                                borderRadius: 4,
                                barPercentage: 0.85,
                                categoryPercentage: 0.8
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: { duration: 250, easing: 'easeOutQuart' },
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: {
                                position: 'top',
                                align: 'end',
                                labels: {
                                    boxWidth: 10,
                                    boxHeight: 10,
                                    usePointStyle: true,
                                    pointStyle: 'circle',
                                    font: { size: 11, weight: '600' },
                                    color: PALETTE.textSecondary
                                }
                            },
                            tooltip: {
                                backgroundColor: 'rgba(17, 28, 56, 0.95)',
                                titleColor: '#f8fafc',
                                bodyColor: '#e2e8f0',
                                borderColor: 'rgba(255, 255, 255, 0.12)',
                                borderWidth: 1,
                                padding: 10,
                                cornerRadius: 8,
                                callbacks: {
                                    footer: function (items) {
                                        if (!items || items.length < 2) return '';
                                        const ing = items[0].parsed.y || 0;
                                        const cie = items[1].parsed.y || 0;
                                        const diff = ing - cie;
                                        return `Balance neto hora: ${diff > 0 ? '+' + diff : diff}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: {
                                grid: { display: false },
                                ticks: {
                                    color: PALETTE.textMuted,
                                    font: { size: 11 },
                                    maxRotation: 0,
                                    autoSkip: true,
                                    maxTicksLimit: 12
                                }
                            },
                            y: {
                                beginAtZero: true,
                                grid: { color: PALETTE.gridLine },
                                ticks: { color: PALETTE.textMuted, font: { size: 11 }, precision: 0 }
                            }
                        }
                    }
                });
            }

            // ========================================================
            // GRÁFICO B: Evolución diaria con Floating Bars y Etiquetas Numéricas Absolutas
            // ========================================================
            const wf = productivity.waterfall || {};
            const inicial = Number(wf.inicial ?? 0);
            const nuevos = Number(wf.ingresos ?? productivity.ingresosTotal ?? 0);
            const intradia = Number(wf.cierresIntradia ?? productivity.cierresIntradia ?? 0);
            const backlog = Number(wf.cierresBacklog ?? productivity.cierresBacklog ?? 0);
            const finalVal = Number(wf.final ?? Math.max(0, inicial + nuevos - intradia - backlog));

            // Floating bars: [[min, max], ...]
            const step1 = inicial;
            const step2 = inicial + nuevos;
            const step3 = Math.max(0, step2 - intradia);
            const step4 = Math.max(0, step3 - backlog);

            const waterfallData = [
                [0, step1],                               // Inicial
                [step1, step2],                           // Nuevos (+)
                [step3, step2],                           // Intradía (-)
                [step4, step3],                           // Backlog (-)
                [0, step4]                                // Final
            ];
            const rawNumbers = [inicial, nuevos, intradia, backlog, finalVal];

            const ctxB = canvasB.getContext('2d');
            state.charts.chartB = new Chart(ctxB, {
                type: 'bar',
                data: {
                    labels: ['Inicial', 'Nuevos (+)', 'Intradía (-)', 'Backlog (-)', 'Final'],
                    datasets: [
                        {
                            label: 'Flujo de Inventario',
                            data: waterfallData,
                            backgroundColor: [
                                PALETTE.waterfallInicial,  // Inicial: Gris azulado (--ink-muted)
                                PALETTE.ingresos,          // Nuevos (+): Azul PLUZ (--pluz-blue)
                                PALETTE.cierres,           // Cierres Intradía (-): Verde PLUZ (--pluz-green)
                                PALETTE.cierresBosque,     // Cierres Backlog (-): Verde profundo PLUZ
                                PALETTE.waterfallFinal     // Final: Azul oscuro PLUZ (--pluz-dark)
                            ],
                            borderColor: [
                                PALETTE.textSecondary,
                                PALETTE.ingresosBorder,
                                PALETTE.cierresBorder,
                                PALETTE.cierresBosque,
                                PALETTE.waterfallFinal
                            ],
                            borderWidth: 1,
                            borderRadius: 4,
                            barPercentage: 0.75
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: { duration: 250, easing: 'easeOutQuart' },
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: 'rgba(17, 28, 56, 0.95)',
                            titleColor: '#f8fafc',
                            bodyColor: '#e2e8f0',
                            borderColor: 'rgba(255, 255, 255, 0.12)',
                            borderWidth: 1,
                            padding: 10,
                            cornerRadius: 8,
                            callbacks: {
                                label: function (ctx) {
                                    const idx = ctx.dataIndex;
                                    const raw = ctx.raw;
                                    if (!Array.isArray(raw)) return '';
                                    const min = raw[0];
                                    const max = raw[1];
                                    const delta = Math.abs(max - min);

                                    switch (idx) {
                                        case 0:
                                            return ` Backlog Inicial: ${max} tickets`;
                                        case 1:
                                            return ` Nuevos Ingresos: +${delta} (Nivel alcanzado: ${max})`;
                                        case 2:
                                            return ` Cierres Intradía: -${delta} (Nivel remanente: ${min})`;
                                        case 3:
                                            return ` Cierres Backlog: -${delta} (Nivel remanente: ${min})`;
                                        case 4:
                                            return ` Backlog Final: ${max} tickets remanentes`;
                                        default:
                                            return ` ${ctx.label}: ${delta}`;
                                    }
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: {
                                color: PALETTE.textMain,
                                font: { size: 11, weight: '600' }
                            }
                        },
                        y: {
                            beginAtZero: true,
                            grace: '8%',
                            grid: { color: PALETTE.gridLine },
                            ticks: {
                                color: PALETTE.textMuted,
                                font: { size: 11 },
                                precision: 0
                            }
                        }
                    }
                },
                plugins: [{
                    id: 'waterfallValueLabels',
                    afterDatasetsDraw(chart) {
                        const { ctx } = chart;
                        const meta = chart.getDatasetMeta(0);
                        if (!meta || !meta.data) return;

                        ctx.save();
                        ctx.font = '700 11.5px Inter, system-ui, -apple-system, sans-serif';
                        ctx.textAlign = 'center';

                        meta.data.forEach((bar, idx) => {
                            const val = rawNumbers[idx];
                            if (val === undefined || val === null) return;
                            const text = String(Math.abs(Number(val) || 0));

                            const barHeight = Math.abs(bar.base - bar.y);
                            const topY = Math.min(bar.y, bar.base);
                            const centerY = (bar.y + bar.base) / 2;

                            if (barHeight >= 22) {
                                ctx.fillStyle = '#ffffff';
                                ctx.textBaseline = 'middle';
                                ctx.fillText(text, bar.x, centerY);
                            } else {
                                ctx.fillStyle = PALETTE.textMain;
                                ctx.textBaseline = 'bottom';
                                ctx.fillText(text, bar.x, topY - 4);
                            }
                        });
                        ctx.restore();
                    }
                }]
            });
        }
    }

    /**
     * Genera la celda de tickets vigentes/pendientes con enlaces directos al mapa.
     */
    function renderPendingTicketsCell(item) {
        const tickets = Array.isArray(item.pendingTickets) ? item.pendingTickets : [];
        if (tickets.length === 0) {
            return '<span class="segdia-empty-dash" title="Sin averías pendientes">—</span>';
        }
        return `
            <div class="segdia-pending-tickets-group">
                ${tickets.map(tk => `
                    <button type="button" class="segdia-ticket-pill" data-ticket="${escapeHtml(tk)}" title="📍 Clic para enfocar Ticket #${escapeHtml(tk)} en el mapa">
                        🔴 #${escapeHtml(tk)}
                    </button>
                `).join('')}
            </div>
        `;
    }

    /**
     * Genera la fila de la tabla para SED o Suministro.
     */
    function renderTableRow(item, isSuministro) {
        const pendingHtml = renderPendingTicketsCell(item);

        if (isSuministro) {
            const hasClosures = Array.isArray(item.closures) && item.closures.length > 0;
            const closuresCount = hasClosures ? item.closures.length : 0;
            const frText = item.fallaReal || item.falla_real || '-';
            const fallaRealBadge = (frText && frText !== '-')
                ? `<span class="segdia-pill pill-amber">⚡ ${escapeHtml(frText)}</span>`
                : `<span class="segdia-muted-dash">-</span>`;

            const closuresBtn = hasClosures ? `
                <button type="button" class="segdia-btn-icon segdia-btn-toggle-closures segdia-btn-closures-gap" data-suministro="${escapeHtml(item.suministro)}" title="Ver ${closuresCount} cierres anteriores">
                    🔍 Cierres (${closuresCount})
                </button>
            ` : '';

            const mainRow = `
                <tr class="segdia-row-suministro" data-suministro="${escapeHtml(item.suministro)}">
                    <td>
                        <span class="segdia-code-badge segdia-code-badge--sum">
                            ${escapeHtml(item.suministro)}
                        </span>
                    </td>
                    <td>
                        <div class="segdia-loc-primary">SED: ${escapeHtml(item.sed)}</div>
                        <div class="segdia-loc-secondary">${escapeHtml(item.distrito)}</div>
                    </td>
                    <td>
                        ${fallaRealBadge}
                    </td>
                    <td class="is-num segdia-events-cell">
                        <span class="segdia-badge-val">${item.total7D}</span>
                    </td>
                    <td>
                        ${pendingHtml}
                    </td>
                    <td class="segdia-actions-cell">
                        ${closuresBtn}
                        <button type="button" class="segdia-btn-icon segdia-btn-focus-sed" data-sed="${escapeHtml(item.sed)}" data-suministro="${escapeHtml(item.suministro)}" title="Ubicar en mapa">
                            📍
                        </button>
                    </td>
                </tr>
            `;

            let detailRow = '';
            if (hasClosures) {
                detailRow = `
                    <tr id="closures-row-${escapeHtml(item.suministro)}" class="segdia-closures-row" hidden>
                        <td colspan="6" class="segdia-closures-td">
                            <div class="segdia-closures-container">
                                <div class="segdia-closures-head">
                                    <span class="segdia-closures-title">
                                        📋 Historial de Cierres Anteriores — Suministro #${escapeHtml(item.suministro)} (${closuresCount} ${closuresCount === 1 ? 'cierre' : 'cierres'})
                                    </span>
                                </div>
                                <div class="segdia-closures-scroll" tabindex="0" role="region" aria-label="Historial de cierres anteriores del suministro ${escapeHtml(item.suministro)}">
                                    <table class="segdia-table-nested">
                                        <thead>
                                            <tr>
                                                <th class="segdia-nested-col-date">Fecha</th>
                                                <th class="segdia-nested-col-ticket">Ticket</th>
                                                <th class="segdia-nested-col-tech">Técnico / Empresa</th>
                                                <th class="segdia-nested-col-fault">Falla (OMS)</th>
                                                <th class="segdia-nested-col-real">Falla Real</th>
                                                <th>Nota Específica</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${item.closures.map(c => `
                                                <tr>
                                                    <td class="segdia-nested-date">${escapeHtml(c.fecha)}</td>
                                                    <td class="segdia-nested-ticket">#${escapeHtml(c.ticket)}</td>
                                                    <td>${escapeHtml(c.tecnico)}</td>
                                                    <td><span class="segdia-pill pill-blue">${escapeHtml(c.falla)}</span></td>
                                                    <td><span class="segdia-pill pill-amber">${escapeHtml(c.falla_real || c.fallaReal)}</span></td>
                                                    <td class="segdia-nested-note">${escapeHtml(c.nota)}</td>
                                                </tr>
                                            `).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </td>
                    </tr>
                `;
            }

            return mainRow + detailRow;
        } else {
            const hasClosures = Array.isArray(item.closures) && item.closures.length > 0;
            const closuresCount = hasClosures ? item.closures.length : 0;

            const breakdownBadge = item.fallasRealesBreakdown
                ? `<span class="segdia-pill pill-amber segdia-pill--wrap" title="${escapeHtml(item.fallasRealesBreakdown)}">⚡ ${escapeHtml(item.fallasRealesBreakdown)}</span>`
                : '<span class="segdia-muted-dash">-</span>';

            const closuresBtn = hasClosures ? `
                <button type="button" class="segdia-btn-icon segdia-btn-toggle-closures segdia-btn-closures-gap" data-sed="${escapeHtml(item.sed)}" title="Ver ${closuresCount} atenciones anteriores en SED ${escapeHtml(item.sed)}">
                    🔍 Cierres (${closuresCount})
                </button>
            ` : '';

            const mainRow = `
                <tr class="segdia-row-sed" data-sed="${escapeHtml(item.sed)}">
                    <td>
                        <span class="segdia-code-badge">${escapeHtml(item.sed)}</span>
                    </td>
                    <td>
                        <div class="segdia-loc-primary">${escapeHtml(item.distrito)}</div>
                        <div class="segdia-loc-secondary">CT: ${escapeHtml(item.alimentador)}</div>
                    </td>
                    <td>
                        ${breakdownBadge}
                    </td>
                    <td class="is-num segdia-events-cell">
                        <span class="segdia-badge-val">${item.total7D}</span>
                    </td>
                    <td>
                        ${pendingHtml}
                    </td>
                    <td class="segdia-actions-cell">
                        ${closuresBtn}
                        <button type="button" class="segdia-btn-icon segdia-btn-focus-sed" data-sed="${escapeHtml(item.sed)}" title="Ubicar en mapa">
                            📍
                        </button>
                    </td>
                </tr>
            `;

            let detailRow = '';
            if (hasClosures) {
                detailRow = `
                    <tr id="closures-row-sed-${escapeHtml(item.sed)}" class="segdia-closures-row" hidden>
                        <td colspan="6" class="segdia-closures-td">
                            <div class="segdia-closures-container">
                                <div class="segdia-closures-head">
                                    <span class="segdia-closures-title">
                                        🏢 Historial de Fallas de Red (7D) — Subestación SED #${escapeHtml(item.sed)} (${closuresCount} ${closuresCount === 1 ? 'evento' : 'eventos'})
                                    </span>
                                </div>
                                <div class="segdia-closures-scroll" tabindex="0" role="region" aria-label="Historial de fallas de red de la SED ${escapeHtml(item.sed)}">
                                    <table class="segdia-table-nested">
                                        <thead>
                                            <tr>
                                                <th class="segdia-nested-col-date">Fecha</th>
                                                <th class="segdia-nested-col-ticket">Ticket</th>
                                                <th class="segdia-nested-col-tech">Técnico / Empresa</th>
                                                <th class="segdia-nested-col-fault">Llave / Alim.</th>
                                                <th class="segdia-nested-col-real">Falla Real</th>
                                                <th>Nota Específica</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${item.closures.map(c => `
                                                <tr>
                                                    <td class="segdia-nested-date">${escapeHtml(c.fecha)}</td>
                                                    <td class="segdia-nested-ticket">#${escapeHtml(c.ticket)}</td>
                                                    <td>${escapeHtml(c.tecnico)}</td>
                                                    <td>${escapeHtml(c.llave || '-')}</td>
                                                    <td><span class="segdia-pill pill-amber">${escapeHtml(c.falla_real || c.fallaReal)}</span></td>
                                                    <td class="segdia-nested-note">${escapeHtml(c.nota)}</td>
                                                </tr>
                                            `).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </td>
                    </tr>
                `;
            }

            return mainRow + detailRow;
        }
    }

    /**
     * Sanitizador básico HTML para evitar inyecciones.
     */
    function escapeHtml(str) {
        if (str == null) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    const CHEVRON_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    /**
     * Evalúa si un registro cumple los filtros multi-selección de Falla (OMS) y Falla Real.
     */
    function matchesFallaFilters(r) {
        if (Array.isArray(state.selectedFallas) && state.selectedFallas.length > 0) {
            const f = normalizeFaultCategory(extractFallaFromRow(r));
            const matched = state.selectedFallas.some(sel => {
                const normSel = normalizeFaultCategory(sel);
                return f === normSel || (normSel && f.includes(normSel));
            });
            if (!matched) return false;
        }
        if (Array.isArray(state.selectedFallasReales) && state.selectedFallasReales.length > 0) {
            const fr = normalizeFaultCategory(extractFallaRealFromRow(r));
            const matched = state.selectedFallasReales.some(sel => {
                const normSel = normalizeFaultCategory(sel);
                return fr === normSel || (normSel && fr.includes(normSel));
            });
            if (!matched) return false;
        }
        return true;
    }

    /**
     * Retorna el contexto global de filtros activos para sincronizar Seguimiento de Cerrados.
     */
    function getBalanceGlobalFilters(availableDays = []) {
        return {
            selectedDate: state.selectedDate,
            selectedContractor: state.selectedContractor,
            selectedFallas: [...state.selectedFallas],
            selectedFallasReales: [...state.selectedFallasReales],
            startHour: state.startHour,
            endHour: state.endHour,
            availableDays: Array.isArray(availableDays) ? [...availableDays] : []
        };
    }

    function hasActiveGlobalFilters(isAdmin) {
        return state.selectedDate !== '7D'
            || (isAdmin && state.selectedContractor !== 'ALL')
            || state.selectedFallas.length > 0
            || state.selectedFallasReales.length > 0
            || state.startHour !== 0
            || state.endHour !== 24;
    }

    function setAccordionState(accordionEl, isOpen) {
        if (!accordionEl) return;
        accordionEl.classList.toggle('is-open', Boolean(isOpen));
        const trigger = accordionEl.querySelector('.segdia-accordion-trigger');
        if (trigger) trigger.setAttribute('aria-expanded', String(Boolean(isOpen)));
    }

    /**
     * Monta una sola vez la estructura persistente de Balance Diario:
     * 1) Barra global sticky (multi-selects persistentes que no se destruyen al marcar checkboxes)
     * 2) KPIs + Gráficos (#segdiaMetricsMount)
     * 3) Acordeón 1 (Admin PLUZ): Seguimiento de Cerrados (#segdiaCerradosAccordion)
     * 4) Acordeón 2: Monitor de Recurrencia 7D (#segdiaRecurrenceAccordion)
     */
    function ensureShell(container, isAdmin) {
        if (state.shellMounted && state.shellIsAdmin === isAdmin && container.querySelector('#segdiaToolbarMount')) {
            return;
        }

        if (state.recurrenceAccordionOpen === null) {
            state.recurrenceAccordionOpen = !isAdmin;
        }

        const hourStartOpts = Array.from({ length: 24 }, (_, i) => {
            const hStr = String(i).padStart(2, '0') + ':00';
            return `<option value="${i}">${hStr}</option>`;
        }).join('');

        const hourEndOpts = Array.from({ length: 25 }, (_, i) => {
            const hStr = String(i).padStart(2, '0') + ':00';
            return `<option value="${i}">${hStr}</option>`;
        }).join('');

        const cerradosAccordionHtml = isAdmin ? `
            <section id="segdiaCerradosAccordion" class="segdia-accordion ${state.closedAccordionOpen ? 'is-open' : ''}" aria-label="Seguimiento de Cerrados">
                <button type="button" id="btnToggleCerradosAccordion" class="segdia-accordion-trigger" aria-expanded="${state.closedAccordionOpen ? 'true' : 'false'}" aria-controls="segdiaCerradosPanel">
                    <div class="segdia-accordion-left">
                        <span class="segdia-accordion-chevron">${CHEVRON_SVG}</span>
                        <h3 class="segdia-accordion-title">Seguimiento de Cerrados</h3>
                        <span id="closedAccordionCount" class="segdia-accordion-count">0 cerrados</span>
                        <span id="closedAccordionRecentPill" class="segdia-accordion-count is-green" hidden>0 nuevos</span>
                        <span id="closedAccordionBreakdown" class="segdia-accordion-meta"></span>
                    </div>
                    <div class="segdia-accordion-meta">
                        <span class="segdia-accordion-scope">OMS + FSM · Solo PLUZ</span>
                    </div>
                </button>
                <div id="segdiaCerradosPanel" class="segdia-accordion-panel">
                    <div class="segdia-accordion-inner">
                        <div class="segdia-accordion-content">
                            <div class="segdia-closed-subbar">
                                <div id="closedFilterTech" class="segdia-closed-ms tech-control" title="Técnico"></div>
                                <div id="closedFilterZone" class="segdia-closed-ms tech-control" title="Zona / SET"></div>
                                <div id="closedFilterState" class="segdia-closed-ms tech-control" title="Estado"></div>
                                <button type="button" id="btnClosedOnlyRecent" class="closed-recent-chip" aria-pressed="false" title="Filtrar solo los tickets cerrados en la última actualización de la base">
                                    <span>Recién cerrados</span>
                                    <span id="closedRecentChipCount" class="closed-recent-chip-count">0</span>
                                </button>
                                <button type="button" id="btnClosedMarkReviewed" class="segdia-btn segdia-btn-sm" hidden title="Limpiar contador de recién cerrados">
                                    ✓ Marcar revisados
                                </button>
                                <input id="inputFilterCerrados" class="segdia-input segdia-closed-search" placeholder="Buscar Ticket, ODM, técnico, SED o nota…" autocomplete="off" aria-label="Buscar en seguimiento de cerrados">
                                <button type="button" id="btnResetClosedFilters" class="segdia-btn segdia-btn-sm" title="Limpiar filtros locales de cerrados">Limpiar</button>
                                <button type="button" id="btnExportCerrados" class="segdia-btn segdia-btn-sm segdia-btn-export" title="Exportar cerrados visibles a Excel">
                                    Exportar Excel
                                </button>
                            </div>
                            <div id="closedStatus" class="segdia-closed-status">Cargando cierres…</div>
                            <div class="tech-table-scroll segdia-closed-table-wrap" tabindex="0" role="region" aria-label="Tabla de seguimiento de tickets cerrados">
                                <table class="tech-table closed-table">
                                    <thead>
                                        <tr class="segdia-closed-thead-row">
                                            <th class="segdia-col-cierre" data-closed-sort="fin" data-label="Cierre / Dur." aria-sort="descending"><button type="button" class="closed-sort-btn" onclick="sortCerradosTable('fin')" title="Ordenar por hora de cierre">Cierre / Dur. <span class="closed-sort-icon is-active" aria-hidden="true">▼</span></button></th>
                                            <th class="segdia-col-ticket" data-closed-sort="ticket" data-label="Ticket / Estado" aria-sort="none"><button type="button" class="closed-sort-btn" onclick="sortCerradosTable('ticket')" title="Ordenar por Ticket">Ticket / Estado <span class="closed-sort-icon" aria-hidden="true">↕</span></button></th>
                                            <th class="segdia-col-tech" data-closed-sort="tecnico" data-label="Quién cerró" aria-sort="none"><button type="button" class="closed-sort-btn" onclick="sortCerradosTable('tecnico')" title="Ordenar por Técnico">Quién cerró <span class="closed-sort-icon" aria-hidden="true">↕</span></button></th>
                                            <th class="segdia-col-sed" data-closed-sort="sed" data-label="SED / Zona" aria-sort="none"><button type="button" class="closed-sort-btn" onclick="sortCerradosTable('sed')" title="Ordenar por SED">SED / Zona <span class="closed-sort-icon" aria-hidden="true">↕</span></button></th>
                                            <th class="segdia-col-fault" data-closed-sort="tipo" data-label="Falla" aria-sort="none"><button type="button" class="closed-sort-btn" onclick="sortCerradosTable('tipo')" title="Ordenar por tipo de falla">Falla <span class="closed-sort-icon" aria-hidden="true">↕</span></button></th>
                                            <th class="segdia-col-note">Nota declarada</th>
                                        </tr>
                                    </thead>
                                    <tbody id="cerradosTableBody"></tbody>
                                </table>
                            </div>
                            <div id="closedLoadMoreWrap" class="segdia-load-more-wrap" hidden>
                                <button type="button" id="btnClosedLoadMore" class="segdia-btn segdia-btn-primary segdia-btn-sm">Mostrar más</button>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        ` : '';

        container.innerHTML = `
            <div class="segdia-root">
                <div id="segdiaToolbarMount" class="segdia-toolbar">
                    <div class="segdia-filters">
                        <div class="segdia-filter-group">
                            <label class="segdia-filter-label" for="segdiaSelectDate">Periodo</label>
                            <select id="segdiaSelectDate" class="segdia-select" aria-label="Seleccionar fecha o periodo"></select>
                        </div>

                        <div id="segdiaContractorGroup" class="segdia-filter-group">
                            <label class="segdia-filter-label" for="segdiaSelectContractor">Empresa</label>
                            <select id="segdiaSelectContractor" class="segdia-select" aria-label="Seleccionar contratista"></select>
                        </div>

                        <div id="segFilterFallaWrap" class="segdia-multiselect-wrap" title="Falla (OMS) — Selección múltiple">
                            <div id="segFilterFalla"></div>
                        </div>

                        <div id="segFilterFallaRealWrap" class="segdia-multiselect-wrap" title="Falla Real — Selección múltiple">
                            <div id="segFilterFallaReal"></div>
                        </div>

                        <div class="segdia-time-filter">
                            <label for="segdiaSelectStartHour" class="segdia-range-sublabel">Desde</label>
                            <select id="segdiaSelectStartHour" class="segdia-time-select" aria-label="Hora de inicio">${hourStartOpts}</select>

                            <label for="segdiaSelectEndHour" class="segdia-range-sublabel">Hasta</label>
                            <select id="segdiaSelectEndHour" class="segdia-time-select" aria-label="Hora de corte">${hourEndOpts}</select>

                            <button type="button" id="btnSegdiaNow" class="segdia-btn-now" title="Ajustar corte hasta la hora actual">Ahora</button>
                            <button type="button" id="btnSegdia24h" class="segdia-btn-24h" title="Restablecer jornada completa (24 horas)">24h</button>
                        </div>

                        <button type="button" id="btnSegdiaResetGlobal" class="segdia-btn-reset-global" hidden title="Restablecer todos los filtros globales">Limpiar filtros</button>
                    </div>
                </div>

                <div id="segdiaMetricsMount"></div>

                ${cerradosAccordionHtml}

                <section id="segdiaRecurrenceAccordion" class="segdia-accordion ${state.recurrenceAccordionOpen ? 'is-open' : ''}" aria-label="Monitor de Recurrencia 7D">
                    <button type="button" id="btnToggleRecurrenceAccordion" class="segdia-accordion-trigger" aria-expanded="${state.recurrenceAccordionOpen ? 'true' : 'false'}" aria-controls="segdiaRecurrencePanel">
                        <div class="segdia-accordion-left">
                            <span class="segdia-accordion-chevron">${CHEVRON_SVG}</span>
                            <h3 class="segdia-accordion-title">Monitor de Recurrencia 7D</h3>
                            <span id="recurrenceAccordionCount" class="segdia-accordion-count">0 puntos</span>
                        </div>
                        <div class="segdia-accordion-meta">
                            <span class="segdia-accordion-scope">Ventana móvil 7D · hereda Empresa y Fallas</span>
                        </div>
                    </button>
                    <div id="segdiaRecurrencePanel" class="segdia-accordion-panel">
                        <div class="segdia-accordion-inner">
                            <div id="segdiaRecurrenceBodyMount" class="segdia-accordion-content"></div>
                        </div>
                    </div>
                </section>
            </div>
        `;

        state.shellMounted = true;
        state.shellIsAdmin = isAdmin;
        state.fallaControl = null;
        state.fallaRealControl = null;
        state.lastFallasSignature = '';
        state.lastFallasRealesSignature = '';

        attachPersistentToolbarListeners();

        if (isAdmin && typeof window.bindClosedViewEvents === 'function') {
            window.bindClosedViewEvents();
        }
    }

    function attachPersistentToolbarListeners() {
        const dateSelect = document.getElementById('segdiaSelectDate');
        if (dateSelect) {
            dateSelect.addEventListener('change', (e) => {
                state.selectedDate = e.target.value;
                render();
            });
        }

        const contractorSelect = document.getElementById('segdiaSelectContractor');
        if (contractorSelect) {
            contractorSelect.addEventListener('change', (e) => {
                state.selectedContractor = e.target.value;
                render();
            });
        }

        const selectStartHour = document.getElementById('segdiaSelectStartHour');
        const selectEndHour = document.getElementById('segdiaSelectEndHour');

        if (selectStartHour) {
            selectStartHour.addEventListener('change', (e) => {
                const val = parseInt(e.target.value, 10) || 0;
                state.startHour = val;
                if (state.startHour > state.endHour) state.endHour = state.startHour;
                render();
            });
        }

        if (selectEndHour) {
            selectEndHour.addEventListener('change', (e) => {
                const val = parseInt(e.target.value, 10);
                state.endHour = isNaN(val) ? 24 : val;
                if (state.endHour < state.startHour) state.startHour = state.endHour;
                render();
            });
        }

        const btnNow = document.getElementById('btnSegdiaNow');
        if (btnNow) {
            btnNow.addEventListener('click', () => {
                const nowHour = new Date().getHours();
                state.endHour = Math.min(24, Math.max(0, nowHour));
                if (state.startHour > state.endHour) state.startHour = 0;
                render();
            });
        }

        const btn24h = document.getElementById('btnSegdia24h');
        if (btn24h) {
            btn24h.addEventListener('click', () => {
                state.startHour = 0;
                state.endHour = 24;
                render();
            });
        }

        const btnResetGlobal = document.getElementById('btnSegdiaResetGlobal');
        if (btnResetGlobal) {
            btnResetGlobal.addEventListener('click', () => {
                const isAdmin = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : null) === 'admin';
                state.selectedDate = '7D';
                if (isAdmin) state.selectedContractor = 'ALL';
                state.selectedFallas = [];
                state.selectedFallasReales = [];
                state.startHour = 0;
                state.endHour = 24;
                state.fallaControl?.reset?.();
                state.fallaRealControl?.reset?.();
                render();
            });
        }

        const btnToggleClosed = document.getElementById('btnToggleCerradosAccordion');
        if (btnToggleClosed) {
            btnToggleClosed.addEventListener('click', () => {
                state.closedAccordionOpen = !state.closedAccordionOpen;
                setAccordionState(document.getElementById('segdiaCerradosAccordion'), state.closedAccordionOpen);
            });
        }

        const btnToggleRecurrence = document.getElementById('btnToggleRecurrenceAccordion');
        if (btnToggleRecurrence) {
            btnToggleRecurrence.addEventListener('click', () => {
                state.recurrenceAccordionOpen = !state.recurrenceAccordionOpen;
                setAccordionState(document.getElementById('segdiaRecurrenceAccordion'), state.recurrenceAccordionOpen);
            });
        }
    }

    function syncToolbarControls(isAdmin, availableDays, contractors, fallasList, fallasRealesList) {
        const dateSelect = document.getElementById('segdiaSelectDate');
        if (dateSelect) {
            const desiredHtml = `<option value="7D">Hoy + 7 días</option>`
                + availableDays.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
            if (dateSelect.dataset.sig !== availableDays.join('|')) {
                dateSelect.innerHTML = desiredHtml;
                dateSelect.dataset.sig = availableDays.join('|');
            }
            dateSelect.value = state.selectedDate;
        }

        const contractorGroup = document.getElementById('segdiaContractorGroup');
        const contractorSelect = document.getElementById('segdiaSelectContractor');
        if (contractorGroup && contractorSelect) {
            const showContractor = isAdmin || contractors.length > 1;
            contractorGroup.style.display = showContractor ? 'inline-flex' : 'none';
            if (showContractor) {
                const sig = contractors.join('|');
                if (contractorSelect.dataset.sig !== sig) {
                    contractorSelect.innerHTML = `<option value="ALL">Todas las empresas</option>`
                        + contractors.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
                    contractorSelect.dataset.sig = sig;
                }
                contractorSelect.value = state.selectedContractor;
            }
        }

        // Multi-select Falla (OMS) — se monta una vez y solo actualiza opciones si cambian
        const fallasSig = fallasList.join('|');
        if (typeof initMultiSelect === 'function') {
            if (!state.fallaControl) {
                state.fallaControl = initMultiSelect(
                    'segFilterFalla',
                    'Falla OMS',
                    fallasList,
                    () => {
                        state.selectedFallas = state.fallaControl?.isAllSelected()
                            ? []
                            : (state.fallaControl?.getSelected() || []);
                        render();
                    },
                    v => v,
                    { searchable: true, searchPlaceholder: 'Buscar falla OMS…' }
                );
                state.lastFallasSignature = fallasSig;
                if (state.selectedFallas.length > 0) {
                    state.fallaControl?.setSelected(state.selectedFallas, false);
                }
            } else if (state.lastFallasSignature !== fallasSig) {
                state.fallaControl.setOptions(fallasList);
                state.lastFallasSignature = fallasSig;
            }
        }

        // Multi-select Falla Real
        const fallasRealesSig = fallasRealesList.join('|');
        if (typeof initMultiSelect === 'function') {
            if (!state.fallaRealControl) {
                state.fallaRealControl = initMultiSelect(
                    'segFilterFallaReal',
                    'Falla Real',
                    fallasRealesList,
                    () => {
                        state.selectedFallasReales = state.fallaRealControl?.isAllSelected()
                            ? []
                            : (state.fallaRealControl?.getSelected() || []);
                        render();
                    },
                    v => v,
                    { searchable: true, searchPlaceholder: 'Buscar falla real…' }
                );
                state.lastFallasRealesSignature = fallasRealesSig;
                if (state.selectedFallasReales.length > 0) {
                    state.fallaRealControl?.setSelected(state.selectedFallasReales, false);
                }
            } else if (state.lastFallasRealesSignature !== fallasRealesSig) {
                state.fallaRealControl.setOptions(fallasRealesList);
                state.lastFallasRealesSignature = fallasRealesSig;
            }
        }

        // Quiet Filter Rule: iluminar solo cuando hay filtro activo
        document.getElementById('segFilterFallaWrap')?.classList.toggle('is-filtered', state.selectedFallas.length > 0);
        document.getElementById('segFilterFallaRealWrap')?.classList.toggle('is-filtered', state.selectedFallasReales.length > 0);

        const selectStartHour = document.getElementById('segdiaSelectStartHour');
        const selectEndHour = document.getElementById('segdiaSelectEndHour');
        if (selectStartHour) selectStartHour.value = String(state.startHour);
        if (selectEndHour) selectEndHour.value = String(state.endHour);

        const nowHour = new Date().getHours();
        document.getElementById('btnSegdiaNow')?.classList.toggle('is-active', state.endHour === nowHour && state.endHour < 24);

        const btnReset = document.getElementById('btnSegdiaResetGlobal');
        if (btnReset) {
            btnReset.hidden = !hasActiveGlobalFilters(isAdmin);
        }
    }

    /**
     * Renderiza todo el contenido visual en el contenedor destino.
     */
    function render() {
        const isAdmin = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('oms_user_role') : null) === 'admin';
        injectStyles();

        let container = state.containerEl;
        if (!container) {
            container = document.getElementById('seguimientoDiaContainer');
        }

        if (!container) {
            container = document.createElement('div');
            container.id = 'seguimientoDiaContainer';
            const mainTarget = document.querySelector('.main-content') || document.body;
            mainTarget.appendChild(container);
            state.containerEl = container;
        }

        const { pendientes, ejecutados } = getRawRecords();
        const availableDays = getDaysList(ejecutados, pendientes);

        if (state.selectedDate !== '7D' && !availableDays.includes(state.selectedDate)) {
            state.selectedDate = '7D';
        }

        const contractors = getContractorsList(ejecutados, pendientes);
        if (!isAdmin) {
            if (contractors.length <= 1) {
                state.selectedContractor = contractors[0] || 'ALL';
            } else if (state.selectedContractor !== 'ALL' && !contractors.includes(state.selectedContractor)) {
                state.selectedContractor = 'ALL';
            }
        }
        const fallasList = getFallasList(ejecutados, pendientes);
        const fallasRealesList = getFallasRealesList(ejecutados, pendientes);

        ensureShell(container, isAdmin);
        syncToolbarControls(isAdmin, availableDays, contractors, fallasList, fallasRealesList);

        const contractorParam = (!state.selectedContractor || state.selectedContractor === 'ALL') ? '*' : state.selectedContractor;
        const workTypeParam = (!state.selectedWorkType || state.selectedWorkType === 'ALL') ? '*' : state.selectedWorkType;

        const filteredPendientes = pendientes.filter(matchesFallaFilters);
        const filteredEjecutados = ejecutados.filter(matchesFallaFilters);

        const productivity = computeDailyProductivity(filteredPendientes, filteredEjecutados, {
            date: state.selectedDate,
            contractor: contractorParam,
            workType: workTypeParam,
            startHour: state.startHour,
            endHour: state.endHour
        });

        const isSuministrosTab = state.recurrenceTab === 'SUMINISTROS';
        const recurrentItems = computeRecurrentItems(filteredPendientes, filteredEjecutados, {
            contractor: contractorParam,
            workType: workTypeParam
        }, state.recurrenceTab);

        const query = (state.searchQuery7D || '').toLowerCase().trim();
        const filteredItems = recurrentItems.filter(item => {
            if (!query) return true;
            const matchesTicket = Array.isArray(item.pendingTickets) && item.pendingTickets.some(t => String(t).toLowerCase().includes(query));
            if (isSuministrosTab) {
                return matchesTicket ||
                       (item.suministro && item.suministro.toLowerCase().includes(query)) ||
                       (item.sed && item.sed.toLowerCase().includes(query)) ||
                       (item.distrito && item.distrito.toLowerCase().includes(query));
            }
            return matchesTicket ||
                   (item.sed && item.sed.toLowerCase().includes(query)) ||
                   (item.distrito && item.distrito.toLowerCase().includes(query)) ||
                   (item.alimentador && item.alimentador.toLowerCase().includes(query));
        });

        const displayedItems = state.expanded7D ? filteredItems : filteredItems.slice(0, state.limit7D);

        const net = productivity.balanceNeto;
        let balanceDisplay = '0';
        let balanceColorClass = 'pill-blue';
        let balanceText = 'Flujo equilibrado';

        if (net > 0) {
            balanceDisplay = `+${net}`;
            balanceColorClass = 'pill-amber';
            balanceText = 'Carga en aumento (Demanda > Cierres)';
        } else if (net < 0) {
            balanceDisplay = `${net}`;
            balanceColorClass = 'pill-green';
            balanceText = 'Backlog en reducción (Saldo a favor)';
        }

        const isWeek = productivity.isWeekOverview;
        const isSingleDayAllContractors = !isWeek && (!state.selectedContractor || state.selectedContractor === 'ALL');

        let cardTitleA = 'Balance Horario de Flujo (00:00 - 23:00)';
        let cardDescA = 'Ingresos vs. Cierres agrupados por hora del día seleccionado';
        if (isWeek) {
            cardTitleA = 'Evolución Diaria (Hoy + 7 Días Anteriores)';
            cardDescA = 'Ingresos (Azul PLUZ) vs. Cierres (Verde PLUZ) por jornada';
        } else if (isSingleDayAllContractors) {
            cardTitleA = 'Casos Ingresados vs. Cerrados por Contratista';
            cardDescA = 'Comparativo de nuevos ingresos vs. cierres efectivos por empresa';
        } else {
            cardTitleA = `Balance Horario de Flujo (${escapeHtml(state.selectedContractor)})`;
            cardDescA = `Distribución horaria (00:00 - 23:00) para ${escapeHtml(state.selectedContractor)}`;
        }

        const cardTitleB = isWeek ? 'Cierres por Contratista (Semana)' : 'Evolución diaria';
        const cardDescB = isWeek ? 'Producción acumulada de contratistas (hoy + 7 días anteriores)' : 'Flujo de inventario: Inicial, Nuevos, Intradía, Backlog y Remanente final';

        // 1. Renderizar KPIs + Gráficos
        const isInitialEmpty = pendientes.length === 0 && ejecutados.length === 0;
        const kpiLoadingAttr = isInitialEmpty ? ' data-loading-kpi' : '';
        const kpiIngresosVal = isInitialEmpty ? '—' : productivity.ingresosTotal;
        const kpiCierresVal = isInitialEmpty ? '—' : productivity.cierresTotal;
        const kpiBalanceVal = isInitialEmpty ? '—' : balanceDisplay;
        const kpiTtrVal = isInitialEmpty ? '—' : (productivity.ttrPromedioHoras > 0 ? productivity.ttrPromedioHoras + 'h' : '--');
        const hasChartData = productivity.ingresosTotal > 0 || productivity.cierresTotal > 0;

        const metricsMount = document.getElementById('segdiaMetricsMount');
        if (metricsMount) {
            metricsMount.innerHTML = `
                <div class="segdia-metrics-stack">
                    <div class="segdia-bento-kpis">
                        <div class="segdia-kpi-card is-ingresos">
                            <div class="segdia-kpi-head">
                                <span class="segdia-kpi-label">${isWeek ? 'Ingresos (Hoy + 7D)' : 'Ingresos del Día'}</span>
                            </div>
                            <div class="segdia-kpi-val"${kpiLoadingAttr}>${kpiIngresosVal}</div>
                            <div class="segdia-kpi-sub">
                                <span class="segdia-pill pill-blue">Nuevos tickets</span>
                                <span>${isWeek ? 'hoy + 7 días previos' : 'registrados en fecha'}</span>
                            </div>
                        </div>

                        <div class="segdia-kpi-card is-cierres">
                            <div class="segdia-kpi-head">
                                <span class="segdia-kpi-label">${isWeek ? 'Cierres (Hoy + 7D)' : 'Cierres del Día'}</span>
                            </div>
                            <div class="segdia-kpi-val"${kpiLoadingAttr}>${kpiCierresVal}</div>
                            <div class="segdia-kpi-sub">
                                <span class="segdia-pill pill-green">${productivity.pctIntradia}% intradía</span>
                                <span class="segdia-pill pill-amber">${productivity.pctBacklog}% backlog</span>
                            </div>
                        </div>

                        <div class="segdia-kpi-card is-balance">
                            <div class="segdia-kpi-head">
                                <span class="segdia-kpi-label">Balance Neto</span>
                            </div>
                            <div class="segdia-kpi-val"${kpiLoadingAttr}>${kpiBalanceVal}</div>
                            <div class="segdia-kpi-sub">
                                <span class="segdia-pill ${balanceColorClass}">${balanceText}</span>
                            </div>
                        </div>

                        <div class="segdia-kpi-card is-ttr">
                            <div class="segdia-kpi-head">
                                <span class="segdia-kpi-label">TTR Promedio</span>
                            </div>
                            <div class="segdia-kpi-val"${kpiLoadingAttr}>${kpiTtrVal}</div>
                            <div class="segdia-kpi-sub">
                                <span>Horas promedio de resolución</span>
                            </div>
                        </div>
                    </div>

                    <div class="segdia-charts-grid">
                        <div class="segdia-card">
                            <div class="segdia-card-header">
                                <div>
                                    <h3 class="segdia-card-title">${cardTitleA}</h3>
                                    <p class="segdia-card-desc">${cardDescA}</p>
                                </div>
                            </div>
                            <div class="segdia-chart-wrapper">
                                ${hasChartData
                                    ? `<canvas id="chartSeguimientoA" role="img" aria-label="${escapeHtml(cardTitleA)}"></canvas>`
                                    : '<div class="segdia-chart-empty">Sin movimientos registrados para el filtro seleccionado.</div>'}
                            </div>
                        </div>

                        <div class="segdia-card">
                            <div class="segdia-card-header">
                                <div>
                                    <h3 class="segdia-card-title">${cardTitleB}</h3>
                                    <p class="segdia-card-desc">${cardDescB}</p>
                                </div>
                            </div>
                            <div class="segdia-chart-wrapper">
                                ${hasChartData
                                    ? `<canvas id="chartSeguimientoB" role="img" aria-label="${escapeHtml(cardTitleB)}"></canvas>`
                                    : '<div class="segdia-chart-empty">Sin movimientos registrados para el filtro seleccionado.</div>'}
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        // 2. Renderizar contenido del Acordeón de Recurrencia 7D
        const recCountEl = document.getElementById('recurrenceAccordionCount');
        if (recCountEl) {
            recCountEl.textContent = `${filteredItems.length} ${isSuministrosTab ? 'suministros' : 'SEDs'}`;
        }

        const recBody = document.getElementById('segdiaRecurrenceBodyMount');
        if (recBody) {
            recBody.innerHTML = `
                <div class="segdia-recurrence-toolbar">
                    <div class="segdia-recurrence-search-wrap">
                        <input type="text" id="inputSearchRecurrent" class="segdia-input segdia-recurrence-search" placeholder="${isSuministrosTab ? 'Buscar suministro, código SED o distrito…' : 'Buscar por código SED, distrito o alimentador…'}" aria-label="${isSuministrosTab ? 'Buscar suministro, código SED o distrito' : 'Buscar por código SED, distrito o alimentador'}" value="${escapeHtml(state.searchQuery7D)}">
                        <span class="segdia-recurrence-counter">
                            Mostrando <b>${displayedItems.length}</b> de <b>${filteredItems.length}</b>
                        </span>
                    </div>
                    <div class="segdia-recurrence-tabs">
                        <button type="button" class="segdia-tab-pill ${state.recurrenceTab === 'SEDS' ? 'active' : ''}" data-tab="SEDS">Subestaciones (SEDs)</button>
                        <button type="button" class="segdia-tab-pill ${state.recurrenceTab === 'SUMINISTROS' ? 'active' : ''}" data-tab="SUMINISTROS">Suministros</button>
                    </div>
                </div>

                <div class="segdia-table-container" tabindex="0" role="region" aria-label="Tabla de recurrencia a 7 días">
                    ${displayedItems.length > 0 ? `
                        <table class="segdia-table">
                            <thead>
                                <tr>
                                    <th class="segdia-col-code">${isSuministrosTab ? 'Suministro' : 'SED'}</th>
                                    <th class="segdia-col-loc">${isSuministrosTab ? 'SED Asignada / Distrito' : 'Ubicación / CT'}</th>
                                    <th class="segdia-col-fallas">${isSuministrosTab ? 'Falla Real' : 'Fallas Reales'}</th>
                                    <th class="segdia-col-events">Eventos 7D</th>
                                    <th class="segdia-col-pending">Pendientes</th>
                                    <th class="segdia-col-actions">Acción</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${displayedItems.map(item => renderTableRow(item, isSuministrosTab)).join('')}
                            </tbody>
                        </table>
                    ` : `
                        <div class="segdia-empty-state">
                            <div class="segdia-empty-title">Sin resultados de recurrencia</div>
                            <div class="segdia-empty-text">No se encontraron ${isSuministrosTab ? 'suministros' : 'subestaciones'} con eventos repetidos en los últimos 7 días.</div>
                        </div>
                    `}
                </div>

                ${filteredItems.length > state.limit7D ? `
                    <div class="segdia-expand-wrap">
                        <button type="button" id="btnToggleExpandRecurrent" class="segdia-btn segdia-btn-sm">
                            ${state.expanded7D ? 'Mostrar solo Top 20' : `Ver todos (${filteredItems.length} registros)`}
                        </button>
                    </div>
                ` : ''}
            `;
        }

        attachRecurrenceEventListeners();
        renderDynamicCharts(productivity);

        // 3. Sincronizar Acordeón de Seguimiento de Cerrados (Solo Admin PLUZ)
        if (isAdmin && typeof window.syncCerradosFromBalance === 'function') {
            window.syncCerradosFromBalance(getBalanceGlobalFilters(availableDays));
        }
    }

    /**
     * Vincula eventos del bloque de Monitor de Recurrencia 7D.
     */
    function attachRecurrenceEventListeners() {
        const tabButtons = document.querySelectorAll('.segdia-recurrence-tabs .segdia-tab-pill');
        tabButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                if (state.recurrenceTab !== btn.dataset.tab) {
                    state.recurrenceTab = btn.dataset.tab;
                    state.searchQuery7D = '';
                    render();
                }
            });
        });

        const searchInput = document.getElementById('inputSearchRecurrent');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                state.searchQuery7D = e.target.value;
                updateTableOnly();
            });
        }

        const toggleExpandBtn = document.getElementById('btnToggleExpandRecurrent');
        if (toggleExpandBtn) {
            toggleExpandBtn.addEventListener('click', () => {
                state.expanded7D = !state.expanded7D;
                render();
            });
        }

        const tableContainer = document.querySelector('.segdia-table-container');
        if (tableContainer) {
            tableContainer.addEventListener('click', (e) => {
                const ticketBtn = e.target.closest('.segdia-ticket-pill');
                if (ticketBtn) {
                    const ticketId = ticketBtn.dataset.ticket;
                    if (ticketId) {
                        const tabMapa = document.getElementById('tabMapa');
                        if (tabMapa) {
                            tabMapa.click();
                        } else {
                            const btnClose = document.getElementById('btnCloseSeguimientoDia');
                            if (btnClose) btnClose.click();
                        }
                        setTimeout(() => {
                            if (typeof window.focusTicketInMap === 'function') {
                                window.focusTicketInMap(ticketId, true);
                            }
                        }, 120);
                    }
                    return;
                }

                const toggleBtn = e.target.closest('.segdia-btn-toggle-closures');
                if (toggleBtn) {
                    const sumCode = toggleBtn.dataset.suministro;
                    const sedCode = toggleBtn.dataset.sed;
                    const targetId = sumCode ? `closures-row-${sumCode}` : (sedCode ? `closures-row-sed-${sedCode}` : null);
                    if (targetId) {
                        const row = document.getElementById(targetId);
                        if (row) {
                            const isOpening = row.hidden;
                            row.hidden = !isOpening;
                            const matchNum = toggleBtn.title.match(/\d+/);
                            const numStr = matchNum ? ` (${matchNum[0]})` : '';
                            toggleBtn.textContent = isOpening ? '▲ Ocultar' : `🔍 Cierres${numStr}`;
                        }
                    }
                    return;
                }

                const btn = e.target.closest('.segdia-btn-focus-sed');
                if (btn) {
                    const sed = btn.dataset.sed;
                    const suministro = btn.dataset.suministro;
                    if (suministro) {
                        window.dispatchEvent(new CustomEvent('oms:focus-suministro', {
                            detail: { suministro, sed },
                            bubbles: true
                        }));
                    }
                    if (sed && sed !== '-') {
                        focusSedOnMap(sed);
                    }
                }
            });
        }
    }

    /**
     * Expande y enfoca la sección de Seguimiento de Cerrados dentro de Balance Diario.
     */
    function openBalanceCerradosSection(options = {}) {
        state.closedAccordionOpen = true;
        render();
        const acc = document.getElementById('segdiaCerradosAccordion');
        if (acc) {
            setAccordionState(acc, true);
            if (options.scrollIntoView !== false && typeof acc.scrollIntoView === 'function') {
                setTimeout(() => acc.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
            }
        }
    }

    /**
     * Actualiza únicamente la tabla de recurrencia al tipear en el buscador (0ms).
     */
    function updateTableOnly() {
        const { pendientes, ejecutados } = getRawRecords();
        const contractorParam = (!state.selectedContractor || state.selectedContractor === 'ALL') ? '*' : state.selectedContractor;
        const workTypeParam = (!state.selectedWorkType || state.selectedWorkType === 'ALL') ? '*' : state.selectedWorkType;

        const filteredPendientes = pendientes.filter(matchesFallaFilters);
        const filteredEjecutados = ejecutados.filter(matchesFallaFilters);

        const isSuministrosTab = state.recurrenceTab === 'SUMINISTROS';
        const recurrentItems = computeRecurrentItems(filteredPendientes, filteredEjecutados, {
            contractor: contractorParam,
            workType: workTypeParam
        }, state.recurrenceTab);

        const query = (state.searchQuery7D || '').toLowerCase().trim();
        const filteredItems = recurrentItems.filter(item => {
            if (!query) return true;
            const matchesTicket = Array.isArray(item.pendingTickets) && item.pendingTickets.some(t => String(t).toLowerCase().includes(query));
            if (isSuministrosTab) {
                return matchesTicket ||
                       (item.suministro && item.suministro.toLowerCase().includes(query)) ||
                       (item.sed && item.sed.toLowerCase().includes(query)) ||
                       (item.distrito && item.distrito.toLowerCase().includes(query));
            }
            return matchesTicket ||
                   (item.sed && item.sed.toLowerCase().includes(query)) ||
                   (item.distrito && item.distrito.toLowerCase().includes(query)) ||
                   (item.alimentador && item.alimentador.toLowerCase().includes(query));
        });

        const displayedItems = state.expanded7D ? filteredItems : filteredItems.slice(0, state.limit7D);
        const container = document.querySelector('.segdia-table-container');
        if (!container) return;

        if (displayedItems.length === 0) {
            container.innerHTML = `
                <div class="segdia-empty-state">
                    <div class="segdia-empty-title">Sin resultados de recurrencia</div>
                    <div class="segdia-empty-text">No se encontraron resultados para "${escapeHtml(state.searchQuery7D)}".</div>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <table class="segdia-table">
                <thead>
                    <tr>
                        <th class="segdia-col-code">${isSuministrosTab ? 'Suministro' : 'SED'}</th>
                        <th class="segdia-col-loc">${isSuministrosTab ? 'SED Asignada / Distrito' : 'Ubicación / CT'}</th>
                        <th class="segdia-col-fallas">${isSuministrosTab ? 'Falla Real' : 'Fallas Reales'}</th>
                        <th class="segdia-col-events">Eventos 7D</th>
                        <th class="segdia-col-pending">Pendientes</th>
                        <th class="segdia-col-actions">Acción</th>
                    </tr>
                </thead>
                <tbody>
                    ${displayedItems.map(item => renderTableRow(item, isSuministrosTab)).join('')}
                </tbody>
            </table>
        `;
    }

    /**
     * Inicializa el componente asociándolo a un contenedor del DOM.
     * @param {string|HTMLElement} target - ID del contenedor o elemento DOM.
     */
    function initSeguimientoDia(target) {
        if (typeof target === 'string') {
            state.containerEl = document.getElementById(target);
        } else if (target instanceof HTMLElement) {
            state.containerEl = target;
        }

        render();

        if (window.omsStore && typeof window.omsStore.subscribe === 'function') {
            try {
                window.omsStore.subscribe((key) => {
                    if (key === 'tdOmsRecords' || key === 'ejecutadosRecords' || key === 'rawData') {
                        render();
                    }
                });
            } catch (e) { /* ignore */ }
        }

        window.addEventListener('oms:data-updated', () => {
            render();
        });
    }

    /**
     * Expone funciones públicas globales requeridas.
     */
    global.initSeguimientoDia = initSeguimientoDia;
    global.renderSeguimientoDia = render;
    global.destroySeguimientoDia = destroyCharts;
    global.openBalanceCerradosSection = openBalanceCerradosSection;
    global.getBalanceGlobalFilters = getBalanceGlobalFilters;
    global.isNetworkLevelFaultForSed = isNetworkLevelFaultForSed;
    global.normalizeFaultCategory = normalizeFaultCategory;
    global.computeLocalRecurrentSeds = computeLocalRecurrentSeds;
    global.computeLocalRecurrentSuministros = computeLocalRecurrentSuministros;
    global.renderTableRow = renderTableRow;

    // Auto-inicialización si el elemento contenedor ya está presente en el DOM
    if (typeof document !== 'undefined') {
        document.addEventListener('DOMContentLoaded', () => {
            if (document.getElementById('seguimientoDiaContainer')) {
                initSeguimientoDia('seguimientoDiaContainer');
            }
        });
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            normalizeFaultCategory,
            isNetworkLevelFaultForSed,
            computeLocalRecurrentSeds,
            computeLocalRecurrentSuministros,
            renderTableRow,
            initSeguimientoDia,
            renderSeguimientoDia,
            destroySeguimientoDia
        };
    }

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
