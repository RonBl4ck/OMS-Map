const test = require('node:test');
const assert = require('node:assert/strict');
const panel = require('../assets/js/components/areaPolygonsPanel.js');

test('normalizeSedKey strips prefixes and handles empties', () => {
    assert.equal(panel.normalizeSedKey('SED 00076S'), '00076S');
    assert.equal(panel.normalizeSedKey('sed-00076s'), '00076S');
    assert.equal(panel.normalizeSedKey('  16225a  '), '16225A');
    assert.equal(panel.normalizeSedKey(''), '');
    assert.equal(panel.normalizeSedKey('N/A'), '');
    assert.equal(panel.normalizeSedKey(null), '');
});

test('normalizeAreaLabel normalizes SJLNO and empty values', () => {
    assert.equal(panel.normalizeAreaLabel('SJLNO'), 'MC_SJLNOR_Z3');
    assert.equal(panel.normalizeAreaLabel('mc_sisidr_z1'), 'MC_SISIDR_Z1');
    assert.equal(panel.normalizeAreaLabel(''), panel.SIN_AREA_LABEL);
    assert.equal(panel.normalizeAreaLabel('N/A'), panel.SIN_AREA_LABEL);
    assert.equal(panel.normalizeAreaLabel('SIN AREA'), panel.SIN_AREA_LABEL);
    assert.equal(panel.normalizeAreaLabel(undefined), panel.SIN_AREA_LABEL);
});

test('resolveRecordArea prioritizes sheet column over fallback map', () => {
    const fallback = { '00076S': 'MC_SISIDR_Z1', '12345A': 'MC_RIMAC_Z3' };

    assert.equal(
        panel.resolveRecordArea({ sed: '00076S', area_poligono: 'MC_PLIBRE_Z1', area_poligono_from_sheet: true }, fallback),
        'MC_PLIBRE_Z1'
    );
    assert.equal(
        panel.resolveRecordArea({ sed: '00076S', area_poligono: 'Sin área', area_poligono_from_sheet: false }, fallback),
        'MC_SISIDR_Z1'
    );
    assert.equal(
        panel.resolveRecordArea({ sed: '99999X', area_poligono: 'Sin área', area_poligono_from_sheet: false }, fallback),
        panel.SIN_AREA_LABEL
    );
});

test('summarizeByArea computes sorted counts, percentages, top 3, and Sin área', () => {
    const fallback = {
        '00076S': 'MC_SISIDR_Z1',
        '16225A': 'MC_SJLNOR_Z3',
        '00001A': 'MC_RIMAC_Z3',
        '00002A': 'MC_CALLAO_Z2'
    };
    const records = [
        { sed: '16225A', area_poligono_from_sheet: false },
        { sed: '16225A', area_poligono_from_sheet: false },
        { sed: '16225A', area_poligono_from_sheet: false },
        { sed: '00076S', area_poligono_from_sheet: false },
        { sed: '00076S', area_poligono_from_sheet: false },
        { sed: '00001A', area_poligono_from_sheet: false },
        { sed: '00002A', area_poligono_from_sheet: false },
        { sed: 'UNKNOWN', area_poligono_from_sheet: false }
    ];

    const res = panel.summarizeByArea(records, fallback);
    assert.equal(res.total, 8);
    assert.equal(res.sinAreaCount, 1);
    assert.equal(res.sinAreaPct, 12.5);
    assert.equal(res.items.length, 4);
    assert.equal(res.items[0].area, 'MC_SJLNOR_Z3');
    assert.equal(res.items[0].count, 3);
    assert.equal(res.items[0].zone, 'Z3');
    assert.equal(res.items[0].pct, 37.5);
    assert.equal(res.topAreas.length, 3);
    assert.deepEqual(res.topAreas.map(x => x.area), ['MC_SJLNOR_Z3', 'MC_SISIDR_Z1', 'MC_CALLAO_Z2']);
});
