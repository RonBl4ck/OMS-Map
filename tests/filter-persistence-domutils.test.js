const test = require('node:test');
const assert = require('node:assert/strict');

function createMockElement(tagName) {
    const listeners = {};
    const attributes = {};
    const classes = new Set();
    let _innerHTML = '';
    const el = {
        tagName: String(tagName).toUpperCase(),
        id: '',
        className: '',
        type: '',
        value: '',
        placeholder: '',
        checked: false,
        get innerHTML() { return _innerHTML; },
        set innerHTML(val) {
            _innerHTML = String(val);
            if (_innerHTML === '') el.children = [];
        },
        innerText: '',
        style: {},
        children: [],
        attributes,
        listeners,
        classList: {
            add: (...cls) => cls.forEach(c => classes.add(c)),
            remove: (...cls) => cls.forEach(c => classes.delete(c)),
            toggle: (c) => {
                if (classes.has(c)) {
                    classes.delete(c);
                    return false;
                }
                classes.add(c);
                return true;
            },
            contains: (c) => classes.has(c)
        },
        setAttribute: (name, value) => {
            attributes[name] = String(value);
        },
        getAttribute: (name) => attributes[name],
        appendChild: (child) => {
            el.children.push(child);
            return child;
        },
        addEventListener: (event, handler) => {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(handler);
        },
        dispatchEvent: (event) => {
            const handlers = listeners[event.type] || [];
            handlers.forEach(fn => fn(event));
        },
        focus: () => {}
    };
    return el;
}

function setupMockDocument(containerIds = ['testMultiSelect']) {
    const containers = {};
    containerIds.forEach(id => {
        const el = createMockElement('div');
        el.id = id;
        containers[id] = el;
    });

    global.document = {
        getElementById: (id) => containers[id] || null,
        createElement: (tag) => createMockElement(tag),
        createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
        querySelectorAll: () => []
    };

    return containers;
}

test('DomUtils.initMultiSelect: setOptions conserva intendedSelectedVals cuando isAllSelectedState === false', () => {
    setupMockDocument(['filterTipo']);
    const domUtils = require('../assets/js/utils/domUtils.js');

    const ctrl = domUtils.initMultiSelect(
        'filterTipo',
        'Tipo',
        ['CABLE', 'FUSIBLE', 'POSTE'],
        () => {}
    );

    ctrl.setSelected(['FUSIBLE'], false);
    assert.deepEqual(ctrl.getSelected(), ['FUSIBLE']);
    assert.equal(ctrl.isAllSelected(), false);

    // Al cambiar opciones a un subconjunto sin FUSIBLE, getSelected queda vacío
    ctrl.setOptions(['CABLE', 'POSTE']);
    assert.deepEqual(ctrl.getSelected(), []);
    assert.equal(ctrl.isAllSelected(), false);

    // Al volver a incluir FUSIBLE en las opciones disponibles, se restaura automáticamente
    ctrl.setOptions(['CABLE', 'FUSIBLE', 'POSTE']);
    assert.deepEqual(ctrl.getSelected(), ['FUSIBLE']);
});

test('DomUtils.initMultiSelect: setOptions selecciona todas las opciones nuevas cuando isAllSelectedState === true', () => {
    setupMockDocument(['filterTipoAll']);
    const domUtils = require('../assets/js/utils/domUtils.js');

    const ctrl = domUtils.initMultiSelect(
        'filterTipoAll',
        'Tipo',
        ['CABLE', 'POSTE'],
        () => {}
    );

    assert.equal(ctrl.isAllSelected(), true);
    assert.deepEqual(ctrl.getSelected(), ['CABLE', 'POSTE']);

    ctrl.setOptions(['CABLE', 'FUSIBLE', 'POSTE']);
    assert.equal(ctrl.isAllSelected(), true);
    assert.deepEqual(ctrl.getSelected(), ['CABLE', 'FUSIBLE', 'POSTE']);
});

test('DomUtils.initMultiSelect: setSelected([], false) pone isAllSelected en false y limpia intendedSelectedVals', () => {
    setupMockDocument(['filterTipoEmpty']);
    const domUtils = require('../assets/js/utils/domUtils.js');

    const ctrl = domUtils.initMultiSelect(
        'filterTipoEmpty',
        'Tipo',
        ['CABLE', 'FUSIBLE', 'POSTE'],
        () => {}
    );

    ctrl.setSelected([], false);
    assert.equal(ctrl.isAllSelected(), false);
    assert.deepEqual(ctrl.getSelected(), []);

    // setOptions posterior debe mantener []
    ctrl.setOptions(['CABLE', 'FUSIBLE', 'POSTE', 'TRAFO']);
    assert.equal(ctrl.isAllSelected(), false);
    assert.deepEqual(ctrl.getSelected(), []);
});

function findByClass(rootEl, cls) {
    if (!rootEl || !Array.isArray(rootEl.children)) return null;
    for (const child of rootEl.children) {
        if (child && typeof child.className === 'string' && child.className.split(/\s+/).includes(cls)) {
            return child;
        }
        const nested = findByClass(child, cls);
        if (nested) return nested;
    }
    return null;
}

test('DomUtils.initMultiSelect: searchable crea buscador, filtra sin tildes/case-insensitive sin perder selecciones ocultas y reset restaura', () => {
    const containers = setupMockDocument(['mapMultiTecnicoPluz']);
    const domUtils = require('../assets/js/utils/domUtils.js');
    const changes = [];

    const ctrl = domUtils.initMultiSelect(
        'mapMultiTecnicoPluz',
        'Técnico',
        ['CARLOS MENDOZA', 'PEDRO RAMOS', 'JOSÉ ÁLVAREZ'],
        (sel) => changes.push(sel),
        v => v,
        { searchable: true, searchPlaceholder: 'Buscar técnico...' }
    );

    const container = containers.mapMultiTecnicoPluz;
    const menu = findByClass(container, 'multiselect-dropdown-menu');
    const searchBox = findByClass(menu, 'multiselect-search-box');
    const searchInput = findByClass(menu, 'multiselect-search-input');

    assert.ok(searchBox, 'Debe crear .multiselect-search-box');
    assert.ok(searchInput, 'Debe crear .multiselect-search-input');
    assert.equal(searchInput.type, 'search');
    assert.equal(searchInput.placeholder, 'Buscar técnico...');

    // optionList es el último div hijo de menu
    const optionList = menu.children[menu.children.length - 1];
    assert.equal(optionList.children.length, 3);

    // Filtrar por "ramos" (case-insensitive)
    searchInput.value = 'ramos';
    searchInput.dispatchEvent({ type: 'input' });

    const visibleAfterRamos = optionList.children.filter(item => item.style.display !== 'none');
    assert.equal(visibleAfterRamos.length, 1);
    assert.equal(visibleAfterRamos[0].children[0].value, 'PEDRO RAMOS');
    // Las selecciones ocultas siguen intactas
    assert.deepEqual(ctrl.getSelected(), ['CARLOS MENDOZA', 'JOSÉ ÁLVAREZ', 'PEDRO RAMOS']);

    // Filtrar con tildes / sin tildes ("alvarez" debe encontrar "JOSÉ ÁLVAREZ")
    searchInput.value = 'alvarez';
    searchInput.dispatchEvent({ type: 'input' });
    const visibleAfterAlvarez = optionList.children.filter(item => item.style.display !== 'none');
    assert.equal(visibleAfterAlvarez.length, 1);
    assert.equal(visibleAfterAlvarez[0].children[0].value, 'JOSÉ ÁLVAREZ');

    // reset() limpia el buscador y vuelve a mostrar todas las opciones
    ctrl.reset();
    assert.equal(searchInput.value, '');
    const visibleAfterReset = optionList.children.filter(item => item.style.display !== 'none');
    assert.equal(visibleAfterReset.length, 3);
});

test('DomUtils.initMultiSelect: searchable (Seleccionar todos) actúa sobre visibles cuando hay búsqueda y sobre todas cuando está vacío', () => {
    const containers = setupMockDocument(['mapMultiTecAll']);
    const domUtils = require('../assets/js/utils/domUtils.js');

    const ctrl = domUtils.initMultiSelect(
        'mapMultiTecAll',
        'Técnico',
        ['CARLOS MENDOZA', 'PEDRO RAMOS', 'LUIS RAMOS'],
        () => {},
        v => v,
        { searchable: true }
    );

    const container = containers.mapMultiTecAll;
    const btn = container.children[0];
    const menu = findByClass(container, 'multiselect-dropdown-menu');
    const searchInput = findByClass(menu, 'multiselect-search-input');
    const allItem = menu.children.find(c => c.className === 'multiselect-item');
    const allCb = allItem.children[0];

    // Buscar "ramos" -> visibles: LUIS RAMOS, PEDRO RAMOS (CARLOS MENDOZA oculto pero seleccionado)
    searchInput.value = 'ramos';
    searchInput.dispatchEvent({ type: 'input' });

    // Desmarcar "(Seleccionar todos)" solo desmarca los visibles (LUIS RAMOS y PEDRO RAMOS)
    allCb.checked = false;
    allCb.dispatchEvent({ type: 'change' });

    assert.deepEqual(ctrl.getSelected(), ['CARLOS MENDOZA']);
    assert.equal(ctrl.isAllSelected(), false);
    assert.equal(btn.innerText, 'Técnico: CARLOS MENDOZA');

    // Volver a marcar "(Seleccionar todos)" con filtro activo selecciona los visibles de nuevo -> todos seleccionados
    allCb.checked = true;
    allCb.dispatchEvent({ type: 'change' });
    assert.equal(ctrl.getSelected().length, 3);
    assert.equal(ctrl.isAllSelected(), true);
    assert.equal(btn.innerText, 'Técnico: Todos (3)');

    // Con búsqueda vacía, desmarcar "(Seleccionar todos)" desmarca todas
    searchInput.value = '';
    searchInput.dispatchEvent({ type: 'input' });
    allCb.checked = false;
    allCb.dispatchEvent({ type: 'change' });
    assert.deepEqual(ctrl.getSelected(), []);
    assert.equal(ctrl.isAllSelected(), false);
});

test('DomUtils.initMultiSelect: Escape en buscador con texto limpia sin cerrar menú; Escape vacío cierra el menú', () => {
    const containers = setupMockDocument(['mapMultiTecEsc']);
    const domUtils = require('../assets/js/utils/domUtils.js');

    domUtils.initMultiSelect(
        'mapMultiTecEsc',
        'Técnico',
        ['CARLOS MENDOZA', 'PEDRO RAMOS'],
        () => {},
        v => v,
        { searchable: true }
    );

    const container = containers.mapMultiTecEsc;
    const btn = container.children[0];
    const menu = findByClass(container, 'multiselect-dropdown-menu');
    const searchInput = findByClass(menu, 'multiselect-search-input');
    const optionList = menu.children[menu.children.length - 1];

    // Abrir menú
    btn.dispatchEvent({ type: 'click', stopPropagation: () => {} });
    assert.equal(menu.classList.contains('show'), true);

    // Escribir búsqueda
    searchInput.value = 'ramos';
    searchInput.dispatchEvent({ type: 'input' });
    assert.equal(optionList.children.filter(i => i.style.display !== 'none').length, 1);

    // 1er Escape con texto: limpia texto, restaura opciones y NO cierra menú (stopPropagation)
    let stopped1 = false;
    const escEvent1 = { type: 'keydown', key: 'Escape', stopPropagation: () => { stopped1 = true; } };
    searchInput.dispatchEvent(escEvent1);
    if (!stopped1) menu.dispatchEvent(escEvent1);

    assert.equal(stopped1, true);
    assert.equal(searchInput.value, '');
    assert.equal(optionList.children.filter(i => i.style.display !== 'none').length, 2);
    assert.equal(menu.classList.contains('show'), true);

    // 2do Escape con input vacío: deja propagar y cierra menú
    let stopped2 = false;
    const escEvent2 = { type: 'keydown', key: 'Escape', stopPropagation: () => { stopped2 = true; } };
    searchInput.dispatchEvent(escEvent2);
    if (!stopped2) menu.dispatchEvent(escEvent2);

    assert.equal(stopped2, false);
    assert.equal(menu.classList.contains('show'), false);
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
});
