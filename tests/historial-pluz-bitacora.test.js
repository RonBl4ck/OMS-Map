const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

test('index.html incluye el switch Tickets ⇄ Bitácora SED, KPIs dinámicos, chips de falla y botón exportar inline', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');

    // Switch segmentado
    assert.match(html, /class="hp-mode-switch-bar"/);
    assert.match(html, /id="btnHpModeTickets"/);
    assert.match(html, /id="btnHpModeBitacora"/);
    assert.match(html, /id="hpModeTicketsCount"/);
    assert.match(html, /id="hpModeBitacoraCount"/);

    // IDs de labels KPI
    assert.match(html, /id="hpKpiLbl1"/);
    assert.match(html, /id="hpKpiLbl2"/);
    assert.match(html, /id="hpKpiLbl3"/);
    assert.match(html, /id="hpKpiLbl4"/);

    // Grupos de filtros y chips de bitácora
    assert.match(html, /id="hpTicketFilterGroup"/);
    assert.match(html, /id="hpBitacoraFilterGroup"/);
    assert.match(html, /data-bit-falla="ALL"/);
    assert.match(html, /data-bit-falla="SECCIONADOR"/);
    assert.match(html, /data-bit-falla="FUSIBLE"/);
    assert.match(html, /data-bit-falla="RED MONTADA"/);
    assert.match(html, /id="hpBitBadgeAll"/);
    assert.match(html, /id="hpBitBadgeSeccionador"/);
    assert.match(html, /id="hpBitBadgeFusible"/);
    assert.match(html, /id="hpBitBadgeRedMontada"/);

    // Barra de resultados y botón inline de exportación
    assert.match(html, /id="hpFilteredLabel"/);
    assert.match(html, /id="btnExportHistorialPluzInline"/);
});

test('30-tables-modals.css define estilos del switch, tarjetas agrupadas por SED y botón exportar inline con tipografía >= 11px', () => {
    const css = fs.readFileSync(path.join(root, 'assets', 'css', '30-tables-modals.css'), 'utf-8');

    assert.match(css, /\.hp-mode-switch-bar\b/);
    assert.match(css, /\.hp-mode-switch-btn\b/);
    assert.match(css, /\.hp-bit-card\b/);
    assert.match(css, /\.hp-bit-entry-row\b/);
    assert.match(css, /\.hp-btn-export-inline\b/);

    // Verificar que las descripciones en bitácora sean 12px y no haya fuentes < 11px en los nuevos estilos
    const bitSectionStart = css.indexOf('.hp-mode-switch-bar');
    assert.ok(bitSectionStart !== -1, 'Debe existir sección .hp-mode-switch-bar en 30-tables-modals.css');
    const bitSection = css.slice(bitSectionStart);
    const fontMatches = [...bitSection.matchAll(/font-size\s*:\s*([\d.]+)px/g)];
    assert.ok(fontMatches.length > 0, 'Los nuevos estilos deben declarar tamaños de fuente explícitos');
    for (const m of fontMatches) {
        const px = parseFloat(m[1]);
        assert.ok(px >= 11, `Tamaño de fuente ${px}px debe ser >= 11px en estilos de bitácora`);
    }
    assert.match(bitSection, /font-size\s*:\s*12px/, 'Las descripciones deben usar font-size: 12px');
});

function createMockElement(id, tag = 'div', attrs = {}) {
    const classes = new Set((attrs.className || '').split(/\s+/).filter(Boolean));
    const listeners = new Map();
    const attributes = new Map(Object.entries(attrs));

    const el = {
        id,
        tagName: tag.toUpperCase(),
        textContent: '',
        innerHTML: '',
        value: '',
        placeholder: '',
        style: {},
        classList: {
            add(...cls) { cls.forEach(c => classes.add(c)); },
            remove(...cls) { cls.forEach(c => classes.delete(c)); },
            toggle(c, force) {
                if (typeof force === 'boolean') {
                    if (force) classes.add(c); else classes.delete(c);
                    return force;
                }
                if (classes.has(c)) { classes.delete(c); return false; }
                classes.add(c); return true;
            },
            contains(c) { return classes.has(c); }
        },
        getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
        setAttribute(name, val) { attributes.set(name, String(val)); },
        addEventListener(evt, fn) {
            if (!listeners.has(evt)) listeners.set(evt, []);
            listeners.get(evt).push(fn);
        },
        dispatchEvent(evt) {
            const list = listeners.get(evt) || [];
            list.forEach(fn => fn({ target: el, stopPropagation() {} }));
        },
        focus() {}
    };
    return el;
}

function loadHistorialModule(options = {}) {
    const src = fs.readFileSync(path.join(root, 'assets', 'js', '45-historial-pluz.js'), 'utf-8');

    const elementsById = new Map();
    const register = (id, tag = 'div', attrs = {}) => {
        const el = createMockElement(id, tag, attrs);
        elementsById.set(id, el);
        return el;
    };

    const btnModeTickets = register('btnHpModeTickets', 'button', { 'data-mode': 'TICKETS', className: 'hp-mode-switch-btn active' });
    const btnModeBitacora = register('btnHpModeBitacora', 'button', { 'data-mode': 'BITACORA_SED', className: 'hp-mode-switch-btn' });
    register('hpModeTicketsCount', 'span');
    register('hpModeBitacoraCount', 'span');

    register('hpKpiLbl1', 'span');
    register('hpKpiLbl2', 'span');
    register('hpKpiLbl3', 'span');
    register('hpKpiLbl4', 'span');
    register('hpKpiTotalTickets', 'span');
    register('hpKpiTotalSeds', 'span');
    register('hpKpiTotalQuanticos', 'span');
    register('hpKpiTotalCriticos', 'span');

    register('hpBadgeCountAll', 'span');
    register('hpBadgeCountQuantico', 'span');
    register('hpBadgeCountCritico', 'span');

    register('hpBitBadgeAll', 'span');
    register('hpBitBadgeSeccionador', 'span');
    register('hpBitBadgeFusible', 'span');
    register('hpBitBadgeRedMontada', 'span');

    const inputSearch = register('inputFilterHistorialPluz', 'input');
    register('btnClearSearchInput', 'button');
    register('btnClearHistorialPluz', 'button');
    register('btnRemoveSedFilter', 'button');
    register('hpActiveSedContainer', 'div');
    register('hpActiveSedText', 'b');
    register('hpTicketFilterGroup', 'div');
    register('hpBitacoraFilterGroup', 'div');
    register('hpFilteredCount', 'b');
    register('hpFilteredLabel', 'span');
    register('btnToggleExpandAllHistorialPluz', 'button');
    register('hpToggleAllIcon', 'span');
    register('hpToggleAllLabel', 'span');
    register('btnExportHistorialPluzInline', 'button');
    register('btnExportHistorialPluz', 'button');
    register('historialPluzListContainer', 'div');

    const ticketChips = [
        createMockElement('', 'button', { 'data-val': 'ALL', className: 'hp-filter-chip active' }),
        createMockElement('', 'button', { 'data-val': 'QUANTICO', className: 'hp-filter-chip chip-quantico' }),
        createMockElement('', 'button', { 'data-val': 'CRITICO', className: 'hp-filter-chip chip-critico' })
    ];

    const bitacoraChips = [
        createMockElement('', 'button', { 'data-bit-falla': 'ALL', className: 'hp-bit-filter-chip active' }),
        createMockElement('', 'button', { 'data-bit-falla': 'SECCIONADOR', className: 'hp-bit-filter-chip' }),
        createMockElement('', 'button', { 'data-bit-falla': 'FUSIBLE', className: 'hp-bit-filter-chip' }),
        createMockElement('', 'button', { 'data-bit-falla': 'RED MONTADA', className: 'hp-bit-filter-chip' })
    ];

    const downloaded = [];
    const alerts = [];

    const mockBitacoraEntries = options.bitacoraEntries || [
        {
            fecha: '2026-11-30 18:10:00',
            sed: '00010S',
            alimentador: 'T-13',
            ticket: '26002',
            llave: 'L1',
            tipoFalla: 'SECCIONADOR, FUSIBLE',
            descripcion: 'Se cambió fusible quemado en salida norte',
            usuario: 'PLUZ_SUP'
        },
        {
            fecha: '2026-10-03 09:10:00',
            sed: '00010S',
            alimentador: 'T-13',
            ticket: '26001',
            llave: 'L1',
            tipoFalla: 'RED MONTADA',
            descripcion: 'Red montada por terceros en vano 3',
            usuario: 'PLUZ_OPER'
        },
        {
            fecha: '2026-11-28 14:20:00',
            sed: '04074A',
            alimentador: 'M-21',
            ticket: '26003',
            llave: 'L2',
            tipoFalla: 'FUSIBLE',
            descripcion: 'Operó fusible fase R por sobrecarga',
            usuario: 'PLUZ'
        },
        {
            fecha: '2026-11-25 11:05:00',
            sed: '09123B',
            alimentador: 'A-09',
            ticket: '26004',
            llave: 'L3',
            tipoFalla: 'SECCIONADOR',
            descripcion: 'Seccionador con falso contacto en bornera',
            usuario: 'PLUZ'
        }
    ];

    let bitacoraLoaded = options.bitacoraLoaded !== undefined ? options.bitacoraLoaded : true;
    let loadApiCalls = 0;

    function buildGroups(entries) {
        const bySed = new Map();
        for (const e of entries) {
            const sed = String(e.sed || '').trim().toUpperCase();
            if (!sed) continue;
            if (!bySed.has(sed)) {
                bySed.set(sed, { sed, alimentador: e.alimentador || '', count: 0, latest: e, entries: [], tiposFalla: [] });
            }
            const g = bySed.get(sed);
            g.entries.push(e);
            g.count = g.entries.length;
            const parts = String(e.tipoFalla || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
            parts.forEach(p => { if (!g.tiposFalla.includes(p)) g.tiposFalla.push(p); });
        }
        return Array.from(bySed.values());
    }

    const SedBitacoraService = {
        getAllSedBitacoraEntries: () => [...mockBitacoraEntries],
        getSedBitacoraGroupedBySed: () => buildGroups(mockBitacoraEntries),
        isSedBitacoraLoaded: () => bitacoraLoaded,
        loadSedBitacoraFromApi: async () => {
            loadApiCalls++;
            bitacoraLoaded = true;
            return [...mockBitacoraEntries];
        }
    };

    const supervisorRecordsMap = new Map([
        ['2699001', {
            latest: {
                ticket: '2699001',
                sed: '00010S',
                alimentador: 'T-13',
                empresa: 'COBRA',
                fecha: '2026-11-30 10:00:00',
                estadoOperativo: 'EN EJECUCION',
                estadoCritico: 'CRITICO',
                detalleOperativo: 'Cuadrilla en sitio',
                detalleCritico: 'Hospital cercano',
                usuario: 'PLUZ'
            },
            history: [{
                ticket: '2699001',
                sed: '00010S',
                alimentador: 'T-13',
                empresa: 'COBRA',
                fecha: '2026-11-30 10:00:00',
                estadoOperativo: 'EN EJECUCION',
                estadoCritico: 'CRITICO',
                detalleOperativo: 'Cuadrilla en sitio',
                detalleCritico: 'Hospital cercano',
                usuario: 'PLUZ'
            }]
        }],
        ['2699002', {
            latest: {
                ticket: '2699002',
                sed: '04074A',
                alimentador: 'M-21',
                empresa: 'DOMINION',
                fecha: '2026-11-29 10:00:00',
                estadoOperativo: 'EN CAMINO',
                estadoCritico: '',
                detalleOperativo: 'Ticket normal no critico',
                usuario: 'PLUZ'
            },
            history: []
        }]
    ]);

    const document = {
        readyState: 'complete',
        getElementById(id) { return elementsById.get(id) || null; },
        querySelectorAll(sel) {
            if (sel === '.hp-filter-chip') return ticketChips;
            if (sel === '.hp-bit-filter-chip') return bitacoraChips;
            if (sel === '.hp-mode-switch-btn') return [btnModeTickets, btnModeBitacora];
            return [];
        },
        addEventListener() {}
    };

    const windowObj = {};
    const ctx = {
        window: windowObj,
        document,
        Map,
        Set,
        Array,
        Object,
        String,
        Date,
        Promise,
        console,
        setTimeout,
        sessionStorage: { getItem: () => '*' },
        supervisorRecordsMap,
        SedBitacoraService,
        isCurrentUserAdmin: () => true,
        escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
        debounceUi: (fn) => fn,
        downloadExcel: (rows, filename) => { downloaded.push({ rows, filename }); },
        alert: (msg) => { alerts.push(msg); }
    };

    vm.createContext(ctx);
    vm.runInContext(src, ctx);

    return {
        window: windowObj,
        elementsById,
        bitacoraChips,
        ticketChips,
        inputSearch,
        downloaded,
        alerts,
        getLoadApiCalls: () => loadApiCalls
    };
}

test('45-historial-pluz.js soporta setHistorialPluzViewMode(BITACORA_SED), render agrupado por SED y auto-expansión <= 2', () => {
    const env = loadHistorialModule();

    assert.equal(typeof env.window.setHistorialPluzViewMode, 'function', 'Debe exponer setHistorialPluzViewMode en window');
    assert.equal(typeof env.window.toggleHistorialBitacoraCard, 'function', 'Debe exponer toggleHistorialBitacoraCard en window');

    // Render inicial en TICKETS: debe mostrar 1 ticket crítico (descarta normal) y actualizar ambos contadores del switch
    env.window.renderHistorialPluz();
    assert.equal(env.elementsById.get('hpModeTicketsCount').textContent, '1');
    assert.equal(env.elementsById.get('hpModeBitacoraCount').textContent, '4');

    // Cambiar a BITACORA_SED
    env.window.setHistorialPluzViewMode('BITACORA_SED');
    assert.equal(env.elementsById.get('btnHpModeBitacora').classList.contains('active'), true);
    assert.equal(env.elementsById.get('btnHpModeTickets').classList.contains('active'), false);
    assert.equal(env.elementsById.get('hpTicketFilterGroup').style.display, 'none');
    assert.notEqual(env.elementsById.get('hpBitacoraFilterGroup').style.display, 'none');
    assert.match(env.inputSearch.placeholder, /Llave|SED/i);

    // KPIs de Bitácora: 4 registros, 3 SEDs
    assert.equal(env.elementsById.get('hpKpiTotalTickets').textContent, '4');
    assert.equal(env.elementsById.get('hpKpiTotalSeds').textContent, '3');
    assert.match(env.elementsById.get('hpKpiLbl1').textContent, /Registros SED/i);
    assert.match(env.elementsById.get('hpKpiLbl2').textContent, /SEDs Documentadas/i);

    // 3 SEDs agrupadas => colapsadas por defecto (> 2)
    const htmlAll = env.elementsById.get('historialPluzListContainer').innerHTML;
    assert.match(htmlAll, /hp-bit-card/);
    assert.match(htmlAll, /00010S/);
    assert.match(htmlAll, /04074A/);
    assert.match(htmlAll, /09123B/);
    assert.doesNotMatch(htmlAll, /hp-card-collapse-wrapper expanded/);

    // Buscar por SED puntual ("00010S") -> <= 2 SEDs -> auto-expandida y muestra detalles de llave y falla
    env.inputSearch.value = '00010S';
    env.inputSearch.dispatchEvent('input');
    const htmlOne = env.elementsById.get('historialPluzListContainer').innerHTML;
    assert.match(htmlOne, /hp-card-collapse-wrapper expanded/);
    assert.match(htmlOne, /hp-bit-entry-row/);
    assert.match(htmlOne, /L1/);
    assert.match(htmlOne, /Se cambió fusible quemado en salida norte/);
    assert.doesNotMatch(htmlOne, /04074A/);

    // Al volver a TICKETS, conserva la búsqueda ("00010S") y muestra el ticket crítico de esa SED
    env.window.setHistorialPluzViewMode('TICKETS');
    assert.equal(env.inputSearch.value, '00010S');
    const htmlTickets = env.elementsById.get('historialPluzListContainer').innerHTML;
    assert.match(htmlTickets, /2699001/);
});

test('45-historial-pluz.js filtra por chip de falla, busca por Llave/Descripción y exporta Excel de Bitácora SED', () => {
    const env = loadHistorialModule();
    env.window.setHistorialPluzViewMode('BITACORA_SED');

    // Filtrar por chip RED MONTADA
    const chipRed = env.bitacoraChips.find(c => c.getAttribute('data-bit-falla') === 'RED MONTADA');
    chipRed.dispatchEvent('click');

    const htmlRed = env.elementsById.get('historialPluzListContainer').innerHTML;
    assert.match(htmlRed, /00010S/);
    assert.match(htmlRed, /Red montada por terceros/);
    assert.doesNotMatch(htmlRed, /04074A/);

    // Exportar Excel en modo BITACORA_SED debe exportar solo los registros filtrados en bitacora_sed_pluz_<ts>
    env.elementsById.get('btnExportHistorialPluzInline').dispatchEvent('click');
    assert.equal(env.downloaded.length, 1);
    assert.match(env.downloaded[0].filename, /^bitacora_sed_pluz_\d+$/);
    assert.equal(env.downloaded[0].rows.length, 1);
    assert.equal(env.downloaded[0].rows[0].SED, '00010S');
    assert.equal(env.downloaded[0].rows[0].Llave, 'L1');
    assert.equal(env.downloaded[0].rows[0].Tipo_Falla, 'RED MONTADA');
    assert.equal(env.downloaded[0].rows[0].Ticket, '26001');
    assert.equal(env.downloaded[0].rows[0].Alimentador, 'T-13');
    assert.equal(env.downloaded[0].rows[0].Usuario, 'PLUZ_OPER');
    assert.ok('Fecha_Hora' in env.downloaded[0].rows[0]);
    assert.ok('Descripcion' in env.downloaded[0].rows[0]);

    // Volver a TICKETS y exportar -> debe usar historial_supervision_pluz_<ts>
    env.window.setHistorialPluzViewMode('TICKETS');
    env.elementsById.get('btnExportHistorialPluzInline').dispatchEvent('click');
    assert.equal(env.downloaded.length, 2);
    assert.match(env.downloaded[1].filename, /^historial_supervision_pluz_\d+$/);
});

test('45-historial-pluz.js dispara loadSedBitacoraFromApi(false) si SedBitacoraService aún no cargó', async () => {
    const env = loadHistorialModule({ bitacoraLoaded: false });
    env.window.setHistorialPluzViewMode('BITACORA_SED');
    assert.equal(env.getLoadApiCalls(), 1);
});
