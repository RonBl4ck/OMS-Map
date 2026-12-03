const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dashboardCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-dashboard.css'), 'utf8');
const segDiaJs = fs.readFileSync(path.join(root, 'assets', 'js', '22-seguimiento-dia.js'), 'utf8');
const cerradosJs = fs.readFileSync(path.join(root, 'assets', 'js', '42-seguimiento-cerrados.js'), 'utf8');

function extractBalanceHtml(source) {
  const start = source.indexOf('<!-- VISTA DE PRODUCTIVIDAD Y BALANCE DIARIO -->');
  const end = source.indexOf('<!-- VISTA EXCLUSIVA PLUZ: CREACIÓN DE ÓRDENES -->', start);
  assert.ok(start !== -1 && end !== -1, 'Debe existir el bloque #seguimientoDiaOverlay');
  return source.slice(start, end);
}

test('index.html (#seguimientoDiaOverlay) sin estilos inline visuales ni doble scroll', () => {
  const section = extractBalanceHtml(html);
  const openDivs = (section.match(/<div\b/gi) || []).length;
  const closeDivs = (section.match(/<\/div>/gi) || []).length;
  assert.equal(openDivs, closeDivs, `Los <div> deben estar balanceados (open=${openDivs}, close=${closeDivs})`);

  const styleAttrs = section.match(/\sstyle="([^"]*)"/gi) || [];
  const disallowed = styleAttrs.filter(attr => !/^\sstyle="display:\s*none;?"$/i.test(attr));
  assert.deepEqual(disallowed, [], `Sin estilos inline visuales en #seguimientoDiaOverlay: ${disallowed.join(', ')}`);
  assert.match(section, /class="segdia-view-body"/, 'Debe usar .segdia-view-body en lugar de inline max-height/overflow');
});

test('20-dashboard.css contiene estilos .segdia-* con tokens PLUZ, tabular-nums y motion Emil Kowalski', () => {
  assert.doesNotMatch(dashboardCss, /Segoe UI/i, '20-dashboard.css no debe declarar Segoe UI');
  assert.doesNotMatch(dashboardCss, /transition\s*:\s*all\b/i, '20-dashboard.css no debe usar transition: all');
  assert.doesNotMatch(dashboardCss, /#10b981|#2563eb|#1d4ed8|#059669/i, 'No debe usar colores Tailwind fuera de tokens PLUZ');
  assert.match(dashboardCss, /\.segdia-view-body\s*\{/, 'Debe definir .segdia-view-body');
  assert.match(dashboardCss, /\.segdia-kpi-card::before\s*\{/, 'KPIs de Balance Diario deben alinearse a barra lateral de 4px');
  assert.match(dashboardCss, /\.segdia-kpi-val[\s\S]*?tabular-nums/, '.segdia-kpi-val debe usar tabular-nums');
  assert.match(dashboardCss, /#seguimientoDiaOverlay\s+\.subnav-closed-badge[\s\S]*?tabular-nums/, '#balanceSubnavBadge debe usar tabular-nums y token PLUZ');
  assert.match(dashboardCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/, 'Hovers deben estar encapsulados para pointer: fine');
  assert.match(dashboardCss, /@media\s*\(max-width:\s*1024px\)/, 'Debe incluir breakpoint <= 1024px');
  assert.match(dashboardCss, /@media\s*\(max-width:\s*640px\)/, 'Debe incluir breakpoint <= 640px');
});

test('22-seguimiento-dia.js elimina CSS-in-JS, Segoe UI, colores Tailwind y estilos inline en templates', () => {
  assert.doesNotMatch(segDiaJs, /Segoe UI/i, '22-seguimiento-dia.js no debe declarar Segoe UI ni en Chart.js');
  assert.doesNotMatch(segDiaJs, /#2563EB|#1D4ED8|#059669|#047857/i, 'Chart.js debe usar paleta oficial PLUZ');
  assert.doesNotMatch(segDiaJs, /document\.createElement\(['"]style['"]\)/, 'Estilos deben vivir en 20-dashboard.css, no inyectados por JS');
  const templateStyles = segDiaJs.match(/\sstyle="[^"]+"/gi) || [];
  assert.deepEqual(templateStyles, [], `Sin atributos style="..." en templates de 22-seguimiento-dia.js: ${templateStyles.slice(0, 5).join(', ')}`);
});

test('42-seguimiento-cerrados.js elimina estilos inline y soporta accesibilidad de notas y estado vacío', () => {
  const inlineStyles = cerradosJs.match(/\sstyle="[^"]+"/gi) || [];
  assert.deepEqual(inlineStyles, [], `Sin atributos style="..." en 42-seguimiento-cerrados.js: ${inlineStyles.join(', ')}`);
  assert.match(cerradosJs, /closed-empty-state/, 'Debe renderizar estado vacío estructurado .closed-empty-state');
  assert.match(cerradosJs, /closed-sort-icon/, 'Debe usar clases .closed-sort-icon en lugar de opacity inline');
  assert.match(cerradosJs, /role="button"\s+tabindex="0"/, 'La nota expandible debe ser accesible por teclado');
});
