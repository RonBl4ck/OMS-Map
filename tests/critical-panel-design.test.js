const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'assets', 'css', '40-drawers-charts.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets', 'js', '35-critical-panel.js'), 'utf8');

test('40-drawers-charts.css cumple DESIGN.md en .critical-drawer y .critical-toast-banner', () => {
  const start = css.indexOf('SED CRÍTICA: PANEL LATERAL');
  const end = css.indexOf('/* Micro-Toast Flotante */');
  assert.ok(start !== -1 && end > start, 'Debe existir sección de Critical Drawer y Toast');
  const section = css.slice(start, end);

  assert.doesNotMatch(section, /transition:\s*all\b/i, 'Prohibido transition: all en drawer crítico');
  assert.doesNotMatch(section, /#2563eb|#1d4ed8|#10b981|#ef4444/i, 'Prohibidos azules/verdes/rojos Tailwind fuera de paleta PLUZ');
  assert.doesNotMatch(section, /border-left:\s*5px\s+solid/i, 'Evitar antipatrón side-tab en critical-toast-banner');
  assert.doesNotMatch(section, /\.critical-drawer\s*\{[^}]*transition:[^;]*\bwidth\b/i, 'El drawer no debe animar layout width');
  assert.match(section, /var\(--ease-drawer\)/, 'El drawer debe usar --ease-drawer');
  assert.match(section, /var\(--ease-out\)/, 'El toast y controles deben usar --ease-out');
  assert.match(section, /font-variant-numeric:\s*tabular-nums/, 'Contadores y fechas deben usar tabular-nums');
  assert.match(section, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/, 'Hovers del drawer deben protegerse para táctil');
  assert.match(section, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'Debe respetar prefers-reduced-motion');
});

test('40-drawers-charts.css garantiza touch targets móviles en Critical Toast', () => {
  const mobileStart = css.indexOf('/* Mobile Critical Toast */');
  const mobileEnd = css.indexOf('/* --- PANEL DESPLEGABLE INLINE TICKETS +24H');
  assert.ok(mobileStart !== -1 && mobileEnd > mobileStart, 'Debe existir bloque responsive de Critical Toast');
  const mobileSection = css.slice(mobileStart, mobileEnd);

  assert.match(mobileSection, /\.critical-toast-btn-close\s*\{[^}]*min-height:\s*44px/i, 'Botón cerrar toast en móvil debe tener min-height: 44px');
  assert.match(mobileSection, /\.critical-toast-btn-close\s*\{[^}]*min-width:\s*44px/i, 'Botón cerrar toast en móvil debe tener min-width: 44px');
  assert.match(mobileSection, /\.critical-toast-btn-action\s*\{[^}]*min-height:\s*44px/i, 'Botón acción toast en móvil debe tener min-height: 44px');
});

test('35-critical-panel.js usa paleta PLUZ en Chart.js y no inyecta #0284c7/#ef4444 en leyenda', () => {
  assert.doesNotMatch(js, /backgroundColor:\s*'#0284c7'/, 'Chart ejecutados debe usar --pluz-blue (#3c5a9f), no color Dominion');
  assert.doesNotMatch(js, /backgroundColor:\s*'#ef4444'/, 'Chart pendientes debe usar --plazo-overdue (#e63946)');
  assert.doesNotMatch(js, /style="background:#0284c7;"/i, 'Leyenda ejecutados no debe usar #0284c7');
  assert.doesNotMatch(js, /style="background:#ef4444;"/i, 'Leyenda pendientes no debe usar #ef4444');
  assert.match(js, /#3c5a9f/i, 'Chart ejecutados debe usar #3c5a9f');
  assert.match(js, /#2e4885/i, 'Chart hover ejecutados debe usar #2e4885');
  assert.match(js, /#e63946/i, 'Chart pendientes debe usar #e63946');
  assert.match(js, /#c82333/i, 'Chart hover pendientes debe usar #c82333');
  assert.match(js, /backgroundColor:\s*'#111c38'/, 'Tooltip de Chart.js debe usar --pluz-dark (#111c38)');
});

test('35-critical-panel.js usa clases semánticas y cierre rápido en toast', () => {
  assert.match(js, /class="insight-subtext"/, 'Insights debe usar .insight-subtext en lugar de inline 10px');
  assert.match(js, /class="critical-date-cell"/, 'Tabla de eventos debe usar .critical-date-cell');
  assert.match(js, /class="critical-key-multi"/, 'Tabla de eventos debe usar .critical-key-multi');
  assert.match(js, /class="critical-obs-cell"/, 'Tabla de eventos debe usar .critical-obs-cell');
  assert.match(js, /class="oms-popup critical-hist-popup"/, 'Popup de SED sin falla activa debe usar .oms-popup');
  assert.doesNotMatch(js, /font-family:'Inter',sans-serif/, 'Popup no debe inyectar font-family inline');
  assert.match(js, /closeCriticalToast[\s\S]*?160\s*\)/, 'closeCriticalToast debe cerrar con timeout de 160ms');
});
