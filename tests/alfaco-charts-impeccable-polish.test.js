'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const chartsMod = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));

test('1. buildFsmVsOutsideClosureData prioritizes Fecha_Registro over future Hora_Restauracion and excludes future dates from availableDates', () => {
    const data = chartsMod.buildFsmVsOutsideClosureData({
        ejecutadosRecords: [
            { Ticket: '2600268303', Empresa: 'ALFACO', 'Hora de restauración': '04/12/2026 14:21:00', Tecnico: 'Sin asignar' }
        ],
        cierreOmsRows: [
            {
                Fecha_Registro: '2026-12-04 15:14:58',
                Hora_Restauracion: '2027-12-04 14:21',
                Ticket: '2600268303',
                Empresa: 'ALFACO',
                Estado: 'C. CAMPO',
                Tecnico: 'LUIS DIAZ'
            },
            {
                Fecha_Registro: '',
                Hora_Restauracion: '2027-12-04 16:00',
                Ticket: '2600999999',
                Empresa: 'ALFACO',
                Estado: 'C. CAMPO',
                Tecnico: 'FUTURE TYPO'
            }
        ],
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    assert.equal(data.targetDate, '2026-12-04', 'Must default to 2026-12-04 instead of future 2027-12-04');
    assert.deepEqual(data.availableDates, ['2026-12-04'], 'Must exclude future date 2027-12-04 from availableDates');
    assert.equal(data.outsideConfirmedCount, 1, 'Ticket 2600268303 must be reconciled to 2026-12-04');
    assert.equal(data.outsideTicketsList.length, 1);
    assert.equal(data.outsideTicketsList[0].ticket, '2600268303');
});

test('2. renderFsmVsOutsideCardHtml formats Peruvian date options, fixes SVG size/classes, removes emoji dots, and uses PLUZ colors', () => {
    const data = chartsMod.buildFsmVsOutsideClosureData({
        ejecutadosRecords: [
            { Ticket: 'TK-FSM-1', Empresa: 'ALFACO', 'Hora de restauración': '04/12/2026 09:15:00', Tecnico: 'Romario R.' },
            { Ticket: 'TK-OUT-1', Empresa: 'ALFACO', 'Hora de restauración': '04/12/2026 10:30:00', Tecnico: 'Sin asignar' }
        ],
        cierreOmsRows: [
            {
                Fecha_Registro: '2026-12-04 10:35:00',
                Hora_Restauracion: '2027-12-04 10:30',
                Ticket: 'TK-OUT-1',
                Empresa: 'ALFACO',
                Estado: 'C. CAMPO',
                Tecnico: 'LUIS DIAZ'
            }
        ],
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });

    const html = chartsMod.renderFsmVsOutsideCardHtml(data);

    // Peruvian readable date format with YYYY-MM-DD value
    assert.ok(
        html.includes('<option value="2026-12-04" selected>04/12/2026 · Último corte</option>'),
        'Option label must render as DD/MM/YYYY · Último corte with value="YYYY-MM-DD"'
    );

    // Inline title + badge container
    assert.ok(html.includes('contr-closure-title-row'), 'Header must wrap title and badge in .contr-closure-title-row');

    // Full-width SVG without conflicting .contr-hourly-svg class
    assert.ok(
        html.includes('<svg class="contr-closure-hourly-svg" viewBox="0 0 960 170" preserveAspectRatio="xMidYMid meet"'),
        'Stacked hourly SVG must use viewBox="0 0 960 170" and only .contr-closure-hourly-svg'
    );
    assert.equal(html.includes('contr-hourly-svg'), false, 'Closure SVG must NOT carry .contr-hourly-svg class');

    // Geometric CSS dots instead of emoji circles
    assert.ok(html.includes('contr-kpi-dot contr-kpi-dot--fsm'));
    assert.ok(html.includes('contr-kpi-dot contr-kpi-dot--outside'));
    assert.ok(html.includes('contr-kpi-dot contr-kpi-dot--solo'));
    assert.ok(html.includes('contr-kpi-dot contr-kpi-dot--queue'));
    assert.ok(html.includes('contr-kpi-dot contr-kpi-dot--pending'));
    assert.equal(/[🔵🟢⚪🟡🔴]/.test(html), false, 'KPI pills must not contain emoji circle glyphs');

    // Official PLUZ colors on SVG bars
    assert.ok(html.includes('fill="#3c5a9f"'), 'FSM bars must use PLUZ blue #3c5a9f');
    assert.ok(html.includes('fill="#6cab5e"'), 'Fuera de Campo bars must use PLUZ green #6cab5e');
});

test('3. renderHourlyCardHtml fills card width with viewBox 0 0 520 148 and PLUZ bar colors', () => {
    const html = chartsMod.buildContractorChartsHtml({
        entries: [
            { tecnico: 'JUAN PEREZ', estado: 'C. CAMPO', horaRestauracion: '09:15' },
            { tecnico: 'JUAN PEREZ', estado: 'C. CAMPO', horaRestauracion: '09:45' },
            { tecnico: 'ANA TORRES', estado: 'EJECUTADO', horaRestauracion: '10:20' }
        ],
        allCompanyOmsRecords: [],
        recordsMap: new Map(),
        currentHour: 10
    });

    assert.ok(html.includes('class="contr-hourly-svg" viewBox="0 0 520 148"'), 'Hourly SVG must use viewBox="0 0 520 148"');
    assert.ok(html.includes('fill="#3c5a9f"'), 'Peak hour bar must use PLUZ blue #3c5a9f');
    assert.ok(html.includes('fill="#94a3b8"'), 'Regular hour bar must use neutral #94a3b8');
});

test('4. CSS contracts in 20-dashboard.css and 40-drawers-charts.css enforce PLUZ tokens, Impeccable sizing, tabular-nums, and Emil Kowalski tactile motion', () => {
    const dashboardCss = fs.readFileSync(path.join(ROOT, 'assets', 'css', '20-dashboard.css'), 'utf8');
    const drawersCss = fs.readFileSync(path.join(ROOT, 'assets', 'css', '40-drawers-charts.css'), 'utf8');

    const forbiddenHexRe = /#0284c7|#0369a1|#1d4ed8|#3b82f6|#10b981|#047857|#ecfdf5|#2563eb|#059669/i;
    assert.doesNotMatch(dashboardCss, forbiddenHexRe, '20-dashboard.css must contain zero forbidden Tailwind hexes');
    assert.doesNotMatch(drawersCss, forbiddenHexRe, '40-drawers-charts.css must contain zero forbidden Tailwind hexes');
    assert.doesNotMatch(dashboardCss, /transition\s*:\s*all\b/i, '20-dashboard.css must not use transition: all');
    assert.doesNotMatch(drawersCss, /transition\s*:\s*all\b/i, '40-drawers-charts.css must not use transition: all');

    // Sizing contracts
    assert.match(dashboardCss, /\.contr-closure-hourly-svg\s*\{[\s\S]*?max-width:\s*none;[\s\S]*?height:\s*170px;/);
    assert.match(drawersCss, /\.contr-hourly-svg\s*\{[\s\S]*?max-width:\s*100%;[\s\S]*?height:\s*148px;/);

    // Inline badge, geometric dots, PLUZ prop bar
    assert.match(dashboardCss, /\.contr-closure-title-row\s*\{[\s\S]*?display:\s*inline-flex;/);
    assert.match(dashboardCss, /\.contr-closure-total-badge\s*\{[\s\S]*?width:\s*fit-content;[\s\S]*?font-variant-numeric:\s*tabular-nums;/);
    assert.match(dashboardCss, /\.contr-closure-prop-seg--fsm\s*\{[\s\S]*?background:\s*var\(--pluz-blue\);/);
    assert.match(dashboardCss, /\.contr-closure-prop-seg--outside\s*\{[\s\S]*?background:\s*var\(--pluz-green\);/);
    assert.match(dashboardCss, /\.contr-kpi-dot\s*\{[\s\S]*?width:\s*8px;[\s\S]*?height:\s*8px;/);
    assert.match(dashboardCss, /\.contr-closure-kpi\s*\{[\s\S]*?font-variant-numeric:\s*tabular-nums;/);

    // Emil Kowalski tactile feedback (:active scale(0.97) + cubic-bezier(0.23, 1, 0.32, 1))
    assert.match(dashboardCss, /\.contr-channel-pill:active\s*\{[\s\S]*?transform:\s*scale\(0\.97\);/);
    assert.match(dashboardCss, /\.contr-chart-ch-btn:active\s*\{[\s\S]*?transform:\s*scale\(0\.97\);/);
    assert.match(dashboardCss, /\.contr-closed-outside-toggle:active\s*\{[\s\S]*?transform:\s*scale\(0\.97\);/);
    assert.match(dashboardCss, /\.contr-closure-date-select:active\s*\{[\s\S]*?transform:\s*scale\(0\.97\);/);
    assert.match(dashboardCss, /cubic-bezier\(0\.23,\s*1,\s*0\.32,\s*1\)/);
});
