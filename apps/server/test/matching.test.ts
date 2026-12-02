import { describe, expect, it } from 'vitest';
import { generateRouteNodes, sharedDistanceM } from '../src/matching/nodeGeneration.js';
import { RouteIndex, type NodeRef, type OfferMeta } from '../src/matching/invertedIndex.js';
import { nodesAround } from '../src/matching/searchArea.js';
import {
  checkDetour,
  checkPreferences,
  checkSeats,
  checkSharedDistance,
  checkTime,
  checkWalk,
  estimateDetour,
  selectPair,
  type MatchConfig,
  type MatchRequest,
  type SelectedPair,
} from '../src/matching/conditions.js';
import { rankCandidates } from '../src/matching/ranking.js';
import { findCandidates } from '../src/matching/matcher.js';

const NOW = Date.UTC(2026, 0, 1, 9, 0, 0);

function meta(overrides: Partial<OfferMeta> = {}): OfferMeta {
  return {
    offerId: 'off_1',
    riderId: 'rider_1',
    vehicleId: 'veh_1',
    vehicleType: 'FOUR_WHEELER',
    seatsFree: 3,
    totalSeats: 3,
    state: 'ACTIVE',
    maxDetourM: 1500,
    progressOrder: 0,
    departTimeMs: NOW,
    womenOnly: false,
    sameDepartment: false,
    mustBeOnRoute: false,
    maxWalkM: 400,
    routeDistanceM: 6000,
    routeDurationS: 1200,
    startLat: 12.9,
    startLng: 77.6,
    destLat: 12.95,
    destLng: 77.65,
    riderRating: 4.8,
    riderReliability: 0.9,
    riderDepartment: 'Computer Science',
    riderGender: 'female',
    ...overrides,
  };
}

function config(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    radiusM: 400,
    timeMarginS: 900,
    maxWalkM: 400,
    minSharedM: 300,
    detourTimeCapS: 480,
    safetyGapNodes: 2,
    pairSelection: 'strict',
    scoreEpsilonM: 15,
    topK: 3,
    nowMs: NOW,
    ...overrides,
  };
}

function request(overrides: Partial<MatchRequest> = {}): MatchRequest {
  return {
    passengerId: 'pax_1',
    pickup: { lat: 12.91, lng: 77.61 },
    drop: { lat: 12.94, lng: 77.64 },
    requestedTimeMs: NOW,
    seats: 1,
    preferences: { vehicle: 'any', womenOnly: false, maxWalkM: 400 },
    passengerDepartment: 'Computer Science',
    passengerGender: 'male',
    ...overrides,
  };
}

function ref(order: number, lat: number, lng: number, cumDistM = order * 100, cumTimeS = order * 30): NodeRef {
  return { offerId: 'off_1', nodeId: `n_${order}`, order, lat, lng, cumDistM, cumTimeS };
}

/** Straight northbound route from 12.91,77.61 with ~100 m spacing. */
function routeNodes(count = 20, startLat = 12.91, lng = 77.61) {
  return Array.from({ length: count }, (_, i) => ({
    nodeId: `route_${i}`,
    order: i + 1,
    lat: startLat + i * 0.0009,
    lng,
    cumDistM: i * 100,
    cumTimeS: i * 30,
  }));
}

describe('node generation', () => {
  it('densifies a route with stable shared node ids and cumulative time', () => {
    const coords = [
      { lat: 12.91, lng: 77.61 },
      { lat: 12.93, lng: 77.61 },
    ];
    const nodes = generateRouteNodes(coords, 300, 100);
    expect(nodes.length).toBeGreaterThan(5);
    expect(nodes[0]!.nodeId).toMatch(/^n_-?\d+_-?\d+$/);
    expect(nodes[0]!.cumDistM).toBe(0);
    expect(nodes[nodes.length - 1]!.lat).toBeCloseTo(12.93, 6);
    expect(nodes[nodes.length - 1]!.cumTimeS).toBe(300);
    for (let i = 1; i < nodes.length; i++) {
      expect(nodes[i]!.order).toBe(nodes[i - 1]!.order + 1);
      expect(nodes[i]!.cumDistM).toBeGreaterThanOrEqual(nodes[i - 1]!.cumDistM);
    }

    // The same physical road point from another route shares a node id.
    const again = generateRouteNodes(coords, 300, 100);
    expect(again.map((n) => n.nodeId)).toEqual(nodes.map((n) => n.nodeId));
  });

  it('computes shared distance between two orders', () => {
    const nodes = routeNodes();
    expect(sharedDistanceM(nodes, 2, 7)).toBe(500);
    expect(sharedDistanceM(nodes, 7, 2)).toBe(0);
  });
});

describe('inverted index + bbox search', () => {
  it('inserts, finds and removes offer nodes', () => {
    const index = new RouteIndex();
    const nodes = routeNodes(6);
    index.insertOffer('off_1', nodes, meta());
    expect(index.stats().offers).toBe(1);
    expect(index.lookup(nodes[2]!.nodeId)).toEqual([{ offerId: 'off_1', order: 3 }]);

    index.removeOffer('off_1');
    expect(index.stats().offers).toBe(0);
    expect(index.lookup(nodes[2]!.nodeId)).toEqual([]);
  });

  it('rejects bbox corner nodes outside the exact radius', () => {
    const index = new RouteIndex();
    const center = { lat: 12.91, lng: 77.61 };
    // ~471 m diagonal: inside the 2r square, outside the 400 m circle.
    const corner = { lat: center.lat + 0.003, lng: center.lng + 0.003 };
    // ~250 m north: inside both.
    const inside = { lat: center.lat + 0.00225, lng: center.lng };
    index.insertOffer(
      'off_corner',
      [
        { nodeId: 'corner', order: 1, ...corner, cumDistM: 0, cumTimeS: 0 },
        { nodeId: 'inside', order: 2, ...inside, cumDistM: 100, cumTimeS: 30 },
      ],
      meta({ offerId: 'off_corner' }),
    );

    const refs = nodesAround(index, center, 400);
    expect(refs.map((r) => r.nodeId)).toContain('inside');
    expect(refs.map((r) => r.nodeId)).not.toContain('corner');
  });
});

describe('matching conditions', () => {
  it('enforces direction: pickup node must be before drop node', () => {
    const ss = [ref(10, 12.92, 77.61)];
    const sd = [ref(5, 12.93, 77.61)];
    expect(selectPair(ss, sd, request(), meta(), config())).toBeNull();

    const valid = selectPair([ref(3, 12.92, 77.61)], [ref(8, 12.93, 77.61)], request(), meta(), config());
    expect(valid?.xa.order).toBe(3);
    expect(valid?.xb.order).toBe(8);
  });

  it('reserves the safety gap after the rider progress point', () => {
    const ss = [ref(3, 12.92, 77.61)];
    const sd = [ref(8, 12.93, 77.61)];
    const pair = selectPair(ss, sd, request(), meta({ progressOrder: 2 }), config({ safetyGapNodes: 2 }));
    expect(pair).toBeNull();
  });

  it('relaxed pair selection finds a valid pair when the closest node fails', () => {
    const ss = [ref(1, 12.9101, 77.61), ref(4, 12.913, 77.61)];
    const sd = [ref(9, 12.94, 77.64)];
    const strict = selectPair(ss, sd, request(), meta(), config());
    expect(strict).toBeNull();
    const relaxed = selectPair(
      ss,
      sd,
      request(),
      meta(),
      config({ pairSelection: 'relaxed' }),
    );
    expect(relaxed?.xa.order).toBe(4);
    expect(relaxed?.strict).toBe(false);
  });

  it('rejects offers without enough free seats', () => {
    expect(checkSeats(meta({ seatsFree: 1 }), 2).code).toBe('SEATS_UNAVAILABLE');
    expect(checkSeats(meta({ seatsFree: 2 }), 2).ok).toBe(true);
  });

  it('enforces vehicle type, women-only and blocked rider preferences', () => {
    expect(
      checkPreferences(
        meta({ vehicleType: 'TWO_WHEELER' }),
        request({ preferences: { vehicle: 'FOUR_WHEELER', womenOnly: false, maxWalkM: 400 } }),
      ).code,
    ).toBe('VEHICLE_MISMATCH');
    expect(
      checkPreferences(meta({ riderGender: 'male' }), request({ preferences: { vehicle: 'any', womenOnly: true, maxWalkM: 400 } })).code,
    ).toBe('WOMEN_ONLY_MISMATCH');
    expect(checkPreferences(meta({ womenOnly: true }), request({ passengerGender: 'male' })).code).toBe(
      'RIDER_WOMEN_ONLY',
    );
    expect(checkPreferences(meta({ riderId: 'blocked_rider' }), request({ blockedRiderIds: ['blocked_rider'] })).code).toBe(
      'BLOCKED',
    );
    expect(
      checkPreferences(meta({ sameDepartment: true }), request({ passengerDepartment: 'Electronics' })).code,
    ).toBe('DEPARTMENT_MISMATCH');
  });

  it('enforces the shortest walking limit between rider and passenger preferences', () => {
    const pair: SelectedPair = {
      xa: ref(2, 12.92, 77.61),
      xb: ref(8, 12.94, 77.64),
      walkPickupM: 10,
      walkDropM: 10,
      strict: true,
    };
    expect(checkWalk(pair, request(), meta(), config()).ok).toBe(true);
    expect(checkWalk(pair, request(), meta({ maxWalkM: 5 }), config()).code).toBe('WALK_TOO_FAR');
  });

  it('checks the departure time against the passenger time margin', () => {
    const pairable: SelectedPair = {
      xa: ref(4, 12.92, 77.61, 400, 600),
      xb: ref(12, 12.94, 77.64, 1200, 1800),
      walkPickupM: 50,
      walkDropM: 50,
      strict: true,
    };
    expect(checkTime(request(), meta({ departTimeMs: NOW }), pairable, config()).ok).toBe(true);
    expect(checkTime(request({ requestedTimeMs: NOW - 3600_000 }), meta({ departTimeMs: NOW }), pairable, config()).code).toBe(
      'RIDER_TOO_LATE',
    );
    expect(checkTime(request({ requestedTimeMs: NOW + 3600_000 }), meta({ departTimeMs: NOW }), pairable, config()).code).toBe(
      'RIDER_TOO_EARLY',
    );
  });

  it('enforces max detour and minimum shared distance', () => {
    const pair: SelectedPair = {
      xa: ref(2, 12.92, 77.61, 200, 60),
      xb: ref(3, 12.93, 77.61, 300, 90),
      walkPickupM: 100,
      walkDropM: 100,
      strict: true,
    };
    const detour = estimateDetour(pair, meta());
    expect(detour.distanceM).toBe(300);
    expect(checkDetour(detour, pair, meta({ maxDetourM: 200 }), config()).code).toBe('DETOUR_EXCEEDED');
    expect(checkDetour(detour, pair, meta(), config({ detourTimeCapS: 1 })).code).toBe('DETOUR_TIME_EXCEEDED');
    expect(checkSharedDistance(pair, config({ minSharedM: 300 })).code).toBe('SHARED_DISTANCE_TOO_SHORT');
  });
});

describe('ranking', () => {
  const base = {
    meta: meta(),
    pair: { xa: ref(2, 12.92, 77.61), xb: ref(8, 12.94, 77.64), walkPickupM: 50, walkDropM: 50, strict: true },
    pickupEtaS: 300,
    sharedDistanceM: 600,
    detourS: 100,
    fareEstimate: 5000,
  };

  it('orders by walk score, then detour, then reliability deterministically', () => {
    const candidates = [
      { ...base, offerId: 'off_b', scoreM: 100, detourM: 500 },
      { ...base, offerId: 'off_a', scoreM: 95, detourM: 900 },
      { ...base, offerId: 'off_c', scoreM: 100, detourM: 200 },
    ];
    const ranked = rankCandidates(candidates, { epsilonM: 3 });
    expect(ranked.map((c) => c.offerId)).toEqual(['off_a', 'off_c', 'off_b']);
  });

  it('uses reliability and then offer id as final tie-breaks', () => {
    const candidates = [
      { ...base, offerId: 'off_z', scoreM: 100, detourM: 100, meta: meta({ riderReliability: 0.7 }) },
      { ...base, offerId: 'off_y', scoreM: 100, detourM: 100, meta: meta({ riderReliability: 0.9 }) },
    ];
    expect(rankCandidates(candidates, { epsilonM: 15 }).map((c) => c.offerId)).toEqual(['off_y', 'off_z']);
  });
});

describe('end-to-end matching against the index', () => {
  function buildIndex() {
    const index = new RouteIndex();
    const nodes = routeNodes(40, 12.91, 77.61);
    index.insertOffer('off_1', nodes, meta({ offerId: 'off_1', departTimeMs: NOW }));
    return { index, nodes };
  }

  it('finds a candidate with a valid pickup/drop pair', async () => {
    const { index, nodes } = buildIndex();
    const pickup = { lat: nodes[5]!.lat, lng: nodes[5]!.lng };
    const drop = { lat: nodes[20]!.lat, lng: nodes[20]!.lng };
    const candidates = await findCandidates(request({ pickup, drop }), index, config());
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.pair.xa.order).toBeLessThan(candidates[0]!.pair.xb.order);
    expect(candidates[0]!.sharedDistanceM).toBeGreaterThanOrEqual(300);
  });

  it('rejects a reversed trip (drop before pickup on the rider route)', async () => {
    const { index, nodes } = buildIndex();
    const pickup = { lat: nodes[20]!.lat, lng: nodes[20]!.lng };
    const drop = { lat: nodes[4]!.lat, lng: nodes[4]!.lng };
    const candidates = await findCandidates(request({ pickup, drop }), index, config({ pairSelection: 'relaxed' }));
    expect(candidates).toHaveLength(0);
  });

  it('widens the radius when the initial search finds nothing', async () => {
    const index = new RouteIndex();
    const nodes = routeNodes(40, 12.9163, 77.61);
    index.insertOffer('off_far', nodes, meta({ offerId: 'off_far' }));
    // Passenger is ~350 m east of the route: outside a 250 m search radius but
    // inside the widened 1200 m radius, with a walkable 350 m connection.
    const offsetLng = 350 / (111_320 * Math.cos((12.92 * Math.PI) / 180));
    const pickup = { lat: nodes[5]!.lat, lng: nodes[5]!.lng + offsetLng };
    const drop = { lat: nodes[20]!.lat, lng: nodes[20]!.lng + offsetLng };
    const near = await findCandidates(request({ pickup, drop }), index, config({ radiusM: 250 }));
    expect(near).toHaveLength(0);
    const wide = await findCandidates(request({ pickup, drop }), index, config({ radiusM: 1200 }));
    expect(wide).toHaveLength(1);
  });

  it('honours rider progress updates', async () => {
    const { index, nodes } = buildIndex();
    const pickup = { lat: nodes[5]!.lat, lng: nodes[5]!.lng };
    const drop = { lat: nodes[20]!.lat, lng: nodes[20]!.lng };
    index.updateProgress('off_1', 6);
    const candidates = await findCandidates(request({ pickup, drop }), index, config({ safetyGapNodes: 2 }));
    expect(candidates).toHaveLength(0);
    index.updateProgress('off_1', 0);
    expect(await findCandidates(request({ pickup, drop }), index, config())).toHaveLength(1);
  });
});
