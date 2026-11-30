const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dashboardCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-dashboard.css'), 'utf8');
const tablesCss = fs.readFileSync(path.join(root, 'assets', 'css', '30-tables-modals.css'), 'utf8');
const drawersCss = fs.readFileSync(path.join(root, 'assets', 'css', '40-drawers-charts.css'), 'utf8');
const modernCss = fs.readFileSync(path.join(root, 'assets', 'css', '90-modern.css'), 'utf8');
const dashboardJs = fs.readFileSync(path.join(root, 'assets', 'js', '20-dashboard.js'), 'utf8');
const matrixJs = fs.readFileSync(path.join(root, 'assets', 'js', 'components', 'pluz24hMatrix.js'), 'utf8');

function extractTdOmsHtml(source) {
  const start = source.indexOf('<!-- VISTA PESTAÑA COMPLETA DE INDICADORES TD OMS -->');
  const end = source.indexOf('<!-- VISTA DE PRODUCTIVIDAD Y BALANCE DIARIO -->', start);
  assert.ok(start !== -1 && end !== -1, 'Debe existir el bloque #tdOmsModalOverlay');
  return source.slice(start, end);
}

test('index.html (#tdOmsModalOverlay) tiene etiquetas div balanceadas y sin estilos inline visuales', () => {
  const section = extractTdOmsHtml(html);
  const openDivs = (section.match(/<div\b/gi) || []).length;
  const closeDivs = (section.match(/<\/div>/gi) || []).length;
  assert.equal(openDivs, closeDivs, `Los <div> deben estar balanceados (open=${openDivs}, close=${closeDivs})`);

  // Permitir únicamente style="display: none;" para visibilidad inicial controlada por JS de rol
  const styleAttrs = section.match(/\sstyle="([^"]*)"/gi) || [];
  const disallowedStyles = styleAttrs.filter(attr => !/^\sstyle="display:\s*none;?"$/i.test(attr));
  assert.deepEqual(disallowedStyles, [], `No debe haber estilos inline visuales en #tdOmsModalOverlay: ${disallowedStyles.join(', ')}`);
});

test('20-dashboard.css y pluz24hMatrix.js no contienen Segoe UI y usan tokens PLUZ + tabular-nums', () => {
  assert.doesNotMatch(dashboardCss, /Segoe UI/i, '20-dashboard.css no debe declarar Segoe UI');
  assert.doesNotMatch(matrixJs, /Segoe UI/i, 'pluz24hMatrix.js no debe declarar Segoe UI');
  assert.match(dashboardCss, /\.kpi-num[\s\S]*?tabular-nums/, '.kpi-num debe usar tabular-nums');
  assert.match(dashboardCss, /\.kpi-sub[\s\S]*?tabular-nums/, '.kpi-sub debe usar tabular-nums');
  assert.match(dashboardCss, /\.td-filter-chip/, 'Debe existir clase semántica .td-filter-chip');
  assert.match(dashboardCss, /:has\(input:checked\)/, 'Chips de filtro deben encender color semántico solo cuando están activos');
});

test('40-drawers-charts.css y 90-modern.css cumplen motion Emil Kowalski y no duplican .pluz24h-card', () => {
  assert.doesNotMatch(drawersCss, /transition\s*:\s*all\b/i, '40-drawers-charts.css no debe usar transition: all');
  assert.doesNotMatch(modernCss, /\.segmented-nav-btn\s*\{[^}]*transition\s*:\s*all\b/s, '.segmented-nav-btn no debe usar transition: all');

  const pluzCardDefs = modernCss.match(/\.pluz24h-card\s*\{/g) || [];
  assert.equal(pluzCardDefs.length, 1, '90-modern.css no debe duplicar la definición de .pluz24h-card');
  assert.match(drawersCss, /\.pluz24h-collapse-inner[\s\S]*?opacity/, 'El acordeón .pluz24h-collapse-inner debe transicionar opacidad');
});

test('30-tables-modals.css y 20-dashboard.js restauran hover real, tabular-nums y eliminan pulse-overdue infinito', () => {
  assert.doesNotMatch(tablesCss, /animation:\s*pulse-overdue/i, 'No debe haber animación infinita de box-shadow en .sup-eta-tag.overdue');
  assert.match(tablesCss, /#tdOmsTable[\s\S]*?tabular-nums/, '#tdOmsTable debe aplicar tabular-nums');
  assert.doesNotMatch(tablesCss, /#tdOmsTable th,\s*#tdOmsTable td\s*\{[^}]*font-size:\s*10px/s, '#tdOmsTable en móvil no debe bajar de 11px');
  assert.doesNotMatch(dashboardJs, /<tr class="\$\{rowClass\}" style="background:/, 'renderTdOmsTable no debe poner background inline en <tr> que rompa :hover');
});

test('Opción 1: #tdOmsTable usa cabeceras compactas, wrap en Falla y contenedor ancho en desktop', () => {
  const section = extractTdOmsHtml(html);
  for (const [fullLabel, shortLabel] of [
    ['Hora de Inicio', 'Inicio'],
    ['Llamadas', 'Llam.'],
    ['Alimentador', 'Alim.'],
    ['Afectación', 'Afect.'],
    ['Estado (PLUZ)', 'Est. PLUZ'],
    ['Criticidad (PLUZ)', 'Criticidad']
  ]) {
    assert.match(
      section,
      new RegExp(`data-label="${fullLabel.replace(/[()]/g, '\\$&')}"[^>]*data-short-label="${shortLabel.replace(/\./g, '\\.')}"`),
      `Debe definir data-short-label="${shortLabel}" junto a data-label="${fullLabel}"`
    );
  }
  assert.match(dashboardJs, /getAttribute\(["']data-short-label["']\)/, 'updateTableSortHeaderIcons debe respetar data-short-label al ordenar');
  assert.match(dashboardJs, /class="td-cell-falla"/, 'renderTdOmsTable debe aplicar .td-cell-falla para wrap controlado');
  assert.match(tablesCss, /\.td-cell-falla\s*\{[^}]*white-space:\s*normal/s, '.td-cell-falla debe permitir salto de línea controlado');
  assert.match(tablesCss, /#tdOmsModalOverlay\s+\.table-section-card\s*\{[^}]*max-width:\s*min\(1560px,\s*100%\)/s, 'La tabla en #tdOmsModalOverlay debe ampliar max-width en desktop');
  assert.doesNotMatch(drawersCss, /\.table-section-card\s*\{\s*max-width:\s*1320px\s*!important/s, '40-drawers-charts.css no debe bloquear .table-section-card con 1320px !important');
});
