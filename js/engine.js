/* ==========================================================================
   Campus Pool — engine.js
   Pure, DOM-free implementation of the matching algorithm from
   Schreieck et al. (2016), "A Matching Algorithm for Dynamic Ridesharing".

   Pipeline:
     offers → shortest paths → densified nodes → inverted index
     request → search areas C_S/C_D → intersection S_S/S_D
     → closest nodes X_a/X_b → direction check → conditions
     → score & ranking → decision queue.

   Exposes: buildIndex, searchArea, intersect, closestNode, directionOK,
            detourKm, timeOK, score, match, trace.
   ========================================================================== */
(function (global) {
  'use strict';

  const City = global.CP && global.CP.City
    ? global.CP.City
    : (typeof require !== 'undefined' ? require('./city.js') : null);

  const DEFAULT_CONFIG = {
    searchRadius: 0.6,          // km, walking radius for C_S / C_D
    searchShape: 'bbox',        // 'bbox' | 'circle'
    timeWindowMin: 15,
    walkSpeedKmh: 5,
    minFreeSeats: 1,
    topN: 3,
    riderSpeed: { '2W': 22, '4W': 20 },
    fare: { base: 10, perKm: { '2W': 4, '4W': 6 }, autoBase: 30, autoPerKm: 14 }
  };

  function mergeConfig(overrides) {
    const cfg = Object.assign({}, DEFAULT_CONFIG, overrides || {});
    cfg.riderSpeed = Object.assign({}, DEFAULT_CONFIG.riderSpeed, (overrides || {}).riderSpeed);
    cfg.fare = Object.assign({}, DEFAULT_CONFIG.fare, (overrides || {}).fare);
    return cfg;
  }

  function labelFor(value) {
    if (!value) return '—';
    if (typeof value === 'string') return value;
    if (value.name) return value.name;
    if (value.label) return value.label;
    if (typeof value.x === 'number') return `(${value.x.toFixed(1)}, ${value.y.toFixed(1)})`;
    return String(value);
  }

  /* ---------------------------------------------------------------------
     Normalisation
     --------------------------------------------------------------------- */
  function resolveOffer(raw) {
    const startNode = City.resolvePoint(raw.start);
    const destNode = City.resolvePoint(raw.dest);
    if (!startNode || !destNode) return null;
    return Object.assign({}, raw, {
      startNodeId: startNode.id,
      destNodeId: destNode.id,
      startLabel: raw.startLabel || labelFor(raw.start),
      destLabel: raw.destLabel || labelFor(raw.dest),
      departMin: City.parseTime(raw.departTime),
      freeSeats: Number.isFinite(raw.freeSeats) ? raw.freeSeats : 1,
      maxDetourKm: Number.isFinite(raw.maxDetourKm) ? raw.maxDetourKm : 1.5,
      rating: Number.isFinite(raw.rating) ? raw.rating : 4.5,
      vehicle: raw.vehicle === '4W' ? '4W' : '2W',
      gender: raw.gender || 'X',
      active: raw.active !== false
    });
  }

  function resolveRequest(raw) {
    const pickupNode = City.resolvePoint(raw.pickup);
    const dropNode = City.resolvePoint(raw.drop);
    if (!pickupNode || !dropNode) return null;
    return Object.assign({}, raw, {
      pickupNodeId: pickupNode.id,
      dropNodeId: dropNode.id,
      pickupLabel: raw.pickupLabel || labelFor(raw.pickup),
      dropLabel: raw.dropLabel || labelFor(raw.drop),
      timeMin: City.parseTime(raw.time),
      seats: Number.isFinite(raw.seats) ? raw.seats : 1,
      preference: Object.assign(
        { vehicle: 'any', womenOnly: false, sameDepartment: false, sameHostel: false },
        raw.preference || {}
      )
    });
  }

  /* ---------------------------------------------------------------------
     1. Inverted index: node id → [{ offerId, order }]
     --------------------------------------------------------------------- */
  function buildIndex(offers, graph) {
    const pathByOffer = new Map();
    const index = new Map();
    (offers || []).forEach((offer) => {
      if (!offer || !offer.active) return;
      const path = graph.shortestPath(offer.startNodeId, offer.destNodeId);
      if (!path) return;
      pathByOffer.set(offer.id, path);
      path.nodeIds.forEach((nodeId, i) => {
        if (!index.has(nodeId)) index.set(nodeId, []);
        index.get(nodeId).push({ offerId: offer.id, order: i + 1 });
      });
    });
    return { pathByOffer, index };
  }

  /* ---------------------------------------------------------------------
     2. Search area → Set of node ids
     --------------------------------------------------------------------- */
  function searchArea(point, radiusKm, shape, graph) {
    const area = graph.searchArea(point, radiusKm, shape);
    return { set: new Set(area.nodeIds), meta: area };
  }

  /* ---------------------------------------------------------------------
     3. S_S = C_S ∩ SP(X_S, X_D)   (and S_D equivalently)
     --------------------------------------------------------------------- */
  function intersect(areaNodes, offerPath) {
    const out = [];
    offerPath.nodeIds.forEach((nodeId, i) => {
      if (areaNodes.has(nodeId)) out.push({ nodeId, order: i + 1 });
    });
    return out;
  }

  /* ---------------------------------------------------------------------
     4. Closest node to the passenger's actual point
     --------------------------------------------------------------------- */
  function closestNode(point, candidates, graph) {
    let best = null;
    candidates.forEach((candidate) => {
      const dM = graph.distanceM(point, candidate.nodeId);
      if (!best || dM < best.distanceM) {
        best = { nodeId: candidate.nodeId, order: candidate.order, distanceM: dM };
      }
    });
    return best;
  }

  function directionOK(a, b) {
    return !!a && !!b && a.order < b.order;
  }

  /* ---------------------------------------------------------------------
     5. Detour
     Route deviation (normally zero because X_a/X_b lie on the path) plus
     the out-and-back access offsets to the passenger's actual points.
     --------------------------------------------------------------------- */
  function detourKm(offer, a, b, graph, request) {
    if (!a || !b) return Infinity;
    const path = offer.path;
    const via = graph.pathSliceKm(path.nodeIds, 0, a.order - 1) +
      graph.pathSliceKm(path.nodeIds, a.order - 1, b.order - 1) +
      graph.pathSliceKm(path.nodeIds, b.order - 1, path.nodeIds.length - 1);
    // Compare physical distances. The Dijkstra weight is deliberately
    // road-type-adjusted, so it can be shorter than the physical path.
    const physicalTotal = graph.cumulativeDistances(path.nodeIds).slice(-1)[0];
    const base = Math.max(0, via - physicalTotal);
    const dS = request ? graph.distanceKm(request.pickupNodeId, a.nodeId) : 0;
    const dD = request ? graph.distanceKm(request.dropNodeId, b.nodeId) : 0;
    return base + 2 * (dS + dD);
  }

  /* ---------------------------------------------------------------------
     6. Time feasibility
     --------------------------------------------------------------------- */
  function timeOK(offer, request, a, config, graph) {
    if (!a) {
      return { ok: false, riderArrivalMin: null, passengerArrivalMin: null, deltaMin: null };
    }
    const cumulative = graph.cumulativeDistances(offer.path.nodeIds);
    const prefixKm = cumulative[a.order - 1] || 0;
    const speed = config.riderSpeed[offer.vehicle] || 20;
    const riderArrivalMin = offer.departMin + (prefixKm / speed) * 60;
    const walkMin = (a.distanceM / 1000) / config.walkSpeedKmh * 60;
    const passengerArrivalMin = request.timeMin + walkMin;
    const deltaMin = riderArrivalMin - passengerArrivalMin;
    return {
      ok: Math.abs(deltaMin) <= config.timeWindowMin,
      riderArrivalMin,
      passengerArrivalMin,
      deltaMin,
      walkMin,
      prefixKm
    };
  }

  function score(dS, dD) {
    return (dS + dD) / 2;
  }

  function fareFor(offer, a, b, config, graph) {
    const sharedKm = a && b
      ? graph.pathSliceKm(offer.path.nodeIds, a.order - 1, b.order - 1)
      : 0;
    const perKm = config.fare.perKm[offer.vehicle] || config.fare.perKm['2W'];
    const fare = Math.round(config.fare.base + perKm * sharedKm);
    const autoFare = Math.round(config.fare.autoBase + config.fare.autoPerKm * sharedKm);
    return {
      sharedKm,
      fare,
      autoFare,
      savings: Math.max(0, autoFare - fare),
      perKm,
      base: config.fare.base
    };
  }

  /* ---------------------------------------------------------------------
     Pre-filter: cheap conditions applied before the spatial index.
     --------------------------------------------------------------------- */
  function prefilter(offer, request, config) {
    // Seats are evaluated in the visible "matching conditions" stage, so
    // reviewers can see a full rider survive geometry and fail on seats.
    if (!offer.active) return 'Rider is offline';
    if (request.preference.vehicle !== 'any' &&
        request.preference.vehicle !== offer.vehicle) {
      return `Vehicle preference is ${request.preference.vehicle === '2W' ? 'two-wheeler' : 'four-wheeler'}`;
    }
    if (request.preference.womenOnly && offer.gender !== 'F') {
      return 'Women-only ride requested — rider is not a verified woman';
    }
    if (request.preference.womenOnly && offer.womenVerified === false) {
      return 'Women-only ride requested — rider is not verified';
    }
    if (request.preference.sameDepartment && request.preference.department &&
        offer.department && offer.department !== request.preference.department) {
      return 'Different department (same-department preference)';
    }
    if (request.preference.sameHostel && request.preference.hostel &&
        offer.hostel && offer.hostel !== request.preference.hostel) {
      return 'Different hostel (same-hostel preference)';
    }
    return null;
  }

  /* ---------------------------------------------------------------------
     Main trace
     --------------------------------------------------------------------- */
  function trace(rawRequest, rawOffers, rawConfig) {
    const config = mergeConfig(rawConfig);
    const request = resolveRequest(rawRequest);
    const offers = (rawOffers || []).map(resolveOffer).filter(Boolean);
    if (!request) {
      throw new Error('Invalid request: pickup/drop could not be resolved.');
    }

    const { pathByOffer, index } = buildIndex(offers, City);
    offers.forEach((offer) => {
      offer.path = pathByOffer.get(offer.id);
    });

    const orderByOfferNode = new Map();
    pathByOffer.forEach((path, offerId) => {
      const map = new Map();
      path.nodeIds.forEach((nodeId, i) => map.set(nodeId, i + 1));
      orderByOfferNode.set(offerId, map);
    });

    const CS = searchArea(request.pickupNodeId, config.searchRadius, config.searchShape, City);
    const CD = searchArea(request.dropNodeId, config.searchRadius, config.searchShape, City);

    // Stage data containers, aligned with the original offer order.
    const intersections = [];
    const closest = [];
    const directions = [];
    const conditions = [];
    const rankingCandidates = [];
    const prunedAt = { prefilter: 0, intersection: 0, direction: 0, conditions: 0 };
    let candidateHits = 0;

    offers.forEach((offer) => {
      const path = offer.path;
      const preReason = prefilter(offer, request, config);
      const ss = path ? intersect(CS.set, path) : [];
      const sd = path ? intersect(CD.set, path) : [];
      candidateHits += ss.length + sd.length;

      let eliminated = !!preReason;
      let reason = preReason || '';
      if (!eliminated && !path) {
        eliminated = true;
        reason = 'No road route between start and destination';
      }
      if (!eliminated && ss.length === 0) {
        eliminated = true;
        reason = 'Route never enters the pickup search area';
      }
      if (!eliminated && sd.length === 0) {
        eliminated = true;
        reason = 'Route never enters the drop search area';
      }
      if (eliminated) prunedAt[preReason ? 'prefilter' : 'intersection'] += 1;

      intersections.push({
        offerId: offer.id,
        offer,
        SS: ss,
        SD: sd,
        eliminated,
        reason,
        prefiltered: !!preReason
      });

      if (eliminated) {
        closest.push({ offerId: offer.id, Xa: null, Xb: null, eliminated: true, reason });
        directions.push({ offerId: offer.id, ok: false, orderA: null, orderB: null, eliminated: true, reason });
        conditions.push({ offerId: offer.id, eliminated: true, reason });
        return;
      }

      const Xa = closestNode(request.pickupNodeId, ss, City);
      const Xb = closestNode(request.dropNodeId, sd, City);
      closest.push({ offerId: offer.id, Xa, Xb, eliminated: false, reason: '' });

      const dirOK = directionOK(Xa, Xb);
      const dirReason = dirOK ? '' :
        `Drop-off comes before pickup on this route (order ${Xa.order} → ${Xb.order})`;
      directions.push({
        offerId: offer.id,
        ok: dirOK,
        orderA: Xa.order,
        orderB: Xb.order,
        eliminated: !dirOK,
        reason: dirReason
      });
      if (!dirOK) {
        prunedAt.direction += 1;
        conditions.push({ offerId: offer.id, eliminated: true, reason: dirReason });
        return;
      }

      const detour = detourKm(offer, Xa, Xb, City, request);
      const time = timeOK(offer, request, Xa, config, City);
      const seatsOK = offer.freeSeats >= Math.max(1, request.seats);
      const detourOK = detour <= offer.maxDetourKm + 1e-9;
      const timeIsOK = time.ok;
      const fare = fareFor(offer, Xa, Xb, config, City);

      let failReason = '';
      if (!seatsOK) {
        failReason = `Only ${offer.freeSeats} free seat${offer.freeSeats === 1 ? '' : 's'} — passenger needs ${request.seats}`;
      } else if (!detourOK) {
        failReason = `Detour ${detour.toFixed(1)} km exceeds limit ${offer.maxDetourKm.toFixed(1)} km`;
      } else if (!timeIsOK) {
        failReason = `Rider reaches pickup at ${City.formatTime(time.riderArrivalMin)} — ` +
          `${Math.round(Math.abs(time.deltaMin))} min from passenger's ` +
          `${City.formatTime(time.passengerArrivalMin)} arrival (window ±${config.timeWindowMin} min)`;
      }

      const conditionRecord = {
        offerId: offer.id,
        seatsOK,
        detourKm: detour,
        detourOK,
        timeDeltaMin: time.deltaMin,
        timeOK: timeIsOK,
        time,
        fare,
        eliminated: !!failReason,
        failReason
      };
      conditions.push(conditionRecord);
      if (failReason) {
        prunedAt.conditions += 1;
        return;
      }

      const scoreM = score(Xa.distanceM, Xb.distanceM);
      rankingCandidates.push({
        offerId: offer.id,
        offer,
        scoreM,
        detourKm: detour,
        fare: fare.fare,
        autoFare: fare.autoFare,
        savings: fare.savings,
        sharedKm: fare.sharedKm,
        Xa,
        Xb,
        rating: offer.rating,
        departMin: offer.departMin,
        seats: offer.freeSeats
      });
    });

    // Ranking with the required tie-break (within 10 m):
    // higher rating → smaller detour → earlier departure → lower score.
    rankingCandidates.sort((a, b) => {
      if (Math.abs(a.scoreM - b.scoreM) > 10) return a.scoreM - b.scoreM;
      if (b.rating !== a.rating) return b.rating - a.rating;
      if (Math.abs(a.detourKm - b.detourKm) > 1e-9) return a.detourKm - b.detourKm;
      if (a.departMin !== b.departMin) return a.departMin - b.departMin;
      return a.scoreM - b.scoreM;
    });
    rankingCandidates.forEach((r, i) => {
      r.rank = i + 1;
    });

    const pathList = [];
    pathByOffer.forEach((path, offerId) => {
      const offer = offers.find((o) => o.id === offerId);
      if (!offer) return;
      const physicalKm = City.cumulativeDistances(path.nodeIds).slice(-1)[0];
      pathList.push({
        offerId,
        offer,
        nodeIds: path.nodeIds,
        lengthKm: physicalKm,
        weightedKm: path.km,
        startNodeId: offer.startNodeId,
        destNodeId: offer.destNodeId,
        color: offer.color
      });
    });

    // Stats for the pruning funnel and the index-vs-brute-force counter.
    const nodeChecks = pathList.reduce((sum, p) => sum + p.nodeIds.length, 0);
    const stats = {
      totalOffers: offers.length,
      activeOffers: pathList.length,
      totalNodes: City.nodes.size,
      indexSize: index.size,
      pathNodes: nodeChecks,
      scannedNodes: CS.meta.count + CD.meta.count,
      candidateHits,
      bruteForceChecks: offers.length * nodeChecks,
      prunedAt,
      ranked: rankingCandidates.length
    };

    return {
      request,
      config,
      offers,
      paths: pathList,
      index,
      indexList: Array.from(index.entries()).map(([nodeId, entries]) => ({ nodeId, entries })),
      areas: { CS: CS.meta, CD: CD.meta },
      intersections,
      closest,
      direction: directions,
      conditions,
      ranking: rankingCandidates,
      decisionQueue: rankingCandidates.map((r) => r.offerId),
      stats,
      generatedAt: Date.now()
    };
  }

  /* ---------------------------------------------------------------------
     One-shot match used by the app. Returns the ranked list plus the
     full trace so callers can show "why".
     --------------------------------------------------------------------- */
  function match(rawRequest, rawOffers, rawConfig) {
    const t = trace(rawRequest, rawOffers, rawConfig);
    const topN = t.config.topN;
    return {
      request: t.request,
      ranked: t.ranking.slice(0, topN),
      allRanked: t.ranking,
      winner: t.ranking[0] || null,
      decisionQueue: t.decisionQueue,
      trace: t,
      stats: t.stats,
      config: t.config
    };
  }

  const Engine = {
    DEFAULT_CONFIG,
    mergeConfig,
    resolveOffer,
    resolveRequest,
    buildIndex,
    searchArea,
    intersect,
    closestNode,
    directionOK,
    detourKm,
    timeOK,
    score,
    fareFor,
    prefilter,
    trace,
    match
  };

  global.CP = global.CP || {};
  global.CP.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
