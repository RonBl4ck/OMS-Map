const test = require('node:test');
const assert = require('node:assert/strict');
const MapPopups = require('../assets/js/templates/mapPopups.js');

function makeSampleLoc(overrides = {}) {
    return {
        ticket: '2600300101',
        odm: '600400201',
        estado: 'PENDIENTE',
        empresa: 'ALFACO',
        falla: 'RED SUBTERRANEA',
        sed: '03032A',
        alimentador: 'CV-15',
        suministro: '1088920',
        llamadas: '3',
        fecha_inicio: '24/11/2026 12:31:39',
        direccion: 'AV. TUPAC AMARU 1450',
        distrito: 'CARABAYLLO',
        lat: -11.895417,
        lon: -77.021500,
        sla: { statusClass: 'sla-danger', elapsed: '14.5', maxHours: '12', label: 'Fuera de plazo (+2h 30m)' },
        es_suministro_importante: true,
        suministro_importante_titular: 'HOSPITAL NACIONAL',
        es_top_critica: true,
        sed_count: 5,
        ...overrides
    };
}

function makeMockContractorService(options = {}) {
    const records = options.records || new Map();
    const canEdit = options.canEdit !== undefined ? options.canEdit : true;
    const colorMode = options.colorMode !== undefined ? options.colorMode : true;

    return {
        canEditContractorSupervision: () => canEdit,
        isContractorMapColorModeEnabled: () => colorMode,
        getContractorDataForTicket: (ticket) => records.get(String(ticket || '').trim().toLowerCase()) || null,
        getContractorMapStatusCategory: (estado) => {
            const norm = String(estado || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
            if (norm === 'PENDIENTE') return 'pendiente';
            if (norm === 'EN CAMINO' || norm === 'EN EJECUCION') return 'encurso';
            if (norm === 'IMPEDIDO' || norm === 'DERIVADO') return 'alerta';
            if (norm === 'C. CAMPO' || norm === 'C.CAMPO' || norm === 'EJECUTADO') return 'cerrado';
            return '';
        }
    };
}

test('renderIncidentPopup muestra tarjeta contratista (vacía y poblada) y .popup-copy-btn para contratista habilitado', () => {
    const prevIsAdmin = globalThis.isCurrentUserAdmin;
    const prevSvc = globalThis.ContractorSupervisionService;
    const prevBadge = globalThis.getSupervisorBadgeClass;
    const prevSup = globalThis.getSupervisorDataForTicket;

    try {
        globalThis.isCurrentUserAdmin = () => false;
        globalThis.getSupervisorBadgeClass = (st) => `badge-${String(st || '').toLowerCase().replace(/\s+/g, '-')}`;
        globalThis.getSupervisorDataForTicket = () => ({
            latest: { estadoOperativo: 'EN EJECUCION', detalleOperativo: 'Nota secreta PLUZ', jefeCuadrilla: 'JC PLUZ' },
            history: []
        });

        const loc = makeSampleLoc();

        // 1) Estado vacío (sin seguimiento contratista aún)
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, records: new Map() });
        const emptyHtml = MapPopups.renderIncidentPopup(loc);

        assert.match(emptyHtml, /oms-popup__card--contractor-empty/);
        assert.match(emptyHtml, /Sin seguimiento registrado/);
        assert.match(emptyHtml, /✏️ Registrar Estado/);
        assert.match(emptyHtml, /openContractorSupModal\('2600300101'\)/);
        assert.match(emptyHtml, /class="popup-copy-btn"/);
        // No debe filtrar información exclusiva PLUZ
        assert.doesNotMatch(emptyHtml, /Supervisión PLUZ/);
        assert.doesNotMatch(emptyHtml, /Nota secreta PLUZ/);
        assert.doesNotMatch(emptyHtml, /HOSPITAL NACIONAL/);

        // 2) Estado poblado (con seguimiento contratista, JC asignado y teléfono)
        const records = new Map([
            ['2600300101', {
                latest: {
                    estado: 'EN EJECUCION',
                    tecnico: 'JUAN PEREZ',
                    tecnicoTelefono: '987654321',
                    descargo: 'Cuadrilla realizando empalme en cámara',
                    fecha: '24/11/2026 14:15'
                },
                history: [{ estado: 'EN EJECUCION' }, { estado: 'EN CAMINO' }]
            }]
        ]);
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, records });
        const filledHtml = MapPopups.renderIncidentPopup(loc);

        assert.match(filledHtml, /oms-popup__card--contractor"/);
        assert.match(filledHtml, /👷 Seguimiento Contratista/);
        assert.match(filledHtml, /sup-status-badge badge-en-ejecucion/);
        assert.match(filledHtml, /EN EJECUCION/);
        assert.match(filledHtml, /class="oms-popup__sup-line oms-popup__contractor-jc"/);
        assert.match(filledHtml, /<b>👷 JC Asignado:<\/b>/);
        assert.match(filledHtml, /<span class="oms-popup__contractor-jc-name">JUAN PEREZ<\/span>/);
        assert.match(filledHtml, /<span class="oms-popup__contractor-jc-phone">· 📞 987654321<\/span>/);
        assert.match(filledHtml, /<b>Descargo:<\/b> "Cuadrilla realizando empalme en cámara"/);
        assert.match(filledHtml, /🕒 24\/11\/2026 14:15/);
        assert.match(filledHtml, /openContractorSupModal\('2600300101'\)/);
        assert.match(filledHtml, /Historial \(2\) \/ ✏️ Actualizar/);
        assert.match(filledHtml, /class="popup-copy-btn"/);

        // 3) Estado poblado sin JC asignado -> muestra Sin asignar
        const unassignedRecords = new Map([
            ['2600300101', {
                latest: {
                    estado: 'PENDIENTE',
                    tecnico: '',
                    descargo: 'Esperando cuadrilla',
                    fecha: '24/11/2026 14:20'
                },
                history: [{ estado: 'PENDIENTE' }]
            }]
        ]);
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, records: unassignedRecords });
        const unassignedHtml = MapPopups.renderIncidentPopup(loc);

        assert.match(unassignedHtml, /class="oms-popup__sup-line oms-popup__contractor-jc is-unassigned"/);
        assert.match(unassignedHtml, /<b>👷 JC Asignado:<\/b> <span>Sin asignar<\/span>/);
    } finally {
        globalThis.isCurrentUserAdmin = prevIsAdmin;
        globalThis.ContractorSupervisionService = prevSvc;
        globalThis.getSupervisorBadgeClass = prevBadge;
        globalThis.getSupervisorDataForTicket = prevSup;
    }
});

test('renderIncidentPopup y copyIncidentSummary bloquean tarjeta y copia para contratista NO habilitado', async () => {
    const prevIsAdmin = globalThis.isCurrentUserAdmin;
    const prevSvc = globalThis.ContractorSupervisionService;
    const prevMarkerMap = globalThis.markerMap;
    const prevNavigator = globalThis.navigator;

    let copiedText = '';
    try {
        const loc = makeSampleLoc();
        globalThis.isCurrentUserAdmin = () => false;
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: false });
        globalThis.markerMap = new Map([['2600300101', { loc }]]);
        Object.defineProperty(globalThis, 'navigator', {
            configurable: true,
            value: { clipboard: { writeText: async (txt) => { copiedText = txt; } } }
        });

        const html = MapPopups.renderIncidentPopup(loc);
        assert.doesNotMatch(html, /oms-popup__card--contractor/);
        assert.doesNotMatch(html, /openContractorSupModal/);
        assert.doesNotMatch(html, /popup-copy-btn/);

        const copied = await MapPopups.copyIncidentSummary('2600300101');
        assert.equal(copied, false);
        assert.equal(copiedText, '');
    } finally {
        globalThis.isCurrentUserAdmin = prevIsAdmin;
        globalThis.ContractorSupervisionService = prevSvc;
        globalThis.markerMap = prevMarkerMap;
        if (prevNavigator === undefined) {
            delete globalThis.navigator;
        } else {
            Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
        }
    }
});

test('buildIncidentWhatsappSummary y copyIncidentSummary generan ficha contratista segura sin campos PLUZ', async () => {
    const prevIsAdmin = globalThis.isCurrentUserAdmin;
    const prevSvc = globalThis.ContractorSupervisionService;
    const prevSup = globalThis.getSupervisorDataForTicket;
    const prevMarkerMap = globalThis.markerMap;
    const prevNavigator = globalThis.navigator;

    let copiedText = '';
    try {
        const loc = makeSampleLoc();
        const records = new Map([
            ['2600300101', {
                latest: {
                    estado: 'EN CAMINO',
                    tecnico: 'LUIS TORRES',
                    descargo: 'En ruta',
                    fecha: '24/11/2026 13:10'
                },
                history: [{ estado: 'EN CAMINO' }]
            }]
        ]);

        globalThis.isCurrentUserAdmin = () => false;
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, records });
        globalThis.getSupervisorDataForTicket = () => ({
            latest: {
                estadoOperativo: 'EN EJECUCION',
                estadoCritico: 'CRITICO',
                detalleOperativo: 'Nota interna PLUZ',
                detalleCritico: 'Detalle critico PLUZ',
                finEstimado: '18:00',
                jefeCuadrilla: 'SUPERVISOR PLUZ'
            },
            history: []
        });
        globalThis.markerMap = new Map([['2600300101', { loc }]]);
        Object.defineProperty(globalThis, 'navigator', {
            configurable: true,
            value: { clipboard: { writeText: async (txt) => { copiedText = txt; } } }
        });

        const text = MapPopups.buildIncidentWhatsappSummary(loc);

        // Campos incluidos para contratista
        assert.match(text, /\*OMS 2600300101\* \| PENDIENTE/);
        assert.match(text, /⏱️ \*Plazo:\* 14\.5h \/ 12h — Fuera de plazo \(\+2h 30m\)/);
        assert.match(text, /• \*ODM:\* 600400201/);
        assert.match(text, /• \*Empresa:\* ALFACO/);
        assert.match(text, /• \*Falla:\* RED SUBTERRANEA/);
        assert.match(text, /• \*SED \/ Alim:\* 03032A \/ CV-15/);
        assert.match(text, /• \*Suministro:\* 1088920 \| \*Llamadas:\* 3/);
        assert.match(text, /• \*Inicio:\* 24\/11\/2026 12:31:39/);
        assert.match(text, /• \*Dirección:\* AV\. TUPAC AMARU 1450 - CARABAYLLO/);
        assert.match(text, /• \*Estado Contratista:\* EN CAMINO/);
        assert.match(text, /• \*Técnico \(JC\):\* LUIS TORRES/);
        assert.match(text, /📍 \*Coordenadas:\* 11°53'43\.5"S 77°01'17\.4"W/);
        assert.match(text, /🗺️ https:\/\/www\.google\.com\/maps\?q=-11\.895417,-77\.021500/);

        // Campos PLUZ estrictamente excluidos
        assert.doesNotMatch(text, /Suministro Importante/);
        assert.doesNotMatch(text, /HOSPITAL NACIONAL/);
        assert.doesNotMatch(text, /SED Crítica/);
        assert.doesNotMatch(text, /Supervisión PLUZ/);
        assert.doesNotMatch(text, /Detalle PLUZ/);
        assert.doesNotMatch(text, /Detalle Crítico/);
        assert.doesNotMatch(text, /Fin Estimado/);
        assert.doesNotMatch(text, /Jefe de cuadrilla/);
        assert.doesNotMatch(text, /SUPERVISOR PLUZ/);

        // copyIncidentSummary funciona para contratista habilitado y usa vista contratista
        const mockBtn = { textContent: '📋', dataset: {}, title: '' };
        const ok = await MapPopups.copyIncidentSummary('2600300101', mockBtn);
        assert.equal(ok, true);
        assert.equal(copiedText, text);
        assert.equal(mockBtn.textContent, '✅');
        if (mockBtn._copyResetTimer) clearTimeout(mockBtn._copyResetTimer);
    } finally {
        globalThis.isCurrentUserAdmin = prevIsAdmin;
        globalThis.ContractorSupervisionService = prevSvc;
        globalThis.getSupervisorDataForTicket = prevSup;
        globalThis.markerMap = prevMarkerMap;
        if (prevNavigator === undefined) {
            delete globalThis.navigator;
        } else {
            Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
        }
    }
});

test('renderIncidentIcon aplica colores contr-pin-*, respeta colorMode=false, deja sin registro en SLA y marca is-bulk-selected', () => {
    const prevIsAdmin = globalThis.isCurrentUserAdmin;
    const prevSvc = globalThis.ContractorSupervisionService;
    const prevBulkMgr = globalThis.ContractorMapBulkManager;

    try {
        globalThis.isCurrentUserAdmin = () => false;

        const cases = [
            { estado: 'PENDIENTE', expectedClass: 'contr-pin-pendiente', tecnico: 'JC UNO' },
            { estado: 'EN CAMINO', expectedClass: 'contr-pin-encurso', tecnico: 'JC DOS' },
            { estado: 'EN EJECUCION', expectedClass: 'contr-pin-encurso', tecnico: '' },
            { estado: 'IMPEDIDO', expectedClass: 'contr-pin-alerta', tecnico: 'JC TRES' },
            { estado: 'DERIVADO', expectedClass: 'contr-pin-alerta', tecnico: '' },
            { estado: 'C. CAMPO', expectedClass: 'contr-pin-cerrado', tecnico: 'JC CUATRO' },
            { estado: 'EJECUTADO', expectedClass: 'contr-pin-cerrado', tecnico: '' }
        ];

        for (const c of cases) {
            const loc = makeSampleLoc({ ticket: '2600300101' });
            const records = new Map([
                ['2600300101', { latest: { estado: c.estado, tecnico: c.tecnico }, history: [] }]
            ]);
            globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, colorMode: true, records });
            globalThis.ContractorMapBulkManager = { isTicketSelected: () => false };

            const iconHtml = MapPopups.renderIncidentIcon(loc);
            assert.match(iconHtml, new RegExp(`marker-sla-badge[^"]*\\b${c.expectedClass}\\b`));
            assert.match(iconHtml, new RegExp(`👷 ${c.estado.replace('.', '\\.')}`));
            if (c.tecnico) {
                assert.match(iconHtml, new RegExp(`👷 ${c.estado.replace('.', '\\.')} - ${c.tecnico}`));
            }
            assert.doesNotMatch(iconHtml, /is-bulk-selected/);
        }

        // Ticket sin seguimiento contratista -> solo SLA, sin contr-pin-*
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, colorMode: true, records: new Map() });
        const untrackedHtml = MapPopups.renderIncidentIcon(makeSampleLoc({ ticket: '2600999999' }));
        assert.match(untrackedHtml, /marker-sla-badge sla-danger/);
        assert.doesNotMatch(untrackedHtml, /contr-pin-/);

        // colorMode === false -> sin contr-pin-*, pero mantiene is-bulk-selected si está seleccionado
        const trackedRecords = new Map([
            ['2600300101', { latest: { estado: 'EN EJECUCION', tecnico: 'JC ACTIVO' }, history: [] }]
        ]);
        globalThis.ContractorSupervisionService = makeMockContractorService({ canEdit: true, colorMode: false, records: trackedRecords });
        globalThis.ContractorMapBulkManager = { isTicketSelected: (tk) => tk === '2600300101' };

        const noColorSelectedHtml = MapPopups.renderIncidentIcon(makeSampleLoc({ ticket: '2600300101' }));
        assert.doesNotMatch(noColorSelectedHtml, /contr-pin-/);
        assert.doesNotMatch(noColorSelectedHtml, /👷 EN EJECUCION/);
        assert.match(noColorSelectedHtml, /is-bulk-selected/);
    } finally {
        globalThis.isCurrentUserAdmin = prevIsAdmin;
        globalThis.ContractorSupervisionService = prevSvc;
        globalThis.ContractorMapBulkManager = prevBulkMgr;
    }
});
