const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const chartsMod = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorChartsManager.js'));

test('1. buildTechWorkloadChartData handles empty input cleanly', () => {
    const res = chartsMod.buildTechWorkloadChartData([]);
    assert.deepEqual(res, {
        rows: [],
        totalTechnicians: 0,
        hasMore: false,
        maxTotal: 0
    });

    const nullRes = chartsMod.buildTechWorkloadChartData(null);
    assert.equal(nullRes.totalTechnicians, 0);
    assert.equal(nullRes.maxTotal, 0);
});

test('2. buildTechWorkloadChartData groups by technician, counts states, sorts desc with __SIN_TECNICO__ last, and respects limit/showAll', () => {
    const entries = [
        { tecnico: '', estado: 'PENDIENTE' },
        { tecnico: 'N/A', estado: 'PENDIENTE' },
        { tecnico: '--', estado: 'EN CAMINO' },
        { tecnico: null, estado: 'IMPEDIDO' },
        { tecnico: 'Carlos Perez', estado: 'EN CAMINO' },
        { tecnico: 'carlos perez', estado: 'EN EJECUCION' },
        { tecnico: 'CARLOS PEREZ', estado: 'C. CAMPO' },
        { tecnico: 'Ana Torres', estado: 'PENDIENTE' },
        { tecnico: 'Ana Torres', estado: 'DERIVADO' },
        { tecnico: 'Luis Ramos', estado: 'EJECUTADO' },
        { tecnico: 'Mario Diaz', estado: 'C.CAMPO' },
        { tecnico: 'Jorge Vera', estado: 'PENDIENTE' }
    ];

    // Limit = 3 -> should slice to 3 and report hasMore = true
    const limited = chartsMod.buildTechWorkloadChartData(entries, { limit: 3 });
    assert.equal(limited.totalTechnicians, 6);
    assert.equal(limited.rows.length, 3);
    assert.equal(limited.hasMore, true);
    assert.equal(limited.maxTotal, 4); // __SIN_TECNICO__ has 4

    // Full list -> __SIN_TECNICO__ must be last despite having the highest count (4)
    const full = chartsMod.buildTechWorkloadChartData(entries, { showAll: true, limit: 3 });
    assert.equal(full.hasMore, false);
    assert.equal(full.rows.length, 6);
    assert.equal(full.rows[0].key, 'CARLOS PEREZ');
    assert.deepEqual(
        {
            pendiente: full.rows[0].pendiente,
            enCurso: full.rows[0].enCurso,
            impedido: full.rows[0].impedido,
            derivado: full.rows[0].derivado,
            cerrado: full.rows[0].cerrado,
            total: full.rows[0].total
        },
        { pendiente: 0, enCurso: 2, impedido: 0, derivado: 0, cerrado: 1, total: 3 }
    );
    assert.equal(full.rows[1].key, 'ANA TORRES');
    assert.equal(full.rows[1].pendiente, 1);
    assert.equal(full.rows[1].derivado, 1);

    const lastRow = full.rows[full.rows.length - 1];
    assert.equal(lastRow.key, '__SIN_TECNICO__');
    assert.equal(lastRow.label, 'Sin técnico');
    assert.equal(lastRow.total, 4);
    assert.equal(lastRow.pendiente, 2);
    assert.equal(lastRow.enCurso, 1);
    assert.equal(lastRow.impedido, 1);
});

test('3. buildCoverageDonutData categorizes OMS records vs recordsMap, deduplicates tickets, and computes percentages', () => {
    const omsRecords = [
        { ticket: 'TK-101' },
        { ticket: 'tk-101' }, // duplicate
        { ticket: 'TK-102' },
        { ticket: 'TK-103' },
        { ticket: 'TK-104' },
        { ticket: 'TK-105' },
        { ticket: 'TK-106' }
    ];

    const recordsMap = new Map([
        ['tk-101', { latest: { ticket: 'TK-101', estado: 'PENDIENTE' } }],
        ['tk-102', { latest: { ticket: 'TK-102', estado: 'EN CAMINO' } }],
        ['tk-103', { latest: { ticket: 'TK-103', estado: 'IMPEDIDO' } }],
        ['tk-104', { latest: { ticket: 'TK-104', estado: 'C. CAMPO' } }]
        // TK-105 y TK-106 -> Sin tomar
    ]);

    const res = chartsMod.buildCoverageDonutData(omsRecords, recordsMap);
    assert.equal(res.total, 6);
    assert.equal(res.managed, 4);
    assert.equal(res.managedPct, 67);
    assert.equal(res.closedPct, 17);

    const byKey = Object.fromEntries(res.segments.map((s) => [s.key, s]));
    assert.equal(byKey.sinTomar.count, 2);
    assert.equal(byKey.sinTomar.color, '#f97316');
    assert.equal(byKey.pendiente.count, 1);
    assert.equal(byKey.pendiente.color, '#22c55e');
    assert.equal(byKey.enCurso.count, 1);
    assert.equal(byKey.enCurso.color, '#2563eb');
    assert.equal(byKey.impedido.count, 1);
    assert.equal(byKey.impedido.color, '#9333ea');
    assert.equal(byKey.derivado.count, 0);
    assert.equal(byKey.derivado.color, '#d97706');
    assert.equal(byKey.cerrado.count, 1);
    assert.equal(byKey.cerrado.color, '#64748b');
});

test('4. buildCoverageDonutData falls back to recordsMap when allCompanyOmsRecords is empty', () => {
    const recordsMap = new Map([
        ['tk-201', { latest: { ticket: 'TK-201', estado: 'EN EJECUCION' } }],
        ['tk-202', { latest: { ticket: 'TK-202', estado: 'EJECUTADO' } }]
    ]);

    const res = chartsMod.buildCoverageDonutData([], recordsMap);
    assert.equal(res.total, 2);
    assert.equal(res.managed, 2);
    assert.equal(res.managedPct, 100);
    assert.equal(res.closedPct, 50);

    const empty = chartsMod.buildCoverageDonutData([], new Map());
    assert.equal(empty.total, 0);
    assert.equal(empty.managedPct, 0);
    assert.equal(empty.closedPct, 0);
});

test('5. buildDeadlineUrgencyMatrix buckets by Plazo pct and counts criticalUnattended accurately', () => {
    const omsRecords = [
        { ticket: 'TK-1', sla: { pct: 120 } }, // overdue, sin tomar
        { ticket: 'TK-2', sla: { pct: 100 } }, // overdue, en curso
        { ticket: 'TK-3', sla: { pct: 85 } },  // warning, sin tomar
        { ticket: 'TK-4', sla: { pct: 75 } },  // warning, cerrado
        { ticket: 'TK-5', sla: { pct: 40 } },  // within, sin tomar
        { ticket: 'TK-6', sla: { pct: 10 } }   // within, pendiente
    ];

    const recordsMap = new Map([
        ['tk-2', { latest: { ticket: 'TK-2', estado: 'EN EJECUCION' } }],
        ['tk-4', { latest: { ticket: 'TK-4', estado: 'C.CAMPO' } }],
        ['tk-6', { latest: { ticket: 'TK-6', estado: 'PENDIENTE' } }]
    ]);

    const matrix = chartsMod.buildDeadlineUrgencyMatrix(omsRecords, recordsMap);
    assert.equal(matrix.rows.length, 3);
    assert.equal(matrix.maxTotal, 2);
    assert.equal(matrix.criticalUnattended, 2); // 1 overdue sinTomar + 1 warning sinTomar

    const [overdue, warning, within] = matrix.rows;
    assert.equal(overdue.key, 'overdue');
    assert.equal(overdue.label, 'Fuera de plazo');
    assert.equal(overdue.sinTomar, 1);
    assert.equal(overdue.unattended, 1);
    assert.equal(overdue.enCurso, 1);
    assert.equal(overdue.total, 2);

    assert.equal(warning.key, 'warning');
    assert.equal(warning.label, 'Por vencer (≥75%)');
    assert.equal(warning.sinTomar, 1);
    assert.equal(warning.cerrado, 1);
    assert.equal(warning.total, 2);

    assert.equal(within.key, 'within');
    assert.equal(within.label, 'Dentro de tiempo');
    assert.equal(within.sinTomar, 1);
    assert.equal(within.pendiente, 1);
    assert.equal(within.total, 2);
});

test('6. buildHourlyClosureData parses multiple timestamp formats, finds peak hour, and builds >=6 bars', () => {
    const entries = [
        { estado: 'C. CAMPO', horaRestauracion: '2026-12-03 08:15' },
        { estado: 'C.CAMPO', horaRestauracion: '03/12/2026 09:40' },
        { estado: 'EJECUTADO', horaRestauracion: '09:05' },
        { estado: 'EJECUTADO', horaRestauracion: '2026-12-03T10:30:00' },
        { estado: 'EN CAMINO', horaRestauracion: '09:10' },      // not a closure -> ignored
        { estado: 'C. CAMPO', horaRestauracion: '' },            // empty time -> ignored
        { estado: 'C. CAMPO', horaRestauracion: '25:99' }        // invalid time -> ignored
    ];

    const res = chartsMod.buildHourlyClosureData(entries, { currentHour: 10 });
    assert.equal(res.totalClosures, 4);
    assert.equal(res.peakHour, 9);
    assert.equal(res.peakCount, 2);
    assert.equal(res.currentHour, 10);
    assert.ok(res.bars.length >= 6, `Expected at least 6 bars, got ${res.bars.length}`);

    const bar09 = res.bars.find((b) => b.hour === 9);
    assert.ok(bar09);
    assert.equal(bar09.label, '09h');
    assert.equal(bar09.count, 2);
    assert.equal(bar09.isPeak, true);
    assert.equal(bar09.isCurrent, false);

    const bar10 = res.bars.find((b) => b.hour === 10);
    assert.ok(bar10);
    assert.equal(bar10.isCurrent, true);
    assert.equal(bar10.count, 1);
});

test('7. buildHourlyClosureData returns empty structure when 0 closures', () => {
    const res = chartsMod.buildHourlyClosureData([
        { estado: 'PENDIENTE', horaRestauracion: '09:00' },
        { estado: 'C. CAMPO', horaRestauracion: '' }
    ], { currentHour: 14 });

    assert.equal(res.totalClosures, 0);
    assert.equal(res.peakHour, null);
    assert.equal(res.peakCount, 0);
    assert.deepEqual(res.bars, []);
});

test('8. Rendered HTML contains 4 cards, SVG donut, empty closure state, and ZERO occurrences of "SLA"', () => {
    const entries = [
        { tecnico: 'CARLOS PEREZ', estado: 'EN CAMINO', horaRestauracion: '' },
        { tecnico: 'ANA TORRES', estado: 'PENDIENTE', horaRestauracion: '' }
    ];
    const omsRecords = [
        { ticket: 'TK-1', sla: { pct: 110 } },
        { ticket: 'TK-2', sla: { pct: 50 } }
    ];
    const recordsMap = new Map([
        ['tk-2', { latest: { ticket: 'TK-2', estado: 'PENDIENTE' } }]
    ]);

    const html = chartsMod.buildContractorChartsHtml({
        entries,
        allCompanyOmsRecords: omsRecords,
        recordsMap,
        currentHour: 11
    });

    // Must NEVER contain the word "SLA" anywhere in rendered HTML
    assert.equal(/\bsla\b/i.test(html), false, 'Rendered HTML must never contain the word "SLA"');

    // Must render 2 asymmetric rows and all 4 chart cards
    assert.ok(html.includes('contr-charts-row--primary'));
    assert.ok(html.includes('contr-charts-row--secondary'));
    assert.ok(html.includes('contr-chart-card--workload'));
    assert.ok(html.includes('contr-chart-card--coverage'));
    assert.ok(html.includes('contr-chart-card--plazo'));
    assert.ok(html.includes('contr-chart-card--hourly'));

    // SVG Donut with viewBox 0 0 140 140 and dasharray/dashoffset
    assert.ok(html.includes('viewBox="0 0 140 140"'));
    assert.ok(html.includes('stroke-dasharray='));
    assert.ok(html.includes('stroke-dashoffset='));

    // Warning pill for critical unattended (TK-1 is overdue & sin tomar)
    assert.ok(html.includes('1 sin tomar en riesgo'));

    // Clean empty state for 0 closures
    assert.ok(html.includes('Sin cierres registrados aún en el turno'));

    // Accessibility attributes
    assert.ok(html.includes('tabindex="0"'));
    assert.ok(html.includes('role="button"'));
});

test('9. renderContractorCharts wires delegated click/keyboard filter events on mock DOM', () => {
    const listeners = {};
    const mockGridEl = {
        innerHTML: '',
        addEventListener(type, fn) {
            listeners[type] = fn;
        },
        contains() {
            return true;
        }
    };

    const calls = [];
    const entries = [
        { tecnico: 'CARLOS PEREZ', estado: 'C. CAMPO', horaRestauracion: '09:30' }
    ];
    const omsRecords = [{ ticket: 'TK-1', sla: { pct: 30 } }];
    const recordsMap = new Map([['tk-1', { latest: { ticket: 'TK-1', estado: 'C. CAMPO' } }]]);

    chartsMod.renderContractorCharts({
        gridEl: mockGridEl,
        entries,
        allCompanyOmsRecords: omsRecords,
        recordsMap,
        onFilterSelect: (payload) => calls.push(payload)
    });

    assert.ok(mockGridEl.innerHTML.includes('contr-hourly-svg'));
    assert.equal(typeof listeners.click, 'function');
    assert.equal(typeof listeners.keydown, 'function');

    // Simulate click on a segment button
    const mockSegment = {
        closest(sel) {
            if (sel === '[data-filter-type]') return this;
            return null;
        },
        getAttribute(attr) {
            if (attr === 'data-filter-type') return 'tecnico_estado';
            if (attr === 'data-filter-value') return 'CARLOS PEREZ';
            if (attr === 'data-filter-estado') return 'CERRADO';
            return '';
        }
    };

    listeners.click({ target: mockSegment });
    assert.deepEqual(calls, [{ type: 'tecnico_estado', value: 'CARLOS PEREZ', estado: 'CERRADO' }]);

    // Simulate keyboard Enter activation
    let prevented = false;
    const mockKeyTarget = {
        closest(sel) {
            if (sel.includes('[data-filter-type]')) return this;
            return null;
        },
        getAttribute(attr) {
            if (attr === 'data-filter-type') return 'plazo';
            if (attr === 'data-filter-value') return 'overdue';
            if (attr === 'data-filter-estado') return 'SIN_TOMAR';
            return '';
        }
    };

    listeners.keydown({
        key: 'Enter',
        target: mockKeyTarget,
        preventDefault() { prevented = true; }
    });
    assert.equal(prevented, true);
    assert.deepEqual(calls[1], { type: 'plazo', value: 'overdue', estado: 'SIN_TOMAR' });
});
