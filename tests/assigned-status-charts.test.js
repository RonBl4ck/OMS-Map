const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DomUtils = require(path.join(ROOT, 'assets', 'js', 'utils', 'domUtils.js'));
const ChartsManager = require(path.join(ROOT, 'assets', 'js', 'components', 'chartsManager.js'));

const SAMPLE_RECORDS = [
    { empresa: 'CONSORCIO A', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'En Ejecución' },
    { empresa: 'CONSORCIO A', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Asignado' },
    { empresa: 'CONSORCIO A', falla: 'RED AEREA', intervalo: '0-2h', dia: '01/12', estado: 'Pendiente' }
];

function renderWithMockDom(records) {
    const prevDocument = global.document;
    const container = { innerHTML: '' };
    global.document = {
        getElementById(id) {
            return id === 'tdOmsCharts' ? container : null;
        }
    };
    try {
        ChartsManager.renderModernCharts(records);
        return container.innerHTML;
    } finally {
        if (prevDocument === undefined) {
            delete global.document;
        } else {
            global.document = prevDocument;
        }
    }
}

test('renderModernCharts renders Asignado, Pendiente and En Ejecución rects with canonical colors', () => {
    assert.equal(DomUtils.OMS_STATUS_COLORS.asignado, '#0284C7');

    const html = renderWithMockDom(SAMPLE_RECORDS);
    assert.ok(html.length > 0, 'Expected #tdOmsCharts innerHTML to be populated');

    const rects = html.match(/<rect\b[^>]*>/g) || [];
    assert.ok(rects.length >= 12, `Expected at least 12 rects across 4 charts, got ${rects.length}`);

    const hasRect = (state, fill) => rects.some(
        (tag) => tag.includes(`data-state="${state}"`) && tag.includes(`fill="${fill}"`)
    );

    assert.ok(hasRect('Asignado', '#0284C7'), 'Expected rect with data-state="Asignado" and fill="#0284C7"');
    assert.ok(hasRect('Pendiente', '#FBC13F'), 'Expected rect with data-state="Pendiente" and fill="#FBC13F"');
    assert.ok(hasRect('En Ejecución', '#3B599F'), 'Expected rect with data-state="En Ejecución" and fill="#3B599F"');
});

test('renderModernCharts orders legend and SVG series as Pendiente -> Asignado -> En Ejecución', () => {
    const html = renderWithMockDom(SAMPLE_RECORDS);

    const firstSvgMatch = html.match(/<svg\b[\s\S]*?<\/svg>/);
    assert.ok(firstSvgMatch, 'Expected at least one SVG chart');
    const rectStates = [...firstSvgMatch[0].matchAll(/data-state="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(rectStates, ['Pendiente', 'Asignado', 'En Ejecución']);

    const firstLegendMatch = html.match(/<div class="chart-legend">[\s\S]*?<\/div>\s*<\/section>/);
    assert.ok(firstLegendMatch, 'Expected chart legend markup');
    const legendLabels = [...firstLegendMatch[0].matchAll(/<span class="legend-color"[^>]*><\/span>\s*<span>([^<]+)<\/span>/g)]
        .map((m) => m[1]);
    assert.deepEqual(legendLabels, ['Pendiente', 'Asignado', 'En Ejecución']);
});

test('drawVerticalGroupedBarChart fallback supports 3 series (ejecucion, asignado, pendiente) with aligned colors and legend', () => {
    const fillRectCalls = [];
    const fillTextCalls = [];
    const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        fillRect(x, y, w, h) {
            fillRectCalls.push({ x, y, w, h, fillStyle: String(this.fillStyle).toLowerCase() });
        },
        strokeRect() {},
        fillText(text, x, y) {
            fillTextCalls.push({ text: String(text), x, y, fillStyle: String(this.fillStyle).toLowerCase() });
        },
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {}
    };

    ChartsManager.drawVerticalGroupedBarChart(ctx, {
        x: 0,
        y: 0,
        width: 460,
        height: 240,
        title: 'Distribución por falla',
        categories: ['RED AEREA'],
        seriesData: {
            ejecucion: [5],
            asignado: [3],
            pendiente: [7]
        }
    });

    const texts = fillTextCalls.map((c) => c.text);
    assert.ok(texts.includes('En Ejecución'), 'Expected legend item "En Ejecución"');
    assert.ok(texts.includes('Asignado'), 'Expected legend item "Asignado"');
    assert.ok(texts.includes('Pendiente'), 'Expected legend item "Pendiente"');

    // Data bars (height > 9 distinguishes bars from 9x9 legend swatches)
    const barFills = fillRectCalls.filter((c) => c.h > 9 && c.fillStyle !== '#ffffff').map((c) => c.fillStyle);
    assert.ok(barFills.includes('#3b599f'), 'Expected bar fill #3b599f for En Ejecución');
    assert.ok(barFills.includes('#0284c7'), 'Expected bar fill #0284c7 for Asignado');
    assert.ok(barFills.includes('#ea580c'), 'Expected bar fill #ea580c for Pendiente');

    assert.ok(texts.includes('5'), 'Expected value label for ejecucion');
    assert.ok(texts.includes('3'), 'Expected value label for asignado');
    assert.ok(texts.includes('7'), 'Expected value label for pendiente');
});

test('assets/js/20-dashboard.js uses sortOmsStatuses to sort allStates in renderModernCharts', () => {
    const dashboardSrc = fs.readFileSync(path.join(ROOT, 'assets', 'js', '20-dashboard.js'), 'utf8');
    const renderFnMatch = dashboardSrc.match(/function renderModernCharts\(records\)\s*\{[\s\S]*?const allStates\s*=\s*[^\n;]+;/);
    assert.ok(renderFnMatch, 'Expected renderModernCharts with allStates in 20-dashboard.js');
    assert.match(renderFnMatch[0], /sortOmsStatuses/, 'Expected 20-dashboard.js renderModernCharts to use sortOmsStatuses');
});
