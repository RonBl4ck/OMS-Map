/**
 * OMS Organic Area Utilities ("Agua y Aceite" / Bubble Sets + Marching Squares)
 * Pure-JS, zero-dependency computational geometry for organic JC technician areas
 * with foreign-point repulsion (other JCs and SIN JC), distance clustering, and MST connectors.
 * UMD / Vanilla friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.OrganicAreaUtils = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.OrganicAreaUtils = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
    const METERS_PER_LAT = 111320;

    /**
     * 12-color high-contrast categorical palette (distinct from SED purple #6d5bd0).
     */
    const JC_PALETTE = [
        { stroke: '#059669', fill: '#10b981', text: '#065f46' }, // Emerald
        { stroke: '#0284c7', fill: '#0ea5e9', text: '#075985' }, // Sky Blue
        { stroke: '#d97706', fill: '#f59e0b', text: '#92400e' }, // Amber
        { stroke: '#e11d48', fill: '#f43f5e', text: '#9f1239' }, // Rose
        { stroke: '#0d9488', fill: '#14b8a6', text: '#115e59' }, // Teal
        { stroke: '#ea580c', fill: '#f97316', text: '#9a3412' }, // Orange
        { stroke: '#2563eb', fill: '#3b82f6', text: '#1e40af' }, // Cobalt
        { stroke: '#db2777', fill: '#ec4899', text: '#9d174d' }, // Pink
        { stroke: '#65a30d', fill: '#84cc16', text: '#3f6212' }, // Lime
        { stroke: '#dc2626', fill: '#ef4444', text: '#991b1b' }, // Crimson
        { stroke: '#0891b2', fill: '#06b6d4', text: '#155e75' }, // Cyan
        { stroke: '#ca8a04', fill: '#eab308', text: '#854d0e' }, // Ochre
    ];

    function isValidCoordValue(value) {
        if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
            return false;
        }
        return Number.isFinite(Number(value));
    }

    function extractLatLon(point) {
        if (!point || typeof point !== 'object') return null;
        if (Array.isArray(point)) {
            if (point.length >= 2 && isValidCoordValue(point[0]) && isValidCoordValue(point[1])) {
                return [Number(point[0]), Number(point[1])];
            }
            return null;
        }
        if (isValidCoordValue(point.lat) && isValidCoordValue(point.lon)) {
            return [Number(point.lat), Number(point.lon)];
        }
        if (isValidCoordValue(point.lat) && isValidCoordValue(point.lng)) {
            return [Number(point.lat), Number(point.lng)];
        }
        return null;
    }

    function hashFnv1a(str) {
        let hash = 0x811c9dc5;
        for (let i = 0; i < str.length; i += 1) {
            hash ^= str.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193);
        }
        return hash >>> 0;
    }

    /**
     * Deterministically maps a JC technician name to a high-contrast color triplet.
     * @param {string} jcName
     * @returns {{ stroke: string, fill: string, text: string }}
     */
    function getJcColor(jcName) {
        const normalized = String(jcName || '').trim().toUpperCase();
        const idx = hashFnv1a(normalized) % JC_PALETTE.length;
        const swatch = JC_PALETTE[idx];
        return {
            stroke: swatch.stroke,
            fill: swatch.fill,
            text: swatch.text,
        };
    }

    function createProjection(latLonPairs) {
        if (!latLonPairs || latLonPairs.length === 0) {
            return {
                lat0: 0,
                lon0: 0,
                metersPerLat: METERS_PER_LAT,
                metersPerLon: METERS_PER_LAT,
                project: () => [0, 0],
                unproject: () => [0, 0],
            };
        }
        let sumLat = 0;
        let sumLon = 0;
        for (let i = 0; i < latLonPairs.length; i += 1) {
            sumLat += latLonPairs[i][0];
            sumLon += latLonPairs[i][1];
        }
        const lat0 = sumLat / latLonPairs.length;
        const lon0 = sumLon / latLonPairs.length;
        const cosLat = Math.cos((lat0 * Math.PI) / 180);
        const metersPerLon = Math.max(1e-6, METERS_PER_LAT * cosLat);
        return {
            lat0,
            lon0,
            metersPerLat: METERS_PER_LAT,
            metersPerLon,
            project: ([lat, lon]) => [(lon - lon0) * metersPerLon, (lat - lat0) * METERS_PER_LAT],
            unproject: ([x, y]) => [lat0 + y / METERS_PER_LAT, lon0 + x / metersPerLon],
        };
    }

    /**
     * Groups valid points into connected components where two points are linked
     * if their local metric distance is <= maxLinkMeters (BFS).
     * @param {Array<object|Array<number>>} points
     * @param {number} [maxLinkMeters=1500]
     * @returns {Array<Array<object|Array<number>>>}
     */
    function clusterPointsByDistance(points, maxLinkMeters = 1500) {
        if (!Array.isArray(points) || points.length === 0) return [];

        const validItems = [];
        const coords = [];
        for (let i = 0; i < points.length; i += 1) {
            const ll = extractLatLon(points[i]);
            if (ll) {
                validItems.push(points[i]);
                coords.push(ll);
            }
        }
        if (validItems.length === 0) return [];

        const limit = Number.isFinite(Number(maxLinkMeters)) ? Math.max(0, Number(maxLinkMeters)) : 1500;
        const limitSq = limit * limit;
        const proj = createProjection(coords);
        const xy = coords.map(proj.project);

        const n = validItems.length;
        const visited = new Uint8Array(n);
        const components = [];

        for (let start = 0; start < n; start += 1) {
            if (visited[start]) continue;
            visited[start] = 1;
            const queue = [start];
            let head = 0;
            const comp = [];

            while (head < queue.length) {
                const u = queue[head++];
                comp.push(validItems[u]);
                const ux = xy[u][0];
                const uy = xy[u][1];

                for (let v = 0; v < n; v += 1) {
                    if (visited[v]) continue;
                    const dx = xy[v][0] - ux;
                    const dy = xy[v][1] - uy;
                    if (dx * dx + dy * dy <= limitSq) {
                        visited[v] = 1;
                        queue.push(v);
                    }
                }
            }
            components.push(comp);
        }

        return components;
    }

    /**
     * Computes a Minimum Spanning Tree (Prim's algorithm) connecting components
     * via the closest pair of points between each linked component pair.
     * @param {Array<Array<object|Array<number>>>} components
     * @returns {Array<[[number, number], [number, number]]>}
     */
    function buildComponentConnectors(components) {
        if (!Array.isArray(components) || components.length < 2) return [];

        const cleanComponents = [];
        const allCoords = [];
        for (let c = 0; c < components.length; c += 1) {
            const comp = components[c];
            if (!Array.isArray(comp)) continue;
            const compCoords = [];
            for (let i = 0; i < comp.length; i += 1) {
                const ll = extractLatLon(comp[i]);
                if (ll) {
                    compCoords.push(ll);
                    allCoords.push(ll);
                }
            }
            if (compCoords.length > 0) {
                cleanComponents.push(compCoords);
            }
        }

        const k = cleanComponents.length;
        if (k < 2) return [];

        const proj = createProjection(allCoords);
        const compXY = cleanComponents.map(list => list.map(proj.project));

        function closestPairBetween(aIdx, bIdx) {
            const listA = compXY[aIdx];
            const listB = compXY[bIdx];
            let bestDistSq = Infinity;
            let bestI = 0;
            let bestJ = 0;
            for (let i = 0; i < listA.length; i += 1) {
                const ax = listA[i][0];
                const ay = listA[i][1];
                for (let j = 0; j < listB.length; j += 1) {
                    const dx = listB[j][0] - ax;
                    const dy = listB[j][1] - ay;
                    const dSq = dx * dx + dy * dy;
                    if (dSq < bestDistSq) {
                        bestDistSq = dSq;
                        bestI = i;
                        bestJ = j;
                    }
                }
            }
            return {
                distSq: bestDistSq,
                pair: [
                    [cleanComponents[aIdx][bestI][0], cleanComponents[aIdx][bestI][1]],
                    [cleanComponents[bIdx][bestJ][0], cleanComponents[bIdx][bestJ][1]],
                ],
            };
        }

        const inTree = new Uint8Array(k);
        inTree[0] = 1;
        const bestDistSq = new Float64Array(k).fill(Infinity);
        const bestPair = new Array(k).fill(null);

        for (let j = 1; j < k; j += 1) {
            const res = closestPairBetween(0, j);
            bestDistSq[j] = res.distSq;
            bestPair[j] = res.pair;
        }

        const connectors = [];
        for (let step = 1; step < k; step += 1) {
            let nextComp = -1;
            let minD = Infinity;
            for (let j = 0; j < k; j += 1) {
                if (!inTree[j] && bestDistSq[j] < minD) {
                    minD = bestDistSq[j];
                    nextComp = j;
                }
            }
            if (nextComp === -1) break;
            inTree[nextComp] = 1;
            if (bestPair[nextComp]) {
                connectors.push(bestPair[nextComp]);
            }

            for (let j = 0; j < k; j += 1) {
                if (inTree[j]) continue;
                const res = closestPairBetween(nextComp, j);
                if (res.distSq < bestDistSq[j]) {
                    bestDistSq[j] = res.distSq;
                    bestPair[j] = res.pair;
                }
            }
        }

        return connectors;
    }

    /**
     * Builds an internal MST over projected points (Prim's algorithm),
     * returning index pairs [u, v] for edges with length <= maxLinkMeters.
     */
    function buildInternalMstEdges(xyPoints, maxLinkMeters) {
        const n = xyPoints.length;
        if (n < 2) return [];
        const maxSq = maxLinkMeters * maxLinkMeters;
        const inTree = new Uint8Array(n);
        const minDistSq = new Float64Array(n).fill(Infinity);
        const parent = new Int32Array(n).fill(-1);

        inTree[0] = 1;
        for (let i = 1; i < n; i += 1) {
            const dx = xyPoints[i][0] - xyPoints[0][0];
            const dy = xyPoints[i][1] - xyPoints[0][1];
            minDistSq[i] = dx * dx + dy * dy;
            parent[i] = 0;
        }

        const edges = [];
        for (let step = 1; step < n; step += 1) {
            let u = -1;
            let best = Infinity;
            for (let i = 0; i < n; i += 1) {
                if (!inTree[i] && minDistSq[i] < best) {
                    best = minDistSq[i];
                    u = i;
                }
            }
            if (u === -1) break;
            inTree[u] = 1;
            if (parent[u] !== -1 && best <= maxSq && best > 1e-6) {
                edges.push([parent[u], u]);
            }
            const ux = xyPoints[u][0];
            const uy = xyPoints[u][1];
            for (let v = 0; v < n; v += 1) {
                if (inTree[v]) continue;
                const dx = xyPoints[v][0] - ux;
                const dy = xyPoints[v][1] - uy;
                const dSq = dx * dx + dy * dy;
                if (dSq < minDistSq[v]) {
                    minDistSq[v] = dSq;
                    parent[v] = u;
                }
            }
        }
        return edges;
    }

    function pointToSegmentInfo(px, py, ax, ay, bx, by) {
        const abx = bx - ax;
        const aby = by - ay;
        const lenSq = abx * abx + aby * aby;
        if (lenSq <= 1e-12) {
            const dx = px - ax;
            const dy = py - ay;
            return { distSq: dx * dx + dy * dy, t: 0 };
        }
        let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const cx = ax + t * abx;
        const cy = ay + t * aby;
        const dx = px - cx;
        const dy = py - cy;
        return { distSq: dx * dx + dy * dy, t };
    }

    /**
     * Hybrid obstacle router for internal MST bridges:
     * - If straight edge A-B is clear of foreign points, keeps straight bridge.
     * - If blocked, attempts a curved quadratic Bezier detour around the obstacle on the clearest side.
     * - If both sides are blocked or detour is too wide, cuts the bridge cleanly and emits a dashed connector.
     */
    function routeOrCutMstEdges(mstEdges, ownXY, ownCoords, nearbyForeignXY, repulsionRadiusMeters) {
        const routedSegments = [];
        const cutConnectors = [];
        const blockClearance = Math.max(repulsionRadiusMeters * 1.15, 100);
        const blockClearanceSq = blockClearance * blockClearance;
        const detourClearance = Math.max(repulsionRadiusMeters * 1.0, 95);
        const detourClearanceSq = detourClearance * detourClearance;
        const ARC_STEPS = 6;

        for (let e = 0; e < mstEdges.length; e += 1) {
            const [u, v] = mstEdges[e];
            const A = ownXY[u];
            const B = ownXY[v];
            const dx = B[0] - A[0];
            const dy = B[1] - A[1];
            const len = Math.hypot(dx, dy);
            if (len <= 1e-3) continue;

            // Check if any foreign point blocks the interior of straight segment A-B
            let blocked = false;
            for (let f = 0; f < nearbyForeignXY.length; f += 1) {
                const info = pointToSegmentInfo(nearbyForeignXY[f][0], nearbyForeignXY[f][1], A[0], A[1], B[0], B[1]);
                if (info.t > 0.06 && info.t < 0.94 && info.distSq < blockClearanceSq) {
                    blocked = true;
                    break;
                }
            }

            if (!blocked) {
                routedSegments.push([A, B]);
                continue;
            }

            // Attempt curved Bezier detour on both perpendicular sides (+1 and -1)
            const ux = dx / len;
            const uy = dy / len;
            const nx = -uy;
            const ny = ux;
            const midX = (A[0] + B[0]) * 0.5;
            const midY = (A[1] + B[1]) * 0.5;
            const maxDetour = Math.min(340, len * 0.65);
            const candidateOffsets = [145, 215, 290].filter((off) => off <= maxDetour);
            if (candidateOffsets.length === 0 && maxDetour >= 95) {
                candidateOffsets.push(maxDetour);
            }

            let bestCandidate = null;

            for (let oi = 0; oi < candidateOffsets.length; oi += 1) {
                const offset = candidateOffsets[oi];
                for (let sideIdx = 0; sideIdx < 2; sideIdx += 1) {
                    const side = sideIdx === 0 ? 1 : -1;
                    const ctrlX = midX + side * nx * (2 * offset);
                    const ctrlY = midY + side * ny * (2 * offset);

                    const pts = [];
                    for (let s = 0; s <= ARC_STEPS; s += 1) {
                        const t = s / ARC_STEPS;
                        const omt = 1 - t;
                        pts.push([
                            omt * omt * A[0] + 2 * omt * t * ctrlX + t * t * B[0],
                            omt * omt * A[1] + 2 * omt * t * ctrlY + t * t * B[1],
                        ]);
                    }

                    let arcLen = 0;
                    for (let s = 0; s < ARC_STEPS; s += 1) {
                        arcLen += Math.hypot(pts[s + 1][0] - pts[s][0], pts[s + 1][1] - pts[s][1]);
                    }
                    if (arcLen > len * 1.8) continue;

                    let minForeignDistSq = Infinity;
                    let arcBlocked = false;
                    for (let f = 0; f < nearbyForeignXY.length; f += 1) {
                        const fx = nearbyForeignXY[f][0];
                        const fy = nearbyForeignXY[f][1];
                        for (let s = 0; s < ARC_STEPS; s += 1) {
                            const info = pointToSegmentInfo(fx, fy, pts[s][0], pts[s][1], pts[s + 1][0], pts[s + 1][1]);
                            // Ignore tiny endpoint zones right at A (s=0, t<=0.25) and B (s=last, t>=0.75)
                            if (s === 0 && info.t <= 0.25) continue;
                            if (s === ARC_STEPS - 1 && info.t >= 0.75) continue;
                            if (info.distSq < minForeignDistSq) minForeignDistSq = info.distSq;
                            if (info.distSq < detourClearanceSq) {
                                arcBlocked = true;
                                break;
                            }
                        }
                        if (arcBlocked) break;
                    }

                    if (!arcBlocked) {
                        // Prefer smaller offset first; at equal offset pick side with largest clearance
                        if (
                            !bestCandidate ||
                            offset < bestCandidate.offset ||
                            (offset === bestCandidate.offset && minForeignDistSq > bestCandidate.minForeignDistSq)
                        ) {
                            bestCandidate = { offset, minForeignDistSq, pts };
                        }
                    }
                }
                if (bestCandidate) break; // Found a clear detour at the smallest comfortable offset
            }

            if (bestCandidate) {
                for (let s = 0; s < ARC_STEPS; s += 1) {
                    routedSegments.push([bestCandidate.pts[s], bestCandidate.pts[s + 1]]);
                }
            } else {
                // Both sides blocked or detour too wide -> clean cut + dashed connector
                cutConnectors.push([ownCoords[u], ownCoords[v]]);
            }
        }

        return { routedSegments, cutConnectors };
    }

    function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
        const abx = bx - ax;
        const aby = by - ay;
        const lenSq = abx * abx + aby * aby;
        if (lenSq <= 1e-12) {
            const dx = px - ax;
            const dy = py - ay;
            return dx * dx + dy * dy;
        }
        let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const cx = ax + t * abx;
        const cy = ay + t * aby;
        const dx = px - cx;
        const dy = py - cy;
        return dx * dx + dy * dy;
    }

    /**
     * Marching Squares contour extraction with interior (F >= threshold) on the LEFT.
     * Returns an array of closed rings in projected [x, y] coordinates.
     */
    function extractMarchingSquaresRings(grid, nx, ny, minX, minY, dx, dy, threshold) {
        const stride = nx + 1;
        const nextMap = new Map();
        const edgePoints = new Map();

        function edgeKey(i, j, edgeId) {
            switch (edgeId) {
                case 0: return `H:${i},${j}`;       // bottom
                case 1: return `V:${i + 1},${j}`;   // right
                case 2: return `H:${i},${j + 1}`;   // top
                case 3: return `V:${i},${j}`;       // left
                default: return '';
            }
        }

        function interpT(va, vb) {
            const denom = vb - va;
            if (Math.abs(denom) < 1e-12) return 0.5;
            const t = (threshold - va) / denom;
            if (t < 1e-4) return 1e-4;
            if (t > 1 - 1e-4) return 1 - 1e-4;
            return t;
        }

        function getEdgePoint(i, j, edgeId, v0, v1, v2, v3) {
            const key = edgeKey(i, j, edgeId);
            const cached = edgePoints.get(key);
            if (cached) return { key, pt: cached };

            const x0 = minX + i * dx;
            const y0 = minY + j * dy;
            let pt;
            if (edgeId === 0) {
                const t = interpT(v0, v1);
                pt = [x0 + t * dx, y0];
            } else if (edgeId === 1) {
                const t = interpT(v1, v2);
                pt = [x0 + dx, y0 + t * dy];
            } else if (edgeId === 2) {
                const t = interpT(v3, v2);
                pt = [x0 + t * dx, y0 + dy];
            } else {
                const t = interpT(v0, v3);
                pt = [x0, y0 + t * dy];
            }
            edgePoints.set(key, pt);
            return { key, pt };
        }

        function addSegment(i, j, fromEdge, toEdge, v0, v1, v2, v3) {
            const a = getEdgePoint(i, j, fromEdge, v0, v1, v2, v3);
            const b = getEdgePoint(i, j, toEdge, v0, v1, v2, v3);
            nextMap.set(a.key, b.key);
        }

        for (let j = 0; j < ny; j += 1) {
            const row0 = j * stride;
            const row1 = (j + 1) * stride;
            for (let i = 0; i < nx; i += 1) {
                const v0 = grid[row0 + i];         // bl
                const v1 = grid[row0 + i + 1];     // br
                const v2 = grid[row1 + i + 1];     // tr
                const v3 = grid[row1 + i];         // tl

                const mask =
                    (v0 >= threshold ? 1 : 0) |
                    (v1 >= threshold ? 2 : 0) |
                    (v2 >= threshold ? 4 : 0) |
                    (v3 >= threshold ? 8 : 0);

                if (mask === 0 || mask === 15) continue;

                switch (mask) {
                    case 1: addSegment(i, j, 0, 3, v0, v1, v2, v3); break;
                    case 2: addSegment(i, j, 1, 0, v0, v1, v2, v3); break;
                    case 3: addSegment(i, j, 1, 3, v0, v1, v2, v3); break;
                    case 4: addSegment(i, j, 2, 1, v0, v1, v2, v3); break;
                    case 5: {
                        const vc = (v0 + v1 + v2 + v3) * 0.25;
                        if (vc >= threshold) {
                            addSegment(i, j, 0, 1, v0, v1, v2, v3);
                            addSegment(i, j, 2, 3, v0, v1, v2, v3);
                        } else {
                            addSegment(i, j, 0, 3, v0, v1, v2, v3);
                            addSegment(i, j, 2, 1, v0, v1, v2, v3);
                        }
                        break;
                    }
                    case 6: addSegment(i, j, 2, 0, v0, v1, v2, v3); break;
                    case 7: addSegment(i, j, 2, 3, v0, v1, v2, v3); break;
                    case 8: addSegment(i, j, 3, 2, v0, v1, v2, v3); break;
                    case 9: addSegment(i, j, 0, 2, v0, v1, v2, v3); break;
                    case 10: {
                        const vc = (v0 + v1 + v2 + v3) * 0.25;
                        if (vc >= threshold) {
                            addSegment(i, j, 1, 2, v0, v1, v2, v3);
                            addSegment(i, j, 3, 0, v0, v1, v2, v3);
                        } else {
                            addSegment(i, j, 1, 0, v0, v1, v2, v3);
                            addSegment(i, j, 3, 2, v0, v1, v2, v3);
                        }
                        break;
                    }
                    case 11: addSegment(i, j, 1, 2, v0, v1, v2, v3); break;
                    case 12: addSegment(i, j, 3, 1, v0, v1, v2, v3); break;
                    case 13: addSegment(i, j, 0, 1, v0, v1, v2, v3); break;
                    case 14: addSegment(i, j, 3, 0, v0, v1, v2, v3); break;
                    default: break;
                }
            }
        }

        const visited = new Set();
        const rings = [];

        for (const startKey of nextMap.keys()) {
            if (visited.has(startKey)) continue;
            const ring = [];
            let curr = startKey;
            let guard = 0;
            const maxSteps = nextMap.size + 2;

            while (curr && !visited.has(curr) && guard < maxSteps) {
                visited.add(curr);
                const pt = edgePoints.get(curr);
                if (pt) ring.push(pt);
                curr = nextMap.get(curr);
                guard += 1;
            }

            if (ring.length >= 3) {
                rings.push(ring);
            }
        }

        return rings;
    }

    /**
     * Applies closed-loop Chaikin corner-cutting smoothing.
     */
    function chaikinSmoothClosed(ring, iterations) {
        if (!Array.isArray(ring) || ring.length < 3 || iterations <= 0) return ring;
        let current = ring;
        for (let iter = 0; iter < iterations; iter += 1) {
            const n = current.length;
            const next = new Array(n * 2);
            for (let i = 0; i < n; i += 1) {
                const p0 = current[i];
                const p1 = current[(i + 1) % n];
                next[i * 2] = [0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]];
                next[i * 2 + 1] = [0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]];
            }
            current = next;
        }
        return current;
    }

    function signedAreaXY(ring) {
        if (!ring || ring.length < 3) return 0;
        let sum = 0;
        for (let i = 0; i < ring.length; i += 1) {
            const a = ring[i];
            const b = ring[(i + 1) % ring.length];
            sum += a[0] * b[1] - b[0] * a[1];
        }
        return sum * 0.5;
    }

    function pointInRingXY(pt, ring) {
        const px = pt[0];
        const py = pt[1];
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0];
            const yi = ring[i][1];
            const xj = ring[j][0];
            const yj = ring[j][1];
            const intersects = ((yi > py) !== (yj > py)) &&
                (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
            if (intersects) inside = !inside;
        }
        return inside;
    }

    /**
     * Groups closed rings into separate polygons, each as [outerRing, ...enclosedHoles],
     * with outer rings CCW (positive area) and holes CW (negative area).
     */
    function groupRingsIntoPolygons(rings) {
        const valid = [];
        for (let i = 0; i < rings.length; i += 1) {
            const area = signedAreaXY(rings[i]);
            if (Math.abs(area) >= 1) {
                valid.push({ ring: rings[i], area, absArea: Math.abs(area) });
            }
        }
        if (valid.length === 0) return [];

        const outers = [];
        const holes = [];

        for (let i = 0; i < valid.length; i += 1) {
            const samplePt = valid[i].ring[0];
            let depth = 0;
            for (let j = 0; j < valid.length; j += 1) {
                if (i === j) continue;
                if (valid[j].absArea > valid[i].absArea && pointInRingXY(samplePt, valid[j].ring)) {
                    depth += 1;
                }
            }
            const isHole = depth % 2 === 1;
            let ordered = valid[i].ring;
            if (!isHole && valid[i].area < 0) {
                ordered = ordered.slice().reverse();
            } else if (isHole && valid[i].area > 0) {
                ordered = ordered.slice().reverse();
            }
            const entry = { ring: ordered, absArea: valid[i].absArea, holes: [] };
            if (isHole) holes.push(entry);
            else outers.push(entry);
        }

        outers.sort((a, b) => b.absArea - a.absArea);
        holes.sort((a, b) => b.absArea - a.absArea);

        for (let h = 0; h < holes.length; h += 1) {
            const holePt = holes[h].ring[0];
            // Assign hole to the smallest outer ring that contains it
            let parentOuter = null;
            for (let o = outers.length - 1; o >= 0; o -= 1) {
                if (outers[o].absArea > holes[h].absArea && pointInRingXY(holePt, outers[o].ring)) {
                    parentOuter = outers[o];
                    break;
                }
            }
            if (parentOuter) {
                parentOuter.holes.push(holes[h].ring);
            }
        }

        return outers.map((o) => [o.ring, ...o.holes]);
    }

    /**
     * Builds organic "agua y aceite" area polygons for a JC technician's points,
     * repelling foreign points (other JCs and SIN JC) so they remain cleanly outside.
     *
     * @param {Array<object|Array<number>>} ownPoints
     * @param {Array<object|Array<number>>} [foreignPoints=[]]
     * @param {object} [options={}]
     * @returns {{ components: Array<{ rings: Array<Array<[number, number]>>, labelCenter: [number, number], count: number }>, connectors: Array<[[number, number], [number, number]]> }}
     */
    function buildOrganicJcArea(ownPoints, foreignPoints = [], options = {}) {
        const maxLinkMeters = Number.isFinite(Number(options.maxLinkMeters)) ? Number(options.maxLinkMeters) : 1500;
        const influenceRadiusMeters = Number.isFinite(Number(options.influenceRadiusMeters)) ? Math.max(20, Number(options.influenceRadiusMeters)) : 130;
        const repulsionRadiusMeters = Number.isFinite(Number(options.repulsionRadiusMeters)) ? Math.max(15, Number(options.repulsionRadiusMeters)) : 90;
        const gridResolution = Number.isFinite(Number(options.gridResolution)) ? Math.max(20, Math.min(128, Math.round(Number(options.gridResolution)))) : 64;
        const threshold = Number.isFinite(Number(options.threshold)) ? Number(options.threshold) : 0.45;
        const smoothIterations = Number.isFinite(Number(options.smoothIterations)) ? Math.max(0, Math.min(4, Math.round(Number(options.smoothIterations)))) : 2;

        const clusters = clusterPointsByDistance(ownPoints, maxLinkMeters);
        if (clusters.length === 0) {
            return { components: [], connectors: [] };
        }

        const cleanForeignCoords = [];
        if (Array.isArray(foreignPoints)) {
            for (let i = 0; i < foreignPoints.length; i += 1) {
                const ll = extractLatLon(foreignPoints[i]);
                if (ll) cleanForeignCoords.push(ll);
            }
        }

        const connectors = buildComponentConnectors(clusters).slice();

        // Gaussian widths calibrated so an isolated own point crosses `threshold` at ~influenceRadiusMeters
        const clampedThreshold = Math.max(0.05, Math.min(0.95, threshold));
        const sigmaOwn = influenceRadiusMeters / Math.sqrt(-2 * Math.log(clampedThreshold));
        const invTwoSigmaOwnSq = 1 / (2 * sigmaOwn * sigmaOwn);
        const sigmaSeg = sigmaOwn * 0.72;
        const invTwoSigmaSegSq = 1 / (2 * sigmaSeg * sigmaSeg);
        const maxSigmaRep = repulsionRadiusMeters * 0.62;

        const padding = Math.max(influenceRadiusMeters * 2.2, 160);
        const foreignFilterMargin = 3 * Math.max(influenceRadiusMeters, repulsionRadiusMeters) + 340;

        const components = [];
        clusters.forEach((cluster) => {
            const ownCoords = [];
            let sumLat = 0;
            let sumLon = 0;
            for (let i = 0; i < cluster.length; i += 1) {
                const ll = extractLatLon(cluster[i]);
                if (ll) {
                    ownCoords.push(ll);
                    sumLat += ll[0];
                    sumLon += ll[1];
                }
            }
            const count = ownCoords.length;
            const fallbackCenter = [sumLat / count, sumLon / count];

            const proj = createProjection(ownCoords);
            const ownXY = ownCoords.map(proj.project);

            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (let i = 0; i < ownXY.length; i += 1) {
                const x = ownXY[i][0];
                const y = ownXY[i][1];
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }

            // Filter foreign points within bounding box + margin
            const nearbyForeignXY = [];
            for (let i = 0; i < cleanForeignCoords.length; i += 1) {
                const fxy = proj.project(cleanForeignCoords[i]);
                if (
                    fxy[0] >= minX - foreignFilterMargin &&
                    fxy[0] <= maxX + foreignFilterMargin &&
                    fxy[1] >= minY - foreignFilterMargin &&
                    fxy[1] <= maxY + foreignFilterMargin
                ) {
                    nearbyForeignXY.push(fxy);
                }
            }

            const mstEdges = buildInternalMstEdges(ownXY, maxLinkMeters);
            const { routedSegments, cutConnectors } = routeOrCutMstEdges(
                mstEdges,
                ownXY,
                ownCoords,
                nearbyForeignXY,
                repulsionRadiusMeters
            );
            for (let c = 0; c < cutConnectors.length; c += 1) {
                connectors.push(cutConnectors[c]);
            }

            // Expand grid bounds to include any curved detour vertices so bridges are never clipped
            for (let s = 0; s < routedSegments.length; s += 1) {
                const seg = routedSegments[s];
                for (let p = 0; p < 2; p += 1) {
                    if (seg[p][0] < minX) minX = seg[p][0];
                    if (seg[p][0] > maxX) maxX = seg[p][0];
                    if (seg[p][1] < minY) minY = seg[p][1];
                    if (seg[p][1] > maxY) maxY = seg[p][1];
                }
            }

            function evalPositiveEnergy(x, y) {
                let pos = 0;
                for (let k = 0; k < ownXY.length; k += 1) {
                    const dx = x - ownXY[k][0];
                    const dy = y - ownXY[k][1];
                    pos += Math.exp(-(dx * dx + dy * dy) * invTwoSigmaOwnSq);
                }
                if (routedSegments.length > 0) {
                    let bestSegDistSq = Infinity;
                    for (let s = 0; s < routedSegments.length; s += 1) {
                        const seg = routedSegments[s];
                        const dSq = pointToSegmentDistSq(x, y, seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
                        if (dSq < bestSegDistSq) bestSegDistSq = dSq;
                    }
                    if (bestSegDistSq < Infinity) {
                        pos += 0.62 * Math.exp(-bestSegDistSq * invTwoSigmaSegSq);
                    }
                }
                return pos;
            }

            // Adaptive per-foreign repulsion radius & weight:
            // Scales with distance to the nearest own point so neighboring JCs in the same SED
            // meet smoothly near their midpoint without ever pushing an own ticket outside its own area.
            const foreignWeights = new Float64Array(nearbyForeignXY.length);
            const foreignInvTwoSigmaSq = new Float64Array(nearbyForeignXY.length);
            for (let f = 0; f < nearbyForeignXY.length; f += 1) {
                const fx = nearbyForeignXY[f][0];
                const fy = nearbyForeignXY[f][1];
                let minDistSq = Infinity;
                for (let k = 0; k < ownXY.length; k += 1) {
                    const dx = fx - ownXY[k][0];
                    const dy = fy - ownXY[k][1];
                    const dSq = dx * dx + dy * dy;
                    if (dSq < minDistSq) minDistSq = dSq;
                }
                const minDistToOwn = Math.sqrt(minDistSq);
                const effectiveRepRadius = minDistToOwn > 1e-3
                    ? Math.min(repulsionRadiusMeters, Math.max(8, minDistToOwn * 0.52))
                    : Math.min(repulsionRadiusMeters, 16);
                const sigmaRepF = Math.min(maxSigmaRep, Math.max(4.5, effectiveRepRadius * 0.62));
                foreignInvTwoSigmaSq[f] = 1 / (2 * sigmaRepF * sigmaRepF);

                const posAtForeign = evalPositiveEnergy(fx, fy);
                foreignWeights[f] = Math.max(1.2, posAtForeign * 1.15 - clampedThreshold + 0.55);
            }

            const gMinX = minX - padding;
            const gMaxX = maxX + padding;
            const gMinY = minY - padding;
            const gMaxY = maxY + padding;
            const spanX = Math.max(1, gMaxX - gMinX);
            const spanY = Math.max(1, gMaxY - gMinY);
            const maxSpan = Math.max(spanX, spanY);

            const nx = Math.max(24, Math.min(gridResolution, Math.round(gridResolution * (spanX / maxSpan))));
            const ny = Math.max(24, Math.min(gridResolution, Math.round(gridResolution * (spanY / maxSpan))));
            const stepX = spanX / nx;
            const stepY = spanY / ny;
            const stride = nx + 1;
            const grid = new Float64Array(stride * (ny + 1));

            for (let j = 0; j <= ny; j += 1) {
                const y = gMinY + j * stepY;
                const isBorderY = j === 0 || j === ny;
                const rowOffset = j * stride;
                for (let i = 0; i <= nx; i += 1) {
                    if (isBorderY || i === 0 || i === nx) {
                        // Force grid boundary strictly below threshold so every contour closes cleanly
                        grid[rowOffset + i] = threshold - 1;
                        continue;
                    }
                    const x = gMinX + i * stepX;
                    let val = evalPositiveEnergy(x, y);
                    for (let f = 0; f < nearbyForeignXY.length; f += 1) {
                        const dx = x - nearbyForeignXY[f][0];
                        const dy = y - nearbyForeignXY[f][1];
                        val -= foreignWeights[f] * Math.exp(-(dx * dx + dy * dy) * foreignInvTwoSigmaSq[f]);
                    }
                    grid[rowOffset + i] = val;
                }
            }

            const rawRings = extractMarchingSquaresRings(grid, nx, ny, gMinX, gMinY, stepX, stepY, threshold);
            const smoothedRings = rawRings.map(r => chaikinSmoothClosed(r, smoothIterations));
            const polygonsXY = groupRingsIntoPolygons(smoothedRings);

            if (polygonsXY.length === 0) {
                components.push({ rings: [], labelCenter: fallbackCenter, count });
                return;
            }

            for (let p = 0; p < polygonsXY.length; p += 1) {
                const polyXY = polygonsXY[p];
                const outerXY = polyXY[0];
                let sumX = 0;
                let sumY = 0;
                let lobeCount = 0;
                for (let k = 0; k < ownXY.length; k += 1) {
                    if (pointInRingXY(ownXY[k], outerXY)) {
                        sumX += ownXY[k][0];
                        sumY += ownXY[k][1];
                        lobeCount += 1;
                    }
                }
                const lobeCenter = lobeCount > 0
                    ? proj.unproject([sumX / lobeCount, sumY / lobeCount])
                    : fallbackCenter;
                const latLonRings = polyXY.map(ring => ring.map(proj.unproject));
                components.push({
                    rings: latLonRings,
                    labelCenter: lobeCenter,
                    count: lobeCount > 0 ? lobeCount : count,
                });
            }
        });

        return {
            components,
            connectors,
        };
    }

    return {
        JC_PALETTE,
        getJcColor,
        clusterPointsByDistance,
        buildComponentConnectors,
        buildOrganicJcArea,
    };
}));
