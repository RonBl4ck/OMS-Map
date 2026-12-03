const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const layoutCss = fs.readFileSync(path.join(root, 'assets', 'css', '10-layout.css'), 'utf8');

function extractSection(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start !== -1 && end !== -1, `No se encontró el bloque ${startMarker} .. ${endMarker}`);
  return source.slice(start, end);
}

test('index.html no contiene atributos style inline ni Segoe UI en login, status y top-navbar', () => {
  const authAndNavbar = extractSection(
    html,
    '<!-- MODAL DE AUTENTICACIÓN / CANDADO PLUZ -->',
    '<!-- Buscador y Filtros Multi-Checkbox en el Mapa -->'
  );
  assert.doesNotMatch(authAndNavbar, /\sstyle\s*=/i, 'No debe haber atributos style="..." inline en login o top-navbar');
  assert.doesNotMatch(authAndNavbar, /Segoe UI/i, 'No debe haber referencias a Segoe UI');
});

test('10-layout.css define clases semánticas de login y elimina duplicación de navbar-nav-group', () => {
  assert.match(layoutCss, /\.auth-modal-overlay\s*\{/);
  assert.match(layoutCss, /\.auth-modal-card\s*\{/);
  assert.match(layoutCss, /\.auth-submit-btn\s*\{/);
  assert.match(layoutCss, /\.auth-error\s*\{/);

  const navGroupMatches = layoutCss.match(/\.navbar-nav-group\s*\{/g) || [];
  assert.equal(navGroupMatches.length, 1, 'No debe duplicarse .navbar-nav-group en 10-layout.css');
});

test('10-layout.css cumple reglas de motion Emil Kowalski y tokens PLUZ en navbar y appDataStatus', () => {
  assert.doesNotMatch(layoutCss, /transition\s*:\s*all\b/i, 'Prohibido transition: all');
  assert.match(layoutCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/, 'Los estados :hover deben ir envueltos en media query táctil-segura');
  assert.match(layoutCss, /font-variant-numeric:\s*tabular-nums/, 'KPIs de cabecera deben usar tabular-nums');
  assert.match(layoutCss, /app-data-spin\s+600ms\s+linear\s+infinite/, 'Spinner debe girar en 600ms linear infinite');
  assert.doesNotMatch(layoutCss, /#fecdd3|#9f1239|#d8e1ef/i, '#appDataStatus debe usar tokens PLUZ en lugar de hexadecimales hardcodeados');
});

test('10-layout.css preserva accesibilidad en móvil y reduced-motion con opacidad', () => {
  assert.match(layoutCss, /@media\s*\(max-width:\s*1024px\)/);
  assert.match(layoutCss, /@media\s*\(max-width:\s*640px\)/);
  assert.doesNotMatch(layoutCss, /font-size:\s*10\.5px/, 'Tabs móviles no deben bajar de 11px');
  assert.match(layoutCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});
