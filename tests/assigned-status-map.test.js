const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const domUtils = require(path.join(root, 'assets', 'js', 'utils', 'domUtils.js'));
globalThis.getOmsStatusClass = domUtils.getOmsStatusClass;
const mapPopups = require(path.join(root, 'assets', 'js', 'templates', 'mapPopups.js'));

const mapCss = fs.readFileSync(path.join(root, 'assets', 'css', '10-map.css'), 'utf8');
const mapLeafletCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-map-leaflet.css'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('renderIncidentIcon muestra indicador de técnico (👷) y clase is-assigned para estado Asignado', () => {
    const html = mapPopups.renderIncidentIcon({
        ticket: 'INC-100',
        estado: 'Asignado',
        falla: 'RED AEREA',
        sla: { statusClass: 'sla-ok', label: '2h / 8h' }
    });

    assert.match(html, /class="marker-sla-badge[^"]*\bis-assigned\b/);
    assert.ok(html.includes('<span class="marker-assigned-backdrop" aria-hidden="true">👷</span>'));
    assert.ok(!html.includes('marker-vehicle-backdrop'));
    assert.ok(!html.includes('is-execution'));
});

test('renderIncidentIcon mantiene indicador de vehículo (🚚) y clase is-execution para En Ejecución', () => {
    const html = mapPopups.renderIncidentIcon({
        ticket: 'INC-101',
        estado: 'En Ejecución',
        falla: 'RED AEREA',
        sla: { statusClass: 'sla-warning', label: '6h / 8h' }
    });

    assert.match(html, /class="marker-sla-badge[^"]*\bis-execution\b/);
    assert.ok(html.includes('<span class="marker-vehicle-backdrop" aria-hidden="true">🚚</span>'));
    assert.ok(!html.includes('marker-assigned-backdrop'));
    assert.ok(!html.includes('is-assigned'));
});

test('renderIncidentIcon no muestra backdrop de vehículo ni de técnico para Pendiente', () => {
    const html = mapPopups.renderIncidentIcon({
        ticket: 'INC-102',
        estado: 'Pendiente',
        falla: 'SUMINISTRO',
        sla: { statusClass: 'sla-ok', label: '1h / 4h' }
    });

    assert.ok(!html.includes('marker-assigned-backdrop'));
    assert.ok(!html.includes('marker-vehicle-backdrop'));
    assert.ok(!html.includes('is-assigned'));
    assert.ok(!html.includes('is-execution'));
});

test('10-map.css y 20-map-leaflet.css definen estilos para .marker-assigned-backdrop y .marker-sla-badge.is-assigned', () => {
    assert.match(mapCss, /\.marker-assigned-backdrop\b/);
    assert.match(mapCss, /\.marker-sla-badge\.is-assigned\b/);
    assert.match(mapLeafletCss, /\.marker-assigned-backdrop\b/);
    assert.match(mapLeafletCss, /\.marker-sla-badge\.is-assigned\b/);
});

test('index.html incluye la sección Estado OMS en la leyenda con Asignado (👷) y En Ejecución (🚚)', () => {
    const legendMatch = indexHtml.match(/id="mapLegendContent"[\s\S]*?id="contractorMapLegendSection"/);
    assert.ok(legendMatch, 'Debe existir la leyenda entre #mapLegendContent y #contractorMapLegendSection');
    const legendBlock = legendMatch[0];
    assert.match(legendBlock, /Estado OMS/);
    assert.match(legendBlock, /👷[\s\S]*?Asignado/);
    assert.match(legendBlock, /🚚[\s\S]*?En Ejecución/);
});
