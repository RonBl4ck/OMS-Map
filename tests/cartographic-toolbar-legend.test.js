const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mapCss = fs.readFileSync(path.join(root, 'assets', 'css', '10-map.css'), 'utf8');
const mapJs = fs.readFileSync(path.join(root, 'assets', 'js', '10-map.js'), 'utf8');

test('index.html usa clases semánticas en #mapSearchToolbar sin estilos inline de alarma en chips inactivos', () => {
  const toolbarStart = html.indexOf('id="mapSearchToolbar"');
  const legendStart = html.indexOf('id="addressResultBox"');
  assert.ok(toolbarStart !== -1 && legendStart > toolbarStart, 'Debe existir #mapSearchToolbar');
  const toolbarHtml = html.slice(toolbarStart, legendStart);
  assert.doesNotMatch(toolbarHtml, /background:\s*#(fff1f2|fef2f2|ccfbf1|fee2e2|fef3c7)/i, 'Chips inactivos no deben tener fondos de alerta inline');
  assert.match(toolbarHtml, /class="checkbox-filter-label map-filter-chip/);
  assert.match(toolbarHtml, /id="searchTypeMap"[^>]*class="map-filter-select"/);
  assert.match(toolbarHtml, /id="lblImpSuminMap"[^>]*style="display:\s*none;"/, '#lblImpSuminMap debe mantener style="display: none;"');
  assert.match(toolbarHtml, /id="mapMultiEstadoPluz"[^>]*style="display:\s*none;"/, '#mapMultiEstadoPluz debe mantener style="display: none;"');
  assert.match(toolbarHtml, /id="mapMultiTecnicoPluz"[^>]*style="display:\s*none;"/, '#mapMultiTecnicoPluz debe mantener style="display: none;"');
  assert.match(toolbarHtml, /id="mapMultiCapaSed"[^>]*style="display:\s*none;"/, '#mapMultiCapaSed debe mantener style="display: none;"');
  assert.match(toolbarHtml, /id="btnMapFiltros"[^>]*>Filtros<\/button>/, '#btnMapFiltros debe decir exactamente Filtros sin emojis');
  const menuMatch = toolbarHtml.match(/id="mapMultiFiltrosMenu"[\s\S]*?<\/div>/);
  assert.ok(menuMatch, 'Debe existir #mapMultiFiltrosMenu');
  for (const chkId of ['chk7LlamadasMap', 'chkReincSedMap', 'chkReincSuminMap', 'chkImpSuminMap', 'chkCriticaMap']) {
    assert.match(menuMatch[0], new RegExp(`id="${chkId}"`), `#mapMultiFiltrosMenu debe contener #${chkId}`);
  }
});

test('10-map.css respeta DESIGN.md: cero Segoe UI, chips quietos en reposo, sin dark glow en leyenda y hover con media query', () => {
  assert.doesNotMatch(mapCss, /Segoe UI/i, '10-map.css no debe declarar Segoe UI');
  assert.doesNotMatch(mapCss, /transition:\s*all\b/i, '10-map.css no debe usar transition: all');
  assert.doesNotMatch(mapCss, /box-shadow:\s*0\s+0\s+6px\s+#/i, 'No usar dark-glow en puntos de leyenda');
  assert.match(mapCss, /\.map-filter-chip:has\(input:checked\)/, 'El tinte semántico debe activarse solo al estar marcado');
  assert.match(mapCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/, 'Hover debe estar protegido por media query táctil');
  assert.match(mapCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'Debe soportar prefers-reduced-motion: reduce');
  assert.match(mapCss, /\.address-result-box[\s\S]*?background:\s*var\(--surface-raised\)/, '#addressResultBox debe usar superficie clara tokenizada');
  assert.match(mapCss, /\.map-legend-content[\s\S]*?background:\s*var\(--surface-raised\)/, '#mapEmojiLegend debe usar superficie clara tokenizada');
  assert.match(mapCss, /\.multiselect-dropdown-menu[\s\S]*?transform-origin:\s*top left/, 'Multiselect dropdown debe ser origin-aware');
  assert.doesNotMatch(mapCss, /\.marker-sla-badge\.is-suministro-reincidente/, 'Duplicado .is-suministro-reincidente debe eliminarse de 10-map.css');
  assert.doesNotMatch(mapCss, /\.marker-reinc-badge/, 'Duplicado .marker-reinc-badge debe eliminarse de 10-map.css');
  assert.doesNotMatch(mapCss, /\.popup-reincidente-card/, 'Duplicado .popup-reincidente-card debe eliminarse de 10-map.css');
  assert.doesNotMatch(mapCss, /\.popup-sla-banner/, 'Duplicado .popup-sla-banner debe eliminarse de 10-map.css');
});

test('10-map.js usa clases semánticas en showMapNotice, renderAddressCandidateChoices y renderAddressResults sin colores inline oscuros', () => {
  const noticeStart = mapJs.indexOf('function showMapNotice(');
  const noticeEnd = mapJs.indexOf('function getMapToolbarBottom(');
  assert.ok(noticeStart !== -1 && noticeEnd > noticeStart, 'Debe existir showMapNotice');
  const noticeFn = mapJs.slice(noticeStart, noticeEnd);
  assert.doesNotMatch(noticeFn, /#(f87171|fbbf24|7dd3fc)/i, 'showMapNotice no debe usar colores inline oscuros');
  assert.match(noticeFn, /address-result-notice--/, 'showMapNotice debe usar clases .address-result-notice--*');

  const choicesStart = mapJs.indexOf('function renderAddressCandidateChoices(');
  const resultsEnd = mapJs.indexOf('function applyAddressCandidate(');
  assert.ok(choicesStart !== -1 && resultsEnd > choicesStart, 'Deben existir renderAddressCandidateChoices y renderAddressResults');
  const addressFns = mapJs.slice(choicesStart, resultsEnd);
  assert.doesNotMatch(addressFns, /#(7dd3fc|cbd5e1|fbbf24|f87171)/i, 'Funciones de resultados de dirección no deben usar colores inline oscuros');
  assert.match(addressFns, /address-result-title/, 'Debe usar .address-result-title');
  assert.match(addressFns, /address-result-subtitle/, 'Debe usar .address-result-subtitle');
  assert.match(addressFns, /address-result-district/, 'Debe usar .address-result-district');
});

test('30-responsive.css y 10-map.css corrigen checkbox móvil, solapamiento leyenda/zoom y z-index de popup móvil', () => {
  const respCss = fs.readFileSync(path.join(root, 'assets', 'css', '30-responsive.css'), 'utf8');
  assert.match(respCss, /\.search-container-map\s+input:not\(\[type="checkbox"\]\)/, 'No aplicar width:100% a checkboxes de chips en móvil');
  assert.match(respCss, /\.map-legend-bottom-right[\s\S]*left:\s*10px/, 'Leyenda móvil debe ir a la izquierda para no tapar Zoom');
  assert.match(respCss, /\.leaflet-popup-pane\s*\{[\s\S]*z-index:\s*1050/, 'Popup móvil debe quedar encima del botón de ubicación');
  assert.match(mapCss, /\.map-legend-bottom-right[\s\S]*right:\s*58px/, 'Leyenda desktop debe dejar libre el control Zoom derecho');
});

test('index.html incluye placeholders disabled en los 7 multiselect del mapa para evitar salto de layout (CLS)', () => {
  for (const id of ['mapMultiDia', 'mapMultiEstado', 'mapMultiEmpresa', 'mapMultiFalla', 'mapMultiEstadoPluz', 'mapMultiTecnicoPluz', 'mapMultiCapaSed']) {
    const rx = new RegExp(`id="${id}"[^>]*class="custom-multiselect"[^>]*><button[^>]*class="multiselect-btn multiselect-btn--loading"[^>]*disabled`);
    assert.match(html, rx, `El contenedor #${id} debe incluir un botón placeholder deshabilitado desde el inicio`);
  }
  assert.match(mapCss, /\.multiselect-btn--loading/, '10-map.css debe estilizar el estado de carga .multiselect-btn--loading');
});
