const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const tablesCss = fs.readFileSync(path.join(root, 'assets', 'css', '30-tables-modals.css'), 'utf8');
const drawersCss = fs.readFileSync(path.join(root, 'assets', 'css', '40-drawers-charts.css'), 'utf8');
const modernCss = fs.readFileSync(path.join(root, 'assets', 'css', '90-modern.css'), 'utf8');
const adminJs = fs.readFileSync(path.join(root, 'assets', 'js', '70-admin.js'), 'utf8');

function extractBlock(source, startMarker, endMarker) {
  const s = source.indexOf(startMarker);
  assert.notEqual(s, -1, `Falta marcador inicial: ${startMarker}`);
  const e = source.indexOf(endMarker, s);
  assert.notEqual(e, -1, `Falta marcador final: ${endMarker}`);
  return source.slice(s, e);
}

function findNonDisplayInlineStyles(snippet) {
  const matches = snippet.match(/\bstyle\s*=\s*"[^"]*"/gi) || [];
  return matches.filter(m => !/^style\s*=\s*"\s*display\s*:\s*none\s*;?\s*"$/i.test(m));
}

test('index.html: los 5 modales/drawers operativos no contienen estilos inline visuales ni Segoe UI', () => {
  const bulkAndSup = extractBlock(
    html,
    '<div id="bulkPluzModalOverlay"',
    '<!-- VISTA EXCLUSIVA PLUZ: REGISTRO DE LLAMADAS -->'
  );
  const sedPinAdmin = extractBlock(
    html,
    '<!-- MODAL PARA INGRESAR CONTRASEÑA MAESTRA / PIN DE CONFIGURACIÓN -->',
    '<script src="https://unpkg.com/leaflet'
  );

  const combined = bulkAndSup + '\n' + sedPinAdmin;
  assert.doesNotMatch(combined, /Segoe UI/i, 'No debe quedar Segoe UI en los modales de index.html');
  assert.deepEqual(
    findNonDisplayInlineStyles(bulkAndSup),
    [],
    'bulkPluzModalOverlay y supervisorModalOverlay no deben tener estilos inline fuera de display: none'
  );
  assert.deepEqual(
    findNonDisplayInlineStyles(sedPinAdmin),
    [],
    'sedLayersModalOverlay, configPinModalOverlay y configAdminModalOverlay no deben tener estilos inline fuera de display: none'
  );
});

test('30-tables-modals.css: define sistema .ops-modal-* sin transition: all, sin colores Tailwind y con motion/a11y', () => {
  const opsSection = extractBlock(
    tablesCss,
    '/* === SISTEMA UNIFICADO DE MODALES OPERATIVOS (.ops-modal-*) === */',
    '/* === FIN SISTEMA UNIFICADO DE MODALES OPERATIVOS === */'
  );

  assert.match(opsSection, /\.ops-modal-overlay\b/);
  assert.match(opsSection, /\.ops-modal-dialog\b/);
  assert.match(opsSection, /\.ops-btn-primary\b/);
  assert.match(opsSection, /\.bulk-pluz-textarea\b/);
  assert.match(opsSection, /\.sed-layers-grid\b/);
  assert.match(opsSection, /\.config-pin-card\b/);
  assert.match(opsSection, /\.admin-panel-card\b/);
  assert.doesNotMatch(opsSection, /transition\s*:\s*all\b/i);
  assert.doesNotMatch(opsSection, /#0284c7|#10b981|#059669|#16a34a|#2563eb|#1d4ed8/i);
  assert.match(opsSection, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/);
  assert.match(opsSection, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(opsSection, /transform:\s*scale\(0\.97\)/);
});

test('40-drawers-charts.css y 90-modern.css: drawer de supervisión respeta 2 columnas (width >= 1000px) y usa --ease-drawer', () => {
  assert.match(drawersCss, /#supervisorModalOverlay\.supervisor-slide-drawer/);
  assert.match(drawersCss, /var\(--ease-drawer\)/);
  assert.doesNotMatch(
    modernCss,
    /#supervisorModalOverlay\.supervisor-slide-drawer\s+\.tech-detail-dialog\s*\{[^}]*max-width:\s*600px\s*!important/s,
    '90-modern.css no debe aplastar el drawer de 2 columnas a 600px !important'
  );
});

test('70-admin.js: filas dinámicas y alertas usan clases semánticas sin colores Tailwind inline', () => {
  assert.match(adminJs, /admin-row-pluz/);
  assert.match(adminJs, /admin-contractor-chip/);
  assert.match(adminJs, /ops-alert--success/);
  assert.match(adminJs, /ops-alert--error/);
  assert.doesNotMatch(adminJs, /#16a34a|#ef4444|#fee2e2|#dcfce7/i);
});
