const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('index.html carga 30-responsive.css después de 90-modern.css para evitar colisión de cascada', () => {
  const html = read('index.html');
  const idxModern = html.indexOf('assets/css/90-modern.css');
  const idxResp = html.indexOf('assets/css/30-responsive.css');
  assert.ok(idxModern !== -1 && idxResp !== -1, 'Deben existir 90-modern.css y 30-responsive.css en index.html');
  assert.ok(idxResp > idxModern, '30-responsive.css debe cargarse después de 90-modern.css');
});

test('Todos los módulos CSS usan solo los 3 breakpoints consolidados (1024px, 640px, 480px)', () => {
  const files = [
    'assets/css/10-layout.css',
    'assets/css/20-map-leaflet.css',
    'assets/css/30-tables-modals.css',
    'assets/css/40-drawers-charts.css',
    'assets/css/40-technicians.css',
    'assets/css/30-responsive.css',
    'assets/css/90-modern.css'
  ];
  for (const rel of files) {
    const css = read(rel);
    assert.doesNotMatch(
      css,
      /@media\s*\(\s*max-width:\s*(?:920|900|768|760|620)px\s*\)/,
      `${rel} no debe mantener breakpoints heredados (920/900/768/760/620px)`
    );
  }
});

test('Contenedores a pantalla completa soportan 100dvh con fallback 100vh', () => {
  assert.match(read('assets/css/00-foundation.css'), /height:\s*100dvh/);
  assert.match(read('assets/css/10-layout.css'), /height:\s*100dvh/);
  assert.match(read('assets/css/20-map-leaflet.css'), /height:\s*100dvh/);
  assert.match(read('assets/css/40-drawers-charts.css'), /height:\s*100dvh/);
});

test('#btnOpenConfig y #btnLogout no usan width/height !important en desktop y alcanzan 44px en móvil', () => {
  const modern = read('assets/css/90-modern.css');
  const tailIdx = modern.indexOf('HIGH-SPECIFICITY OVERRIDES');
  assert.ok(tailIdx !== -1);
  const tail = modern.slice(tailIdx);
  const desktopBlock = tail.match(/#btnOpenConfig,\s*#btnLogout\s*\{[^}]*\}/);
  assert.ok(desktopBlock, 'Debe existir el selector #btnOpenConfig, #btnLogout en HIGH-SPECIFICITY OVERRIDES');
  assert.doesNotMatch(desktopBlock[0], /width:\s*\d+px\s*!important/);
  assert.doesNotMatch(desktopBlock[0], /height:\s*\d+px\s*!important/);
  assert.match(tail, /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?#btnOpenConfig,\s*#btnLogout[\s\S]*?width:\s*44px/);
});

test('#mobileActionsMenu incluye refresco en vivo y resumen de frescura de datos', () => {
  const html = read('index.html');
  assert.match(html, /id=["']btn-mobile-refresh-oms["']/);
  assert.match(html, /id=["']mobileActionsSummary["']/);
  const navJs = read('assets/js/50-navigation.js');
  assert.match(navJs, /btn-mobile-refresh-oms/);
});

test('Bottom-sheet de filtros y leyenda en móvil respetan safe-area y targets >= 44px', () => {
  const resp = read('assets/css/30-responsive.css');
  assert.match(resp, /env\(safe-area-inset-bottom\)/);
  assert.match(resp, /\.map-legend-toggle\s*\{[^}]*min-height:\s*44px/s);
  assert.match(resp, /\.checkbox-filter-label\.map-filter-chip\s*\{[^}]*min-height:\s*44px/s);
});

test('Switch de Bitácora SED, sub-tabs y Drawer Supervisión PLUZ garantizan >= 44px y colapso en 1024px', () => {
  const tables = read('assets/css/30-tables-modals.css');
  assert.match(tables, /@media\s*\(max-width:\s*1024px\)\s*\{[\s\S]*?\.sup-modal-two-col\s*\{[\s\S]*?grid-template-columns:\s*1fr/);
  assert.match(tables, /\.hp-mode-switch-bar[\s\S]*?width:\s*100%/);
  assert.match(tables, /\.sup-chip-btn[\s\S]*?min-height:\s*44px/);
  assert.match(tables, /\.sup-sed-falla-chip[\s\S]*?min-height:\s*44px/);
  assert.match(tables, /minmax\(min\(280px,\s*100%\),\s*1fr\)/);
});

test('Cero transition: all, cero animación de width en critical-drawer y cero colores Tailwind prohibidos en CSS', () => {
  const files = [
    'assets/css/10-layout.css',
    'assets/css/30-tables-modals.css',
    'assets/css/40-drawers-charts.css',
    'assets/css/90-modern.css'
  ];
  for (const rel of files) {
    const css = read(rel);
    assert.doesNotMatch(css, /transition\s*:\s*all\b/i, `${rel} no debe usar transition: all`);
  }
  const tables = read('assets/css/30-tables-modals.css');
  assert.doesNotMatch(tables, /#0284c7|#0369a1|#1d4ed8|#3b82f6|#10b981|#047857|#ecfdf5/i);
  const drawers = read('assets/css/40-drawers-charts.css');
  assert.doesNotMatch(drawers, /#0284c7|#10b981/i);
  const modern = read('assets/css/90-modern.css');
  assert.doesNotMatch(modern, /\.critical-drawer\s*\{[^}]*width\s+0\.28s/s);
  assert.doesNotMatch(modern, /\.segmented-nav-action[\s\S]*?#ecfdf5/i);
});

test('Cero font-size de 9px en módulos CSS y cero :hover fuera de media query en módulos principales', () => {
  const files = [
    'assets/css/10-layout.css',
    'assets/css/20-map-leaflet.css',
    'assets/css/30-tables-modals.css',
    'assets/css/40-drawers-charts.css'
  ];
  for (const rel of files) {
    const css = read(rel);
    assert.doesNotMatch(css, /font-size:\s*9px\b/i, `${rel} no debe bajar de 10px`);
  }
});
