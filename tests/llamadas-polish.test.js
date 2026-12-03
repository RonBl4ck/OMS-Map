const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const drawersCss = fs.readFileSync(path.join(root, 'assets', 'css', '40-drawers-charts.css'), 'utf8');
const tablesCss = fs.readFileSync(path.join(root, 'assets', 'css', '30-tables-modals.css'), 'utf8');
const callsJs = fs.readFileSync(path.join(root, 'assets', 'js', '30-llamadas.js'), 'utf8');

function sliceSection(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('40-drawers-charts.css: KPIS DE LLAMADAS usa tokens PLUZ, Flat-By-Default y tipografía >= 11px', () => {
  const kpiBlock = sliceSection(
    drawersCss,
    '/* KPIS DE LLAMADAS */',
    '/* KPIS HISTORIAL DE SUPERVISIÓN */'
  );

  for (const hex of ['#397eae', '#e5a621', '#e64c5f']) {
    assert.doesNotMatch(
      kpiBlock,
      new RegExp(hex, 'i'),
      `No debe existir el color hardcoded ${hex} en KPIS DE LLAMADAS`
    );
  }

  assert.doesNotMatch(kpiBlock, /font-size:\s*(?:9|10)(?:\.\d+)?px\b/i, 'No debe usar font-size de 9px o 10px');
  assert.match(kpiBlock, /box-shadow:\s*none\s*;/i, 'Debe aplicar box-shadow: none (Flat-By-Default)');
  assert.match(kpiBlock, /font-variant-numeric:\s*tabular-nums\s*;/i, 'Debe aplicar tabular-nums');
});

test('30-tables-modals.css: sección de llamadas usa tokens PLUZ, >= 11px, motion y clases semánticas', () => {
  const callsBlock = sliceSection(
    tablesCss,
    '/* --- SECCIÓN Y TABLA DE LLAMADAS --- */',
    'ESTILOS DE SUPERVISIÓN PLUZ'
  );

  for (const hex of ['#2563eb', '#ef4444', '#e64c5f', '#eff6ff', '#fffbeb']) {
    assert.doesNotMatch(
      callsBlock,
      new RegExp(hex, 'i'),
      `No debe existir el color hardcoded/Tailwind ${hex} en la sección de llamadas`
    );
  }

  assert.doesNotMatch(
    callsBlock,
    /font-size:\s*(?:9|10(?:\.5)?)(?:px)\b/i,
    'No debe usar font-size < 11px (9px, 10px, 10.5px) en la sección de llamadas'
  );

  assert.match(callsBlock, /var\(--ease-drawer\)/, 'El drawer de detalle debe usar var(--ease-drawer)');
  assert.match(callsBlock, /\.calls-sort-icon--active\b/, 'Debe definir .calls-sort-icon--active');
  assert.match(callsBlock, /\.call-detail-summary-top\b/, 'Debe definir .call-detail-summary-top');
  assert.match(callsBlock, /\.call-detail-action-wrap\b/, 'Debe definir .call-detail-action-wrap');
  assert.match(callsBlock, /\.call-detail-ticket-meta\b/, 'Debe definir .call-detail-ticket-meta');
  assert.match(
    callsBlock,
    /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/,
    'Debe proteger estados :hover con @media (hover: hover) and (pointer: fine)'
  );
  assert.match(
    callsBlock,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
    'Debe incluir @media (prefers-reduced-motion: reduce)'
  );
});

test('30-llamadas.js: sin estilos inline, usa clases semánticas y closeCallDetail con 220ms', () => {
  assert.doesNotMatch(callsJs, /\bstyle\s*=\s*["'][^"']*["']/i, 'No debe contener atributos style="..." inline');
  assert.match(callsJs, /calls-sort-icon--active/, 'Debe usar la clase calls-sort-icon--active');
  assert.match(callsJs, /call-detail-summary-top/, 'Debe usar la clase call-detail-summary-top');
  assert.match(callsJs, /call-detail-action-wrap/, 'Debe usar la clase call-detail-action-wrap');
  assert.match(callsJs, /call-detail-ticket-meta/, 'Debe usar la clase call-detail-ticket-meta');
  assert.match(
    callsJs,
    /function\s+closeCallDetail\s*\(\)[\s\S]*?setTimeout\s*\([\s\S]*?,\s*220\s*\)/,
    'closeCallDetail debe usar setTimeout(..., 220)'
  );
});

test('index.html (#llamadasModalOverlay): sin estilos inline visuales en thead y usa .calls-th-sortable / .calls-sort-icon', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const section = sliceSection(
    html,
    '<!-- VISTA EXCLUSIVA PLUZ: REGISTRO DE LLAMADAS -->',
    '<!-- MODAL GESTIÓN DE CAPAS DE SEDS (EXCLUSIVO PLUZ) -->'
  );
  const styleAttrs = section.match(/\sstyle="([^"]*)"/gi) || [];
  const disallowed = styleAttrs.filter((attr) => !/^\sstyle="display:\s*none;?"$/i.test(attr));
  assert.deepEqual(disallowed, [], `Sin estilos inline visuales en #llamadasModalOverlay/#callDetailOverlay: ${disallowed.join(', ')}`);
  assert.match(section, /class="calls-th-sortable"/, 'Cabeceras de tabla deben usar .calls-th-sortable');
  assert.match(section, /class="calls-sort-icon"/, 'Íconos de ordenamiento deben usar .calls-sort-icon');
});
