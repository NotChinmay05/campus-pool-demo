/* ==========================================================================
   Campus Pool — city.js
   Shared synthetic campus-city graph, landmarks, Dijkstra routing and
   geometry helpers. Pure data/logic; no DOM, no network.
   Loaded as a classic script and exposed on window.CP.City.
   ========================================================================== */
(function (global) {
  'use strict';

  /* ---------------------------------------------------------------------
     Constants
     --------------------------------------------------------------------- */
  const GRID_W = 14;                 // intersections on the x axis (0..13)
  const GRID_H = 9;                  // intersections on the y axis (0..8)
  const UNIT_KM = 0.25;              // one grid unit ≈ 250 m
  const STEP_UNITS = 0.2;            // densify roads into ~50 m segments
  const KEYS_PER_UNIT = 5;           // 1 / STEP_UNITS
  const ROAD_FACTOR = { local: 1, arterial: 0.8, highway: 0.7 };

  // Fake geographic projection (used by the paper-style bounding boxes).
  const GEO = { lat0: 12.901, lng0: 77.501, perUnit: 0.002 };

  const LANDMARKS = [
    { name: 'Campus Main Gate', short: 'Main Gate', x: 6, y: 4, kind: 'gate' },
    { name: 'Hostel Block A', short: 'Hostel A', x: 2, y: 6, kind: 'hostel' },
    { name: 'Hostel Block B', short: 'Hostel B', x: 3, y: 7, kind: 'hostel' },
    { name: 'Central Library', short: 'Library', x: 7, y: 3, kind: 'library' },
    { name: 'Sports Complex', short: 'Sports', x: 5, y: 1, kind: 'sports' },
    { name: 'Metro Station', short: 'Metro', x: 12, y: 1, kind: 'transit' },
    { name: 'City Mall', short: 'Mall', x: 11, y: 7, kind: 'mall' },
    { name: 'Tech Park', short: 'Tech Park', x: 13, y: 5, kind: 'work' },
    { name: 'Bus Stand', short: 'Bus Stand', x: 1, y: 1, kind: 'transit' },
    { name: 'City Hospital', short: 'Hospital', x: 4, y: 0, kind: 'hospital' },
    { name: 'Lake Layout', short: 'Lake', x: 0, y: 4, kind: 'park' },
    { name: 'Railway Station', short: 'Railway', x: 9, y: 8, kind: 'transit' }
  ];

  const landmarkByName = new Map(LANDMARKS.map((l) => [l.name, l]));
  LANDMARKS.forEach((l) => {
    l.id = 'lm_' + l.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  });

  /* ---------------------------------------------------------------------
     Coarse road layout
     A full 14×9 grid with a handful of missing links, three diagonal
     connectors, an arterial ring road and two highway corridors.
     --------------------------------------------------------------------- */
  const MISSING_H = new Set(['3,4', '9,6', '11,2', '6,7', '0,7', '12,4']);
  const MISSING_V = new Set(['2,3', '8,5', '12,6', '5,2', '10,6', '7,0']);

  function coarseType(a, b) {
    const y = a.y;
    const x = a.x;
    // Two fast east–west corridors.
    if (y === 1 || y === 7) return 'highway';
    // Arterial ring around the central campus.
    if ((x === 2 || x === 11) && y >= 1 && y <= 6) return 'arterial';
    if ((y === 1 || y === 7) && x >= 2 && x <= 11) return 'arterial';
    if (y === 4 && x >= 2 && x <= 11) return 'arterial';
    return 'local';
  }

  const coarseEdges = [];
  for (let y = 0; y < GRID_H; y += 1) {
    for (let x = 0; x < GRID_W - 1; x += 1) {
      if (!MISSING_H.has(x + ',' + y)) {
        const a = { x, y };
        const b = { x: x + 1, y };
        coarseEdges.push({ a, b, type: coarseType(a, b) });
      }
    }
  }
  for (let x = 0; x < GRID_W; x += 1) {
    for (let y = 0; y < GRID_H - 1; y += 1) {
      if (!MISSING_V.has(x + ',' + y)) {
        const a = { x, y };
        const b = { x, y: y + 1 };
        coarseEdges.push({ a, b, type: coarseType(a, b) });
      }
    }
  }
  // Diagonal connectors for a less regular, more believable city.
  [
    [{ x: 8, y: 0 }, { x: 5, y: 3 }, 'arterial'],
    [{ x: 10, y: 2 }, { x: 12, y: 4 }, 'local'],
    [{ x: 1, y: 5 }, { x: 3, y: 3 }, 'local']
  ].forEach(([a, b, type]) => coarseEdges.push({ a, b, type }));

  /* ---------------------------------------------------------------------
     Fine graph construction
     Every coarse edge is split into ~50 m pieces. Nodes at identical
     quantised positions are merged so intersections are shared.
     --------------------------------------------------------------------- */
  const nodes = new Map();
  const edgeMap = new Map();

  function quantKey(x, y) {
    return Math.round(x * KEYS_PER_UNIT) + '_' + Math.round(y * KEYS_PER_UNIT);
  }

  function ensureNode(id, x, y) {
    let n = nodes.get(id);
    if (!n) {
      n = {
        id,
        x,
        y,
        lat: GEO.lat0 + y * GEO.perUnit,
        lng: GEO.lng0 + x * GEO.perUnit
      };
      nodes.set(id, n);
    }
    return n;
  }

  function addFineEdge(a, b, km, type) {
    if (a === b) return;
    const key = a < b ? a + '|' + b : b + '|' + a;
    const existing = edgeMap.get(key);
    if (!existing || km < existing.km) {
      edgeMap.set(key, { a, b, km, type });
    }
  }

  coarseEdges.forEach((edge) => {
    const dx = edge.b.x - edge.a.x;
    const dy = edge.b.y - edge.a.y;
    const lenUnits = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.round(lenUnits / STEP_UNITS));
    let prevId = null;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = edge.a.x + dx * t;
      const y = edge.a.y + dy * t;
      const id = 'n_' + quantKey(x, y);
      const node = ensureNode(id, Math.round(x * KEYS_PER_UNIT) / KEYS_PER_UNIT,
        Math.round(y * KEYS_PER_UNIT) / KEYS_PER_UNIT);
      if (prevId !== null && prevId !== id) {
        const p = nodes.get(prevId);
        const segmentKm = Math.hypot(node.x - p.x, node.y - p.y) * UNIT_KM;
        addFineEdge(prevId, id, segmentKm * ROAD_FACTOR[edge.type], edge.type);
      }
      prevId = id;
    }
  });

  // Build adjacency list once.
  const adjacency = new Map();
  nodes.forEach((_, id) => adjacency.set(id, []));
  edgeMap.forEach((e) => {
    adjacency.get(e.a).push({ id: e.b, km: e.km, type: e.type });
    adjacency.get(e.b).push({ id: e.a, km: e.km, type: e.type });
  });

  /* ---------------------------------------------------------------------
     Landmark → nearest fine node
     --------------------------------------------------------------------- */
  function nearestNodeXY(x, y) {
    let best = null;
    let bestD = Infinity;
    nodes.forEach((n) => {
      const d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    });
    return best;
  }

  const landmarkNode = new Map();
  LANDMARKS.forEach((l) => {
    l.nodeId = nearestNodeXY(l.x, l.y).id;
    landmarkNode.set(l.name, l.nodeId);
    landmarkNode.set(l.short, l.nodeId);
  });

  /* ---------------------------------------------------------------------
     Point resolution & geometry helpers
     --------------------------------------------------------------------- */
  function resolvePoint(point) {
    if (point == null) return null;
    if (typeof point === 'string') {
      if (nodes.has(point)) return nodes.get(point);
      const lm = landmarkByName.get(point);
      if (lm) return nodes.get(lm.nodeId);
      // Allow short landmark names ("Hostel A", "Metro").
      const byShort = LANDMARKS.find((l) => l.short === point);
      if (byShort) return nodes.get(byShort.nodeId);
      return null;
    }
    if (typeof point === 'object') {
      if (point.nodeId) return resolvePoint(point.nodeId);
      if (point.id && nodes.has(point.id)) return nodes.get(point.id);
      if (point.name) return resolvePoint(point.name);
      if (typeof point.x === 'number' && typeof point.y === 'number') {
        const id = 'n_' + quantKey(point.x, point.y);
        return nodes.get(id) || nearestNodeXY(point.x, point.y);
      }
    }
    return null;
  }

  function landmarkPoint(name) {
    const lm = landmarkByName.get(name) ||
      LANDMARKS.find((l) => l.short === name);
    return lm ? nodes.get(lm.nodeId) : null;
  }

  function pointXY(point) {
    const n = resolvePoint(point);
    return n ? { x: n.x, y: n.y } : null;
  }

  function distanceKm(a, b) {
    const pa = typeof a === 'object' && typeof a.x === 'number' ? a : pointXY(a);
    const pb = typeof b === 'object' && typeof b.x === 'number' ? b : pointXY(b);
    if (!pa || !pb) return Infinity;
    return Math.hypot(pa.x - pb.x, pa.y - pb.y) * UNIT_KM;
  }

  function distanceM(a, b) {
    return distanceKm(a, b) * 1000;
  }

  function snapPoint(x, y) {
    return nearestNodeXY(x, y);
  }

  /* ---------------------------------------------------------------------
     Dijkstra (binary heap)
     --------------------------------------------------------------------- */
  class MinHeap {
    constructor() {
      this.items = [];
    }
    push(dist, id) {
      const item = { dist, id };
      const a = this.items;
      a.push(item);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].dist <= a[i].dist) break;
        [a[p], a[i]] = [a[i], a[p]];
        i = p;
      }
    }
    pop() {
      const a = this.items;
      if (!a.length) return null;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < a.length && a[l].dist < a[m].dist) m = l;
          if (r < a.length && a[r].dist < a[m].dist) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]];
          i = m;
        }
      }
      return top;
    }
    get size() {
      return this.items.length;
    }
  }

  const pathCache = new Map();

  function shortestPath(from, to) {
    const a = resolvePoint(from);
    const b = resolvePoint(to);
    if (!a || !b) return null;
    if (a.id === b.id) {
      return { nodeIds: [a.id], km: 0, nodes: [a] };
    }
    const cacheKey = a.id + '|' + b.id;
    const cached = pathCache.get(cacheKey);
    if (cached) return cached;

    const dist = new Map();
    const prev = new Map();
    const visited = new Set();
    const heap = new MinHeap();
    dist.set(a.id, 0);
    heap.push(0, a.id);

    while (heap.size) {
      const top = heap.pop();
      if (visited.has(top.id)) continue;
      visited.add(top.id);
      if (top.id === b.id) break;
      const neighbours = adjacency.get(top.id) || [];
      for (let i = 0; i < neighbours.length; i += 1) {
        const edge = neighbours[i];
        if (visited.has(edge.id)) continue;
        const nd = top.dist + edge.km;
        if (nd < (dist.get(edge.id) ?? Infinity)) {
          dist.set(edge.id, nd);
          prev.set(edge.id, top.id);
          heap.push(nd, edge.id);
        }
      }
    }

    if (!dist.has(b.id)) return null;
    const nodeIds = [];
    let cur = b.id;
    while (cur !== undefined) {
      nodeIds.push(cur);
      if (cur === a.id) break;
      cur = prev.get(cur);
    }
    nodeIds.reverse();
    const result = {
      nodeIds,
      km: dist.get(b.id),
      nodes: nodeIds.map((id) => nodes.get(id))
    };
    pathCache.set(cacheKey, result);
    return result;
  }

  /* ---------------------------------------------------------------------
     Search areas (circle and paper-style lat/lng bounding box)
     --------------------------------------------------------------------- */
  function searchArea(point, radiusKm, shape) {
    const p = resolvePoint(point);
    if (!p) return { nodeIds: [], shape, count: 0, bbox: null };
    const rUnits = radiusKm / UNIT_KM;
    const minX = p.x - rUnits;
    const maxX = p.x + rUnits;
    const minY = p.y - rUnits;
    const maxY = p.y + rUnits;
    const ids = [];
    nodes.forEach((n) => {
      let inside;
      if (shape === 'circle') {
        inside = (n.x - p.x) ** 2 + (n.y - p.y) ** 2 <= rUnits * rUnits;
      } else {
        inside = n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY;
      }
      if (inside) ids.push(n.id);
    });
    const bbox = {
      minX, maxX, minY, maxY,
      minLat: GEO.lat0 + minY * GEO.perUnit,
      maxLat: GEO.lat0 + maxY * GEO.perUnit,
      minLng: GEO.lng0 + minX * GEO.perUnit,
      maxLng: GEO.lng0 + maxX * GEO.perUnit
    };
    return { nodeIds: ids, shape: shape || 'bbox', count: ids.length, bbox };
  }

  /* ---------------------------------------------------------------------
     Path cumulative distance helpers
     --------------------------------------------------------------------- */
  function cumulativeDistances(nodeIds) {
    const out = [0];
    for (let i = 1; i < nodeIds.length; i += 1) {
      out.push(out[i - 1] + distanceKm(nodes.get(nodeIds[i - 1]), nodes.get(nodeIds[i])));
    }
    return out;
  }

  function pathSliceKm(nodeIds, orderA, orderB) {
    const cumulative = cumulativeDistances(nodeIds);
    return Math.abs(cumulative[orderB] - cumulative[orderA]);
  }

  /* ---------------------------------------------------------------------
     Formatting helpers
     --------------------------------------------------------------------- */
  function formatKm(km) {
    if (!isFinite(km)) return '—';
    if (km < 0.95) return Math.round(km * 1000) + ' m';
    return km.toFixed(1) + ' km';
  }

  function formatMeters(m) {
    if (!isFinite(m)) return '—';
    return Math.round(m) + ' m';
  }

  function parseTime(value) {
    if (typeof value === 'number') return value;
    if (!value) return 0;
    const parts = String(value).split(':').map(Number);
    return (parts[0] || 0) * 60 + (parts[1] || 0);
  }

  function formatTime(minutes) {
    const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' +
      String(m % 60).padStart(2, '0');
  }

  function addMinutes(time, mins) {
    return parseTime(time) + mins;
  }

  /* ---------------------------------------------------------------------
     Exports
     --------------------------------------------------------------------- */
  const City = {
    GRID_W,
    GRID_H,
    UNIT_KM,
    STEP_UNITS,
    GEO,
    LANDMARKS,
    nodes,
    adjacency,
    landmarkNode,
    coarseEdges: coarseEdges.slice(),
    geoEdges: Array.from(edgeMap.values()),
    resolvePoint,
    landmarkPoint,
    pointXY,
    distanceKm,
    distanceM,
    snapPoint,
    nearestNodeXY,
    shortestPath,
    searchArea,
    cumulativeDistances,
    pathSliceKm,
    formatKm,
    formatMeters,
    parseTime,
    formatTime,
    addMinutes,
    stats: {
      intersections: GRID_W * GRID_H,
      nodes: nodes.size,
      roadSegments: edgeMap.size,
      landmarks: LANDMARKS.length
    }
  };

  global.CP = global.CP || {};
  global.CP.City = City;
  if (typeof module !== 'undefined' && module.exports) module.exports = City;
})(typeof window !== 'undefined' ? window : globalThis);
