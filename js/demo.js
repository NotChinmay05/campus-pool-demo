/* ==========================================================================
   Campus Pool — demo.js
   Timeline controller, step panel, scenarios, playback, benchmark and
   interaction for the algorithm demo. All data comes from engine.trace().
   ========================================================================== */
(function () {
  'use strict';

  const { City, Engine, Scenarios } = window.CP;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initials(name) {
    return String(name || '?').split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
  }

  function pct(value, max) {
    if (!max) return 0;
    return Math.round((value / max) * 100);
  }

  /* ---------------------------------------------------------------------
     Stage model
     --------------------------------------------------------------------- */
  const GROUPS = [
    { label: 'Setup', stages: [0, 1] },
    { label: 'Nodes', stages: [2] },
    { label: 'Index', stages: [3] },
    { label: 'Search area', stages: [4] },
    { label: 'Intersect', stages: [5] },
    { label: 'Closest nodes', stages: [6] },
    { label: 'Direction', stages: [7] },
    { label: 'Conditions', stages: [8] },
    { label: 'Rank', stages: [9] },
    { label: 'Select', stages: [10, 11] }
  ];

  const STAGES = [
    { title: 'Idle: riders online', kicker: 'Stage 0 · setup', duration: 2800 },
    { title: 'Passenger request', kicker: 'Stage 1 · request', duration: 2800 },
    { title: 'Route → densified nodes', kicker: 'Stage 2 · paths', duration: 4300 },
    { title: 'Record-level inverted index', kicker: 'Stage 3 · index', duration: 3800 },
    { title: 'Search areas C_S and C_D', kicker: 'Stage 4 · area', duration: 3200 },
    { title: 'Intersection S_S and S_D', kicker: 'Stage 5 · intersect', duration: 3900 },
    { title: 'Closest nodes X_a and X_b', kicker: 'Stage 6 · closest', duration: 3400 },
    { title: 'Direction check', kicker: 'Stage 7 · sequence', duration: 3200 },
    { title: 'Matching conditions', kicker: 'Stage 8 · filters', duration: 5200 },
    { title: 'Multi-offer ranking', kicker: 'Stage 9 · score', duration: 4000 },
    { title: 'Best rider selected', kicker: 'Stage 10 · select', duration: 3400 },
    { title: 'Rider decision', kicker: 'Stage 11 · decision', duration: 0 }
  ];

  /* ---------------------------------------------------------------------
     Application state
     --------------------------------------------------------------------- */
  const app = {
    scenario: null,
    trace: null,
    stage: 0,
    elapsed: 0,
    playing: false,
    autoPlay: true,
    speed: 1,
    shape: 'bbox',
    showLabels: false,
    showIndex: false,
    narration: true,
    focusOfferId: null,
    hoveredOfferId: null,
    selectedId: null,
    rejected: new Set(),
    decision: { status: 'idle', progress: 0, candidateId: null, acceptedId: null, completedAnnounced: false },
    shapeAnim: null,
    cascadeTimer: null,
    scriptTimer: null,
    lastFrame: 0
  };

  let renderer = null;
  let elements = {};

  /* ---------------------------------------------------------------------
     Small render helpers
     --------------------------------------------------------------------- */
  function metric(label, value, cls) {
    return '<div class="metric ' + (cls || '') + '"><div class="k">' + esc(label) +
      '</div><div class="v">' + value + '</div></div>';
  }

  function chips(items) {
    return '<div class="check-chips">' + items.map((item, i) =>
      '<span class="check-chip ' + (item.cls || '') + '" style="animation-delay:' + (i * 70) + 'ms">' +
      (item.cls === 'good' ? '✓ ' : item.cls === 'bad' ? '✕ ' : '') + esc(item.text) + '</span>'
    ).join('') + '</div>';
  }

  function dataRow(opts) {
    const color = opts.color ? '<span class="dot" style="background:' + esc(opts.color) + '"></span>' : '<span class="dot" style="background:#cbd5e1"></span>';
    return '<div class="data-row ' + (opts.cls || '') + '" style="animation-delay:' + (opts.delay || 0) + 'ms">' +
      color +
      '<div class="body"><div class="name">' + opts.name + (opts.badge || '') + '</div>' +
      (opts.detail ? '<div class="detail">' + opts.detail + '</div>' : '') +
      (opts.reason ? '<div class="reason">' + opts.reason + '</div>' : '') +
      (opts.chips || '') +
      '</div>' +
      (opts.right ? '<div class="right">' + opts.right + '</div>' : '') +
      '</div>';
  }

  function offerName(id) {
    const offer = app.trace && app.trace.offers.find((o) => o.id === id);
    return offer ? offer.name : id;
  }

  function offerColor(id) {
    const offer = app.trace && app.trace.offers.find((o) => o.id === id);
    return offer ? offer.color : '#94a3b8';
  }

  function endpointLabel(offer, which) {
    const label = which === 'start' ? offer.startLabel : offer.destLabel;
    return /^\(/.test(label) ? 'Pinned point' : label;
  }

  function otpFor(id) {
    let n = 0;
    for (let i = 0; i < id.length; i += 1) n = (n * 31 + id.charCodeAt(i)) % 9000;
    return String(1000 + n);
  }

  function fmtDelta(minutes) {
    if (minutes == null || !isFinite(minutes)) return '—';
    const m = Math.round(minutes);
    if (m === 0) return 'on time';
    return (m > 0 ? '+' : '') + m + ' min';
  }

  /* ---------------------------------------------------------------------
     Stage panel renderers
     --------------------------------------------------------------------- */
  function renderStage0() {
    const t = app.trace;
    const seats = t.offers.reduce((sum, o) => sum + o.freeSeats, 0);
    const fourW = t.offers.filter((o) => o.vehicle === '4W').length;
    const rows = t.paths.slice(0, 6).map((p, i) => dataRow({
      color: p.offer.color,
      name: esc(p.offer.name),
      badge: '<span class="badge ' + (p.offer.vehicle === '4W' ? 'blue' : 'gray') + '">' + p.offer.vehicle + '</span>',
      detail: esc(endpointLabel(p.offer, 'start')) + ' → ' + esc(endpointLabel(p.offer, 'dest')) +
        ' · departs ' + City.formatTime(p.offer.departMin),
      right: '★ ' + p.offer.rating.toFixed(1) + '<br>' + p.offer.freeSeats + ' seat' + (p.offer.freeSeats === 1 ? '' : 's'),
      delay: i * 55
    })).join('');
    return {
      explain: 'Riders who are accepting rides publish an offer X = (X_S, X_D, X_T, X_F): start, destination, departure time and free seats. Their shortest paths are not drawn until a request arrives.',
      formula: '<span class="hl">X = (X_S, X_D, X_T, X_F)</span>\nX_F = free seats  ·  X_T = departure time',
      readout: metric('Riders online', t.offers.length) +
        metric('Free seats', seats) +
        metric('Four-wheelers', fourW) +
        metric('Road nodes', t.stats.totalNodes),
      body: '<div class="mini-title"><span>Ride offers in the system</span><span class="count">' +
        t.offers.length + ' active</span></div><div class="data-list">' + rows + '</div>' +
        (t.offers.length > 6 ? '<p class="tiny muted" style="margin:6px 2px 0">+ ' + (t.offers.length - 6) + ' more riders</p>' : ''),
      narration: t.offers.length + ' riders are accepting rides. Each one holds an offer with a start, destination, departure time and free seats.'
    };
  }

  function renderStage1() {
    const t = app.trace;
    const r = t.request;
    const direct = City.distanceKm(r.pickupNodeId, r.dropNodeId);
    return {
      explain: 'A passenger request R = (R_S, R_D, R_T) is created. Nothing is matched yet: the white dot is the pickup, the flag is the drop, and the dashed line is only a hint.',
      formula: '<span class="hl">R = (R_S, R_D, R_T)</span>\nR_S = ' + esc(r.pickupLabel) + '\nR_D = ' + esc(r.dropLabel) + '\nR_T = ' + City.formatTime(r.timeMin) + '  ·  seats = ' + r.seats,
      readout: metric('Pickup', esc(r.pickupLabel)) +
        metric('Drop', esc(r.dropLabel)) +
        metric('Direct distance', City.formatKm(direct)) +
        metric('Seats needed', r.seats),
      body: '<div class="mini-title"><span>Request envelope</span><span class="count">pending</span></div>' +
        '<div class="data-list">' +
        dataRow({ color: '#f8fafc', name: 'Pickup point', detail: esc(r.pickupLabel) + ' · node ' + r.pickupNodeId, right: 'white dot', delay: 0 }) +
        dataRow({ color: '#94a3b8', name: 'Drop point', detail: esc(r.dropLabel) + ' · node ' + r.dropNodeId, right: 'flag', delay: 80 }) +
        '</div>' +
        '<div class="note" style="margin-top:8px"><b>Request is live.</b> Scheduler mode: ' +
        'instant request at ' + City.formatTime(r.timeMin) + '. ' +
        (r.preference.womenOnly ? 'Women-only filtering is on. ' : '') +
        'Walking radius ' + t.config.searchRadius.toFixed(1) + ' km.</div>',
      narration: 'A passenger wants to go from ' + r.pickupLabel + ' to ' + r.dropLabel + ' at ' + City.formatTime(r.timeMin) + '.'
    };
  }

  function renderStage2() {
    const t = app.trace;
    const total = t.paths.reduce((sum, p) => sum + p.nodeIds.length, 0);
    const longest = t.paths.slice().sort((a, b) => b.nodeIds.length - a.nodeIds.length)[0];
    const rows = t.paths.slice(0, 7).map((p, i) => dataRow({
      color: p.offer.color,
      name: esc(p.offer.name),
      detail: esc(endpointLabel(p.offer, 'start')) + ' → ' + esc(endpointLabel(p.offer, 'dest')),
      right: p.nodeIds.length + ' nodes<br>' + p.lengthKm.toFixed(2) + ' km',
      delay: i * 55
    })).join('');
    return {
      explain: 'Dijkstra computes each rider’s shortest path using road-type weights. Roads are densified into ~50 m nodes, so every offer becomes an ordered sequence X_1 … X_n. Node order is what makes the direction check possible later.',
      formula: '<span class="hl">SP(X_S, X_D) = (X_1, X_2, … X_n)</span>\nDijkstra on a 14 × 9 road grid, densified to 50 m\nedge weight = length × road factor (local 1.0, arterial 0.8, highway 0.7)',
      readout: metric('Rider paths', t.paths.length) +
        metric('Total route nodes', total) +
        metric('Nodes / route', Math.round(total / Math.max(1, t.paths.length))) +
        metric('Longest path', longest ? longest.nodeIds.length + ' nodes' : '—'),
      body: '<div class="mini-title"><span>Shortest paths, by rider</span><span class="count">' +
        total + ' nodes</span></div><div class="data-list">' + rows + '</div>' +
        '<div class="note" style="margin-top:8px"><b>Why 50 m?</b> Finer nodes make the search area and index more precise; the trade-off is more index entries. The paper indexes exactly these geographic nodes.</div>',
      narration: 'Every rider route is split into tiny geographic nodes. The sequence numbers along each path will be used to check direction.'
    };
  }

  function renderStage3() {
    const t = app.trace;
    const sorted = t.indexList.slice().sort((a, b) => b.entries.length - a.entries.length || a.nodeId.localeCompare(b.nodeId));
    const rows = sorted.slice(0, 7).map((entry, i) => {
      const ents = entry.entries.map((e) => '<i>' + esc(e.offerId) + ' · ' + e.order + '</i>').join('');
      return '<div class="index-table-row ' + (i === 0 ? 'focus' : '') + '"><span class="nid">' +
        esc(entry.nodeId) + '</span><span class="ents">' + ents + '</span></div>';
    }).join('');
    const max = sorted[0] ? sorted[0].entries.length : 0;
    return {
      explain: 'A record-level inverted index maps every node to the offers passing through it, together with the node order. A query can jump straight from a search-area node to candidate offers instead of scanning every rider route.',
      formula: '<span class="hl">node → [(offerId, order)]</span>\nindex size = ' + t.stats.indexSize + ' nodes\nentries = ' + t.stats.pathNodes +
        '  ·  max offers sharing a node = ' + max,
      readout: metric('Indexed nodes', t.stats.indexSize) +
        metric('Index entries', t.stats.pathNodes) +
        metric('Busiest node', max + ' offers') +
        metric('Riders indexed', t.stats.activeOffers),
      body: '<div class="mini-title"><span>Live inverted index (top nodes)</span><span class="count">' +
        t.stats.indexSize + ' nodes</span></div><div class="index-table"><div class="index-table-head"><span>node</span><span>offers · order</span></div>' +
        rows + '</div><div class="note" style="margin-top:8px"><b>Pruning starts here.</b> Brute force would inspect ' +
        t.stats.bruteForceChecks.toLocaleString() + ' rider–node pairs. The index turns a spatial query into a short posting list.</div>',
      narration: 'The inverted index is built. Each node points to the riders passing through it and their sequence number.'
    };
  }

  function renderStage4() {
    const t = app.trace;
    const shape = t.config.searchShape;
    const altShape = shape === 'bbox' ? 'circle' : 'bbox';
    const altCS = City.searchArea(t.request.pickupNodeId, t.config.searchRadius, altShape);
    const altCD = City.searchArea(t.request.dropNodeId, t.config.searchRadius, altShape);
    const cs = t.areas.CS;
    const cd = t.areas.CD;
    const bboxLine = 'lat ' + cs.bbox.minLat.toFixed(4) + ' … ' + cs.bbox.maxLat.toFixed(4) +
      '<br>lng ' + cs.bbox.minLng.toFixed(4) + ' … ' + cs.bbox.maxLng.toFixed(4);
    return {
      explain: 'Two search areas are placed around the actual pickup and drop. The bounding box is the paper’s performance optimisation: a min/max lat–lng rectangle is cheaper to query than a circle, but it can admit corner nodes the circle excludes.',
      formula: '<span class="hl">C_S = nodes within ' + t.config.searchRadius.toFixed(1) + ' km of R_S</span>\n<span class="hl">C_D = nodes within ' + t.config.searchRadius.toFixed(1) + ' km of R_D</span>\nshape = ' +
        shape + (shape === 'bbox' ? '  ·  bbox corners = radius × radius' : '  ·  Euclidean circle'),
      readout: metric('C_S nodes', cs.count) + metric('C_D nodes', cd.count) +
        metric('Radius', t.config.searchRadius.toFixed(1) + ' km') +
        metric('Other shape', altCS.count + ' / ' + altCD.count),
      body: '<div class="mini-title"><span>Query area metadata</span><span class="count">' + shape + '</span></div>' +
        '<div class="data-list">' +
        dataRow({ color: '#22d3ee', name: 'C_S · pickup area', detail: 'Centre ' + esc(t.request.pickupLabel) + ' · ' + cs.count + ' candidate nodes', right: shape === 'bbox' ? 'bbox' : 'circle', delay: 0 }) +
        dataRow({ color: '#818cf8', name: 'C_D · drop area', detail: 'Centre ' + esc(t.request.dropLabel) + ' · ' + cd.count + ' candidate nodes', right: shape === 'bbox' ? 'bbox' : 'circle', delay: 70 }) +
        '</div>' +
        '<div class="note" style="margin-top:8px"><b>Bounding box:</b><br>' + bboxLine + '</div>' +
        '<div class="note" style="margin-top:6px"><b>Circle would scan</b> ' + altCS.count + ' + ' + altCD.count +
        ' nodes. Toggle the shape in the top bar and watch candidate counts change.</div>',
      narration: 'Search areas expand around the pickup and drop. With the bounding box, corner nodes become candidates too.'
    };
  }

  function renderStage5() {
    const t = app.trace;
    const survivors = t.intersections.filter((i) => !i.eliminated);
    const eliminated = t.intersections.filter((i) => i.eliminated);
    const rows = survivors.concat(eliminated).map((i, idx) => dataRow({
      color: offerColor(i.offerId),
      name: esc(offerName(i.offerId)),
      badge: i.eliminated ? '<span class="badge red">pruned</span>' : '<span class="badge green">candidate</span>',
      detail: 'S_S = ' + i.SS.length + ' nodes · S_D = ' + i.SD.length + ' nodes',
      reason: i.eliminated ? esc(i.reason) : '',
      right: i.eliminated ? '—' : 'survives',
      cls: i.eliminated ? 'bad' : 'ok',
      delay: idx * 55
    })).join('');
    return {
      explain: 'The search-area node sets are intersected with each rider’s path. A rider must have at least one node in both C_S and C_D; otherwise the route never comes near both ends of the passenger trip and is pruned immediately.',
      formula: '<span class="hl">S_S = C_S ∩ SP(X_S, X_D)</span>\n<span class="hl">S_D = C_D ∩ SP(X_S, X_D)</span>\nkeep if |S_S| &gt; 0 AND |S_D| &gt; 0',
      readout: metric('Candidates', survivors.length, survivors.length ? 'good' : 'bad') +
        metric('Pruned here', eliminated.length, eliminated.length ? 'bad' : '') +
        metric('C_S lookups', t.areas.CS.count) +
        metric('C_D lookups', t.areas.CD.count),
      body: '<div class="mini-title"><span>Intersection results</span><span class="count">' + survivors.length + ' of ' + t.intersections.length + ' survive</span></div>' +
        '<div class="data-list">' + rows + '</div>',
      narration: survivors.length + ' rider' + (survivors.length === 1 ? '' : 's') + ' pass the intersection. ' +
        (eliminated.length ? eliminated.length + ' pruned because the route misses a search area.' : 'Everyone overlaps both areas.')
    };
  }

  function renderStage6() {
    const t = app.trace;
    const rowsData = t.closest.filter((c) => !c.eliminated && c.Xa && c.Xb)
      .sort((a, b) => (a.Xa.distanceM + a.Xb.distanceM) - (b.Xa.distanceM + b.Xb.distanceM));
    const rows = rowsData.map((c, idx) => dataRow({
      color: offerColor(c.offerId),
      name: esc(offerName(c.offerId)),
      detail: 'X_a ' + c.Xa.nodeId + ' · X_b ' + c.Xb.nodeId,
      right: Math.round(c.Xa.distanceM) + ' m<br>' + Math.round(c.Xb.distanceM) + ' m',
      delay: idx * 60
    })).join('');
    const best = rowsData[0];
    return {
      explain: 'For every surviving offer, pick the node in S_S closest to the passenger’s actual pickup (X_a) and the node in S_D closest to the actual drop (X_b). These are the board/alight points the rider will serve.',
      formula: '<span class="hl">X_a = argmin d(R_S, n), n ∈ S_S</span>\n<span class="hl">X_b = argmin d(R_D, n), n ∈ S_D</span>\nd(R_S, X_a) and d(R_D, X_b) are walking distances in metres.',
      readout: metric('Survivors', rowsData.length) +
        metric('Best avg walk', best ? Math.round((best.Xa.distanceM + best.Xb.distanceM) / 2) + ' m' : '—') +
        metric('Best d(R_S, X_a)', best ? Math.round(best.Xa.distanceM) + ' m' : '—') +
        metric('Best d(R_D, X_b)', best ? Math.round(best.Xb.distanceM) + ' m' : '—'),
      body: '<div class="mini-title"><span>Closest pickup / drop nodes</span><span class="count">walking m</span></div>' +
        '<div class="data-list">' + rows + '</div>',
      narration: 'For each surviving rider, the closest pickup node and drop node are selected. The numbers on the map are walking distances.'
    };
  }

  function renderStage7() {
    const t = app.trace;
    const visible = t.direction.filter((d) => {
      const inter = t.intersections.find((i) => i.offerId === d.offerId);
      return inter && !inter.eliminated;
    });
    const pass = visible.filter((d) => d.ok);
    const fail = visible.filter((d) => !d.ok);
    const rows = pass.concat(fail).map((d, idx) => dataRow({
      color: offerColor(d.offerId),
      name: esc(offerName(d.offerId)),
      badge: d.ok ? '<span class="badge green">forward</span>' : '<span class="badge red">wrong way</span>',
      detail: d.ok ? 'sequence(X_a) &lt; sequence(X_b)' : 'sequence(X_a) ≥ sequence(X_b)',
      reason: d.ok ? '' : esc(d.reason),
      right: '#' + d.orderA + ' → #' + d.orderB,
      cls: d.ok ? 'ok' : 'bad',
      delay: idx * 60
    })).join('');
    return {
      explain: 'Sharing a road is not enough. The passenger must board before they alight, so X_a must appear earlier in the rider’s route sequence than X_b. Opposite-direction riders are rejected here even if their path touches both areas.',
      formula: '<span class="hl">Sequence(X_a) &lt; Sequence(X_b)</span>\nforward: #' + (pass[0] ? pass[0].orderA + ' → #' + pass[0].orderB : '?') +
        '\nwrong way: #' + (fail[0] ? fail[0].orderA + ' → #' + fail[0].orderB : '?'),
      readout: metric('Forward', pass.length, pass.length ? 'good' : '') +
        metric('Wrong way', fail.length, fail.length ? 'bad' : '') +
        metric('Still in play', pass.length) +
        metric('Next stage', 'conditions'),
      body: '<div class="mini-title"><span>Direction results</span><span class="count">pass requires earlier pickup</span></div>' +
        '<div class="data-list">' + rows + '</div>',
      narration: 'Sequence numbers decide direction. ' + (fail.length ? fail.length + ' rider was going the wrong way.' : 'All surviving riders are heading the right way.')
    };
  }

  function renderStage8() {
    const t = app.trace;
    const visible = t.conditions.filter((c) => {
      const d = t.direction.find((x) => x.offerId === c.offerId);
      return d && !d.eliminated;
    });
    const pass = visible.filter((c) => !c.eliminated);
    const fail = visible.filter((c) => c.eliminated);
    const rows = pass.concat(fail).map((c, idx) => {
      const offer = t.offers.find((o) => o.id === c.offerId);
      const chipItems = [
        { text: 'Seats ' + offer.freeSeats + ' ≥ ' + t.request.seats, cls: c.seatsOK ? 'good' : 'bad' },
        { text: 'Detour ' + c.detourKm.toFixed(1) + ' ≤ ' + offer.maxDetourKm.toFixed(1) + ' km', cls: c.detourOK ? 'good' : 'bad' },
        { text: 'Time ' + Math.round(Math.abs(c.timeDeltaMin || 0)) + ' ≤ ' + t.config.timeWindowMin + ' min', cls: c.timeOK ? 'good' : 'bad' }
      ];
      return dataRow({
        color: offerColor(c.offerId),
        name: esc(offerName(c.offerId)),
        badge: c.eliminated ? '<span class="badge red">rejected</span>' : '<span class="badge green">valid</span>',
        detail: 'Departs ' + City.formatTime(offer.departMin) + ' · rider at pickup ' + City.formatTime(c.time.riderArrivalMin) +
          ' · passenger ' + City.formatTime(c.time.passengerArrivalMin),
        reason: c.failReason ? esc(c.failReason) : '',
        chips: chips(chipItems),
        right: 'detour<br><b>' + c.detourKm.toFixed(2) + ' km</b>',
        cls: c.eliminated ? 'bad' : 'ok',
        delay: idx * 70
      });
    }).join('');
    return {
      explain: 'Three conditions remain. Seats must cover the request, the detour must respect the rider’s limit, and rider + passenger must reach X_a within the time window. Detour is route deviation plus the out-and-back access distance to the actual pickup and drop.',
      formula: '<span class="hl">detour = SP(X_S→X_a) + SP(X_a→X_b) + SP(X_b→X_D) − SP(X_S→X_D)</span>\n<span class="hl">      + 2 · (d(R_S, X_a) + d(R_D, X_b))</span>\ndetour ≤ maxDetour  ·  freeSeats ≥ seats  ·  |t_rider − t_passenger| ≤ ' + t.config.timeWindowMin + ' min',
      readout: metric('Valid', pass.length, pass.length ? 'good' : 'bad') +
        metric('Rejected', fail.length, fail.length ? 'bad' : '') +
        metric('Avg detour', (visible.length ? (visible.reduce((s, c) => s + c.detourKm, 0) / visible.length).toFixed(2) : '0.00') + ' km') +
        metric('Time window', '±' + t.config.timeWindowMin + ' min'),
      body: '<div class="mini-title"><span>Condition checks</span><span class="count">seats · detour · time</span></div>' +
        '<div class="data-list">' + rows + '</div>',
      narration: pass.length + ' rider' + (pass.length === 1 ? '' : 's') + ' satisfy all three conditions. ' +
        (fail.length ? fail.length + ' rejected with a concrete reason.' : '')
    };
  }

  function renderStage9() {
    const t = app.trace;
    const max = t.ranking.length ? Math.max.apply(null, t.ranking.map((r) => r.scoreM)) : 1;
    const rows = t.ranking.map((r, i) => {
      const width = t.ranking.length === 1 ? 100 : Math.round(45 + 55 * (1 - r.scoreM / Math.max(1, max)));
      return '<div class="leader-row ' + (i === 0 ? 'winner' : '') + ' ' + (app.rejected.has(r.offerId) ? 'rejected' : '') +
        '" style="animation-delay:' + (i * 75) + 'ms">' +
        '<div class="rank">' + r.rank + '</div>' +
        '<div><div class="lname"><span class="dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + esc(offerColor(r.offerId)) + '"></span> ' +
        esc(offerName(r.offerId)) + '</div><div class="lsub">detour ' + r.detourKm.toFixed(2) + ' km · ★ ' + r.rating.toFixed(1) +
        ' · ₹' + r.fare + '</div></div>' +
        '<div class="lscore">' + Math.round(r.scoreM) + ' m<small>avg walk</small></div>' +
        '<div class="bar" style="width:' + width + '%"></div></div>';
    }).join('');
    const tie = t.ranking.length > 1 && Math.abs(t.ranking[0].scoreM - t.ranking[1].scoreM) <= 10;
    return {
      explain: 'Every surviving offer is scored by average walking distance. The lowest score is shown first. When scores are within 10 m, the tie-break is higher rating → smaller detour → earlier departure.',
      formula: '<span class="hl">score = (d(R_S, X_a) + d(R_D, X_b)) / 2</span>\ntie (≤ 10 m): higher rating → smaller detour → earlier departure\nrank 1 = lowest score',
      readout: metric('Ranked offers', t.ranking.length) +
        metric('Best score', t.ranking[0] ? Math.round(t.ranking[0].scoreM) + ' m' : '—') +
        metric('Tie-break', tie ? 'active' : 'not needed') +
        metric('Decision queue', t.decisionQueue.length),
      body: '<div class="mini-title"><span>Leaderboard</span><span class="count">lowest avg walk first</span></div>' +
        '<div class="leaderboard">' + (rows || '<div class="note">No ranked offers.</div>') + '</div>' +
        (tie ? '<div class="note" style="margin-top:8px"><b>Tie within 10 m.</b> Rating, then detour, then earlier departure decides the winner.</div>' : ''),
      narration: t.ranking.length ? offerName(t.ranking[0].offerId) + ' ranks first with an average walk of ' + Math.round(t.ranking[0].scoreM) + ' metres.' : 'No offers survived, so the ranking is empty.'
    };
  }

  function renderStage10() {
    const t = app.trace;
    const winner = t.ranking.find((r) => !app.rejected.has(r.offerId));
    if (!winner) {
      return {
        explain: 'No ranked offer remains. The passenger is notified with recovery options instead of an endless spinner.',
        formula: '<span class="bad">matched = ∅</span>\nnotify(passenger) → retry / widen(+0.3 km) / schedule',
        readout: metric('Winner', 'none', 'bad') + metric('Ranked', t.ranking.length) + metric('Rejected', app.rejected.size) + metric('Queue left', 0),
        body: '<div class="decision-card rejected"><div class="decision-top"><div class="avatar" style="background:#fee2e2;color:#991b1b">!</div><div class="who"><b>No match found</b><span>Passenger receives retry, widen and schedule options.</span></div></div><div class="decision-actions" style="margin-top:10px"><button class="btn sm" data-action="restart">Retry scenario</button></div></div>',
        narration: 'No rider could accept this request. The passenger is offered retry, a wider radius, or scheduling.'
      };
    }
    const offer = t.offers.find((o) => o.id === winner.offerId);
    const cond = t.conditions.find((c) => c.offerId === winner.offerId);
    return {
      explain: 'The winner’s route glows and a request card is handed to that rider. The passenger never sees an unbounded list — only the best-ranked offer at a time.',
      formula: '<span class="hl">winner = ranking[0]</span>\n' + esc(offer.name) + '  ·  score ' + Math.round(winner.scoreM) + ' m  ·  detour ' + winner.detourKm.toFixed(2) + ' km\nfare = round(₹' + t.config.fare.base + ' + ₹' + t.config.fare.perKm[offer.vehicle] + '/km × ' + winner.sharedKm.toFixed(2) + ' km) = ₹' + winner.fare,
      readout: metric('Winner', esc(offer.name), 'good') +
        metric('Avg walk', Math.round(winner.scoreM) + ' m') +
        metric('Detour', winner.detourKm.toFixed(2) + ' km') +
        metric('Fare', '₹' + winner.fare),
      body: '<div class="decision-card accepted"><div class="decision-top"><div class="avatar">' + initials(offer.name) + '</div><div class="who"><b>' +
        esc(offer.name) + '</b><span>' + offer.vehicle + ' · ★ ' + offer.rating.toFixed(1) + ' · ' + esc(offer.plate || 'Campus verified') +
        '</span></div><span class="badge gold">best match</span></div>' +
        '<div class="decision-meta">' +
        '<div><span>Pickup node</span>X_a ' + winner.Xa.nodeId + '</div>' +
        '<div><span>Drop node</span>X_b ' + winner.Xb.nodeId + '</div>' +
        '<div><span>Fare</span>₹' + winner.fare + ' · save ₹' + winner.savings + '</div>' +
        '<div><span>Rider at pickup</span>' + (cond ? City.formatTime(cond.time.riderArrivalMin) : '—') + '</div>' +
        '</div><div class="decision-note">The card is flying to ' + esc(offer.name.split(' ')[0]) + '. The rider can accept or reject; the next stage shows that mutual decision.</div></div>' +
        '<div class="note" style="margin-top:7px"><b>Decision queue:</b> ' + t.decisionQueue.map((id) => esc(offerName(id))).join(' → ') + '</div>',
      narration: offer.name + ' is the best match: ' + Math.round(winner.scoreM) + ' metres average walk, ' + winner.detourKm.toFixed(1) + ' km detour, ₹' + winner.fare + ' fare.'
    };
  }

  function renderStage11() {
    const t = app.trace;
    const candidate = app.selectedId;
    if (!candidate) {
      return {
        explain: 'The decision queue is exhausted. The passenger is notified cleanly; no request is left hanging.',
        formula: '<span class="bad">decisionQueue = ∅</span>\npassenger notified → retry / widen / schedule',
        readout: metric('Status', 'No match', 'bad') + metric('Rejected', app.rejected.size) + metric('Ranked', t.ranking.length) + metric('Queue left', 0),
        body: '<div class="decision-card rejected"><div class="decision-top"><div class="avatar" style="background:#fee2e2;color:#991b1b">!</div><div class="who"><b>No match, passenger notified</b><span>Every ranked rider rejected or was pruned.</span></div></div><div class="decision-actions" style="margin-top:10px"><button class="btn sm" data-action="restart">Run again</button></div></div>',
        narration: 'No rider remains. The passenger is notified with recovery options.'
      };
    }
    const offer = t.offers.find((o) => o.id === candidate);
    const rank = t.ranking.find((r) => r.offerId === candidate);
    const cond = t.conditions.find((c) => c.offerId === candidate);
    const dir = t.direction.find((d) => d.offerId === candidate);
    const dec = app.decision;
    const otp = otpFor(candidate);
    let statusCard = '';

    if (dec.status === 'accepted') {
      const done = dec.progress >= .99;
      statusCard = '<div class="decision-card accepted"><div class="decision-top"><div class="avatar">' + initials(offer.name) +
        '</div><div class="who"><b>' + esc(offer.name) + ' accepted the ride</b><span>' + (done ? 'Trip completed · fare settled' : 'OTP verified · rider heading to pickup') +
        '</span></div><span class="badge green">' + (done ? 'completed' : 'matched') + '</span></div>' +
        '<div class="decision-meta"><div><span>OTP</span>' + otp + '</div><div><span>Fare</span>₹' + (rank ? rank.fare : cond.fare.fare) +
        '</div><div><span>Detour</span>' + (rank ? rank.detourKm.toFixed(2) + ' km' : '—') + '</div><div><span>Status</span>' +
        (done ? 'Completed' : 'In ride') + '</div></div>' +
        (done ? '<div class="decision-note"><b>Fare split:</b> rider earns ₹' + (rank ? rank.fare : cond.fare.fare) +
          ' · passenger saves ₹' + (rank ? rank.savings : cond.fare.savings) + ' vs an auto. <br>Rate: ★ ★ ★ ★ ★</div>' :
          '<div class="decision-note">Watch the rider dot move to X_a, then both dots travel to X_b. The passenger sees the same OTP and live status.</div>') +
        '</div>';
    } else if (dec.status === 'rejected') {
      statusCard = '<div class="decision-card rejected"><div class="decision-top"><div class="avatar" style="background:#fee2e2;color:#991b1b">' +
        initials(offer.name) + '</div><div class="who"><b>' + esc(offer.name) + ' rejected the ride</b><span>Card shaken — request moves to the next-ranked rider.</span></div><span class="badge red">rejected</span></div>' +
        '<div class="decision-note">Cascading now. The passenger sees “offered to rider #2 of ' + t.decisionQueue.length + '”.</div></div>';
    } else if (dec.status === 'none') {
      statusCard = '<div class="decision-card rejected"><div class="decision-top"><div class="avatar" style="background:#fee2e2;color:#991b1b">!</div><div class="who"><b>No rider left to ask</b><span>The passenger is notified with retry / widen / schedule.</span></div></div></div>';
    } else {
      statusCard = '<div class="decision-card"><div class="decision-top"><div class="avatar">' + initials(offer.name) +
        '</div><div class="who"><b>' + esc(offer.name) + '</b><span>' + offer.vehicle + ' · ★ ' + offer.rating.toFixed(1) + ' · ' + esc(offer.plate || 'Campus verified') +
        '</span></div><span class="badge gold">request</span></div>' +
        '<div class="decision-meta"><div><span>Avg walk</span>' + (rank ? Math.round(rank.scoreM) + ' m' : '—') +
        '</div><div><span>Detour</span>' + (rank ? rank.detourKm.toFixed(2) + ' km' : '—') +
        '</div><div><span>Fare</span>₹' + (rank ? rank.fare : cond.fare.fare) + '</div><div><span>At pickup</span>' +
        (cond ? City.formatTime(cond.time.riderArrivalMin) : '—') + '</div></div>' +
        '<div class="decision-actions"><button class="btn primary sm" data-action="accept">Accept ride</button>' +
        '<button class="btn danger sm" data-action="reject">Reject</button></div>' +
        '<div class="decision-note"><b>Mutual consent:</b> the rider sees the passenger’s score, detour and fare before accepting. OTP ' + otp + ' is revealed after acceptance.</div>' +
        (t.decisionQueue.length > 1 ? '<div class="decision-note"><b>Queue:</b> ' + t.decisionQueue.map((id) => esc(offerName(id))).join(' → ') + '</div>' : '') +
        (app.scenario.rejectScript && app.scenario.rejectScript.includes(candidate) ?
          '<div class="decision-note"><b>Scenario script:</b> this rider is set to reject. In Auto-play the cascade runs automatically; in Manual mode click Reject.</div>' : '') +
        '</div>';
    }

    return {
      explain: 'The rider makes the final call. Accept → OTP, pickup, in-ride and completion. Reject → the request cascades to the next-ranked rider. If none remain, the passenger is notified.',
      formula: 'accept  → MATCHED → PICKUP_PENDING → IN_RIDE → COMPLETED\nreject  → next(decisionQueue)\nexhausted → notify(passenger)\nOTP = ' + otp,
      readout: metric('Status', dec.status === 'accepted' ? (dec.progress >= .99 ? 'Completed' : 'Accepted') : dec.status === 'rejected' ? 'Rejected' : dec.status === 'none' ? 'No match' : 'Awaiting', '') +
        metric('Candidate', esc(offer.name)) +
        metric('Queue position', (t.decisionQueue.indexOf(candidate) + 1) + ' / ' + t.decisionQueue.length) +
        metric('Order check', dir ? '#' + dir.orderA + ' < #' + dir.orderB : '—'),
      body: statusCard,
      narration: dec.status === 'accepted'
        ? (dec.progress >= .99 ? 'Ride completed. The passenger rated the rider and the fare was split.' : 'Ride accepted. Watch the rider move to the pickup, verify the OTP, and continue to the drop.')
        : dec.status === 'rejected'
          ? 'Rejected. The request cascades to the next-ranked rider.'
          : 'The request is waiting for the rider’s decision. Accept it or reject it to see the cascade.'
    };
  }

  const stageRenderers = [renderStage0, renderStage1, renderStage2, renderStage3,
    renderStage4, renderStage5, renderStage6, renderStage7, renderStage8, renderStage9,
    renderStage10, renderStage11];

  function renderPanel() {
    const stage = app.stage;
    const data = stageRenderers[stage]();
    const stageMeta = STAGES[stage];
    const html =
      '<div class="step-head"><div class="step-num">' + String(stage).padStart(2, '0') + '</div><div>' +
      '<div class="kicker">' + esc(stageMeta.kicker) + '</div><h3>' + esc(stageMeta.title) + '</h3></div></div>' +
      '<p class="step-explain">' + data.explain + '</p>' +
      '<div class="formula">' + data.formula + '</div>' +
      '<div class="mini-title"><span>Live data readout</span><span class="count">engine.trace()</span></div>' +
      '<div class="readout">' + data.readout + '</div>' +
      data.body;
    elements.stepContent.innerHTML = html;

    // Caption / narration.
    if (app.narration) {
      elements.mapCaption.innerHTML = '<span class="kicker">' + esc(stageMeta.kicker) + '</span>' + esc(data.narration || '');
      elements.mapCaption.classList.add('show');
    } else {
      elements.mapCaption.classList.remove('show');
    }
    elements.liveAnnounce.textContent = stageMeta.title + '. ' + (data.narration || '');

    updateHud();
    updateTimeline();
    updateIndexOverlay();
  }

  /* ---------------------------------------------------------------------
     HUD / chrome
     --------------------------------------------------------------------- */
  function updateHud() {
    const t = app.trace;
    const stage = app.stage;
    const survivors = t.intersections.filter((i) => !i.eliminated).length;
    const passing = t.ranking.length;
    const pills = [];
    pills.push('<div class="map-pill"><span class="dot"></span><strong>' + esc(app.scenario.id) + '</strong> ' + t.offers.length + ' riders online</div>');
    pills.push('<div class="map-pill">Stage <strong>' + stage + '</strong> · ' + esc(STAGES[stage].title) + '</div>');
    if (stage >= 3) pills.push('<div class="map-pill"><span class="dot cyan"></span>index <strong>' + t.stats.indexSize + '</strong> nodes</div>');
    if (stage >= 4) pills.push('<div class="map-pill">C_S/C_D <strong>' + t.areas.CS.count + '/' + t.areas.CD.count + '</strong> · ' + t.config.searchShape + '</div>');
    if (stage >= 5) pills.push('<div class="map-pill"><span class="dot gold"></span><strong>' + survivors + '</strong> ' + (survivors === 1 ? 'candidate' : 'candidates') + '</div>');
    if (stage >= 9) pills.push('<div class="map-pill"><span class="dot gold"></span><strong>' + passing + '</strong> ranked</div>');
    if (app.focusOfferId) pills.push('<div class="map-pill">focus <strong>' + esc(offerName(app.focusOfferId)) + '</strong></div>');
    elements.mapHud.innerHTML = pills.join('');
  }

  function updateTimeline() {
    const stage = app.stage;
    $$('.tl-step', elements.timelineLabels).forEach((btn, i) => {
      const group = GROUPS[i];
      btn.classList.toggle('active', group.stages.includes(stage));
      btn.classList.toggle('done', group.stages[group.stages.length - 1] < stage);
      btn.setAttribute('aria-current', group.stages.includes(stage) ? 'step' : 'false');
    });
    const dur = STAGES[stage].duration;
    const p = stage === 11 ? 1 : (dur ? clamp(app.elapsed / dur, 0, 1) : 1);
    const overall = stage >= 11 ? 1 : (stage + p) / 11;
    elements.timelineFill.style.width = (overall * 100).toFixed(2) + '%';
    elements.timelineTrack.setAttribute('aria-valuenow', String(stage));
    elements.stageCount.textContent = (stage + 1) + ' / 12';
    const groupIndex = GROUPS.findIndex((g) => g.stages.includes(stage));
    $$('#groupDots i').forEach((dot, i) => {
      dot.classList.toggle('on', i === groupIndex);
      dot.classList.toggle('done', i < groupIndex);
    });
  }

  function updatePlayBtn() {
    elements.playBtn.innerHTML = app.playing
      ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10-6.5a1 1 0 0 0 0-1.72l-10-6.5A1 1 0 0 0 8 5.5Z"/></svg>';
    elements.playBtn.setAttribute('aria-label', app.playing ? 'Pause demo' : 'Play demo');
  }

  function updateShapeUI() {
    const isBBox = app.shape === 'bbox';
    elements.shapeToggle.setAttribute('aria-pressed', String(isBBox));
    elements.shapeLabel.textContent = isBBox ? 'Bounding box' : 'Circle';
    elements.shapeToggle.title = 'Search shape: ' + (isBBox ? 'bounding box' : 'circle') + ' (click to toggle)';
  }

  function updateIndexOverlay() {
    if (!app.trace) return;
    const sorted = app.trace.indexList.slice().sort((a, b) => b.entries.length - a.entries.length || a.nodeId.localeCompare(b.nodeId));
    elements.indexCount.textContent = app.trace.stats.indexSize + ' nodes';
    elements.indexRows.innerHTML = sorted.slice(0, 30).map((entry) =>
      '<div class="index-row"><span class="node">' + esc(entry.nodeId) + '</span><span class="entries">' +
      entry.entries.slice(0, 4).map((e) => '<i>' + esc(e.offerId) + '#' + e.order + '</i>').join('') +
      (entry.entries.length > 4 ? '<i>+' + (entry.entries.length - 4) + '</i>' : '') +
      '</span></div>').join('');
  }

  function renderScenarioLibrary() {
    $$('#scenarioGrid .scenario-item').forEach((btn) => {
      btn.setAttribute('aria-current', String(btn.dataset.scenario === app.scenario.id));
    });
  }

  function renderScenarioBanner() {
    const sc = app.scenario;
    const expectedName = sc.expected.winner ? offerName(sc.expected.winner) : 'No match (recovery options)';
    const badgeClass = sc.difficulty === 'Easy' ? 'green' : sc.difficulty === 'Medium' ? 'gold' : 'red';
    elements.scenarioBanner.innerHTML =
      '<div class="scenario-banner"><div class="sc-top">' +
      '<span class="sc-id">' + esc(sc.id) + '</span>' +
      '<span class="badge ' + badgeClass + '">' + esc(sc.difficulty) + '</span>' +
      '<span class="badge outline" style="margin-left:auto">' + app.riders + ' riders</span></div>' +
      '<h2>' + esc(sc.title) + '</h2>' +
      '<p class="teaches">' + esc(sc.teaches) + '</p>' +
      '<div class="expected"><b>Expected</b><span>' + esc(expectedName) + ' — ' + esc(sc.expected.notes) + '</span></div></div>';
  }

  /* ---------------------------------------------------------------------
     Scenario loading / trace recomputation
     --------------------------------------------------------------------- */
  function buildTrace() {
    const config = Object.assign({}, app.scenario.config || {}, { searchShape: app.shape });
    return Engine.trace(app.scenario.passenger, app.scenario.riders, config);
  }

  function resetDecision() {
    app.rejected = new Set();
    app.selectedId = app.trace.decisionQueue[0] || null;
    app.decision = { status: app.selectedId ? 'idle' : 'none', progress: 0, candidateId: app.selectedId, acceptedId: null, completedAnnounced: false };
    clearTimeout(app.cascadeTimer);
    clearTimeout(app.scriptTimer);
  }

  function loadScenario(scenarioId, opts) {
    const scenario = Scenarios.get(scenarioId) || Scenarios.scenarios[0];
    app.scenario = scenario;
    app.riders = scenario.riders.length;
    app.shape = (scenario.config && scenario.config.searchShape) || 'bbox';
    app.trace = buildTrace();
    app.stage = 0;
    app.elapsed = 0;
    app.playing = false;
    app.focusOfferId = null;
    app.hoveredOfferId = null;
    app.shapeAnim = null;
    resetDecision();
    elements.scenarioSelect.value = scenario.id;
    renderScenarioBanner();
    renderScenarioLibrary();
    updateShapeUI();
    renderPanel();
    updatePlayBtn();
    if (!opts || !opts.silent) {
      toast(scenario.id + ' · ' + scenario.title + ' loaded. Press play or step through.');
    }
  }

  function toggleShape() {
    const from = app.shape;
    const to = from === 'bbox' ? 'circle' : 'bbox';
    app.shape = to;
    app.trace = buildTrace();
    app.rejected = new Set();
    app.selectedId = app.trace.decisionQueue[0] || null;
    app.decision = { status: app.selectedId ? 'idle' : 'none', progress: 0, candidateId: app.selectedId, acceptedId: null, completedAnnounced: false };
    app.shapeAnim = { from, to, t: 0 };
    if (app.stage >= 10) {
      app.stage = 9;
      app.elapsed = 0;
      app.playing = false;
    } else if (app.stage >= 4) {
      app.elapsed = 0;
      app.playing = true;
    }
    updateShapeUI();
    renderPanel();
    updatePlayBtn();
    const alt = app.shape === 'bbox' ? 'circle' : 'bbox';
    const altCS = City.searchArea(app.trace.request.pickupNodeId, app.trace.config.searchRadius, alt).count;
    const altCD = City.searchArea(app.trace.request.dropNodeId, app.trace.config.searchRadius, alt).count;
    toast('Search shape: ' + to + ' · C_S ' + app.trace.areas.CS.count + ' nodes (other: ' + altCS + ')');
    if (scenarioHasCornerCase()) {
      toast('S08: R1 crosses the bbox corner but falls outside the circle — watch the ranking change.');
    }
  }

  function scenarioHasCornerCase() {
    return app.scenario.id === 'S08';
  }

  /* ---------------------------------------------------------------------
     Playback
     --------------------------------------------------------------------- */
  function goStage(index, opts) {
    opts = opts || {};
    const next = clamp(index, 0, 11);
    app.stage = next;
    app.elapsed = 0;
    app.focusOfferId = null;
    clearTimeout(app.scriptTimer);
    if (next === 11) {
      app.playing = false;
      if (!opts.preserveDecision) {
        app.decision = {
          status: app.selectedId ? 'idle' : 'none',
          progress: 0,
          candidateId: app.selectedId,
          acceptedId: null,
          completedAnnounced: false
        };
      }
      scheduleScriptedReject();
    } else {
      app.playing = true;
    }
    renderPanel();
    updatePlayBtn();
    announce(STAGES[next].title);
  }

  function advance(delta) {
    goStage(app.stage + delta);
  }

  function restart() {
    app.stage = 0;
    app.elapsed = 0;
    app.playing = false;
    resetDecision();
    renderPanel();
    updatePlayBtn();
    toast('Demo restarted.');
  }

  function togglePlay() {
    if (app.stage === 11) {
      if (app.decision.status === 'accepted' && app.decision.progress >= 1) {
        app.decision.progress = 0;
        app.decision.completedAnnounced = false;
        app.playing = true;
      } else if (app.decision.status === 'idle') {
        // Nothing to animate until the reviewer decides.
        toast('Choose Accept or Reject to continue the story.');
        return;
      } else {
        app.playing = !app.playing;
      }
    } else {
      app.playing = !app.playing;
    }
    updatePlayBtn();
  }

  function scheduleScriptedReject() {
    clearTimeout(app.scriptTimer);
    if (!app.autoPlay) return;
    if (!app.scenario || !app.scenario.rejectScript) return;
    if (!app.scenario.rejectScript.includes(app.selectedId)) return;
    app.scriptTimer = setTimeout(() => {
      if (app.stage === 11 && app.decision.status === 'idle') rejectCurrent(true);
    }, 2600);
  }

  function acceptCurrent() {
    if (!app.selectedId) return;
    clearTimeout(app.scriptTimer);
    clearTimeout(app.cascadeTimer);
    app.decision = {
      status: 'accepted',
      progress: 0,
      candidateId: app.selectedId,
      acceptedId: app.selectedId,
      completedAnnounced: false
    };
    app.playing = true;
    renderPanel();
    updatePlayBtn();
    toast('Ride accepted. OTP ' + otpFor(app.selectedId) + ' shared with the passenger.');
  }

  function rejectCurrent(auto) {
    const id = app.selectedId;
    if (!id) return;
    clearTimeout(app.scriptTimer);
    clearTimeout(app.cascadeTimer);
    app.rejected.add(id);
    app.decision = {
      status: 'rejected',
      progress: 1,
      candidateId: id,
      acceptedId: null,
      completedAnnounced: false
    };
    app.playing = false;
    renderPanel();
    updatePlayBtn();
    toast((auto ? 'Scripted: ' : '') + offerName(id) + ' rejected. Moving to the next rider…', 'error');
    app.cascadeTimer = setTimeout(() => {
      const next = nextCandidate();
      if (next) {
        app.selectedId = next;
        app.decision = { status: 'idle', progress: 0, candidateId: next, acceptedId: null, completedAnnounced: false };
        app.stage = app.autoPlay ? 10 : 11;
        app.elapsed = 0;
        app.playing = app.autoPlay;
        if (app.stage === 11) scheduleScriptedReject();
        renderPanel();
        updatePlayBtn();
      } else {
        app.selectedId = null;
        app.decision = { status: 'none', progress: 0, candidateId: null, acceptedId: null, completedAnnounced: false };
        app.stage = 11;
        app.elapsed = 0;
        app.playing = false;
        renderPanel();
        updatePlayBtn();
        toast('Decision queue exhausted. Passenger notified.', 'error');
      }
    }, 1100);
  }

  function nextCandidate() {
    return app.trace.decisionQueue.find((id) => !app.rejected.has(id)) || null;
  }

  /* ---------------------------------------------------------------------
     Frame loop
     --------------------------------------------------------------------- */
  function frame(now) {
    const dt = Math.min(64, app.lastFrame ? now - app.lastFrame : 16);
    app.lastFrame = now;

    if (app.shapeAnim) {
      app.shapeAnim.t = clamp(app.shapeAnim.t + dt / 520, 0, 1);
      if (app.shapeAnim.t >= 1) app.shapeAnim = null;
    }

    if (app.playing) {
      if (app.stage < 11) {
        const dur = STAGES[app.stage].duration;
        app.elapsed += dt * app.speed;
        if (app.elapsed >= dur) {
          app.elapsed = dur;
          if (app.autoPlay) {
            goStage(app.stage + 1);
          } else {
            app.playing = false;
            updatePlayBtn();
            updateTimeline();
          }
        } else {
          updateTimeline();
        }
      } else if (app.decision.status === 'accepted' && app.decision.progress < 1) {
        app.decision.progress = Math.min(1, app.decision.progress + (dt * app.speed) / 2800);
        if (app.decision.progress >= 1) {
          app.playing = false;
          updatePlayBtn();
          if (!app.decision.completedAnnounced) {
            app.decision.completedAnnounced = true;
            renderPanel();
            toast('Ride completed. Fare split and rating screen ready.');
          }
        }
      }
    }

    if (renderer) {
      const progress = app.stage === 11
        ? (app.decision.status === 'accepted' ? app.decision.progress : 1)
        : (STAGES[app.stage].duration ? clamp(app.elapsed / STAGES[app.stage].duration, 0, 1) : 1);
      renderer.draw({
        trace: app.trace,
        scenario: app.scenario,
        stage: app.stage,
        progress,
        shape: app.shape,
        shapeAnim: app.shapeAnim,
        showLabels: app.showLabels,
        showIndex: app.showIndex,
        focusOfferId: app.focusOfferId,
        hoveredOfferId: app.hoveredOfferId,
        selectedOfferId: app.selectedId,
        otp: app.selectedId ? otpFor(app.selectedId) : null,
        decision: app.decision
      }, now);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------------
     Map tooltips
     --------------------------------------------------------------------- */
  function showTooltip(html, clientX, clientY) {
    const wrap = $('.map-wrap');
    const rect = wrap.getBoundingClientRect();
    const tip = elements.mapTooltip;
    tip.innerHTML = html;
    tip.classList.add('show');
    const tw = 260;
    let left = clientX - rect.left + 14;
    let top = clientY - rect.top + 14;
    if (left + tw > rect.width - 8) left = clientX - rect.left - tw - 10;
    if (top + 130 > rect.height - 8) top = clientY - rect.top - 130;
    tip.style.left = Math.max(8, left) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  }

  function hideTooltip() {
    elements.mapTooltip.classList.remove('show');
  }

  function tooltipFor(hit) {
    if (hit.type === 'rider') {
      const offer = app.trace.offers.find((o) => o.id === hit.offerId);
      if (!offer) return '';
      const rank = app.trace.ranking.find((r) => r.offerId === offer.id);
      return '<div class="tt-title"><span class="swatch" style="background:' + esc(offer.color) + '"></span>' +
        esc(offer.name) + ' <span style="margin-left:auto;color:#94a3b8;font-weight:600">' + esc(offer.id) + '</span></div>' +
        '<div class="tt-row"><span>Vehicle</span><b>' + offer.vehicle + ' · ' + offer.freeSeats + ' free seat' + (offer.freeSeats === 1 ? '' : 's') + '</b></div>' +
        '<div class="tt-row"><span>Route</span><b>' + esc(endpointLabel(offer, 'start')) + ' → ' + esc(endpointLabel(offer, 'dest')) + '</b></div>' +
        '<div class="tt-row"><span>Departs</span><b>' + City.formatTime(offer.departMin) + '</b></div>' +
        '<div class="tt-row"><span>Rating</span><b>★ ' + offer.rating.toFixed(1) + '</b></div>' +
        (rank ? '<div class="tt-row"><span>Avg walk</span><b>' + Math.round(rank.scoreM) + ' m · rank ' + rank.rank + '</b></div>' : '') +
        '<div class="tt-formula">X = (X_S, X_D, X_T, X_F) = (' + esc(endpointLabel(offer, 'start')) + ', ' +
        esc(endpointLabel(offer, 'dest')) + ', ' + City.formatTime(offer.departMin) + ', ' + offer.freeSeats + ')</div>';
    }
    if (hit.type === 'node') {
      const entries = hit.entries.slice(0, 8).map((e) => '<i>' + esc(e.offerId) + '#' + e.order + '</i>').join(' ');
      return '<div class="tt-title"><span class="swatch" style="background:#22d3ee"></span>Node ' + esc(hit.nodeId) + '</div>' +
        '<div class="tt-row"><span>Offers passing</span><b>' + hit.entries.length + '</b></div>' +
        '<div class="tt-formula">index.get(node) → ' + entries + (hit.entries.length > 8 ? ' …' : '') + '</div>';
    }
    if (hit.type === 'landmark') {
      const lm = City.LANDMARKS.find((l) => l.name === hit.name);
      return '<div class="tt-title"><span class="swatch" style="background:#f8fafc"></span>' + esc(hit.name) + '</div>' +
        '<div class="tt-row"><span>Grid</span><b>(' + lm.x + ', ' + lm.y + ')</b></div>' +
        '<div class="tt-row"><span>Node</span><b>' + City.landmarkNode.get(lm.name) + '</b></div>' +
        '<div class="tt-formula">Click a rider dot to focus its route and numbers.</div>';
    }
    return '';
  }

  function onMapMove(event) {
    if (!renderer) return;
    const hit = renderer.pick(event.clientX, event.clientY);
    elements.map.style.cursor = hit ? 'pointer' : 'crosshair';
    if (hit) {
      app.hoveredOfferId = hit.type === 'rider' ? hit.offerId : null;
      showTooltip(tooltipFor(hit), event.clientX, event.clientY);
    } else {
      app.hoveredOfferId = null;
      hideTooltip();
    }
  }

  function onMapClick(event) {
    if (!renderer) return;
    const hit = renderer.pick(event.clientX, event.clientY);
    if (!hit) {
      app.focusOfferId = null;
      return;
    }
    if (hit.type === 'rider') {
      app.focusOfferId = app.focusOfferId === hit.offerId ? null : hit.offerId;
      toast(app.focusOfferId ? 'Focused ' + offerName(hit.offerId) + ' — route and node labels highlighted.' : 'Focus cleared.');
    } else if (hit.type === 'node') {
      toast('Node ' + hit.nodeId + ' → ' + hit.entries.map((e) => e.offerId + '#' + e.order).join(', '));
    } else if (hit.type === 'landmark') {
      toast(hit.name + ' · grid node ' + City.landmarkNode.get(hit.name));
    }
  }

  /* ---------------------------------------------------------------------
     Toast
     --------------------------------------------------------------------- */
  function toast(message, kind) {
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'error' ? ' error' : '');
    el.innerHTML = '<span class="dot"></span><span>' + esc(message) + '</span>';
    elements.toastHost.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 280);
    }, 3600);
  }

  function announce(message) {
    elements.liveAnnounce.textContent = message;
  }

  /* ---------------------------------------------------------------------
     Benchmark (honest, measured in this browser)
     --------------------------------------------------------------------- */
  function seededRandom(seedRef) {
    seedRef.value = (seedRef.value * 1664525 + 1013904223) >>> 0;
    return seedRef.value / 4294967296;
  }

  async function runBenchmark() {
    const btn = elements.benchmarkBtn;
    const out = elements.benchmarkResult;
    if (btn.disabled) return;
    btn.disabled = true;
    out.innerHTML = 'Generating 10,000 synthetic offers…';
    await new Promise((resolve) => setTimeout(resolve, 40));

    const rng = { value: 20261031 };
    const land = City.LANDMARKS;
    const N = 10000;
    const raw = [];
    for (let i = 0; i < N; i += 1) {
      let a = Math.floor(seededRandom(rng) * land.length);
      let b = Math.floor(seededRandom(rng) * land.length);
      if (a === b) b = (b + 1 + Math.floor(seededRandom(rng) * (land.length - 1))) % land.length;
      const vehicle = seededRandom(rng) < .55 ? '2W' : '4W';
      raw.push({
        id: 'B' + i,
        name: 'Bench rider ' + i,
        vehicle,
        start: land[a].name,
        dest: land[b].name,
        departTime: City.formatTime(7 * 60 + Math.floor(seededRandom(rng) * 180)),
        freeSeats: 1 + Math.floor(seededRandom(rng) * (vehicle === '4W' ? 4 : 1)),
        maxDetourKm: 1.5,
        rating: 4 + seededRandom(rng) * 1,
        gender: seededRandom(rng) < .45 ? 'F' : 'M',
        active: true,
        color: Scenarios.COLORS[i % Scenarios.COLORS.length]
      });
    }
    const offers = raw.map((o) => Engine.resolveOffer(o)).filter(Boolean);

    const buildStart = performance.now();
    const built = Engine.buildIndex(offers, City);
    const buildMs = performance.now() - buildStart;
    const request = Engine.resolveRequest(app.scenario.passenger);
    const config = Engine.mergeConfig({ searchRadius: .6, timeWindowMin: 15 });

    function scan(shape) {
      const start = performance.now();
      const cs = City.searchArea(request.pickupNodeId, config.searchRadius, shape);
      const cd = City.searchArea(request.dropNodeId, config.searchRadius, shape);
      const csSet = new Set(cs.nodeIds);
      const cdSet = new Set(cd.nodeIds);
      let candidates = 0;
      let hits = 0;
      for (let i = 0; i < offers.length; i += 1) {
        const path = built.pathByOffer.get(offers[i].id);
        if (!path) continue;
        const ss = Engine.intersect(csSet, path);
        const sd = Engine.intersect(cdSet, path);
        hits += ss.length + sd.length;
        if (ss.length && sd.length) candidates += 1;
      }
      return { ms: performance.now() - start, candidates, hits, nodes: cs.count + cd.count };
    }

    await new Promise((resolve) => setTimeout(resolve, 40));
    const bbox = scan('bbox');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const circle = scan('circle');

    const fmt = (v) => v < 1 ? v.toFixed(2) + ' ms' : v.toFixed(0) + ' ms';
    out.innerHTML =
      '<div class="row between" style="padding:2px 0"><span>Index build · ' + N.toLocaleString() + ' offers</span><b class="mono">' + fmt(buildMs) + '</b></div>' +
      '<div class="row between" style="padding:2px 0;border-top:1px dashed var(--line)"><span>BBox query scan</span><b class="mono">' + fmt(bbox.ms) + '</b></div>' +
      '<div class="row between" style="padding:2px 0"><span>Circle query scan</span><b class="mono">' + fmt(circle.ms) + '</b></div>' +
      '<div class="tiny muted" style="margin-top:6px;line-height:1.45">bbox: ' + bbox.candidates + ' candidates / ' + bbox.nodes +
      ' area nodes · circle: ' + circle.candidates + ' / ' + circle.nodes +
      '. Measured live in this browser, not on the paper’s hardware.</div>';

    console.info('[Campus Pool benchmark]', {
      offers: N,
      indexBuildMs: +buildMs.toFixed(2),
      bboxQueryMs: +bbox.ms.toFixed(2),
      circleQueryMs: +circle.ms.toFixed(2),
      bboxCandidates: bbox.candidates,
      circleCandidates: circle.candidates
    });
    btn.disabled = false;
  }

  /* ---------------------------------------------------------------------
     Self-test overlay
     --------------------------------------------------------------------- */
  function showSelfTest() {
    const old = $('.selftest');
    if (old) old.remove();
    const results = Scenarios.runSelfTests();
    const passCount = results.filter((r) => r.pass).length;
    const box = document.createElement('div');
    box.className = 'selftest';
    box.innerHTML = '<h3><span>Engine self-test · ' + passCount + '/' + results.length + ' pass</span>' +
      '<button class="st-close" type="button" aria-label="Close self-test">✕</button></h3>' +
      results.map((r) =>
        '<div class="st-row"><div><b>' + esc(r.id) + '</b> ' + esc(r.title) +
        '<div class="st-detail">' + (r.winner ? 'winner ' + esc(r.winner.id) + ' · ' + Math.round(r.winner.scoreM) + ' m · ₹' + r.winner.fare : 'no match') + '</div></div>' +
        '<span class="' + (r.pass ? 'pass' : 'fail') + '">' + (r.pass ? 'PASS' : 'FAIL') + '</span></div>' +
        (r.checks.filter((c) => !c.pass).map((c) => '<div class="st-detail">✕ ' + esc(c.name) + ': ' + esc(c.detail) + '</div>').join('')
      )).join('');
    document.body.appendChild(box);
    $('.st-close', box).addEventListener('click', () => box.remove());
    console.table(results.map((r) => ({ scenario: r.id, title: r.title, pass: r.pass, winner: r.winner && r.winner.id })));
    results.forEach((r) => {
      if (!r.pass) {
        console.warn(r.id, r.checks.filter((c) => !c.pass));
      }
    });
  }

  /* ---------------------------------------------------------------------
     Boot / events
     --------------------------------------------------------------------- */
  function init() {
    elements = {
      map: $('#map'),
      mapHud: $('#mapHud'),
      mapTooltip: $('#mapTooltip'),
      mapCaption: $('#mapCaption'),
      indexOverlay: $('#indexOverlay'),
      indexCount: $('#indexCount'),
      indexRows: $('#indexRows'),
      scenarioSelect: $('#scenarioSelect'),
      scenarioBanner: $('#scenarioBanner'),
      stepContent: $('#stepContent'),
      scenarioGrid: $('#scenarioGrid'),
      timelineLabels: $('#timelineLabels'),
      timelineTrack: $('#timelineTrack'),
      timelineFill: $('#timelineFill'),
      timelineTicks: $('#timelineTicks'),
      stageCount: $('#stageCount'),
      playBtn: $('#playBtn'),
      prevBtn: $('#prevBtn'),
      nextBtn: $('#nextBtn'),
      restartBtn: $('#restartBtn'),
      speedSelect: $('#speedSelect'),
      autoToggle: $('#autoToggle'),
      shapeToggle: $('#shapeToggle'),
      shapeLabel: $('#shapeLabel'),
      labelsToggle: $('#labelsToggle'),
      indexToggle: $('#indexToggle'),
      narrationToggle: $('#narrationToggle'),
      legendToggle: $('#legendToggle'),
      legend: $('#legend'),
      groupDots: $('#groupDots'),
      benchmarkBtn: $('#benchmarkBtn'),
      benchmarkResult: $('#benchmarkResult'),
      selftestBtn: $('#selftestBtn'),
      toastHost: $('#toastHost'),
      liveAnnounce: $('#liveAnnounce')
    };

    // Scenario controls.
    elements.scenarioSelect.innerHTML = Scenarios.scenarios.map((s) =>
      '<option value="' + s.id + '">' + s.id + ' · ' + esc(s.title) + '</option>').join('');
    elements.scenarioSelect.addEventListener('change', () => loadScenario(elements.scenarioSelect.value));

    elements.scenarioGrid.innerHTML = Scenarios.scenarios.map((s) =>
      '<button class="scenario-item" type="button" data-scenario="' + s.id + '">' +
      '<span class="sid">' + s.id + '</span><span class="st">' + esc(s.title) + '</span>' +
      '<span class="diff ' + s.difficulty + '" title="' + s.difficulty + '"></span></button>').join('');
    elements.scenarioGrid.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-scenario]');
      if (btn) loadScenario(btn.dataset.scenario);
    });

    // Timeline labels.
    elements.timelineLabels.innerHTML = GROUPS.map((g, i) =>
      '<button class="tl-step" type="button" data-group="' + i + '">' + esc(g.label) + '</button>').join('');
    elements.timelineLabels.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-group]');
      if (btn) goStage(GROUPS[Number(btn.dataset.group)].stages[0]);
    });

    // Ticks + group dots.
    elements.timelineTicks.innerHTML = new Array(11).fill('<i></i>').join('');
    elements.groupDots.innerHTML = GROUPS.map(() => '<i></i>').join('');

    // Playback listeners.
    elements.playBtn.addEventListener('click', togglePlay);
    elements.prevBtn.addEventListener('click', () => advance(-1));
    elements.nextBtn.addEventListener('click', () => advance(1));
    elements.restartBtn.addEventListener('click', restart);
    elements.speedSelect.addEventListener('change', () => {
      app.speed = Number(elements.speedSelect.value) || 1;
    });
    elements.autoToggle.addEventListener('change', () => {
      app.autoPlay = elements.autoToggle.checked;
      if (app.autoPlay && app.stage === 11 && app.decision.status === 'idle') scheduleScriptedReject();
    });
    elements.timelineTrack.addEventListener('click', (event) => {
      const rect = elements.timelineTrack.getBoundingClientRect();
      const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      goStage(Math.min(11, Math.floor(ratio * 12)));
    });
    elements.timelineTrack.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') { event.preventDefault(); advance(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); advance(-1); }
    });

    // Top toggles.
    elements.shapeToggle.addEventListener('click', toggleShape);
    elements.labelsToggle.addEventListener('click', () => {
      app.showLabels = !app.showLabels;
      elements.labelsToggle.setAttribute('aria-pressed', String(app.showLabels));
      toast(app.showLabels ? 'Node sequence labels on (focused route).' : 'Node sequence labels off.');
    });
    elements.indexToggle.addEventListener('click', () => {
      app.showIndex = !app.showIndex;
      elements.indexToggle.setAttribute('aria-pressed', String(app.showIndex));
      elements.indexOverlay.classList.toggle('show', app.showIndex);
      updateIndexOverlay();
    });
    elements.narrationToggle.addEventListener('click', () => {
      app.narration = !app.narration;
      elements.narrationToggle.setAttribute('aria-pressed', String(app.narration));
      if (app.narration) renderPanel(); else elements.mapCaption.classList.remove('show');
    });
    elements.legendToggle.addEventListener('click', () => {
      elements.legend.open = !elements.legend.open;
      elements.legendToggle.setAttribute('aria-pressed', String(elements.legend.open));
    });
    elements.legend.addEventListener('toggle', () => {
      elements.legendToggle.setAttribute('aria-pressed', String(elements.legend.open));
    });

    // Decision actions.
    elements.stepContent.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'accept') acceptCurrent();
      if (action === 'reject') rejectCurrent(false);
      if (action === 'restart') loadScenario(app.scenario.id);
    });

    // Map interaction.
    elements.map.addEventListener('mousemove', onMapMove);
    elements.map.addEventListener('mouseleave', () => {
      hideTooltip();
      app.hoveredOfferId = null;
    });
    elements.map.addEventListener('click', onMapClick);

    // Benchmark + self-test.
    elements.benchmarkBtn.addEventListener('click', runBenchmark);
    elements.selftestBtn.addEventListener('click', showSelfTest);

    // Keyboard shortcuts.
    document.addEventListener('keydown', (event) => {
      const tag = (event.target && event.target.tagName) || '';
      if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) return;
      if (event.key === ' ') { event.preventDefault(); togglePlay(); }
      if (event.key === 'ArrowRight') { event.preventDefault(); advance(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); advance(-1); }
      if (event.key.toLowerCase() === 'r') { event.preventDefault(); restart(); }
    });

    // Renderer.
    renderer = window.CP.DemoRender.create(elements.map);
    renderer.resize();
    window.addEventListener('resize', () => renderer.resize());

    loadScenario(Scenarios.scenarios[0].id, { silent: true });
    const requestedScenario = new URLSearchParams(window.location.search).get('scenario');
    if (requestedScenario && Scenarios.get(requestedScenario)) {
      loadScenario(requestedScenario, { silent: true });
    }
    updatePlayBtn();
    requestAnimationFrame(frame);

    if (new URLSearchParams(window.location.search).get('selftest') === '1') {
      setTimeout(showSelfTest, 300);
    }

    // Pause auto-advance when hidden.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && app.playing) {
        app.wasPlaying = true;
        app.playing = false;
        updatePlayBtn();
      } else if (!document.hidden && app.wasPlaying) {
        app.wasPlaying = false;
        app.playing = true;
        updatePlayBtn();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
