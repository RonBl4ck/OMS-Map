        // Carga modular de submódulos si está en entorno Node / CommonJS
        if (typeof require === 'function') {
            try {
                if (typeof MapPopups === 'undefined') {
                    const popMod = require('./templates/mapPopups.js');
                    if (typeof globalThis !== 'undefined') globalThis.MapPopups = popMod.MapPopups || popMod;
                }
                if (typeof MapManager === 'undefined') {
                    const mapMod = require('./components/mapManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.MapManager = mapMod.MapManager || mapMod;
                }
                if (typeof MarkersManager === 'undefined') {
                    const markMod = require('./components/markersManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.MarkersManager = markMod.MarkersManager || markMod;
                }
                if (typeof SedCloudsManager === 'undefined') {
                    const sedMod = require('./components/sedCloudsManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.SedCloudsManager = sedMod.SedCloudsManager || sedMod;
                }
                if (typeof JcAreasManager === 'undefined') {
                    const jcAreasMod = require('./components/jcAreasManager.js');
                    if (typeof globalThis !== 'undefined') globalThis.JcAreasManager = jcAreasMod.JcAreasManager || jcAreasMod;
                }
            } catch (e) {
                // Standalone execution
            }
        }

        let baseLayersControl = null;
        let activeBaseLayer = null;

        function applyBaseLayers(cartoKey) {
            if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.applyBaseLayers === 'function') {
                return window.MapManager.applyBaseLayers(cartoKey);
            }
            if (!leafletMap) return;

            let key = (cartoKey || sessionStorage.getItem('oms_carto_key') || '').trim();
            if (key === 'undefined' || key === 'null') {
                key = '';
            }

            if (key) {
                sessionStorage.setItem('oms_carto_key', key);
                console.log("🗺️ [CARTO Basemaps] Capa base configurada con Key:", `${key.substring(0, 8)}...`);
            }

            const cleanKey = encodeURIComponent(key);
            const keyParam = key ? `?key=${cleanKey}&api_key=${cleanKey}` : '';

            // Capas Base Disponibles
            const voyagerLayer = L.tileLayer(`https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png${keyParam}`, {
                attribution: '&copy; OpenStreetMap &copy; CARTO',
                subdomains: 'abcd',
                maxZoom: 20
            });

            const positronLayer = L.tileLayer(`https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png${keyParam}`, {
                attribution: '&copy; OpenStreetMap &copy; CARTO',
                subdomains: 'abcd',
                maxZoom: 20
            });

            const darkLayer = L.tileLayer(`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${keyParam}`, {
                attribution: '&copy; OpenStreetMap &copy; CARTO',
                subdomains: 'abcd',
                maxZoom: 20
            });

            const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '&copy; OpenStreetMap contributors',
                maxZoom: 19
            });

            const satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
                attribution: 'Tiles &copy; Esri',
                maxZoom: 19
            });

            if (activeBaseLayer) {
                try { leafletMap.removeLayer(activeBaseLayer); } catch(e) {}
            }
            activeBaseLayer = voyagerLayer;
            activeBaseLayer.addTo(leafletMap);

            if (baseLayersControl) {
                try { leafletMap.removeControl(baseLayersControl); } catch(e) {}
            }

            const baseMaps = {
                "🗺️ CARTO Voyager": voyagerLayer,
                "☀️ CARTO Claro (Positron)": positronLayer,
                "🌙 CARTO Oscuro (Dark)": darkLayer,
                "🌍 OpenStreetMap": osmLayer,
                "🛰️ Satélite (Esri)": satelliteLayer
            };

            baseLayersControl = L.control.layers(baseMaps, null, { position: 'bottomright', collapsed: true }).addTo(leafletMap);
        }

        let sedPerimetersGroup = null;
        let sedCloudLayers = [];
        let activeSedCloudKey = '';
        let showSedPerimeters = true;

        // Inicializar Mapa Leaflet
        function initMap() {
            if (leafletMap) return;

            leafletMap = L.map('map', {
                zoomControl: false,
                preferCanvas: true,
                autoPanPaddingTopLeft: L.point(16, 120),
                autoPanPaddingBottomRight: L.point(16, 70)
            }).setView([-12.046374, -77.042793], 11);

            applyBaseLayers(sessionStorage.getItem('oms_carto_key') || '');

            L.control.zoom({ position: 'bottomright' }).addTo(leafletMap);

            initLocateControl();

            markersGroup = L.markerClusterGroup({
                disableClusteringAtZoom: MAP_CLUSTER_MAX_ZOOM,
                maxClusterRadius: 54,
                showCoverageOnHover: false,
                spiderfyOnMaxZoom: false,
                zoomToBoundsOnClick: true,
                animate: false,
                removeOutsideVisibleBounds: true,
                chunkedLoading: true,
                chunkInterval: 80,
                chunkDelay: 20,
                iconCreateFunction(cluster) {
                    const count = cluster.getChildCount();
                    const size = count >= 100 ? 'large' : count >= 20 ? 'medium' : 'small';
                    return L.divIcon({
                        html: `<span>${count}</span>`,
                        className: `oms-marker-cluster oms-marker-cluster--${size}`,
                        iconSize: L.point(44, 44)
                    });
                }
            }).addTo(leafletMap);
            sedPerimetersGroup = L.layerGroup().addTo(leafletMap);
            if (typeof window !== 'undefined') {
                window.sedPerimetersGroup = sedPerimetersGroup;
            }
            leafletMap.on('moveend', () => {
                if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.updateCurrentDistrictHud === 'function') {
                    window.MapManager.updateCurrentDistrictHud();
                }
            });
            leafletMap.on('zoomend', () => {
                syncSedCloudLabelVisibility();
                if (typeof window !== 'undefined' && window.JcAreasManager && typeof window.JcAreasManager.syncJcAreaLabelVisibility === 'function') {
                    window.JcAreasManager.syncJcAreaLabelVisibility();
                } else if (typeof syncJcAreaLabelVisibility === 'function') {
                    syncJcAreaLabelVisibility();
                }
                if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.updateCurrentDistrictHud === 'function') {
                    window.MapManager.updateCurrentDistrictHud();
                }
            });
            if (typeof window !== 'undefined' && window.JcAreasManager && typeof window.JcAreasManager.initJcAreasEvents === 'function') {
                window.JcAreasManager.initJcAreasEvents();
            } else if (typeof initJcAreasEvents === 'function') {
                initJcAreasEvents();
            }
        }

        function getTicketContractorStatusForMap(ticket) {
            if (typeof window !== 'undefined' && window.ContractorSupervisionService && typeof window.ContractorSupervisionService.getContractorStatusLabelForMap === 'function') {
                return window.ContractorSupervisionService.getContractorStatusLabelForMap(ticket);
            }
            return 'SIN ESTADO';
        }
        function getTicketContractorJcForMap(ticket, loc) {
            if (typeof window !== 'undefined' && window.ContractorSupervisionService && typeof window.ContractorSupervisionService.getContractorJcLabelForMap === 'function') {
                return window.ContractorSupervisionService.getContractorJcLabelForMap(ticket, loc);
            }
            return 'SIN JC';
        }
        if (typeof window !== 'undefined') {
            window.getTicketContractorStatusForMap = getTicketContractorStatusForMap;
            window.getTicketContractorJcForMap = getTicketContractorJcForMap;
        }

        let mapCtrlDia, mapCtrlEstado, mapCtrlEmpresa, mapCtrlFalla, mapCtrlDistrito, mapCtrlEstadoPluz, mapCtrlTecnicoPluz, mapCtrlEstadoContratista, mapCtrlJcContratista, mapCtrlCapaSed;
        let tdCtrlDia, tdCtrlIntervalo, tdCtrlEmpresa, tdCtrlFalla, tdCtrlEstado, tdCtrlDistrito, tdCtrlEstadoPluz, tdCtrlCapaSed;
        const MAP_FILTER_FIELDS = { dia: 'mapMultiDia', estado: 'mapMultiEstado', empresa: 'mapMultiEmpresa', falla: 'mapMultiFalla', distrito: 'mapMultiDistrito', estado_pluz: 'mapMultiEstadoPluz', tecnico_pluz: 'mapMultiTecnicoPluz', estado_contratista: 'mapMultiEstadoContratista', jc_contratista: 'mapMultiJcContratista' };
        const TD_FILTER_FIELDS = { dia: 'tdMultiDia', intervalo: 'tdMultiIntervalo', empresa: 'tdMultiEmpresa', falla: 'tdMultiFalla', estado: 'tdMultiEstado', distrito: 'tdMultiDistrito', estado_pluz: 'tdMultiEstadoPluz' };

        function filterSelections(controls) {
            return Object.fromEntries(Object.entries(controls).map(([id, control]) => [id, control?.isAllSelected() ? [] : (control?.getSelected() || [])]));
        }

        function refreshFacetedControls(records, fields, controls) {
            const selections = filterSelections(controls);
            Object.entries(fields).forEach(([field, id]) => {
                controls[id]?.setOptions(getFacetedFilterValues(records, field, fields, selections, id));
            });
        }

        function applyMapFilters() {
            const controls = { mapMultiDia: mapCtrlDia, mapMultiEstado: mapCtrlEstado, mapMultiEmpresa: mapCtrlEmpresa, mapMultiFalla: mapCtrlFalla, mapMultiDistrito: mapCtrlDistrito, mapMultiEstadoPluz: mapCtrlEstadoPluz, mapMultiTecnicoPluz: mapCtrlTecnicoPluz, mapMultiEstadoContratista: mapCtrlEstadoContratista, mapMultiJcContratista: mapCtrlJcContratista };
            const mapFilterSource = (tdOmsRecords && tdOmsRecords.length > 0) ? tdOmsRecords : mapLocations;
            refreshFacetedControls(mapFilterSource, MAP_FILTER_FIELDS, controls);
            filterMapMarkers();
        }

        function applyDashboardFilters() {
            const controls = { tdMultiDia: tdCtrlDia, tdMultiIntervalo: tdCtrlIntervalo, tdMultiEmpresa: tdCtrlEmpresa, tdMultiFalla: tdCtrlFalla, tdMultiEstado: tdCtrlEstado, tdMultiDistrito: tdCtrlDistrito, tdMultiEstadoPluz: tdCtrlEstadoPluz };
            refreshFacetedControls(tdOmsRecords, TD_FILTER_FIELDS, controls);
            refreshDashboard();

            if (typeof window !== 'undefined') {
                window.rawData = rawData;
                window.tdOmsRecords = tdOmsRecords;
            }
            if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                omsStore.setState({ rawData, tdOmsRecords });
            }
            if (typeof window !== 'undefined' && typeof window.renderSeguimientoDia === 'function') {
                if (document.body && document.body.dataset.primaryView === 'productivity') {
                    window.renderSeguimientoDia();
                }
            }
        }

        function processRawData(data) {
            const fullDataset = Array.isArray(data) ? data : [];

            // Detectar Fecha y Hora de la última subida (Día/Mes y Hora) desde el dataset original antes del filtro
            let lastUploadTime = "";
            let lastUploadTimeRaw = "";
            let lastPrevUploadTimeRaw = "";
            if (fullDataset.length > 0) {
                lastUploadTimeRaw = fullDataset[0].FECHA_ACTUALIZACION_SISTEMA || fullDataset[0].fecha_actualizacion || fullDataset[0].FECHA_ACTUALIZACION || "";
                lastPrevUploadTimeRaw = fullDataset[0].FECHA_ACTUALIZACION_ANTERIOR || fullDataset[0].fecha_actualizacion_anterior || "";
                lastUploadTime = lastUploadTimeRaw;
            }
            if (!lastUploadTime) {
                const now = new Date();
                const day = String(now.getDate()).padStart(2, '0');
                const month = String(now.getMonth() + 1).padStart(2, '0');
                const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                lastUploadTime = `${day}/${month} ${time}`;
            } else if (typeof lastUploadTime === 'string') {
                const dateFullMatch = lastUploadTime.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-]\d{2,4})?\s+(\d{1,2}:\d{2})/);
                if (dateFullMatch) {
                    const day = dateFullMatch[1].padStart(2, '0');
                    const month = dateFullMatch[2].padStart(2, '0');
                    const time = dateFullMatch[3];
                    lastUploadTime = `${day}/${month} ${time}`;
                } else {
                    const matchTime = lastUploadTime.match(/(\d{1,2}:\d{2})(?::\d{2})?/);
                    if (matchTime) {
                        const now = new Date();
                        const day = String(now.getDate()).padStart(2, '0');
                        const month = String(now.getMonth() + 1).padStart(2, '0');
                        lastUploadTime = `${day}/${month} ${matchTime[1]}`;
                    }
                }
            }
            const timeEl = document.getElementById("topNavTime");
            if (timeEl) timeEl.innerText = `🕒 ${lastUploadTime}`;
            if (typeof window !== 'undefined') {
                window.lastUploadTime = lastUploadTime;
                window.lastUploadTimeRaw = lastUploadTimeRaw;
                window.lastPrevUploadTimeRaw = lastPrevUploadTimeRaw;
            }

            const assignedContractor = sessionStorage.getItem("oms_assigned_contractor");
            data = filterRecordsForAssignedContractor(fullDataset, assignedContractor);

            const isOcaUser = (typeof isCurrentUserOca === 'function')
                ? isCurrentUserOca()
                : (typeof sessionStorage !== 'undefined' && String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca');
            if (isOcaUser) {
                data = data.filter(item => {
                    const estVal = getProp(item, 'Estados', 'Estado', 'WO_STATUS_NAME', 'estado');
                    const ticketVal = getProp(item, 'Ticket', 'Ticket de Avería', 'ticket');
                    const estadoPluzVal = (typeof getTicketPluzStatus === 'function') ? getTicketPluzStatus(ticketVal) : 'SIN REGISTRO';
                    if (typeof isRecordInExecution === 'function') {
                        return isRecordInExecution({ estado: estVal, estado_pluz: estadoPluzVal });
                    }
                    const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
                    return norm(estVal) === 'EN EJECUCION' || norm(estadoPluzVal) === 'EN EJECUCION';
                });
            }

            rawData = data;
            mapLocations = [];
            tdOmsRecords = [];

            data.forEach(item => {
                let lat = NaN;
                let lon = NaN;

                const isZeroZero = (cLat, cLon) => Math.abs(cLat) < 0.0001 && Math.abs(cLon) < 0.0001;

                // 1. Priorizar lectura desde la columna combinada 'Coordenadas' (texto exacto de alta precisión)
                const rawCoord = String(item.Coordenadas || item.Coordenada || item.Coordinates || '').trim();
                if (rawCoord.includes(',')) {
                    const parts = rawCoord.split(',');
                    const cLat = parseFloat(parts[0].trim());
                    const cLon = parseFloat(parts[1].trim());
                    if (!isNaN(cLat) && !isNaN(cLon) && cLat >= -90 && cLat <= 90 && cLon >= -180 && cLon <= 180 && !isZeroZero(cLat, cLon)) {
                        lat = cLat;
                        lon = cLon;
                    }
                }

                // 2. Fallback a columnas separadas Latitud / Longitud si Coordenadas no estaba presente o no era válida
                if (isNaN(lat) || isNaN(lon)) {
                    const fLat = parseFloat(item.Latitud || item.Latitude || item.Lat);
                    const fLon = parseFloat(item.Longitud || item.Longitude || item.Lon);
                    if (!isNaN(fLat) && !isNaN(fLon) && fLat >= -90 && fLat <= 90 && fLon >= -180 && fLon <= 180 && !isZeroZero(fLat, fLon)) {
                        lat = fLat;
                        lon = fLon;
                    }
                }

                const est = getProp(item, 'Estados', 'Estado', 'WO_STATUS_NAME', 'estado');
                const emp = getProp(item, 'Empresa', 'Contratista', 'CONTRATISTA', 'empresa');
                const fal = getProp(item, 'Falla ODM2', 'Falla', 'Punto de Falla', 'Tipo de Equipo probable de falla', 'falla').toUpperCase();
                const ticket = getProp(item, 'Ticket', 'Ticket de Avería', 'ticket');
                
                const rawOdm = getProp(item, 'ODM', 'Orden', 'odm');
                const odm = rawOdm;

                const cadena = getProp(item, 'Cadena', 'cadena');
                const suministro = getProp(item, 'Suministro', 'suministro');
                const fechaIni = getProp(item, 'Hora de inicio', 'Fecha Iniciio', 'Fecha Inicio', 'fecha_inicio');
                const direccion = getProp(item, 'Dirección', 'Direccion', 'direccion');
                const distrito = getProp(item, 'Distrito2', 'Distrito', 'distrito');
                const intervalo = getProp(item, 'Intervalo', 'PERIODO', 'intervalo');
                const dia = getProp(item, 'día', 'Día', 'dia');
                const sed = getProp(item, 'SED', 'sed', 'sed 2', 'sed 3');
                const alimentador = getProp(item, 'Alimentador', 'alimentador', 'ALIMENTADOR', 'ALIMENTADOR MT', 'alimentador mt');
                const afectacion = getProp(item, 'Afectación', 'Afectacin', 'Afectacion', 'afectacion');
                const llamadas = getProp(item, 'Llamadas', 'llamadas');
                const latitudVal = isNaN(lat) ? getProp(item, 'Latitud', 'Latitude', 'Lat') : lat;
                const longitudVal = isNaN(lon) ? getProp(item, 'Longitud', 'Longitude', 'Lon') : lon;

                const rawSedCount = getProp(item, 'Conteo_Fallas_SED_7D', 'Fallas_SED_7D');
                const sedCount = parseInt(rawSedCount, 10) || 0;
                const sedReincidenteStr = getProp(item, 'SED_Reincidente_>2', 'SED_Reincidente');
                const sedReincidente = sedReincidenteStr.toUpperCase() === 'SÍ' || sedReincidenteStr.toUpperCase() === 'SI' || sedCount > 2;

                const rawSuminCount = getProp(item, 'Conteo_Fallas_Suministro_7D', 'Fallas_Suministro_7D');
                const suministroCount = parseInt(rawSuminCount, 10) || 0;

                // Historial de reincidencias de suministros (JSON y fallback - ventana 7 días)
                const rawHistSumin = getProp(item, 'HISTORIAL_SUMINISTRO_JSON', 'historial_suministro_json', 'Historial_Suministro_JSON', 'HISTORIAL_JSON');
                let parsedHistorialItems = [];
                let parsedDias = 7;

                if (rawHistSumin) {
                    try {
                        const parsed = (typeof rawHistSumin === 'string') ? JSON.parse(rawHistSumin) : rawHistSumin;
                        if (Array.isArray(parsed)) {
                            parsedHistorialItems = parsed;
                        } else if (parsed && typeof parsed === 'object') {
                            if (Array.isArray(parsed.items)) {
                                parsedHistorialItems = parsed.items;
                            }
                            if (typeof parsed.dias === 'number' && parsed.dias > 0) {
                                parsedDias = parsed.dias;
                            }
                        }
                    } catch (_) {}
                }

                if (parsedHistorialItems.length === 0 && suministro && typeof window !== 'undefined' && Array.isArray(window.ejecutadosRecords) && window.ejecutadosRecords.length > 0) {
                    const cleanSum = String(suministro).trim();
                    if (cleanSum && cleanSum !== '0' && cleanSum !== 'N/A' && cleanSum !== '-') {
                        const matches = window.ejecutadosRecords.filter(ex => {
                            const exSum = String(ex.Suministro || ex.suministro || ex['Objeto Técnico'] || '').trim();
                            return exSum && exSum === cleanSum;
                        }).slice(-10);

                        if (matches.length > 0) {
                            parsedHistorialItems = matches.map(ex => ({
                                t: String(ex.Ticket || ex.ticket || ex.ODM || '').trim(),
                                f: String(ex['Hora de inicio'] || ex.fecha || ex['Hora de restauración'] || '').trim().slice(0, 16),
                                falla: String(ex.Falla || ex.falla || ex['Falla ODM2'] || '').trim(),
                                fr: String(ex['Falla Real'] || ex.falla_real || ex['Objeto Técnico'] || '').trim(),
                                nota: String(ex['Nota específica'] || ex.nota || ex.Observaciones || '').trim().slice(0, 140),
                                tec: String(ex.Tecnico || ex.Empresa || '').trim()
                            }));
                        }
                    }
                }

                const finalSuministroCount = Math.max(suministroCount, (parsedHistorialItems.length > 0 ? parsedHistorialItems.length + 1 : 0));
                const isSuministroReincidente = finalSuministroCount >= 2 || parsedHistorialItems.length > 0;

                const esCritica = isSedCritica(sed);
                const prioridad = getProp(item, 'Prioridad', 'PRIORIDAD', 'prioridad');
                const duracion = getProp(item, 'Duración', 'Duracion', 'Hora Transcurrida', 'hora_transcurrida', 'duracion');
                const rawSlaMax = getProp(item, 'SLA_MAX_HORAS', 'sla_max_horas');
                const slaMaxHoras = rawSlaMax !== 'N/A' && !isNaN(Number(rawSlaMax)) ? Number(rawSlaMax) : undefined;
                const rawFechaLim = getProp(item, 'FECHA_LIMITE_SLA', 'fecha_limite_sla');
                const fechaLimiteSla = rawFechaLim !== 'N/A' ? rawFechaLim : undefined;
                const sedCanonica = getProp(item, 'SED_CANONICA', 'sed_canonica');
                const rawAreaPoligono = getProp(item, 'Area_Poligono', 'area_poligono', 'CUADRILLA_SAE', 'Cuadrilla_SAE', 'AREA_POLIGONO');
                const normAreaRaw = String(rawAreaPoligono == null ? '' : rawAreaPoligono).trim().toUpperCase();
                const cleanedAreaPoligono = (!normAreaRaw || ['N/A', '-', 'NONE', 'NULL', 'NAN'].includes(normAreaRaw))
                    ? ''
                    : (normAreaRaw === 'SJLNO' ? 'MC_SJLNOR_Z3' : normAreaRaw);
                const areaPoligonoFromSheet = Boolean(cleanedAreaPoligono);
                const areaPoligono = cleanedAreaPoligono || 'Sin área';

                const sla = calculateTicketSla({
                    falla: fal,
                    prioridad: prioridad,
                    duracion: duracion,
                    fecha_inicio: fechaIni,
                    sla_max_horas: slaMaxHoras,
                    fecha_limite_sla: fechaLimiteSla
                });

                const estadoPluzVal = (typeof getTicketPluzStatus === 'function') ? getTicketPluzStatus(ticket) : 'SIN REGISTRO';
                const tecnicoPluzVal = (typeof getTicketPluzTechnician === 'function') ? getTicketPluzTechnician(ticket) : 'SIN TÉCNICO';
                const estadoContratistaVal = getTicketContractorStatusForMap(ticket);
                const rawTecnicoFsm = getProp(item, 'Tecnico', 'Técnico', 'TECNICO', 'tecnico');
                const tecnicoFsm = (rawTecnicoFsm && rawTecnicoFsm !== 'N/A' && rawTecnicoFsm !== '-') ? String(rawTecnicoFsm).trim() : '';
                const jcContratistaVal = getTicketContractorJcForMap(ticket, { ticket, tecnico_fsm: tecnicoFsm });
                const isAdminRecord = (typeof isCurrentUserAdmin === 'function')
                    ? isCurrentUserAdmin()
                    : (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('oms_user_role') === 'admin' || sessionStorage.getItem('oms_user_role') === '*'));
                const impSuministroInfo = (isAdminRecord && typeof getSuministroImportante === 'function')
                    ? getSuministroImportante(suministro)
                    : null;
                const esSuministroImportante = Boolean(impSuministroInfo);
                const suministroImportanteTitular = impSuministroInfo ? impSuministroInfo.titular : '';
                const esNuevoCorteRaw = getProp(item, 'ES_NUEVO_CORTE', 'es_nuevo_corte', 'Es_Nuevo_Corte');
                const esNuevoCorte = ['SI', 'SÍ', 'TRUE', '1', 'YES'].includes(String(esNuevoCorteRaw || '').trim().toUpperCase());

                const record = {
                    lat, lon, ticket, odm, estado: est, estado_pluz: estadoPluzVal, tecnico_pluz: tecnicoPluzVal, estado_contratista: estadoContratistaVal, jc_contratista: jcContratistaVal, tecnico_fsm: tecnicoFsm, empresa: emp, falla: fal, prioridad, duracion, sla,
                    sla_max_horas: slaMaxHoras, fecha_limite_sla: fechaLimiteSla,
                    cadena, suministro, suministro_count: finalSuministroCount, suministro_historial: parsedHistorialItems, suministro_ventana_dias: parsedDias, suministro_reincidente: isSuministroReincidente,
                    es_suministro_importante: esSuministroImportante, suministro_importante_titular: suministroImportanteTitular,
                    fecha_inicio: fechaIni, hora_inicio: fechaIni,
                    direccion, distrito, intervalo, dia, sed: (sedCanonica !== 'N/A' && sedCanonica) ? sedCanonica : sed,
                    area_poligono: areaPoligono, area_poligono_from_sheet: areaPoligonoFromSheet,
                    alimentador, sed_count: sedCount, sed_reincidente: sedReincidente, es_sed_critica: esCritica, afectacion, llamadas,
                    latitud: latitudVal, longitud: longitudVal, emoji: getEmoji(fal),
                    fecha_actualizacion: lastUploadTime,
                    fecha_actualizacion_sistema: lastUploadTimeRaw,
                    fecha_actualizacion_anterior: lastPrevUploadTimeRaw,
                    es_nuevo_corte: esNuevoCorte
                };

                if (!isNaN(lat) && !isNaN(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && !isZeroZero(lat, lon)) {
                    mapLocations.push(record);
                }

                tdOmsRecords.push(record);
            });

            function syncMultiSelectControl(existingCtrl, containerId, titlePrefix, valuesList, onChangeCallback, config) {
                if (existingCtrl && typeof existingCtrl.setOptions === 'function') {
                    if (typeof existingCtrl.setBaseOptions === 'function') {
                        existingCtrl.setBaseOptions(valuesList);
                    }
                    existingCtrl.setOptions(valuesList);
                    return existingCtrl;
                }
                const hadPrev = Boolean(existingCtrl);
                const wasAll = existingCtrl && typeof existingCtrl.isAllSelected === 'function'
                    ? existingCtrl.isAllSelected()
                    : true;
                const prevSelected = existingCtrl && typeof existingCtrl.getSelected === 'function'
                    ? existingCtrl.getSelected()
                    : [];
                const nextCtrl = initMultiSelect(containerId, titlePrefix, valuesList, onChangeCallback, undefined, config);
                if (hadPrev && !wasAll && nextCtrl && typeof nextCtrl.setSelected === 'function') {
                    nextCtrl.setSelected(prevSelected, false);
                }
                return nextCtrl;
            }

            function syncSedLayerControl(existingCtrl, containerId, titlePrefix, onChangeCallback) {
                const hadPrev = Boolean(existingCtrl);
                const wasAll = existingCtrl && typeof existingCtrl.isAllSelected === 'function'
                    ? existingCtrl.isAllSelected()
                    : true;
                const prevSelected = existingCtrl && typeof existingCtrl.getSelected === 'function'
                    ? existingCtrl.getSelected()
                    : [];
                const nextCtrl = initSedLayerMultiSelect(containerId, titlePrefix, onChangeCallback);
                if (hadPrev && !wasAll && nextCtrl && typeof nextCtrl.setSelected === 'function') {
                    nextCtrl.setSelected(prevSelected, false);
                }
                return nextCtrl;
            }

            // Filtros en el Mapa (construidos sobre tdOmsRecords para incluir incidencias sin GPS)
            const mapFilterSource = (tdOmsRecords && tdOmsRecords.length > 0) ? tdOmsRecords : mapLocations;
            mapCtrlDia = syncMultiSelectControl(mapCtrlDia, "mapMultiDia", "Día", mapFilterSource.map(m => m.dia), applyMapFilters);
            mapCtrlEstado = syncMultiSelectControl(mapCtrlEstado, "mapMultiEstado", "Estado", mapFilterSource.map(m => m.estado), applyMapFilters);
            mapCtrlEmpresa = syncMultiSelectControl(mapCtrlEmpresa, "mapMultiEmpresa", "Empresa", mapFilterSource.map(m => m.empresa), applyMapFilters);
            mapCtrlFalla = syncMultiSelectControl(mapCtrlFalla, "mapMultiFalla", "Falla", mapFilterSource.map(m => m.falla), applyMapFilters);
            mapCtrlDistrito = syncMultiSelectControl(
                mapCtrlDistrito,
                "mapMultiDistrito",
                "Distrito",
                mapFilterSource.map(m => m.distrito),
                applyMapFilters,
                { searchable: true, searchPlaceholder: "Buscar distrito..." }
            );
            mapCtrlEstadoPluz = syncMultiSelectControl(mapCtrlEstadoPluz, "mapMultiEstadoPluz", "Estado (PLUZ)", mapFilterSource.map(m => m.estado_pluz), applyMapFilters);
            mapCtrlTecnicoPluz = syncMultiSelectControl(
                mapCtrlTecnicoPluz,
                "mapMultiTecnicoPluz",
                "Técnico",
                mapFilterSource.map(m => m.tecnico_pluz),
                applyMapFilters,
                { searchable: true, searchPlaceholder: "Buscar técnico..." }
            );
            mapCtrlEstadoContratista = syncMultiSelectControl(
                mapCtrlEstadoContratista,
                "mapMultiEstadoContratista",
                "Estado (Contr.)",
                mapFilterSource.map(m => getTicketContractorStatusForMap(m.ticket)),
                applyMapFilters
            );
            mapCtrlJcContratista = syncMultiSelectControl(
                mapCtrlJcContratista,
                "mapMultiJcContratista",
                "JC",
                mapFilterSource.map(m => getTicketContractorJcForMap(m.ticket, m)),
                applyMapFilters,
                {
                    searchable: true,
                    searchPlaceholder: "Buscar JC...",
                    pinnedTopValues: ["SIN JC"],
                    pinnedIndependentFromAll: true,
                    selectAllLabel: "(Seleccionar todos los JC)",
                    optionLabels: { "SIN JC": "📭 Sin asignar (SIN JC)" }
                }
            );
            if (typeof initSedLayerMultiSelect === 'function') {
                mapCtrlCapaSed = syncSedLayerControl(mapCtrlCapaSed, "mapMultiCapaSed", "DAM", applyMapFilters);
            }

            // Filtros en el Modal TD OMS
            tdCtrlDia = syncMultiSelectControl(tdCtrlDia, "tdMultiDia", "Día", tdOmsRecords.map(r => r.dia), applyDashboardFilters);
            tdCtrlIntervalo = syncMultiSelectControl(tdCtrlIntervalo, "tdMultiIntervalo", "Intervalo", tdOmsRecords.map(r => r.intervalo), applyDashboardFilters);
            tdCtrlEmpresa = syncMultiSelectControl(tdCtrlEmpresa, "tdMultiEmpresa", "Empresa", tdOmsRecords.map(r => r.empresa), applyDashboardFilters);
            tdCtrlFalla = syncMultiSelectControl(tdCtrlFalla, "tdMultiFalla", "Falla", tdOmsRecords.map(r => r.falla), applyDashboardFilters);
            tdCtrlEstado = syncMultiSelectControl(tdCtrlEstado, "tdMultiEstado", "Estado", tdOmsRecords.map(r => r.estado), applyDashboardFilters);
            tdCtrlDistrito = syncMultiSelectControl(
                tdCtrlDistrito,
                "tdMultiDistrito",
                "Distrito",
                tdOmsRecords.map(r => r.distrito),
                applyDashboardFilters,
                { searchable: true, searchPlaceholder: "Buscar distrito..." }
            );
            tdCtrlEstadoPluz = syncMultiSelectControl(tdCtrlEstadoPluz, "tdMultiEstadoPluz", "Estado (PLUZ)", tdOmsRecords.map(r => r.estado_pluz), applyDashboardFilters);
            if (typeof initSedLayerMultiSelect === 'function') {
                tdCtrlCapaSed = syncSedLayerControl(tdCtrlCapaSed, "tdMultiCapaSed", "DAM", applyDashboardFilters);
            }

            if (typeof window !== 'undefined') {
                window.mapCtrlDia = mapCtrlDia;
                window.mapCtrlEstado = mapCtrlEstado;
                window.mapCtrlEmpresa = mapCtrlEmpresa;
                window.mapCtrlFalla = mapCtrlFalla;
                window.mapCtrlDistrito = mapCtrlDistrito;
                window.mapCtrlEstadoPluz = mapCtrlEstadoPluz;
                window.mapCtrlTecnicoPluz = mapCtrlTecnicoPluz;
                window.mapCtrlEstadoContratista = mapCtrlEstadoContratista;
                window.mapCtrlJcContratista = mapCtrlJcContratista;
                window.mapCtrlCapaSed = mapCtrlCapaSed;
                window.tdCtrlDia = tdCtrlDia;
                window.tdCtrlIntervalo = tdCtrlIntervalo;
                window.tdCtrlEmpresa = tdCtrlEmpresa;
                window.tdCtrlFalla = tdCtrlFalla;
                window.tdCtrlEstado = tdCtrlEstado;
                window.tdCtrlDistrito = tdCtrlDistrito;
                window.tdCtrlEstadoPluz = tdCtrlEstadoPluz;
                window.tdCtrlCapaSed = tdCtrlCapaSed;
            }

            setupMapMarkers();
            filterMapMarkers();
            refreshDashboard();

            if (typeof window !== 'undefined') {
                window.rawData = rawData;
                window.tdOmsRecords = tdOmsRecords;
            }
            if (typeof omsStore !== 'undefined' && typeof omsStore.setState === 'function') {
                omsStore.setState({ rawData, tdOmsRecords });
            }
            if (typeof window !== 'undefined' && typeof window.renderSeguimientoDia === 'function') {
                if (document.body && document.body.dataset.primaryView === 'productivity') {
                    window.renderSeguimientoDia();
                }
            }
            if (typeof window !== 'undefined' && window.DistrictAlertsService && typeof window.DistrictAlertsService.evaluateAndRenderAlerts === 'function') {
                window.DistrictAlertsService.evaluateAndRenderAlerts(tdOmsRecords, {
                    currentCutRaw: lastUploadTimeRaw,
                    previousCutRaw: lastPrevUploadTimeRaw
                });
            }
        }

        function focusMapOnDistrictNewTickets(tickets, districtLabel) {
            if (typeof setActivePrimaryView === 'function') {
                setActivePrimaryView('map');
            }
            const targetMap = (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.getMap === 'function' && window.MapManager.getMap())
                || (typeof leafletMap !== 'undefined' ? leafletMap : null);

            const list = Array.isArray(tickets) ? tickets : [];
            const validCoords = [];
            let firstValidTicket = null;
            list.forEach(t => {
                const cLat = parseFloat(t && t.lat);
                const cLon = parseFloat(t && t.lon);
                if (Number.isFinite(cLat) && Number.isFinite(cLon) && cLat >= -90 && cLat <= 90 && cLon >= -180 && cLon <= 180 && (Math.abs(cLat) >= 0.0001 || Math.abs(cLon) >= 0.0001)) {
                    validCoords.push([cLat, cLon]);
                    if (!firstValidTicket) firstValidTicket = t;
                }
            });

            if (validCoords.length === 0 || !targetMap) {
                console.info(`ℹ️ Sin coordenadas georreferenciadas para los nuevos tickets de ${districtLabel || 'distrito'}.`);
                return;
            }

            if (validCoords.length === 1) {
                const ticketKey = String((firstValidTicket && (firstValidTicket.ticket || firstValidTicket.odm)) || '').trim();
                const focusFn = (typeof focusTicketInMap === 'function')
                    ? focusTicketInMap
                    : ((typeof window !== 'undefined' && typeof window.focusTicketInMap === 'function') ? window.focusTicketInMap : null);
                if (ticketKey && focusFn) {
                    focusFn(ticketKey, false);
                    return;
                }
                if (typeof targetMap.flyTo === 'function') {
                    targetMap.flyTo(validCoords[0], 17, { animate: true, duration: 0.7 });
                } else {
                    targetMap.setView(validCoords[0], 17, { animate: true });
                }
                return;
            }

            if (typeof L !== 'undefined' && typeof L.latLngBounds === 'function') {
                targetMap.fitBounds(L.latLngBounds(validCoords), { padding: [80, 80], maxZoom: 16, animate: true });
            }
        }
        if (typeof window !== 'undefined') {
            window.focusMapOnDistrictNewTickets = focusMapOnDistrictNewTickets;
        }

        function setupMapMarkers() {
            if (typeof window !== 'undefined' && window.MarkersManager && typeof window.MarkersManager.setupMapMarkers === 'function') {
                window.MarkersManager.setupMapMarkers();
                window.renderMapMarkers = setupMapMarkers;
                return;
            }

            markersGroup.clearLayers();
            markerMap.clear();

            const isAdmin = typeof isCurrentUserAdmin === 'function' ? isCurrentUserAdmin() : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');

            if (isAdmin && typeof recalculateTopCriticalSeds === 'function') {
                recalculateTopCriticalSeds();
            } else if (!isAdmin) {
                if (topCriticalSedsSet && typeof topCriticalSedsSet.clear === 'function') topCriticalSedsSet.clear();
                topCriticalSedsList = [];
            }

            tdOmsRecords.forEach(r => {
                r.es_sed_critica = isAdmin && isSedCritica(r.sed);
                r.es_top_critica = isAdmin && (typeof isTopCriticalSed === 'function' ? isTopCriticalSed(r.sed) : false);
            });

            mapLocations.forEach(loc => {
                loc.es_sed_critica = isAdmin && isSedCritica(loc.sed);
                loc.es_top_critica = isAdmin && isTopCriticalSed(loc.sed);

                const stateClass = getOmsStatusClass(loc.estado);
                const isExecution = stateClass === 'ejecucion';
                const isAssigned = stateClass === 'asignado';

                const numLlamadas = parseInt(loc.llamadas || 0, 10) || 0;
                const llamadasLabel = (loc.llamadas && loc.llamadas !== 'N/A') ? loc.llamadas : '0';

                const isSedCrit = isAdmin && (loc.es_top_critica || loc.es_sed_critica || loc.sed_reincidente);
                let sedBadgeHtml = '';
                if (isSedCrit) {
                    const countTxt = loc.sed_count > 0 ? ` (7D: ${loc.sed_count}${loc.sed_reincidente ? ' 🚨' : ''})` : '';
                    sedBadgeHtml = `<span style="font-size:10px; font-weight:bold; color:#b91c1c; background:#fee2e2; border:1px solid #fca5a5; padding:1px 6px; border-radius:4px;">🚨 CRÍTICA${countTxt}</span>`;
                } else if (loc.sed_count > 0) {
                    sedBadgeHtml = `<span style="font-size:10px; font-weight:bold; color:#2b4791; background:#dbeafe; padding:1px 6px; border-radius:4px;">(7D: ${loc.sed_count} fallas)</span>`;
                }

                let supCardHtml = '';
                if (isAdmin) {
                    const supData = (typeof getSupervisorDataForTicket === 'function') ? getSupervisorDataForTicket(loc.ticket) : null;
                    if (supData && supData.latest) {
                        const supLatest = supData.latest;
                        const countHist = (supData.history && Array.isArray(supData.history)) ? supData.history.length : 1;
                        const opEst = supLatest.estadoOperativo || supLatest.estado || 'PENDIENTE';
                        const critEst = supLatest.estadoCritico || '';
                        const opDet = supLatest.detalleOperativo || supLatest.detalle || '';
                        const critDet = supLatest.detalleCritico || '';
                        const jcVal = supLatest.jefeCuadrilla || supLatest.jc || '';
                        const bClass = (typeof getSupervisorBadgeClass === 'function') ? getSupervisorBadgeClass(opEst) : 'sup-status-generic';
                        const cClass = (typeof getCriticoBadgeClass === 'function') ? getCriticoBadgeClass(critEst) : 'sup-status-normal';

                        supCardHtml = `
                            <div style="margin-top: 8px; padding: 7px 9px; background: #f0f7ff; border: 1px solid #bae6fd; border-radius: 6px;">
                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; flex-wrap:wrap; gap:4px;">
                                    <span style="font-weight:700; color:#0369a1; font-size:11px;">🛡️ Supervisión PLUZ</span>
                                    <div style="display:flex; align-items:center; gap:4px;">
                                        <span class="sup-status-badge ${bClass}" style="font-size:10px; padding:1px 6px;">${escapeHtml(opEst)}</span>
                                        ${critEst ? `<span class="sup-status-badge ${cClass}" style="font-size:10px; padding:1px 6px;">${escapeHtml(critEst)}</span>` : ''}
                                    </div>
                                </div>
                                ${jcVal ? `<div style="font-size:11px; color:#0f172a; margin-bottom:3px; line-height:1.3;"><b>👷 JC:</b> ${escapeHtml(jcVal)}</div>` : ''}
                                ${opDet ? `<div style="font-size:11px; color:#334155; margin-bottom:3px; line-height:1.3; font-style:italic;"><b>Op:</b> "${escapeHtml(opDet)}"</div>` : ''}
                                ${critDet ? `<div class="oms-popup__sup-line oms-popup__sup-line--crit"><b>Crit:</b> "${escapeHtml(critDet)}"</div>` : ''}
                                <div class="oms-popup__card-foot">
                                    <span class="oms-popup__sup-date">🕒 ${escapeHtml(supLatest.fecha || '')}</span>
                                    <button type="button" onclick="openSupervisorModal('${escapeHtml(loc.ticket)}')" class="oms-popup__link-btn">Historial (${countHist}) / ✏️ Editar</button>
                                </div>
                            </div>
                        `;
                    } else {
                        supCardHtml = `
                            <div class="oms-popup__card oms-popup__card--sup-empty">
                                <span class="oms-popup__sup-empty-label">🛡️ Sin notas PLUZ</span>
                                <button type="button" onclick="openSupervisorModal('${escapeHtml(loc.ticket)}')" class="hp-btn-primary">➕ Reportar Novedad</button>
                            </div>
                        `;
                    }
                }

                const popupHtml = (typeof window !== 'undefined' && window.MapPopups && typeof window.MapPopups.renderIncidentPopup === 'function')
                    ? window.MapPopups.renderIncidentPopup(loc)
                    : `
                    <div class="oms-popup">
                        <div class="oms-popup__header">
                            <h2 class="oms-popup__title">${loc.emoji} Ticket: ${escapeHtml(loc.ticket)}</h2>
                            <span class="status-badge ${stateClass}">${escapeHtml(loc.estado)}</span>
                        </div>
                        <div class="popup-sla-banner ${loc.sla.statusClass}">
                            <span>⏱️ <b>${loc.sla.elapsed}h / ${loc.sla.maxHours}h</b></span>
                            <span>${escapeHtml(loc.sla.label)}</span>
                        </div>
                        <b>ODM:</b> ${escapeHtml(loc.odm)}<br>
                        <b>Empresa:</b> ${escapeHtml(loc.empresa)}<br>
                        <b>Falla:</b> ${escapeHtml(loc.falla)}<br>
                        <b>SED Llave:</b> ${escapeHtml(loc.sed)} ${sedBadgeHtml}<br>
                        <b>Alimentador:</b> ${escapeHtml(loc.alimentador || 'N/A')}<br>
                        <b>Suministro:</b> ${escapeHtml(loc.suministro)} ${loc.suministro_count > 0 ? `<span class="oms-popup__badge oms-popup__badge--info">(7D: ${loc.suministro_count} fallas)</span>` : ''}<br>
                        <b>Llamadas:</b> ${escapeHtml(llamadasLabel)} ${numLlamadas >= 7 ? `<span class="oms-popup__badge oms-popup__badge--critical">📞 ≥7 LLAMADAS</span>` : ''}<br>
                        <b>Fecha Inicio:</b> ${escapeHtml(loc.fecha_inicio)}<br>
                        <b>Dirección:</b> ${escapeHtml(loc.direccion)}<br>
                        <b>Distrito:</b> ${escapeHtml(loc.distrito)}
                        ${supCardHtml}
                        <div class="oms-popup__actions">
                            ${(isAdmin && (loc.es_sed_critica || loc.es_top_critica)) ? `
                            <button type="button" onclick="openCriticalSedPanel('${escapeHtml(loc.sed)}')" style="
                                display: inline-flex;
                                align-items: center;
                                gap: 4px;
                                background-color: #dc2626;
                                color: white;
                                border: none;
                                padding: 6px 12px;
                                font-weight: 700;
                                border-radius: 6px;
                                font-size: 11px;
                                cursor: pointer;
                                box-shadow: 0 2px 5px rgba(220,38,38,0.4);
                            ">🔥 Ver Historial & Análisis</button>` : ''}
                            <a href="https://www.google.com/maps?q=${loc.lat},${loc.lon}" target="_blank" title="Ver Punto en Google Maps" style="
                                display: inline-block;
                                background-color: #6cab5e;
                                color: white;
                                text-decoration: none;
                                padding: 6px 12px;
                                font-weight: bold;
                                border-radius: 6px;
                                font-size: 11px;
                                box-shadow: 0 1px 3px rgba(0,0,0,0.2);
                            ">📍 Google Maps</a>
                            <a href="https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lon}" target="_blank" title="Trazar Ruta en Google Maps" style="
                                display: inline-block;
                                background-color: #3c5a9f;
                                color: white;
                                text-decoration: none;
                                padding: 6px 12px;
                                font-weight: bold;
                                border-radius: 6px;
                                font-size: 13px;
                                box-shadow: 0 1px 3px rgba(0,0,0,0.2);
                            ">🚗</a>
                            ${isAdmin ? `
                            <button type="button" class="popup-copy-btn" onclick="copyIncidentSummary('${escapeHtml(loc.ticket)}', this)" title="Copiar ficha para WhatsApp" aria-label="Copiar ficha del ticket para WhatsApp" style="
                                display: inline-flex;
                                align-items: center;
                                justify-content: center;
                                background-color: #475569;
                                color: white;
                                border: none;
                                padding: 6px 11px;
                                font-weight: bold;
                                border-radius: 6px;
                                font-size: 13px;
                                cursor: pointer;
                                box-shadow: 0 1px 3px rgba(0,0,0,0.2);
                                transition: background-color 0.15s ease;
                            ">📋</button>` : ''}
                        </div>
                    </div>
                `;

                const iconHtml = (typeof window !== 'undefined' && window.MapPopups && typeof window.MapPopups.renderIncidentIcon === 'function')
                    ? window.MapPopups.renderIncidentIcon(loc)
                    : `
                    <div class="marker-sla-badge ${loc.sla.statusClass}${isExecution ? ' is-execution' : ''}${isAssigned ? ' is-assigned' : ''}${loc.es_top_critica ? ' is-sed-critica-pulse' : ''}" title="Ticket: ${escapeHtml(loc.ticket)} | ${escapeHtml(loc.falla)} | Plazo: ${escapeHtml(loc.sla.label)}">
                        ${isExecution ? '<span class="marker-vehicle-backdrop" aria-hidden="true">🚚</span>' : ''}
                        ${isAssigned ? '<span class="marker-assigned-backdrop" aria-hidden="true">👷</span>' : ''}
                        <span class="marker-fault-icon">${getFaultIconHtml(loc.falla)}</span>
                    </div>
                `;

                const customIcon = L.divIcon({
                    className: 'custom-leaflet-marker-wrapper',
                    html: iconHtml,
                    iconSize: [48, 48],
                    iconAnchor: [24, 24],
                    popupAnchor: [0, -24]
                });

                const popupTopPad = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 132 : 196;
                const marker = L.marker([loc.lat, loc.lon], { icon: customIcon, keyboard: false }).bindPopup(popupHtml, {
                    autoPanPaddingTopLeft: L.point(16, popupTopPad),
                    autoPanPaddingBottomRight: L.point(16, 84),
                    maxWidth: 310
                });
                const hadDefaultPopupClick = Boolean(typeof marker.off === 'function' && marker._openPopup);
                if (hadDefaultPopupClick) {
                    marker.off('click', marker._openPopup);
                }
                marker.on('click', (e) => {
                    const bulkMgr = (typeof window !== 'undefined' && window.ContractorMapBulkManager)
                        ? window.ContractorMapBulkManager
                        : (typeof globalThis !== 'undefined' && globalThis.ContractorMapBulkManager ? globalThis.ContractorMapBulkManager : null);
                    const isBulk = Boolean(bulkMgr && typeof bulkMgr.isBulkSelectMode === 'function' && bulkMgr.isBulkSelectMode());
                    if (isBulk) {
                        if (typeof bulkMgr.toggleTicketSelection === 'function') {
                            bulkMgr.toggleTicketSelection(loc.ticket);
                        }
                        if (typeof marker.isPopupOpen === 'function') {
                            if (marker.isPopupOpen() && typeof marker.closePopup === 'function') {
                                marker.closePopup();
                            }
                        } else if (!hadDefaultPopupClick && typeof marker.closePopup === 'function') {
                            marker.closePopup();
                        }
                        return;
                    }
                    if (typeof marker.openPopup === 'function') {
                        marker.openPopup(e && e.latlng ? e.latlng : undefined);
                    }
                });
                marker.on('popupopen', () => focusSedCloud(loc.sed));
                marker.on('popupclose', () => focusSedCloud(null));
                markerMap.set(loc.ticket.toLowerCase(), { marker, loc });
            });

            if (typeof checkAndNotifyCriticalSedsOnLoad === 'function') {
                checkAndNotifyCriticalSedsOnLoad();
            }
            window.renderMapMarkers = setupMapMarkers;
            if (window.ContractorMapBulkManager) {
                if (typeof window.ContractorMapBulkManager.syncContractorMapToolbarVisibility === 'function') {
                    window.ContractorMapBulkManager.syncContractorMapToolbarVisibility();
                }
                if (typeof window.ContractorMapBulkManager.refreshContractorLegendCounts === 'function') {
                    window.ContractorMapBulkManager.refreshContractorLegendCounts();
                }
            }

            if (typeof window !== 'undefined') {
                window.visibleMapLocations = visibleLocations;
                if (window.MapManager && typeof window.MapManager.updateCurrentDistrictHud === 'function') {
                    window.MapManager.updateCurrentDistrictHud(visibleLocations);
                }
            }
        }
        window.renderMapMarkers = setupMapMarkers;

        let addressSearchMarker = null;
        let addressSearchLayer = null;
        let addressSearchTicketKeys = null;
        let addressPendingCandidates = [];
        let userLocationMarker = null;
        let userLocationAccuracy = null;
        const ADDRESS_SEARCH_RADIUS_METERS = 500;

        function showMapNotice(message, tone = 'warning') {
            const resBox = document.getElementById('addressResultBox');
            if (!resBox) return;
            syncAddressResultPosition();
            const safeMsg = typeof escapeHtml === 'function' ? escapeHtml(String(message ?? '')) : String(message ?? '');
            const toneClass = tone === 'error'
                ? 'address-result-notice--error'
                : (tone === 'warning' ? 'address-result-notice--warning' : 'address-result-notice--info');
            resBox.style.display = 'block';
            resBox.innerHTML = `<span class="address-result-notice ${toneClass}">${safeMsg}</span>`;
        }

        function getMapToolbarBottom() {
            const toolbar = document.getElementById('mapSearchToolbar');
            return toolbar ? Math.ceil(toolbar.getBoundingClientRect().bottom) : 0;
        }

        function syncAddressResultPosition() {
            const resBox = document.getElementById('addressResultBox');
            if (!resBox) return;
            resBox.style.setProperty('--address-result-top', `${getMapToolbarBottom() + 10}px`);
        }

        function wireAddressResultToggle(resBox) {
            const button = resBox?.querySelector('[data-address-result-toggle]');
            if (!button) return;
            button.addEventListener('click', () => {
                const collapsed = resBox.classList.toggle('is-collapsed');
                button.setAttribute('aria-expanded', String(!collapsed));
                button.textContent = collapsed ? '▾' : '▴';
                button.title = collapsed ? 'Expandir resultados' : 'Contraer resultados';
                button.setAttribute('aria-label', button.title);
            });
        }

        function collapseMobileFiltersAfterAddressSearch() {
            if (window.innerWidth > 768) return;
            const wrapper = document.getElementById('mapFilterContentWrapper');
            const icon = document.getElementById('mobileFilterIcon');
            if (!wrapper || wrapper.classList.contains('collapsed-mobile')) return;
            wrapper.classList.add('collapsed-mobile');
            if (icon) icon.textContent = '▲';
        }

        function initLocateControl() {
            const LocateControl = L.Control.extend({
                options: { position: 'topright' },
                onAdd: function() {
                    const container = L.DomUtil.create('div', 'map-locate-control leaflet-bar');
                    const button = L.DomUtil.create('button', '', container);
                    button.type = 'button';
                    button.title = 'Usar mi ubicación actual';
                    button.setAttribute('aria-label', 'Usar mi ubicación actual');
                    button.innerHTML = '📍';
                    L.DomEvent.disableClickPropagation(container);
                    L.DomEvent.on(button, 'click', locateUser);
                    return container;
                }
            });
            new LocateControl().addTo(leafletMap);
        }

        function locateUser() {
            if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.locateUser === 'function') {
                return window.MapManager.locateUser();
            }
            const controlButton = document.querySelector('.map-locate-control button');
            if (!navigator.geolocation) {
                showMapNotice('⚠️ Este dispositivo no permite obtener la ubicación.', 'error');
                return;
            }
            const isLocal = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
            if (!window.isSecureContext && !isLocal) {
                showMapNotice('⚠️ La ubicación requiere abrir el OMS Map mediante HTTPS.', 'error');
                return;
            }

            if (controlButton) {
                controlButton.classList.add('is-loading');
                controlButton.innerHTML = '⏳';
                controlButton.setAttribute('aria-busy', 'true');
            }

            navigator.geolocation.getCurrentPosition(position => {
                const lat = Number(position.coords.latitude);
                const lon = Number(position.coords.longitude);
                const accuracy = Math.max(10, Number(position.coords.accuracy) || 50);

                if (userLocationMarker) leafletMap.removeLayer(userLocationMarker);
                if (userLocationAccuracy) leafletMap.removeLayer(userLocationAccuracy);

                userLocationAccuracy = L.circle([lat, lon], {
                    radius: accuracy,
                    color: '#2563eb',
                    weight: 1,
                    fillColor: '#60a5fa',
                    fillOpacity: 0.16
                }).addTo(leafletMap);
                userLocationMarker = L.circleMarker([lat, lon], {
                    radius: 8,
                    color: '#ffffff',
                    weight: 3,
                    fillColor: '#2563eb',
                    fillOpacity: 1
                }).addTo(leafletMap);
                userLocationMarker.bindPopup(`<b>📍 Mi ubicación</b><br>Precisión aproximada: ${Math.round(accuracy)} m`).openPopup();
                leafletMap.setView([lat, lon], Math.max(15, leafletMap.getZoom()));

                if (controlButton) {
                    controlButton.classList.remove('is-loading');
                    controlButton.innerHTML = '📍';
                    controlButton.setAttribute('aria-busy', 'false');
                }
            }, error => {
                const messages = {
                    1: 'Permiso de ubicación denegado. Actívalo en el navegador para continuar.',
                    2: 'No se pudo determinar tu ubicación. Verifica el GPS o la señal.',
                    3: 'La búsqueda de ubicación tardó demasiado. Intenta nuevamente.'
                };
                showMapNotice(`⚠️ ${messages[error.code] || 'No se pudo obtener tu ubicación.'}`, 'error');
                if (controlButton) {
                    controlButton.classList.remove('is-loading');
                    controlButton.innerHTML = '📍';
                    controlButton.setAttribute('aria-busy', 'false');
                }
            }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
        }

        function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
            const R = 6371000;
            const p1 = lat1 * Math.PI / 180;
            const p2 = lat2 * Math.PI / 180;
            const dp = (lat2 - lat1) * Math.PI / 180;
            const dl = (lon2 - lon1) * Math.PI / 180;
            const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
            return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        }

        function normalizeAddressText(value) {
            return String(value || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toUpperCase()
                .replace(/[^A-Z0-9Ñ ]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }

        function recordAddressText(record) {
            return normalizeAddressText(`${record.direccion || ''} ${record.distrito || ''}`);
        }

        function recordMatchesAddress(record, query) {
            const q = normalizeAddressText(query);
            return Boolean(q && recordAddressText(record).includes(q));
        }

        function parsearCoordenadas(texto) {
            const match = String(texto || '').trim().match(/^(-?\d+(?:\.\d+)?)\s*(?:,|;|\s+)\s*(-?\d+(?:\.\d+)?)$/);
            if (!match) return null;
            const lat = Number(match[1]);
            const lon = Number(match[2]);
            if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
                throw new Error('Las coordenadas no son válidas. Usa latitud y longitud dentro de sus rangos permitidos.');
            }
            return { lat, lon };
        }

        function clearAddressSearchVisuals() {
            if (addressSearchMarker) leafletMap.removeLayer(addressSearchMarker);
            if (addressSearchLayer) leafletMap.removeLayer(addressSearchLayer);
            addressSearchMarker = null;
            addressSearchLayer = null;
        }

        function focusTicketInMap(rawQuery, notifyIfNotFound = false) {
            if (!rawQuery) {
                if (notifyIfNotFound && typeof showAppNotification === 'function') {
                    showAppNotification('⚠️ Escribe un número de Ticket o ODM.', 'warning');
                }
                return false;
            }
            const query = String(rawQuery).trim().toLowerCase();
            if (!query) return false;

            // 1. Buscar coincidencia exacta por Ticket
            let match = (mapLocations || []).find(l => String(l.ticket || '').trim().toLowerCase() === query);

            // 2. Si no, buscar coincidencia exacta por ODM
            if (!match) {
                match = (mapLocations || []).find(l => String(l.odm || '').trim().toLowerCase() === query);
            }

            // 3. Si no hay coincidencia exacta y query tiene al menos 4 caracteres, buscar coincidencias parciales
            if (!match && query.length >= 4) {
                const partialMatches = (mapLocations || []).filter(l => {
                    const t = String(l.ticket || '').toLowerCase();
                    const o = String(l.odm || '').toLowerCase();
                    return t.includes(query) || o.includes(query);
                });
                if (partialMatches.length === 1) {
                    match = partialMatches[0];
                } else if (partialMatches.length > 1) {
                    const prefixMatch = partialMatches.find(l => 
                        String(l.ticket || '').toLowerCase().startsWith(query) || 
                        String(l.odm || '').toLowerCase().startsWith(query)
                    );
                    match = prefixMatch || partialMatches[0];
                    if (notifyIfNotFound && typeof showAppNotification === 'function') {
                        showAppNotification(`Se encontraron ${partialMatches.length} coincidencias. Enfocando Ticket #${match.ticket}`, 'info');
                    }
                }
            }

            if (!match) {
                if (notifyIfNotFound && typeof showAppNotification === 'function') {
                    showAppNotification(`Ticket u ODM "${rawQuery}" no encontrado en el mapa en vivo.`, 'warning');
                }
                return false;
            }

            const targetKey = String(match.ticket || '').toLowerCase();
            const target = markerMap.get(targetKey);

            if (!target || !target.marker) {
                if (notifyIfNotFound && typeof showAppNotification === 'function') {
                    showAppNotification(`El marcador del ticket #${match.ticket} no está disponible en el mapa.`, 'warning');
                }
                return false;
            }

            // Asegurar que el marcador esté en el grupo del mapa si algún filtro lo había ocultado
            if (markersGroup && !markersGroup.hasLayer(target.marker)) {
                markersGroup.addLayer(target.marker);
            }

            const executeFocus = () => {
                if (leafletMap) {
                    leafletMap.flyTo([match.lat, match.lon], 17, { animate: true, duration: 0.8 });
                    setTimeout(() => {
                        target.marker.openPopup();
                        if (target.marker._icon) {
                            target.marker._icon.classList.add('marker-highlight-pulse');
                            setTimeout(() => {
                                target.marker._icon?.classList.remove('marker-highlight-pulse');
                            }, 3500);
                        }
                    }, 850);
                }
            };

            if (markersGroup && typeof markersGroup.zoomToShowLayer === 'function') {
                markersGroup.zoomToShowLayer(target.marker, executeFocus);
            } else {
                executeFocus();
            }

            return true;
        }
        window.focusTicketInMap = focusTicketInMap;

        function focusAddressTicket(ticketKey) {
            focusTicketInMap(ticketKey, false);
        }

        function getGeocoderDistrict(result) {
            const address = result?.address || {};
            return address.city_district || address.district || address.municipality || address.suburb || address.town || address.city || address.county || 'Distrito no identificado';
        }

        function getLocalAddressMatches(query, districtFilter = '') {
            const normalizedDistrict = normalizeAddressText(districtFilter);
            return (tdOmsRecords || []).filter(record => recordMatchesAddress(record, query)).filter(record => {
                    if (!normalizedDistrict) return true;
                    return normalizeAddressText(record.distrito || '').includes(normalizedDistrict);
                });
        }

        function buildAddressCandidates(query, geocoderResults, districtFilter = '') {
            const candidates = [];
            const groups = new Map();
            const normalizedDistrict = normalizeAddressText(districtFilter);
            const results = geocoderResults.filter(result => {
                if (!normalizedDistrict) return true;
                return normalizeAddressText(getGeocoderDistrict(result)).includes(normalizedDistrict) ||
                    normalizeAddressText(result.display_name).includes(normalizedDistrict);
            });

            results.forEach(result => {
                const lat = Number(result.lat);
                const lon = Number(result.lon);
                if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
                const district = getGeocoderDistrict(result);
                const road = result.address?.road || query;
                const groupKey = `${normalizeAddressText(result.display_name)}|${normalizeAddressText(district)}`;
                if (!groups.has(groupKey)) {
                    groups.set(groupKey, { query, district, road, results: [], first: result, lat, lon });
                }
                groups.get(groupKey).results.push(result);
            });

            const localMatches = getLocalAddressMatches(query, districtFilter);
            const localGroups = new Map();
            localMatches.forEach(record => {
                const district = String(record.distrito || record.distrito2 || 'Distrito no identificado').trim() || 'Distrito no identificado';
                const key = normalizeAddressText(district);
                if (!localGroups.has(key)) localGroups.set(key, { district, records: [] });
                localGroups.get(key).records.push(record);
            });

            groups.forEach(group => {
                const districtKey = normalizeAddressText(group.district);
                const matchingLocal = localGroups.get(districtKey)?.records || [];
                candidates.push({
                    query,
                    districtFilter,
                    district: group.district,
                    label: group.first.display_name,
                    streetKey: group.road,
                    lat: group.lat,
                    lon: group.lon,
                    localMatchCount: matchingLocal.length
                });
            });

            localGroups.forEach(group => {
                const districtKey = normalizeAddressText(group.district);
                const alreadyCovered = candidates.some(candidate => normalizeAddressText(candidate.district) === districtKey);
                const locatable = group.records.find(record => Number.isFinite(Number(record.lat)) && Number.isFinite(Number(record.lon)));
                if (!alreadyCovered && locatable) {
                    candidates.push({
                        query,
                        districtFilter,
                        district: group.district,
                        label: `Coincidencia OMS: ${query}, ${group.district}`,
                        streetKey: query,
                        lat: Number(locatable.lat),
                        lon: Number(locatable.lon),
                        localMatchCount: group.records.length
                    });
                }
            });

            return candidates.slice(0, 12);
        }

        function renderAddressCandidateChoices(candidates) {
            const resBox = document.getElementById('addressResultBox');
            if (!resBox) return;
            addressPendingCandidates = candidates;
            addressSearchTicketKeys = new Set();
            clearAddressSearchVisuals();
            filterMapMarkers();
            resBox.style.display = 'block';
            resBox.innerHTML = `
                <div class="address-result-heading">
                    <div><div class="address-result-title">🔎 Se encontraron varias ubicaciones</div></div>
                    <button type="button" class="address-result-toggle" data-address-result-toggle aria-expanded="true" aria-label="Contraer resultados" title="Contraer resultados">▴</button>
                </div>
                <div class="address-result-body">
                    <div class="address-result-subtitle">Elige la ubicación correcta para continuar:</div>
                    <div class="address-result-list">
                    ${candidates.map((candidate, index) => `
                        <button type="button" class="address-ticket-result" data-address-candidate="${index}">
                            <span>📍 <b>${escapeHtml(candidate.district)}</b><br><small>${escapeHtml(candidate.label)}</small></span>
                            <small>${candidate.localMatchCount ? `🎫 ${candidate.localMatchCount} OMS` : '🗺️ Ver aquí'}</small>
                        </button>
                    `).join('')}
                    </div>
                </div>
            `;
            collapseMobileFiltersAfterAddressSearch();
            wireAddressResultToggle(resBox);
            resBox.querySelectorAll('[data-address-candidate]').forEach(button => {
                button.addEventListener('click', () => {
                    const candidate = addressPendingCandidates[Number(button.dataset.addressCandidate)];
                    if (candidate) applyAddressCandidate(candidate);
                });
            });
        }

        function renderAddressResults({ locationLabel, district, lat, lon, radius, exactMatches, nearbyMatches, noCoordinateCount }) {
            const resBox = document.getElementById('addressResultBox');
            if (!resBox) return;
            const exactKeys = new Set(exactMatches.map(record => String(record.ticket || '').toLowerCase()).filter(Boolean));
            const nearbyKeys = new Set(nearbyMatches.map(item => String(item.r.ticket || '').toLowerCase()).filter(Boolean));
            addressSearchTicketKeys = new Set([...exactKeys, ...nearbyKeys]);
            filterMapMarkers();

            const nearbyOnly = nearbyMatches.filter(item => !exactKeys.has(String(item.r.ticket || '').toLowerCase()));
            const exactLabel = 'Misma dirección';
            const results = [
                ...exactMatches.map(record => ({ record, label: exactLabel, distance: null })),
                ...nearbyOnly.map(item => ({ record: item.r, label: 'Cercano', distance: item.d }))
            ];
            const visibleResults = results.slice(0, 20);
            syncAddressResultPosition();

            resBox.style.display = 'block';
            resBox.innerHTML = `
                <div class="address-result-heading">
                    <div class="address-result-title">📍 ${escapeHtml(locationLabel)}</div>
                    <button type="button" class="address-result-toggle" data-address-result-toggle aria-expanded="true" aria-label="Contraer resultados" title="Contraer resultados">▴</button>
                </div>
                <div class="address-result-body">
                    ${district ? `<div class="address-result-district">Distrito seleccionado: ${escapeHtml(district)}</div>` : ''}
                    <div class="address-result-subtitle">Se encontraron coincidencias de dirección y tickets cercanos.</div>
                    <div class="address-result-summary">
                    <span class="address-result-chip">🎫 ${exactMatches.length} misma dirección</span>
                    <span class="address-result-chip">🚨 ${nearbyOnly.length} cercanos</span>
                    ${noCoordinateCount ? `<span class="address-result-chip">⚠️ ${noCoordinateCount} sin coordenadas</span>` : ''}
                    <span class="address-result-chip">Radio ${radius} m</span>
                    </div>
                    ${visibleResults.length ? `<div class="address-result-list">
                    ${visibleResults.map(item => `
                        <button type="button" class="address-ticket-result" data-address-ticket="${escapeHtml(String(item.record.ticket || '').toLowerCase())}">
                            <span>🎫 <b>${escapeHtml(item.record.ticket)}</b> · ${escapeHtml(item.label)}<br><small>${escapeHtml(item.record.direccion || 'Sin dirección')}</small></span>
                            ${item.distance === null ? '<small>dirección</small>' : `<small>${Math.round(item.distance)} m</small>`}
                        </button>
                    `).join('')}
                </div>` : '<div class="address-result-empty">No se encontraron tickets en la dirección o radio indicado.</div>'}
                ${results.length > visibleResults.length ? `<div class="address-result-meta">Mostrando ${visibleResults.length} de ${results.length} resultados.</div>` : ''}
                ${noCoordinateCount ? '<div class="address-result-notice address-result-notice--warning address-result-footnote">Los tickets sin coordenadas se muestran aquí, pero no pueden dibujarse en el mapa.</div>' : ''}
                    <div class="address-result-links">
                    <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lon}" target="_blank" rel="noopener noreferrer" class="address-result-link address-result-link--maps">🗺️ Google Maps</a>
                    <a href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}" target="_blank" rel="noopener noreferrer" title="Trazar Ruta en Google Maps" class="address-result-link address-result-link--route">🚗 Ruta</a>
                    </div>
                </div>
            `;
            collapseMobileFiltersAfterAddressSearch();
            wireAddressResultToggle(resBox);
            resBox.querySelectorAll('[data-address-ticket]').forEach(button => {
                button.addEventListener('click', () => focusAddressTicket(button.dataset.addressTicket));
            });
        }

        function applyAddressCandidate(candidate) {
            const { query } = candidate;
            const radius = ADDRESS_SEARCH_RADIUS_METERS;
            const hasPoint = Number.isFinite(Number(candidate.lat)) && Number.isFinite(Number(candidate.lon));
            addressPendingCandidates = [];
            clearAddressSearchVisuals();

            if (hasPoint) {
                const searchIcon = L.divIcon({
                    className: 'custom-address-pin',
                    html: '<div class="address-search-pin-icon">📍</div>',
                    iconSize: [32, 32],
                    iconAnchor: [16, 32]
                });
                addressSearchMarker = L.marker([candidate.lat, candidate.lon], { icon: searchIcon, title: 'Ubicación buscada' }).addTo(leafletMap);
                addressSearchMarker.bindPopup(`<b>📍 Ubicación buscada:</b><br>${escapeHtml(candidate.label)}`, {
                    autoPanPaddingTopLeft: [16, getMapToolbarBottom() + 16]
                });
            }

            const candidateDistrict = normalizeAddressText(candidate.districtFilter || candidate.district || '');
            const useDistrict = candidateDistrict && !['LIMA', 'LIMA METROPOLITANA', 'PERU', 'DISTRITO NO IDENTIFICADO', 'COORDENADAS INGRESADAS'].includes(candidateDistrict);
            const exactMatches = (tdOmsRecords || []).filter(record => {
                const matchesQuery = recordMatchesAddress(record, query);
                const matchesDistrict = !useDistrict || normalizeAddressText(record.distrito || '').includes(candidateDistrict);
                return matchesQuery && matchesDistrict;
            });
            const noCoordinateCount = exactMatches.filter(record => !Number.isFinite(Number(record.lat)) || !Number.isFinite(Number(record.lon))).length;
            const nearbyMatches = hasPoint ? mapLocations.map(record => ({
                r: record,
                d: calcularDistanciaMetros(candidate.lat, candidate.lon, Number(record.lat), Number(record.lon))
            })).filter(item => Number.isFinite(item.d) && item.d <= radius).sort((a, b) => a.d - b.d) : [];

            renderAddressResults({
                locationLabel: candidate.label,
                district: candidate.district,
                lat: candidate.lat,
                lon: candidate.lon,
                radius,
                exactMatches,
                nearbyMatches,
                noCoordinateCount
            });
            if (hasPoint) {
                leafletMap.setView([candidate.lat, candidate.lon], 16);
                addressSearchMarker?.openPopup();
            }
        }

        async function buscarDireccionEnMapa() {
            if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.buscarDireccionEnMapa === 'function') {
                return window.MapManager.buscarDireccionEnMapa();
            }
            const query = document.getElementById('inputTicket').value.trim();
            const resBox = document.getElementById('addressResultBox');
            const radius = ADDRESS_SEARCH_RADIUS_METERS;
            const districtFilter = '';
            if (!resBox) return;

            if (!query) {
                showMapNotice('⚠️ Escribe una dirección, calle o referencia urbana.', 'error');
                return;
            }

            resBox.style.display = 'block';
            resBox.innerHTML = '🔎 Buscando ubicaciones, distritos y tickets...';
            addressSearchTicketKeys = null;
            addressPendingCandidates = [];
            clearAddressSearchVisuals();

            try {
                const coordenadas = parsearCoordenadas(query);
                if (coordenadas) {
                    applyAddressCandidate({
                        query,
                        radius,
                        districtFilter,
                        district: districtFilter || 'Coordenadas ingresadas',
                        label: `Coordenadas: ${coordenadas.lat}, ${coordenadas.lon}`,
                        streetKey: query,
                        lat: coordenadas.lat,
                        lon: coordenadas.lon,
                    });
                    return;
                }

                const resultados = [];
                const geocoderQueries = [query];
                for (let index = 0; index < geocoderQueries.length; index++) {
                    if (index > 0) await new Promise(resolve => setTimeout(resolve, 1100));
                    const params = new URLSearchParams({
                        format: 'jsonv2',
                        limit: '20',
                        countrycodes: 'pe',
                        addressdetails: '1',
                        q: `${geocoderQueries[index]}${districtFilter ? `, ${districtFilter}` : ''}, Lima, Perú`
                    });
                    const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, { headers: { 'Accept-Language': 'es' } });
                    if (!resp.ok) throw new Error('No se pudo consultar el servicio de mapas');
                    const entries = await resp.json();
                    resultados.push(...(Array.isArray(entries) ? entries : []));
                }
                const uniqueResults = [...new Map(resultados.map(result => [
                    result.osm_type && result.osm_id ? `${result.osm_type}:${result.osm_id}` : result.display_name,
                    result
                ])).values()];
                const candidates = buildAddressCandidates(query, uniqueResults, districtFilter);
                if (!candidates.length) throw new Error('No se encontró una ubicación utilizable para esa búsqueda.');
                if (candidates.length > 1) {
                    renderAddressCandidateChoices(candidates);
                    return;
                }
                applyAddressCandidate({ ...candidates[0], radius });
            } catch (err) {
                addressSearchTicketKeys = null;
                addressPendingCandidates = [];
                resBox.innerHTML = `<span class="address-result-notice address-result-notice--error">⚠️ ${escapeHtml(err.message)}</span>`;
            }
        }

        function filterMapMarkers(options = {}) {
            if (typeof window !== 'undefined' && window.MarkersManager && typeof window.MarkersManager.filterMapMarkers === 'function') {
                return window.MarkersManager.filterMapMarkers(options);
            }
            const searchType = document.getElementById("searchTypeMap") ? document.getElementById("searchTypeMap").value : "ticket";
            const query = document.getElementById("inputTicket").value.trim().toLowerCase();
            const getActiveMultiSelection = (ctrl) => (!ctrl || (typeof ctrl.isAllSelected === 'function' && ctrl.isAllSelected()))
                ? []
                : (typeof ctrl.getSelected === 'function' ? ctrl.getSelected() : []);
            const selDias = getActiveMultiSelection(mapCtrlDia);
            const selEsts = getActiveMultiSelection(mapCtrlEstado);
            const selEmps = getActiveMultiSelection(mapCtrlEmpresa);
            const selFallas = getActiveMultiSelection(mapCtrlFalla);
            const selDistritos = getActiveMultiSelection(mapCtrlDistrito);
            const selEstPluz = getActiveMultiSelection(mapCtrlEstadoPluz);
            const selTecPluz = getActiveMultiSelection(mapCtrlTecnicoPluz);
            const selEstContr = getActiveMultiSelection(mapCtrlEstadoContratista);
            const hasEstContrCtrl = Boolean(mapCtrlEstadoContratista);
            const selJcContr = getActiveMultiSelection(mapCtrlJcContratista);
            const hasJcContrCtrl = Boolean(mapCtrlJcContratista);
            const canEditContr = Boolean(
                typeof window !== 'undefined' &&
                window.ContractorSupervisionService &&
                typeof window.ContractorSupervisionService.canEditContractorSupervision === 'function' &&
                window.ContractorSupervisionService.canEditContractorSupervision()
            );
            const selCapasSed = mapCtrlCapaSed ? mapCtrlCapaSed.getSelected() : [];
            const chk7 = document.getElementById("chk7LlamadasMap");
            const only7Llamadas = chk7 ? chk7.checked : false;
            const chkSed = document.getElementById("chkReincSedMap");
            const onlyReincSed = chkSed ? chkSed.checked : false;
            const chkSum = document.getElementById("chkReincSuminMap");
            const onlyReincSum = chkSum ? chkSum.checked : false;
            const isAdmin = typeof isCurrentUserAdmin === 'function' ? isCurrentUserAdmin() : (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oms_user_role') === 'admin');
            const chkCrit = document.getElementById("chkCriticaMap");
            const onlyCritica = isAdmin && chkCrit ? chkCrit.checked : false;
            const chkImp = document.getElementById("chkImpSuminMap");
            const onlyImpSum = isAdmin && chkImp ? chkImp.checked : false;

            markersGroup.clearLayers();
            let count = 0;
            const visibleBounds = [];
            const bounds = visibleBounds;
            const visibleLocations = [];
            const markersToAdd = [];

            function matchesCurrentMapFilter(item) {
                let matchQuery = true;
                if (query && searchType === "ticket") {
                    // Para búsqueda de ticket/ODM: NO se ocultan los demás marcadores.
                    // Todos permanecen al 100% de opacidad en el mapa.
                    matchQuery = true;
                } else if (query && searchType === "sed") {
                    matchQuery = String(item.sed || '').toLowerCase().includes(query);
                } else if (query && searchType === "alimentador") {
                    matchQuery = String(item.alimentador || '').toLowerCase().includes(query);
                }

                const matchDia = matchesMultiSelection(item.dia, selDias);
                const matchEst = matchesMultiSelection(item.estado, selEsts);
                const matchEmp = matchesMultiSelection(item.empresa, selEmps);
                const matchFal = matchesMultiSelection(item.falla, selFallas);
                const matchDist = matchesMultiSelection(item.distrito, selDistritos);
                const isOca = typeof isCurrentUserOca === 'function' ? isCurrentUserOca() : (typeof sessionStorage !== 'undefined' && String(sessionStorage.getItem('oms_user_role') || '').trim().toLowerCase() === 'oca');
                const canViewEstadoPluz = isAdmin || isOca;
                const itemEstPluz = item.estado_pluz || (typeof getTicketPluzStatus === 'function' ? getTicketPluzStatus(item.ticket) : 'SIN REGISTRO');
                const matchEstPluz = !canViewEstadoPluz || !mapCtrlEstadoPluz || matchesMultiSelection(itemEstPluz, selEstPluz);
                const itemTecPluz = item.tecnico_pluz || (typeof getTicketPluzTechnician === 'function' ? getTicketPluzTechnician(item.ticket) : 'SIN TÉCNICO');
                const matchTecPluz = !isAdmin || !mapCtrlTecnicoPluz || matchesMultiSelection(itemTecPluz, selTecPluz);
                const itemEstContr = getTicketContractorStatusForMap(item.ticket);
                const matchEstContr = !canEditContr || !hasEstContrCtrl || matchesMultiSelection(itemEstContr, selEstContr);
                const itemJcContr = getTicketContractorJcForMap(item.ticket, item);
                const matchJcContr = !canEditContr || !hasJcContrCtrl || matchesMultiSelection(itemJcContr, selJcContr);
                const matchCapaSed = !isAdmin || !mapCtrlCapaSed || (typeof recordMatchesSedLayers === 'function' ? recordMatchesSedLayers(item, selCapasSed) : true);
                const numLlamadas = parseInt(item.llamadas || 0, 10) || 0;
                const matchLlamadas = !only7Llamadas || numLlamadas >= 7;
                const matchSed = !onlyReincSed || (item.sed_reincidente || item.sed_count > 2);
                const matchSum = !onlyReincSum || (item.suministro_reincidente || item.suministro_count >= 2);
                const isTopCrit = isAdmin && (typeof isTopCriticalSed === 'function' ? isTopCriticalSed(item.sed) : !!item.es_top_critica);
                const matchCrit = !onlyCritica || isTopCrit;
                const isImpSum = isAdmin && Boolean(item.es_suministro_importante || (typeof isSuministroImportante === 'function' && isSuministroImportante(item.suministro)));
                const matchImp = !onlyImpSum || isImpSum;

                return matchQuery && matchDia && matchEst && matchEmp && matchFal && matchDist && matchEstPluz && matchTecPluz && matchEstContr && matchJcContr && matchCapaSed && matchLlamadas && matchSed && matchSum && matchCrit && matchImp;
            }

            // Contar el total de incidencias que cumplen el filtro (incluyendo las no georreferenciadas / sin GPS)
            const allRecordsSource = (tdOmsRecords && tdOmsRecords.length > 0) ? tdOmsRecords : mapLocations;
            allRecordsSource.forEach(record => {
                if (matchesCurrentMapFilter(record)) {
                    count++;
                }
            });

            // Georreferenciar y dibujar en el mapa las incidencias con coordenadas válidas
            mapLocations.forEach(loc => {
                if (matchesCurrentMapFilter(loc)) {
                    if (markerMap.has(loc.ticket.toLowerCase())) {
                        const markerObj = markerMap.get(loc.ticket.toLowerCase()).marker;
                        markersToAdd.push(markerObj);
                        visibleBounds.push([loc.lat, loc.lon]);
                        visibleLocations.push(loc);
                    }
                }
            });

            if (markersToAdd.length > 0) {
                if (typeof markersGroup.addLayers === 'function') {
                    markersGroup.addLayers(markersToAdd);
                } else {
                    markersToAdd.forEach(m => markersGroup.addLayer(m));
                }
            }

            if (bounds.length > 0 && (!query || searchType !== "ticket")) {
                if (visibleBounds.length > 0 && (!window._mapInitialBoundsFitted || options.forceFitBounds === true)) {
                    leafletMap.fitBounds(visibleBounds, { padding: [50, 50], maxZoom: 16 });
                    window._mapInitialBoundsFitted = true;
                }
            }

            const topNavEl = document.getElementById("topNavCount");
            if (topNavEl) {
                const noGpsCount = count - visibleLocations.length;
                if (noGpsCount > 0) {
                    topNavEl.title = `Total: ${count} incidencias (${visibleLocations.length} en mapa, ${noGpsCount} sin coordenadas GPS)`;
                } else {
                    topNavEl.title = `Total: ${count} incidencias pendientes`;
                }
            }
            document.getElementById("topNavCount").innerText = count > 0 ? `🚨 ${count}` : '0';

            renderSedPerimeters(visibleLocations);

            if (window.ContractorMapBulkManager) {
                if (typeof window.ContractorMapBulkManager.syncContractorMapToolbarVisibility === 'function') {
                    window.ContractorMapBulkManager.syncContractorMapToolbarVisibility();
                }
                if (typeof window.ContractorMapBulkManager.refreshContractorLegendCounts === 'function') {
                    window.ContractorMapBulkManager.refreshContractorLegendCounts();
                }
            }

            if (typeof window !== 'undefined') {
                window.visibleMapLocations = visibleLocations;
                if (window.MapManager && typeof window.MapManager.updateCurrentDistrictHud === 'function') {
                    window.MapManager.updateCurrentDistrictHud(visibleLocations);
                }
            }
        }

        function renderSedPerimeters(locations) {
            if (typeof window !== 'undefined' && window.SedCloudsManager && typeof window.SedCloudsManager.renderSedPerimeters === 'function') {
                return window.SedCloudsManager.renderSedPerimeters(locations);
            }
            if (!sedPerimetersGroup) return;
            sedPerimetersGroup.clearLayers();
            sedCloudLayers = [];
            if (!showSedPerimeters) return;

            const sedGroups = new Map();
            (locations || []).forEach(loc => {
                const sedKey = String(loc.sed || '').trim().toUpperCase();
                if (!sedKey || sedKey === 'N/A' || isNaN(loc.lat) || isNaN(loc.lon)) return;
                if (!sedGroups.has(sedKey)) {
                    sedGroups.set(sedKey, {
                        sed: loc.sed,
                        es_critica: loc.es_sed_critica,
                        sed_reincidente: loc.sed_reincidente,
                        sed_count: loc.sed_count,
                        alimentador: loc.alimentador,
                        empresa: loc.empresa,
                        points: [],
                        tickets: []
                    });
                }
                const group = sedGroups.get(sedKey);
                group.points.push([loc.lat, loc.lon]);
                group.tickets.push(loc);
            });

            sedGroups.forEach((group) => {
                const pts = group.points;
                const count = pts.length;
                const currentSedKey = String(group.sed || '').trim().toUpperCase();
                if (count < 2) return;
                const isCritical = group.es_critica || group.sed_reincidente || group.sed_count > 2;
                const strokeColor = '#6d5bd0';
                const fillColor = '#8b7de3';
                const fillOpacity = 0.12;

                let layer = null;
                const shape = buildSedCloudShape(pts, { paddingMeters: 75 });
                const pathStyle = {
                    color: strokeColor,
                    fillColor,
                    fillOpacity,
                    weight: 3,
                    opacity: 0.9,
                    className: 'sed-perimeter-shape'
                };

                const popupContent = (typeof window !== 'undefined' && window.MapPopups && typeof window.MapPopups.renderSedPopup === 'function')
                    ? window.MapPopups.renderSedPopup({ ...group, strokeColor, count })
                    : `
                    <div class="oms-popup">
                        <div class="oms-popup__header" style="border-bottom-color: ${strokeColor};">
                            <h4 class="oms-popup__title" style="color: ${strokeColor};">
                                📐 Zona aproximada SED: ${escapeHtml(group.sed)}
                            </h4>
                        </div>
                        <b>Tickets activos:</b> ${count}<br>
                        <b>Alimentador:</b> ${escapeHtml(group.alimentador || 'N/A')}<br>
                        <b>Empresa:</b> ${escapeHtml(group.empresa || 'N/A')}<br>
                        ${isCritical ? `<div class="oms-popup__badge oms-popup__badge--critical">🚨 SED CRÍTICA / REINCIDENTE (${group.sed_count} fallas en 7D)</div>` : ''}
                        <div class="oms-popup__card">
                            <b>Tickets:</b>
                            <ul>
                                ${group.tickets.map(t => `<li>Ticket <b class="oms-popup__mono">${escapeHtml(t.ticket)}</b> - ${escapeHtml(t.falla)} (${escapeHtml(t.sla ? t.sla.label : '')})</li>`).join('')}
                            </ul>
                        </div>
                    </div>
                `;

                if (shape.kind === 'cloud') {
                    layer = L.polygon(shape.points, pathStyle);
                }

                if (layer) {
                    layer.bindTooltip(`SED ${escapeHtml(group.sed)} · ${count} fallas`, {
                        permanent: false,
                        direction: 'center',
                        className: 'sed-cloud-label',
                        opacity: 1
                    });
                    layer.bindPopup(popupContent, {
                        autoPanPaddingTopLeft: L.point(16, (typeof window !== 'undefined' && window.innerWidth <= 768) ? 132 : 196),
                        autoPanPaddingBottomRight: L.point(16, 84)
                    });
                    layer.on('popupopen', () => focusSedCloud(group.sed));
                    layer.on('popupclose', () => focusSedCloud(null));
                    layer.on('mouseover', function () {
                        const style = getSedCloudFocusStyle(currentSedKey === activeSedCloudKey, Boolean(activeSedCloudKey));
                        this.setStyle({ ...style, weight: 4, fillOpacity: Math.min(0.3, style.fillOpacity + 0.08) });
                    });
                    layer.on('mouseout', function () {
                        this.setStyle({ ...getSedCloudFocusStyle(currentSedKey === activeSedCloudKey, Boolean(activeSedCloudKey)), weight: 3 });
                    });
                    sedPerimetersGroup.addLayer(layer);
                    sedCloudLayers.push({ layer, count, sedKey: currentSedKey });
                }
            });
            syncSedCloudLabelVisibility();
        }

        function syncSedCloudLabelVisibility() {
            if (typeof window !== 'undefined' && window.SedCloudsManager && typeof window.SedCloudsManager.syncSedCloudLabelVisibility === 'function') {
                return window.SedCloudsManager.syncSedCloudLabelVisibility();
            }
            if (!leafletMap) return;
            const zoom = leafletMap.getZoom();
            sedCloudLayers.forEach(({ layer, count }) => {
                if (shouldPersistSedCloudLabel(count, zoom)) layer.openTooltip();
                else layer.closeTooltip();
            });
        }

        function focusSedCloud(sed) {
            if (typeof window !== 'undefined' && window.SedCloudsManager && typeof window.SedCloudsManager.focusSedCloud === 'function') {
                return window.SedCloudsManager.focusSedCloud(sed);
            }
            const selectedKey = String(sed || '').trim().toUpperCase();
            activeSedCloudKey = selectedKey;
            sedCloudLayers.forEach(({ layer, sedKey }) => {
                layer.setStyle(getSedCloudFocusStyle(sedKey === selectedKey, Boolean(selectedKey)));
            });
        }

        function toggleSedPerimeters() {
            if (typeof window !== 'undefined' && window.SedCloudsManager && typeof window.SedCloudsManager.toggleSedPerimeters === 'function') {
                return window.SedCloudsManager.toggleSedPerimeters();
            }
            showSedPerimeters = !showSedPerimeters;
            document.body.classList.toggle('sed-perimeters-active', showSedPerimeters);
            filterMapMarkers();
        }

        function setMapLegendExpanded(expanded, persist = true) {
            if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.setMapLegendExpanded === 'function') {
                return window.MapManager.setMapLegendExpanded(expanded, persist);
            }
            const legend = document.getElementById('mapEmojiLegend');
            const button = document.getElementById('btnToggleMapLegend');
            if (!legend || !button) return;
            legend.classList.toggle('is-collapsed', !expanded);
            button.setAttribute('aria-expanded', String(expanded));
            if (persist) localStorage.setItem('oms-map-legend-expanded', String(expanded));
        }

        function initMapLegend() {
            if (typeof window !== 'undefined' && window.MapManager && typeof window.MapManager.initMapLegend === 'function') {
                return window.MapManager.initMapLegend();
            }
            const button = document.getElementById('btnToggleMapLegend');
            if (!button) return;
            const saved = localStorage.getItem('oms-map-legend-expanded');
            const defaultExpanded = window.matchMedia('(min-width: 769px)').matches;
            setMapLegendExpanded(saved === null ? defaultExpanded : saved === 'true', false);
            button.addEventListener('click', () => {
                setMapLegendExpanded(button.getAttribute('aria-expanded') !== 'true');
            });
        }

        const searchTypeMapEl = document.getElementById("searchTypeMap");
        const inputTicketEl = document.getElementById("inputTicket");
        const resBox = document.getElementById("addressResultBox");
        const addressSearchOptionsEl = document.getElementById('addressSearchOptions');
        const btnAddressSearchEl = document.getElementById('btnAddressSearch');

        function updateAddressSearchUi() {
            const isAddress = searchTypeMapEl?.value === 'address';
            if (addressSearchOptionsEl) addressSearchOptionsEl.style.display = isAddress ? 'flex' : 'none';
            if (isAddress && inputTicketEl) {
                inputTicketEl.placeholder = 'Ej. Av. Faucett 200, Callao...';
            }
        }

        if (searchTypeMapEl && inputTicketEl) {
            const deferredMapTextFilter = debounceUi(filterMapMarkers, 120);
            const deferredExactTicketFocus = debounceUi(() => {
                if (searchTypeMapEl.value !== "ticket") return;
                const val = inputTicketEl.value.trim().toLowerCase();
                if (val.length >= 4) {
                    const exactMatch = (mapLocations || []).some(l => 
                        String(l.ticket || '').toLowerCase() === val || 
                        String(l.odm || '').toLowerCase() === val
                    );
                    if (exactMatch) {
                        focusTicketInMap(val, false);
                    }
                }
            }, 300);

            searchTypeMapEl.addEventListener("change", () => {
                const mode = searchTypeMapEl.value;
                addressSearchTicketKeys = null;
                addressPendingCandidates = [];
                clearAddressSearchVisuals();
                if (mode === "ticket") {
                    inputTicketEl.placeholder = "Buscar por Ticket o ODM...";
                    if (resBox) resBox.style.display = "none";
                } else if (mode === "sed") {
                    inputTicketEl.placeholder = "Buscar por SED (ej. 03033A)...";
                    if (resBox) resBox.style.display = "none";
                } else if (mode === "alimentador") {
                    inputTicketEl.placeholder = "Buscar por Alimentador (ej. MS-03)...";
                    if (resBox) resBox.style.display = "none";
                } else if (mode === "address") {
                    updateAddressSearchUi();
                }
                filterMapMarkers();
            });

            inputTicketEl.addEventListener("input", () => {
                if (searchTypeMapEl.value === "sed" || searchTypeMapEl.value === "alimentador") {
                    deferredMapTextFilter();
                } else if (searchTypeMapEl.value === "ticket") {
                    deferredExactTicketFocus();
                } else {
                    addressSearchTicketKeys = null;
                    addressPendingCandidates = [];
                    clearAddressSearchVisuals();
                    if (resBox) resBox.style.display = 'none';
                }
            });

            inputTicketEl.addEventListener("keyup", (e) => {
                if (e.key === "Enter") {
                    if (searchTypeMapEl.value === "address") {
                        if (inputTicketEl.value.trim().length >= 3) buscarDireccionEnMapa();
                    } else if (searchTypeMapEl.value === "ticket") {
                        focusTicketInMap(inputTicketEl.value.trim(), true);
                    } else if (searchTypeMapEl.value === "sed" || searchTypeMapEl.value === "alimentador") {
                        filterMapMarkers();
                    }
                }
            });
        }

        function updateMapFiltrosDropdownLabel() {
            const btn = document.getElementById("btnMapFiltros");
            const menu = document.getElementById("mapMultiFiltrosMenu");
            if (!btn || !menu) return;
            const checkboxes = menu.querySelectorAll('input[type="checkbox"]');
            let count = 0;
            checkboxes.forEach(chk => {
                const parentLabel = typeof chk.closest === 'function' ? chk.closest('label') : null;
                if (parentLabel && parentLabel.style && parentLabel.style.display === 'none') return;
                if (chk.checked) count++;
            });
            btn.textContent = count > 0 ? `Filtros (${count})` : 'Filtros';
            if (btn.classList) {
                btn.classList.toggle('multiselect-btn--active', count > 0);
            }
        }
        if (typeof window !== 'undefined') {
            window.updateMapFiltrosDropdownLabel = updateMapFiltrosDropdownLabel;
        }

        const btnMapFiltrosEl = document.getElementById("btnMapFiltros");
        const mapMultiFiltrosMenuEl = document.getElementById("mapMultiFiltrosMenu");
        if (btnMapFiltrosEl && mapMultiFiltrosMenuEl) {
            const syncMapFiltrosAria = (isOpen) => {
                btnMapFiltrosEl.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
                if (isOpen) {
                    btnMapFiltrosEl.setAttribute('aria-controls', 'mapMultiFiltrosMenu');
                } else if (typeof btnMapFiltrosEl.removeAttribute === 'function') {
                    btnMapFiltrosEl.removeAttribute('aria-controls');
                }
            };
            btnMapFiltrosEl.addEventListener("click", (e) => {
                e.stopPropagation();
                if (typeof closeSiblingMultiselectMenus === 'function') {
                    closeSiblingMultiselectMenus(mapMultiFiltrosMenuEl);
                } else {
                    document.querySelectorAll('.multiselect-dropdown-menu.show').forEach(openMenu => {
                        if (openMenu !== mapMultiFiltrosMenuEl && openMenu.classList) {
                            openMenu.classList.remove('show');
                        }
                    });
                }
                const isOpen = mapMultiFiltrosMenuEl.classList.toggle('show');
                syncMapFiltrosAria(isOpen);
            });
            mapMultiFiltrosMenuEl.addEventListener("click", (e) => {
                e.stopPropagation();
            });
            mapMultiFiltrosMenuEl.addEventListener("keydown", (e) => {
                if (e.key === 'Escape') {
                    mapMultiFiltrosMenuEl.classList.remove('show');
                    syncMapFiltrosAria(false);
                    if (typeof btnMapFiltrosEl.focus === 'function') btnMapFiltrosEl.focus();
                }
            });
        }

        const btnLimpiarEl = document.getElementById("btnLimpiar");
        if (btnLimpiarEl) {
            btnLimpiarEl.addEventListener("click", () => {
                if (inputTicketEl) inputTicketEl.value = "";
                if (resBox) resBox.style.display = "none";
                addressSearchTicketKeys = null;
                addressPendingCandidates = [];
                clearAddressSearchVisuals();
                const chk7Map = document.getElementById("chk7LlamadasMap");
                if (chk7Map) chk7Map.checked = false;
                const chkSedMap = document.getElementById("chkReincSedMap");
                if (chkSedMap) chkSedMap.checked = false;
                const chkSumMap = document.getElementById("chkReincSuminMap");
                if (chkSumMap) chkSumMap.checked = false;
                const chkCritMap = document.getElementById("chkCriticaMap");
                if (chkCritMap) chkCritMap.checked = false;
                const chkImpMap = document.getElementById("chkImpSuminMap");
                if (chkImpMap) chkImpMap.checked = false;

                if (mapCtrlDia) mapCtrlDia.reset();
                if (mapCtrlEstado) mapCtrlEstado.reset();
                if (mapCtrlEmpresa) mapCtrlEmpresa.reset();
                if (mapCtrlFalla) mapCtrlFalla.reset();
                if (mapCtrlDistrito) mapCtrlDistrito.reset();
                if (mapCtrlEstadoPluz) mapCtrlEstadoPluz.reset();
                if (mapCtrlTecnicoPluz) mapCtrlTecnicoPluz.reset();
                if (mapCtrlEstadoContratista) mapCtrlEstadoContratista.reset();
                if (mapCtrlJcContratista) mapCtrlJcContratista.reset();
                if (mapCtrlCapaSed) mapCtrlCapaSed.reset();
                updateMapFiltrosDropdownLabel();
                filterMapMarkers();
            });
        }

        const onMapExtraFilterChange = () => {
            updateMapFiltrosDropdownLabel();
            filterMapMarkers();
        };
        const chkMap7 = document.getElementById("chk7LlamadasMap");
        if (chkMap7) chkMap7.addEventListener("change", onMapExtraFilterChange);
        const chkMapSed = document.getElementById("chkReincSedMap");
        if (chkMapSed) chkMapSed.addEventListener("change", onMapExtraFilterChange);
        const chkMapSum = document.getElementById("chkReincSuminMap");
        if (chkMapSum) chkMapSum.addEventListener("change", onMapExtraFilterChange);
        const chkMapCrit = document.getElementById("chkCriticaMap");
        if (chkMapCrit) chkMapCrit.addEventListener("change", onMapExtraFilterChange);
        const chkMapImp = document.getElementById("chkImpSuminMap");
        if (chkMapImp) chkMapImp.addEventListener("change", onMapExtraFilterChange);
        updateMapFiltrosDropdownLabel();

        if (btnAddressSearchEl) btnAddressSearchEl.addEventListener('click', buscarDireccionEnMapa);
        if (typeof window !== 'undefined') window.addEventListener('resize', syncAddressResultPosition);
        updateAddressSearchUi();
