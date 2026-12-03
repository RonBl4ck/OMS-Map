'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dashboardCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-dashboard.css'), 'utf8');
const coJs = fs.readFileSync(path.join(root, 'assets', 'js', '23-creacion-ordenes.js'), 'utf8');

function extractCoCss(source) {
    const marker = '/* CREACIÓN DE ÓRDENES (.co-*) */';
    const start = source.indexOf(marker);
    assert.ok(start !== -1, '20-dashboard.css debe contener el bloque /* CREACIÓN DE ÓRDENES (.co-*) */');
    return source.slice(start);
}

test('20-dashboard.css cumple estándar PLUZ y define el bloque completo .co-*', () => {
    assert.doesNotMatch(dashboardCss, /Segoe UI/i, '20-dashboard.css no debe declarar Segoe UI');
    assert.doesNotMatch(dashboardCss, /transition\s*:\s*all\b/i, '20-dashboard.css no debe usar transition: all');
    assert.doesNotMatch(dashboardCss, /#10b981|#2563eb|#1d4ed8/i, '20-dashboard.css no debe usar colores Tailwind arbitrarios');

    const coCss = extractCoCss(dashboardCss);

    assert.match(coCss, /\.co-view-body\s*\{/, 'Debe definir .co-view-body');
    assert.match(coCss, /\.co-kpi-card::before\s*\{[\s\S]*?width:\s*4px;/, 'KPIs deben usar barra lateral izquierda de 4px con ::before');
    assert.match(coCss, /\.co-table\s+thead\s+tr\s*\{[\s\S]*?background:\s*var\(--pluz-dark\)/, '.co-table thead tr debe usar var(--pluz-dark)');
    assert.match(coCss, /\.co-btn-export\s*\{[\s\S]*?background:\s*var\(--pluz-green\)/, '.co-btn-export debe usar var(--pluz-green)');
    assert.match(coCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/, 'Hovers de .co-* deben ir encapsulados en @media (hover: hover) and (pointer: fine)');
    assert.match(coCss, /@media\s*\(max-width:\s*1024px\)/, 'Debe incluir breakpoint <= 1024px');
    assert.match(coCss, /@media\s*\(max-width:\s*640px\)/, 'Debe incluir breakpoint <= 640px');
    assert.match(coCss, /@media\s*\(max-width:\s*480px\)/, 'Debe incluir breakpoint <= 480px');
    assert.match(coCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.co-/, 'Debe incluir @media (prefers-reduced-motion: reduce) para .co-*');
});

test('23-creacion-ordenes.js elimina CSS-in-JS y estilos inline estructurales', () => {
    assert.doesNotMatch(coJs, /document\.createElement\(\s*['"]style['"]\s*\)/, 'No debe inyectar estilos con document.createElement("style")');
    assert.doesNotMatch(coJs, /function\s+injectStyles\b/, 'Debe eliminar injectStyles()');
    assert.doesNotMatch(coJs, /\bSTYLE_ID\b/, 'Debe eliminar constante STYLE_ID');

    const styleAttrs = coJs.match(/\sstyle="([^"]*)"/gi) || [];
    const allowedDynamic = /^\sstyle="(?:width:\$\{[^}]+\}%(?:;background:\$\{[^}]+\})?|background:\$\{[^}]+\})"$/;
    const disallowed = styleAttrs.filter((attr) => !allowedDynamic.test(attr));
    assert.deepEqual(
        disallowed,
        [],
        `No deben quedar atributos style="..." estructurales en 23-creacion-ordenes.js: ${disallowed.join(', ')}`
    );
});

test('23-creacion-ordenes.js usa .co-btn-export, accesibilidad de teclado y cero terminología prohibida', () => {
    assert.match(coJs, /class="co-btn co-btn-export"\s+id="coExportCsv"/, 'Botón Exportar CSV debe usar .co-btn-export');
    assert.match(coJs, /class="co-clickable[^"]*"[^>]*tabindex="0"/, 'Filas clickeables deben incluir tabindex="0"');
    assert.match(coJs, /data-ticket="\$\{escapeHtml\(r\.ticket\)\}"[^>]*aria-expanded=|aria-expanded="[^"]*"[^>]*data-ticket="\$\{escapeHtml\(r\.ticket\)\}"/, 'Filas expandibles de ticket deben incluir aria-expanded=');

    const forbidden = new RegExp('\\b' + 'S' + 'LA\\b', 'i');
    assert.equal(forbidden.test(coJs), false, 'No debe contener terminología prohibida en 23-creacion-ordenes.js');
});

test('index.html (#creacionOrdenesOverlay): cabecera unificada sin #btnCloseCreacionOrdenes, sin estilos inline y con .co-view-body', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const start = html.indexOf('<!-- VISTA EXCLUSIVA PLUZ: CREACIÓN DE ÓRDENES -->');
    const end = html.indexOf('<!-- VISTA EXCLUSIVA PLUZ: SEGUIMIENTO DE CIERRES POR TÉCNICO -->', start);
    assert.ok(start !== -1 && end !== -1, 'Debe existir el bloque #creacionOrdenesOverlay');
    const section = html.slice(start, end);

    const openDivs = (section.match(/<div\b/gi) || []).length;
    const closeDivs = (section.match(/<\/div>/gi) || []).length;
    assert.equal(openDivs, closeDivs, `Los <div> deben estar balanceados (open=${openDivs}, close=${closeDivs})`);

    const styleAttrs = section.match(/\sstyle="([^"]*)"/gi) || [];
    const disallowed = styleAttrs.filter((attr) => !/^\sstyle="display:\s*none;?"$/i.test(attr));
    assert.deepEqual(disallowed, [], `Sin estilos inline visuales en #creacionOrdenesOverlay: ${disallowed.join(', ')}`);
    assert.doesNotMatch(section, /id="btnCloseCreacionOrdenes"/, 'Cabecera unificada no debe incluir #btnCloseCreacionOrdenes');
    assert.match(section, /class="co-view-body"/, 'Debe usar .co-view-body para evitar doble scroll');
});
