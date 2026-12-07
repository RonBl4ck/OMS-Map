const assert = require('node:assert/strict');
const test = require('node:test');

const OrganicAreaUtils = require('../assets/js/utils/organicAreaUtils.js');
const {
    JC_PALETTE,
    getJcColor,
    clusterPointsByDistance,
    buildComponentConnectors,
    buildOrganicJcArea,
} = OrganicAreaUtils;

/**
 * Ray-casting point-in-ring test for [lat, lon] coordinates.
 */
function pointInRing(lat, lon, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const yi = ring[i][0];
        const xi = ring[i][1];
        const yj = ring[j][0];
        const xj = ring[j][1];
        const intersects = ((yi > lat) !== (yj > lat)) &&
            (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
        if (intersects) inside = !inside;
    }
    return inside;
}

/**
 * Even-odd fill rule test across all rings of a component (handles outer rings + holes).
 */
function pointInsideComponent(lat, lon, component) {
    let crossings = 0;
    for (const ring of component.rings) {
        if (pointInRing(lat, lon, ring)) {
            crossings += 1;
        }
    }
    return crossings % 2 === 1;
}

function pointInsideAnyComponent(lat, lon, components) {
    return components.some(comp => pointInsideComponent(lat, lon, comp));
}

/**
 * Helper: offset a Lima base coordinate by meters (eastMeters, northMeters).
 */
function offsetMeters(baseLat, baseLon, eastMeters, northMeters) {
    const mPerLat = 111320;
    const mPerLon = 111320 * Math.cos((baseLat * Math.PI) / 180);
    return {
        lat: baseLat + northMeters / mPerLat,
        lon: baseLon + eastMeters / mPerLon,
    };
}

test('UMD export attaches OrganicAreaUtils to module.exports and globalThis', () => {
    assert.equal(typeof OrganicAreaUtils.getJcColor, 'function');
    assert.equal(typeof OrganicAreaUtils.clusterPointsByDistance, 'function');
    assert.equal(typeof OrganicAreaUtils.buildComponentConnectors, 'function');
    assert.equal(typeof OrganicAreaUtils.buildOrganicJcArea, 'function');
    assert.equal(globalThis.OrganicAreaUtils, OrganicAreaUtils);
});

test('getJcColor is deterministic, normalizes case/whitespace, returns valid hex, and avoids SED purple', () => {
    const hexRe = /^#[0-9a-f]{6}$/i;

    const c1 = getJcColor('Juan Perez');
    const c2 = getJcColor('  juan perez  ');
    const c3 = getJcColor('JUAN PEREZ');
    assert.deepEqual(c1, c2);
    assert.deepEqual(c1, c3);

    assert.match(c1.stroke, hexRe);
    assert.match(c1.fill, hexRe);
    assert.match(c1.text, hexRe);

    // Every palette entry must be valid hex and distinct from SED purple #6d5bd0
    assert.equal(JC_PALETTE.length, 12);
    for (const swatch of JC_PALETTE) {
        assert.match(swatch.stroke, hexRe);
        assert.match(swatch.fill, hexRe);
        assert.match(swatch.text, hexRe);
        assert.notEqual(swatch.stroke.toLowerCase(), '#6d5bd0');
        assert.notEqual(swatch.fill.toLowerCase(), '#6d5bd0');
        assert.notEqual(swatch.text.toLowerCase(), '#6d5bd0');
    }

    // Mutating returned object does not mutate internal palette
    c1.stroke = '#000000';
    assert.notEqual(getJcColor('Juan Perez').stroke, '#000000');

    // Empty / nullish names still return valid color triplet
    const emptyColor = getJcColor('');
    assert.deepEqual(emptyColor, getJcColor(null));
    assert.deepEqual(emptyColor, getJcColor(undefined));
    assert.match(emptyColor.stroke, hexRe);
});

test('clusterPointsByDistance groups nearby points and splits distant points (>1500m)', () => {
    const baseLat = -12.05;
    const baseLon = -77.04;

    const p1 = { id: 'A1', ...offsetMeters(baseLat, baseLon, 0, 0) };
    const p2 = { id: 'A2', ...offsetMeters(baseLat, baseLon, 800, 0) };
    const p3 = { id: 'A3', ...offsetMeters(baseLat, baseLon, 1600, 0) }; // chained via p2 (800m from p2)
    const p4 = { id: 'B1', ...offsetMeters(baseLat, baseLon, 4000, 0) }; // 2400m from p3 -> separate cluster
    const p5 = { id: 'B2', ...offsetMeters(baseLat, baseLon, 4500, 300) }; // ~583m from p4 -> same as B1
    const invalid1 = { id: 'BAD1', lat: NaN, lon: -77.04 };
    const invalid2 = { id: 'BAD2', lat: '', lon: '' };
    const invalid3 = null;

    const clusters = clusterPointsByDistance([p1, p2, p3, p4, p5, invalid1, invalid2, invalid3], 1500);

    assert.equal(clusters.length, 2);
    const sizes = clusters.map(c => c.length).sort((a, b) => a - b);
    assert.deepEqual(sizes, [2, 3]);

    const idsA = clusters.find(c => c.length === 3).map(p => p.id).sort();
    const idsB = clusters.find(c => c.length === 2).map(p => p.id).sort();
    assert.deepEqual(idsA, ['A1', 'A2', 'A3']);
    assert.deepEqual(idsB, ['B1', 'B2']);
});

test('buildComponentConnectors computes Prim MST connectors with closest point pairs', () => {
    const baseLat = -12.05;
    const baseLon = -77.04;

    // 0 or 1 component => no connectors
    assert.deepEqual(buildComponentConnectors([]), []);
    assert.deepEqual(buildComponentConnectors([[offsetMeters(baseLat, baseLon, 0, 0)]]), []);

    // 3 components arranged in a line: C0 (0m..200m), C1 (2000m..2200m), C2 (5000m)
    const c0Left = offsetMeters(baseLat, baseLon, 0, 0);
    const c0Right = offsetMeters(baseLat, baseLon, 200, 0);
    const c1Left = offsetMeters(baseLat, baseLon, 2000, 0);
    const c1Right = offsetMeters(baseLat, baseLon, 2200, 0);
    const c2Solo = offsetMeters(baseLat, baseLon, 5000, 0);

    const connectors = buildComponentConnectors([
        [c0Left, c0Right],
        [c1Left, c1Right],
        [c2Solo],
    ]);

    // MST of 3 components has 2 edges: (c0Right <-> c1Left) and (c1Right <-> c2Solo)
    assert.equal(connectors.length, 2);

    const hasEdge = (ptA, ptB) => connectors.some(([a, b]) => (
        (Math.abs(a[0] - ptA.lat) < 1e-9 && Math.abs(a[1] - ptA.lon) < 1e-9 &&
         Math.abs(b[0] - ptB.lat) < 1e-9 && Math.abs(b[1] - ptB.lon) < 1e-9) ||
        (Math.abs(a[0] - ptB.lat) < 1e-9 && Math.abs(a[1] - ptB.lon) < 1e-9 &&
         Math.abs(b[0] - ptA.lat) < 1e-9 && Math.abs(b[1] - ptA.lon) < 1e-9)
    ));

    assert.ok(hasEdge(c0Right, c1Left), 'MST must link C0 and C1 via their closest pair');
    assert.ok(hasEdge(c1Right, c2Solo), 'MST must link C1 and C2 via their closest pair');
});

test('buildOrganicJcArea "agua y aceite": foreign/SIN JC point surrounded by 4 own points is NOT covered', () => {
    const baseLat = -12.06;
    const baseLon = -77.03;

    // 4 own points forming a 260m square around the center
    const ownPoints = [
        offsetMeters(baseLat, baseLon, -130, -130),
        offsetMeters(baseLat, baseLon, 130, -130),
        offsetMeters(baseLat, baseLon, 130, 130),
        offsetMeters(baseLat, baseLon, -130, 130),
    ];

    // Foreign / SIN JC point right in the middle
    const foreignCenter = offsetMeters(baseLat, baseLon, 0, 0);

    const result = buildOrganicJcArea(ownPoints, [foreignCenter]);

    assert.equal(result.components.length, 1);
    assert.equal(result.connectors.length, 0);
    const comp = result.components[0];
    assert.equal(comp.count, 4);
    assert.ok(comp.rings.length >= 1, 'must produce at least one outer ring');

    // Foreign point MUST NOT be inside the organic area (even-odd hole-aware check)
    assert.equal(
        pointInsideComponent(foreignCenter.lat, foreignCenter.lon, comp),
        false,
        'foreign/SIN JC point in the middle of 4 own points must be excluded'
    );

    // Every own point MUST be inside the organic area
    for (const pt of ownPoints) {
        assert.equal(
            pointInsideComponent(pt.lat, pt.lon, comp),
            true,
            'each own point must be enclosed in the organic area'
        );
    }
});

test('buildOrganicJcArea carves an explicit interior hole when own points fully encircle a foreign point', () => {
    const baseLat = -12.065;
    const baseLon = -77.035;

    // 6 own points in a hexagon of radius 160m around the foreign point
    const ownPoints = [];
    for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * Math.PI * 2;
        ownPoints.push(offsetMeters(baseLat, baseLon, Math.cos(angle) * 160, Math.sin(angle) * 160));
    }
    const foreignCenter = offsetMeters(baseLat, baseLon, 0, 0);

    const result = buildOrganicJcArea(ownPoints, [foreignCenter]);
    assert.equal(result.components.length, 1);
    const comp = result.components[0];

    assert.ok(comp.rings.length >= 2, `expected outer ring + carved hole, got ${comp.rings.length} ring(s)`);
    assert.equal(
        pointInsideComponent(foreignCenter.lat, foreignCenter.lon, comp),
        false,
        'foreign point inside carved hole must not be covered'
    );
    for (const pt of ownPoints) {
        assert.equal(
            pointInsideComponent(pt.lat, pt.lon, comp),
            true,
            'all 6 encircling own points must be covered'
        );
    }
});

test('buildOrganicJcArea "agua y aceite": foreign point inside 3 own points triangle is NOT covered', () => {
    const baseLat = -12.04;
    const baseLon = -77.05;

    const ownPoints = [
        offsetMeters(baseLat, baseLon, 0, 140),
        offsetMeters(baseLat, baseLon, -130, -100),
        offsetMeters(baseLat, baseLon, 130, -100),
    ];
    const foreignMid = offsetMeters(baseLat, baseLon, 0, 0);

    const result = buildOrganicJcArea(ownPoints, [foreignMid]);
    assert.equal(result.components.length, 1);
    const comp = result.components[0];

    assert.equal(
        pointInsideComponent(foreignMid.lat, foreignMid.lon, comp),
        false,
        'foreign point in center of 3 own points must remain outside'
    );

    for (const pt of ownPoints) {
        assert.equal(
            pointInsideComponent(pt.lat, pt.lon, comp),
            true,
            'all 3 own points must remain inside'
        );
    }
});

test('buildOrganicJcArea keeps own tickets INSIDE their own area even when a foreign JC ticket is 40m away (same SED)', () => {
    const baseLat = -12.055;
    const baseLon = -77.045;
    const caleroPt = offsetMeters(baseLat, baseLon, -20, 0);
    const santiagoPt = offsetMeters(baseLat, baseLon, 20, 0);

    const caleroArea = buildOrganicJcArea([caleroPt], [santiagoPt]);
    const santiagoArea = buildOrganicJcArea([santiagoPt], [caleroPt]);

    assert.equal(caleroArea.components.length, 1);
    assert.equal(santiagoArea.components.length, 1);

    assert.equal(pointInsideComponent(caleroPt.lat, caleroPt.lon, caleroArea.components[0]), true, 'Calero ticket must be INSIDE Calero area');
    assert.equal(pointInsideComponent(santiagoPt.lat, santiagoPt.lon, caleroArea.components[0]), false, 'Santiago ticket must be OUTSIDE Calero area');

    assert.equal(pointInsideComponent(santiagoPt.lat, santiagoPt.lon, santiagoArea.components[0]), true, 'Santiago ticket must be INSIDE Santiago area');
    assert.equal(pointInsideComponent(caleroPt.lat, caleroPt.lon, santiagoArea.components[0]), false, 'Calero ticket must be OUTSIDE Santiago area');
});

test('buildOrganicJcArea Propuesta 3 (rodeo curvo): routes around a middle obstacle on the clear side as 1 continuous component', () => {
    const baseLat = -12.055;
    const baseLon = -77.045;
    const ownA = offsetMeters(baseLat, baseLon, -300, 0);
    const ownB = offsetMeters(baseLat, baseLon, 300, 0);
    // Middle obstacle (like JC SOTO DAVID) + lower obstacle (like JC JOHAO), leaving the upper side clear
    const midObstacle = offsetMeters(baseLat, baseLon, 0, 0);
    const lowerObstacle = offsetMeters(baseLat, baseLon, -80, -180);

    const res = buildOrganicJcArea([ownA, ownB], [midObstacle, lowerObstacle]);
    assert.equal(res.components.length, 1, 'Should route around obstacle into 1 continuous organic area');
    assert.equal(res.connectors.length, 0, 'No dashed cut connector needed when curved detour succeeds');
    assert.equal(pointInsideComponent(ownA.lat, ownA.lon, res.components[0]), true);
    assert.equal(pointInsideComponent(ownB.lat, ownB.lon, res.components[0]), true);
    assert.equal(pointInsideComponent(midObstacle.lat, midObstacle.lon, res.components[0]), false);
    assert.equal(pointInsideComponent(lowerObstacle.lat, lowerObstacle.lon, res.components[0]), false);
});

test('buildOrganicJcArea Propuesta 3 (corte limpio + conector): splits into 2 clean droplets with dashed connector when all detour sides are blocked', () => {
    const baseLat = -12.055;
    const baseLon = -77.045;
    const ownA = offsetMeters(baseLat, baseLon, -300, 0);
    const ownB = offsetMeters(baseLat, baseLon, 300, 0);
    // Wall of foreign points blocking center, top, and bottom
    const wall = [
        offsetMeters(baseLat, baseLon, 0, 0),
        offsetMeters(baseLat, baseLon, 0, 150),
        offsetMeters(baseLat, baseLon, 0, 290),
        offsetMeters(baseLat, baseLon, 0, -150),
        offsetMeters(baseLat, baseLon, 0, -290),
    ];

    const res = buildOrganicJcArea([ownA, ownB], wall);
    assert.equal(res.components.length, 2, 'Should split into 2 clean separate droplets when all sides are blocked');
    assert.equal(res.connectors.length, 1, 'Should emit 1 dashed connector between the cut droplets');
    for (const f of wall) {
        for (const comp of res.components) {
            assert.equal(pointInsideComponent(f.lat, f.lon, comp), false, 'Wall foreign point must remain outside');
        }
    }
});

test('buildOrganicJcArea single-point droplet produces a valid closed ring and 0 connectors', () => {
    const baseLat = -12.07;
    const baseLon = -77.02;
    const solo = { lat: baseLat, lon: baseLon };

    const result = buildOrganicJcArea([solo], []);

    assert.equal(result.connectors.length, 0);
    assert.equal(result.components.length, 1);

    const comp = result.components[0];
    assert.equal(comp.count, 1);
    assert.equal(comp.rings.length, 1);
    assert.ok(comp.rings[0].length >= 12, 'smoothed droplet ring should have many vertices');
    assert.ok(Math.abs(comp.labelCenter[0] - baseLat) < 1e-9);
    assert.ok(Math.abs(comp.labelCenter[1] - baseLon) < 1e-9);
    assert.equal(pointInsideComponent(baseLat, baseLon, comp), true, 'droplet ring must enclose the single point');
});

test('buildOrganicJcArea splits distant groups (>1500m) and generates MST dashed connectors', () => {
    const baseLat = -12.05;
    const baseLon = -77.04;

    const ownPoints = [
        offsetMeters(baseLat, baseLon, 0, 0),
        offsetMeters(baseLat, baseLon, 120, 40),
        offsetMeters(baseLat, baseLon, 2600, 0),
        offsetMeters(baseLat, baseLon, 2700, -50),
    ];

    const result = buildOrganicJcArea(ownPoints, [], { maxLinkMeters: 1500 });

    assert.equal(result.components.length, 2);
    assert.equal(result.connectors.length, 1);
    for (const comp of result.components) {
        assert.equal(comp.count, 2);
        assert.ok(comp.rings.length >= 1);
    }
    for (const pt of ownPoints) {
        assert.equal(pointInsideAnyComponent(pt.lat, pt.lon, result.components), true);
    }
});

test('buildOrganicJcArea edge cases: empty ownPoints, co-located foreign point, invalid/NaN coords', () => {
    // 1. Empty ownPoints
    const emptyRes = buildOrganicJcArea([], [{ lat: -12.05, lon: -77.04 }]);
    assert.deepEqual(emptyRes, { components: [], connectors: [] });

    // 2. All invalid ownPoints
    const invalidRes = buildOrganicJcArea(
        [{ lat: NaN, lon: -77.04 }, { lat: null, lon: undefined }, { lat: '', lon: '' }, 'bad'],
        [{ lat: -12.05, lon: -77.04 }]
    );
    assert.deepEqual(invalidRes, { components: [], connectors: [] });

    // 3. Co-located foreign point at exact same lat/lon as a single own point (must never throw)
    const colocated = { lat: -12.055, lon: -77.045 };
    const colocatedRes = buildOrganicJcArea([colocated], [colocated]);
    assert.equal(colocatedRes.components.length, 1);
    assert.equal(colocatedRes.connectors.length, 0);
    assert.equal(colocatedRes.components[0].count, 1);
    assert.ok(Array.isArray(colocatedRes.components[0].rings));
    assert.equal(
        pointInsideComponent(colocated.lat, colocated.lon, colocatedRes.components[0]),
        false,
        'co-located foreign point must not be covered'
    );

    // 4. Mixed valid and invalid foreignPoints
    const mixedRes = buildOrganicJcArea(
        [{ lat: -12.05, lon: -77.04 }],
        [{ lat: NaN, lon: NaN }, null, { lat: '', lon: -77.04 }]
    );
    assert.equal(mixedRes.components.length, 1);
    assert.equal(mixedRes.components[0].rings.length, 1);
});
