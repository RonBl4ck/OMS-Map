const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const layoutCss = fs.readFileSync(path.join(root, 'assets', 'css', '10-layout.css'), 'utf8');
const criticalJs = fs.readFileSync(path.join(root, 'assets', 'js', '35-critical-panel.js'), 'utf8');
const ModalA11y = require('../assets/js/utils/modalA11y.js');

function createFakeDomEnv() {
    const listeners = {};
    const allElements = [];

    function makeEl(tagName, id = '', opts = {}) {
        const attrs = { ...(opts.attrs || {}) };
        if (id) attrs.id = id;
        const children = [];
        const el = {
            tagName: tagName.toUpperCase(),
            id,
            disabled: Boolean(opts.disabled),
            isConnected: true,
            offsetParent: opts.hidden ? null : {},
            parentElement: null,
            children,
            style: { display: opts.display || '' },
            _focused: false,
            contains(other) {
                if (other === this) return true;
                return children.some((c) => c === other || (typeof c.contains === 'function' && c.contains(other)));
            },
            appendChild(child) {
                child.parentElement = this;
                children.push(child);
                return child;
            },
            hasAttribute(k) {
                return Object.prototype.hasOwnProperty.call(attrs, k);
            },
            getAttribute(k) {
                return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
            },
            setAttribute(k, v) {
                attrs[k] = String(v);
            },
            removeAttribute(k) {
                delete attrs[k];
            },
            closest(selector) {
                let cur = this;
                while (cur) {
                    if (selector.includes('[hidden]') && cur.hasAttribute('hidden')) return cur;
                    if (selector.includes('[inert]') && cur.hasAttribute('inert')) return cur;
                    if (selector.includes('[aria-hidden="true"]') && cur.getAttribute('aria-hidden') === 'true') return cur;
                    cur = cur.parentElement;
                }
                return null;
            },
            focus() {
                this._focused = true;
                doc.activeElement = this;
            },
            querySelectorAll(sel) {
                const matched = [];
                const walk = (node) => {
                    for (const child of node.children) {
                        if (sel.includes('data-modal-inert') && child.getAttribute('data-modal-inert') === 'true') {
                            matched.push(child);
                        } else if (sel.includes('button') && (child.tagName === 'BUTTON' || child.tagName === 'INPUT') && !child.disabled) {
                            matched.push(child);
                        }
                        walk(child);
                    }
                };
                walk(this);
                return matched;
            },
            querySelector(sel) {
                return this.querySelectorAll(sel)[0] || null;
            }
        };
        allElements.push(el);
        return el;
    }

    const body = makeEl('body');
    const doc = {
        body,
        activeElement: body,
        addEventListener(type, fn) {
            if (!listeners[type]) listeners[type] = [];
            listeners[type].push(fn);
        },
        dispatchKey(key, extra = {}) {
            let defaultPrevented = false;
            const ev = {
                key,
                shiftKey: Boolean(extra.shiftKey),
                preventDefault() { defaultPrevented = true; },
                stopPropagation() {},
                stopImmediatePropagation() {},
                get defaultPrevented() { return defaultPrevented; }
            };
            (listeners.keydown || []).forEach((fn) => fn(ev));
            return ev;
        },
        querySelectorAll(sel) {
            return body.querySelectorAll(sel);
        }
    };

    return { doc, body, makeEl };
}

test('AUD-001 y AUD-007: index.html define skip-link, landmarks (<header>, <nav>, <main>), un <h1> y <h2> en vistas', () => {
    assert.match(html, /<a\s+href="#mainContent"\s+class="skip-link">/);
    assert.match(html, /<header\s+class="top-navbar">/);
    assert.match(html, /<nav\s+class="navbar-center"\s+aria-label="[^"]+">/);
    assert.match(html, /<main\s+id="mainContent"\s+class="app-main"\s+tabindex="-1">/);
    assert.match(html, /<h1\s+id="shellMainHeading"\s+class="sr-only">/);
    assert.doesNotMatch(html, /<div\s+class="modal-header-title/i);
    assert.match(html, /<h2[^>]*class="modal-header-title/i);
});

test('AUD-002: domUtils.js y 00-core.js asignan aria-controls solo cuando el menú multi-select está abierto', () => {
    const domUtilsSrc = fs.readFileSync(path.join(root, 'assets', 'js', 'utils', 'domUtils.js'), 'utf8');
    assert.match(domUtilsSrc, /function syncMultiselectAria/);
    assert.match(domUtilsSrc, /btn\.removeAttribute\("aria-controls"\)/);
    // #btnMapFiltros no debe iniciar con aria-controls estático mientras el menú está oculto
    assert.doesNotMatch(html, /id="btnMapFiltros"[^>]*aria-controls=/);
});

test('AUD-003, AUD-008 y AUD-009: atributos ARIA, inert, labels y tamaños mínimos en HTML/CSS/JS', () => {
    assert.match(html, /id="pluz24hBody"[^>]*aria-hidden="true"[^>]*inert/);
    assert.match(html, /id="techDetailModalOverlay"[^>]*aria-hidden="true"[^>]*inert/);
    assert.match(html, /id="callDetailOverlay"[^>]*aria-hidden="true"[^>]*inert[^>]*role="dialog"[^>]*aria-modal="true"/);

    for (const closeId of [
        'btnCloseTechDetail',
        'btnCloseBulkPluzModal',
        'btnCloseSupervisorModal',
        'btnCloseContractorSupModal',
        'btnCloseContractorBulkModal',
        'btnCloseContractorExcelBulk',
        'btnCloseSedLayersModal'
    ]) {
        assert.match(html, new RegExp(`id="${closeId}"[^>]*aria-label="[^"]+"`));
    }

    assert.match(criticalJs, /id="criticalSedDrawer"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-hidden="true"[^>]*inert/);
    assert.match(criticalJs, /id="criticalExpandBtn"[^>]*aria-label="Expandir vista amplia"/);
    assert.match(layoutCss, /\.nav-icon-btn\s*\{[^}]*width:\s*34px;[^}]*min-width:\s*34px;[^}]*height:\s*34px;/s);
    assert.match(layoutCss, /\.btn-nav-primary\s*\{[^}]*min-height:\s*34px;/s);
    assert.match(layoutCss, /@media\s*\(max-width:\s*640px\)\s*\{\s*:root\s*\{\s*--shell-height:\s*123px;\s*\}/);
});

test('ModalA11y: gestiona focus trap Tab/Shift+Tab, inert de fondo, modales apilados, Esc y restauración de foco', () => {
    const { doc, body, makeEl } = createFakeDomEnv();
    const header = makeEl('header', 'topHeader');
    const main = makeEl('main', 'mainContent');
    const triggerBtn = makeEl('button', 'openTrigger');
    main.appendChild(triggerBtn);

    const modal1 = makeEl('div', 'modal1');
    const m1First = makeEl('input', 'm1First');
    const m1Last = makeEl('button', 'm1Last');
    modal1.appendChild(m1First);
    modal1.appendChild(m1Last);

    const modal2 = makeEl('div', 'modal2');
    const m2Only = makeEl('button', 'm2Only');
    modal2.appendChild(m2Only);

    body.appendChild(header);
    body.appendChild(main);
    body.appendChild(modal1);
    body.appendChild(modal2);

    const prevDocument = global.document;
    const prevGetComputedStyle = global.getComputedStyle;
    global.document = doc;
    global.getComputedStyle = (el) => ({ display: el.style.display || 'block', visibility: 'visible', position: 'static' });

    try {
        ModalA11y._resetForTests();
        triggerBtn.focus();

        let closed1 = false;
        ModalA11y.openModal(modal1, {
            initialFocus: m1First,
            onClose: () => {
                closed1 = true;
                ModalA11y.closeModal(modal1);
            }
        });

        assert.equal(modal1.getAttribute('role'), 'dialog');
        assert.equal(modal1.getAttribute('aria-modal'), 'true');
        assert.equal(doc.activeElement, m1First);
        assert.equal(header.hasAttribute('inert'), true);
        assert.equal(main.hasAttribute('inert'), true);
        assert.equal(modal1.hasAttribute('inert'), false);

        // Shift+Tab on first wraps to last
        const shiftTabEv = doc.dispatchKey('Tab', { shiftKey: true });
        assert.equal(shiftTabEv.defaultPrevented, true);
        assert.equal(doc.activeElement, m1Last);

        // Tab on last wraps to first
        const tabEv = doc.dispatchKey('Tab', { shiftKey: false });
        assert.equal(tabEv.defaultPrevented, true);
        assert.equal(doc.activeElement, m1First);

        // Stack modal2 over modal1: modal1 becomes inert
        ModalA11y.openModal(modal2, {
            initialFocus: m2Only,
            onClose: () => ModalA11y.closeModal(modal2)
        });
        assert.equal(doc.activeElement, m2Only);
        assert.equal(modal1.hasAttribute('inert'), true);
        assert.equal(modal2.hasAttribute('inert'), false);

        // Escape closes modal2 and restores focus to m1First (or trigger inside modal1)
        doc.dispatchKey('Escape');
        assert.equal(ModalA11y.getOpenModal(), modal1);
        assert.equal(modal1.hasAttribute('inert'), false);
        assert.equal(doc.activeElement, m1First);

        // Escape closes modal1, clears inert on header/main, restores focus to triggerBtn
        doc.dispatchKey('Escape');
        assert.equal(closed1, true);
        assert.equal(ModalA11y.hasOpenModal(), false);
        assert.equal(header.hasAttribute('inert'), false);
        assert.equal(main.hasAttribute('inert'), false);
        assert.equal(doc.activeElement, triggerBtn);

        // setHiddenInert syncs aria-hidden + inert
        const collapsible = makeEl('div', 'pluz24hBody');
        ModalA11y.setHiddenInert(collapsible, true);
        assert.equal(collapsible.getAttribute('aria-hidden'), 'true');
        assert.equal(collapsible.hasAttribute('inert'), true);
        ModalA11y.setHiddenInert(collapsible, false);
        assert.equal(collapsible.getAttribute('aria-hidden'), 'false');
        assert.equal(collapsible.hasAttribute('inert'), false);
    } finally {
        ModalA11y._resetForTests();
        global.document = prevDocument;
        global.getComputedStyle = prevGetComputedStyle;
    }
});

test('AUD-004, AUD-005 y base AUD-010: fuente única de tokens, herencia Leaflet y pares WCAG AA', () => {
    const tokensCss = fs.readFileSync(path.join(root, 'assets', 'css', '00-tokens.css'), 'utf8');
    const foundationCss = fs.readFileSync(path.join(root, 'assets', 'css', '00-foundation.css'), 'utf8');
    const leafletCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-map-leaflet.css'), 'utf8');
    const dashboardCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-dashboard.css'), 'utf8');
    const tablesCss = fs.readFileSync(path.join(root, 'assets', 'css', '30-tables-modals.css'), 'utf8');
    const drawersCss = fs.readFileSync(path.join(root, 'assets', 'css', '40-drawers-charts.css'), 'utf8');
    const techCss = fs.readFileSync(path.join(root, 'assets', 'css', '40-technicians.css'), 'utf8');

    // Base AUD-010: sin :root duplicado en 00-foundation.css, 00-tokens.css enlazado primero y Leaflet con --font-sans
    assert.doesNotMatch(foundationCss, /:root\s*\{/);
    const idxTokens = html.indexOf('assets/css/00-tokens.css?v=');
    const idxFoundation = html.indexOf('assets/css/00-foundation.css?v=');
    assert.ok(idxTokens !== -1 && idxFoundation !== -1 && idxTokens < idxFoundation);
    assert.match(leafletCss, /\.leaflet-container[\s\S]*?font-family:\s*var\(--font-sans\)/);

    // Tokens ajustados/añadidos en 00-tokens.css
    assert.match(tokensCss, /--ink-muted:\s*#546377/i);
    assert.match(tokensCss, /--pluz-green-hover:\s*#5b984e/i);
    assert.match(tokensCss, /--pluz-green-text:\s*#2f6b25/i);
    assert.match(tokensCss, /--plazo-warning-text:\s*#92400e/i);
    assert.match(tokensCss, /--plazo-overdue-bg:\s*#c81e2b/i);

    // AUD-004 y AUD-005: pares accesibles en layout, botones verdes, badges y estados
    assert.match(layoutCss, /\.external-app-btn:focus-visible\s*\{[^}]*background:\s*var\(--pluz-yellow\);[^}]*color:\s*var\(--pluz-dark\);/s);
    assert.match(layoutCss, /\.external-app-btn:hover\s*\{[^}]*background:\s*var\(--pluz-yellow\);[^}]*color:\s*var\(--pluz-dark\);/s);
    assert.match(drawersCss, /\.btn-export-table\s*\{[^}]*background:\s*var\(--pluz-green\);[^}]*color:\s*var\(--pluz-dark\);/s);
    assert.match(tablesCss, /\.ops-btn-success\s*\{[^}]*background:\s*var\(--pluz-green\);[^}]*color:\s*var\(--pluz-dark\);/s);
    assert.match(techCss, /\.nav-closed-badge,\s*\.subnav-closed-badge\s*\{[^}]*background:\s*var\(--pluz-green\);[^}]*color:\s*var\(--pluz-dark\);/s);
    assert.match(dashboardCss, /\.status-badge\.pendiente\s*\{\s*background:\s*var\(--plazo-overdue-bg\);\s*color:\s*#ffffff;/);
    assert.match(tablesCss, /#tdOmsTable\s+\.status-badge\.pendiente\s*\{\s*background:\s*var\(--plazo-overdue-bg\);\s*color:\s*#ffffff;/);
    assert.match(tablesCss, /\.sup-chip-btn\.active\[data-val="VENCIDO"\]\s*\{[^}]*background:\s*var\(--plazo-warning\);[^}]*color:\s*var\(--pluz-dark\);/s);
});
