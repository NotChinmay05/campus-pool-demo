import { haversineM, walkingSeconds, type LatLng } from '@campus-pool/shared';
import type { NodeRef, OfferMeta } from './invertedIndex.js';

export interface MatchRequest {
  passengerId: string;
  pickup: LatLng;
  drop: LatLng;
  requestedTimeMs: number;
  seats: number;
  preferences: { vehicle: 'any' | 'TWO_WHEELER' | 'FOUR_WHEELER'; womenOnly: boolean; maxWalkM: number };
  passengerDepartment?: string | null;
  passengerGender?: string | null;
  blockedRiderIds?: string[];
  favouriteRiderIds?: string[];
}

export interface MatchConfig {
  radiusM: number;
  timeMarginS: number;
  maxWalkM: number;
  minSharedM: number;
  detourTimeCapS: number;
  safetyGapNodes: number;
  pairSelection: 'strict' | 'relaxed';
  scoreEpsilonM: number;
  topK: number;
  nowMs?: number;
}

export interface SelectedPair {
  xa: NodeRef;
  xb: NodeRef;
  walkPickupM: number;
  walkDropM: number;
  strict: boolean;
}

export interface ConditionResult {
  ok: boolean;
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

export const PASS = { ok: true } as const;

function distTo(ref: NodeRef, p: LatLng): number {
  return haversineM(p, { lat: ref.lat, lng: ref.lng });
}

/**
 * SPEC 9.6. Strict mode reproduces the paper: take the single closest node in
 * each search set, then check direction. Relaxed mode searches the best valid
 * pair when the closest pair fails (loops / double-backs).
 */
export function selectPair(
  ss: NodeRef[],
  sd: NodeRef[],
  request: MatchRequest,
  meta: OfferMeta,
  config: MatchConfig,
): SelectedPair | null {
  if (ss.length === 0 || sd.length === 0) return null;
  const minPickupOrder = meta.progressOrder + config.safetyGapNodes;

  const valid = (a: NodeRef, b: NodeRef) => a.order > minPickupOrder && a.order < b.order;

  if (config.pairSelection === 'strict') {
    const a = [...ss].sort((x, y) => distTo(x, request.pickup) - distTo(y, request.pickup))[0]!;
    const b = [...sd].sort((x, y) => distTo(x, request.drop) - distTo(y, request.drop))[0]!;
    if (valid(a, b)) {
      return {
        xa: a,
        xb: b,
        walkPickupM: distTo(a, request.pickup),
        walkDropM: distTo(b, request.drop),
        strict: true,
      };
    }
    return null;
  }

  let best: SelectedPair | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const a of ss) {
    if (a.order <= minPickupOrder) continue;
    const wa = distTo(a, request.pickup);
    for (const b of sd) {
      if (a.order >= b.order) continue;
      const wb = distTo(b, request.drop);
      const score = wa + wb;
      if (score < bestScore) {
        bestScore = score;
        best = { xa: a, xb: b, walkPickupM: wa, walkDropM: wb, strict: false };
      }
    }
  }
  return best;
}

export function checkSeats(meta: OfferMeta, seats: number): ConditionResult {
  if (meta.seatsFree < seats) {
    return { ok: false, code: 'SEATS_UNAVAILABLE', message: `Only ${meta.seatsFree} seat(s) free` };
  }
  return PASS;
}

export function checkPreferences(meta: OfferMeta, request: MatchRequest): ConditionResult {
  if (request.preferences.vehicle !== 'any' && request.preferences.vehicle !== meta.vehicleType) {
    return { ok: false, code: 'VEHICLE_MISMATCH', message: 'Vehicle type does not match preference' };
  }
  if (request.preferences.womenOnly) {
    if (meta.riderGender !== 'female') {
      return { ok: false, code: 'WOMEN_ONLY_MISMATCH', message: 'Rider is not a verified woman' };
    }
  }
  if (meta.womenOnly && request.passengerGender !== 'female') {
    return { ok: false, code: 'RIDER_WOMEN_ONLY', message: 'Rider accepts women-only passengers' };
  }
  if (meta.sameDepartment) {
    if (!meta.riderDepartment || !request.passengerDepartment) {
      return { ok: false, code: 'DEPARTMENT_MISMATCH', message: 'Department preference cannot be verified' };
    }
    if (meta.riderDepartment !== request.passengerDepartment) {
      return { ok: false, code: 'DEPARTMENT_MISMATCH', message: 'Different department' };
    }
  }
  if (meta.mustBeOnRoute && meta.maxWalkM > 60) {
    return { ok: false, code: 'MUST_BE_ON_ROUTE', message: 'Rider requires an on-route passenger' };
  }
  if (request.blockedRiderIds?.includes(meta.riderId)) {
    return { ok: false, code: 'BLOCKED', message: 'Rider is blocked by the passenger' };
  }
  return PASS;
}

export function checkWalk(pair: SelectedPair, request: MatchRequest, meta: OfferMeta, config: MatchConfig): ConditionResult {
  const limit = Math.min(request.preferences.maxWalkM, meta.maxWalkM, config.maxWalkM);
  if (pair.walkPickupM > limit || pair.walkDropM > limit) {
    return {
      ok: false,
      code: 'WALK_TOO_FAR',
      message: `Walk distance exceeds ${Math.round(limit)} m`,
      details: { walkPickupM: Math.round(pair.walkPickupM), walkDropM: Math.round(pair.walkDropM) },
    };
  }
  return PASS;
}

export function checkTime(
  request: MatchRequest,
  meta: OfferMeta,
  pair: SelectedPair,
  config: MatchConfig,
  progressCumTimeS = 0,
): ConditionResult & { riderArrivalAtPickupMs?: number; waitS?: number } {
  const nowMs = config.nowMs ?? Date.now();
  const walkPickupS = walkingSeconds(pair.walkPickupM);
  const passengerReadyMs = request.requestedTimeMs + walkPickupS * 1000;
  const riderArrivalMs =
    meta.progressOrder > 0
      ? nowMs + Math.max(0, pair.xa.cumTimeS - progressCumTimeS) * 1000
      : meta.departTimeMs + pair.xa.cumTimeS * 1000;
  const marginMs = config.timeMarginS * 1000;
  const waitS = Math.round((riderArrivalMs - passengerReadyMs) / 1000);
  if (riderArrivalMs < passengerReadyMs - marginMs) {
    return {
      ok: false,
      code: 'RIDER_TOO_EARLY',
      message: 'Rider would arrive too early',
      details: { waitS },
      riderArrivalAtPickupMs: riderArrivalMs,
      waitS,
    };
  }
  if (riderArrivalMs > passengerReadyMs + marginMs) {
    return {
      ok: false,
      code: 'RIDER_TOO_LATE',
      message: 'Rider would arrive too late',
      details: { waitS },
      riderArrivalAtPickupMs: riderArrivalMs,
      waitS,
    };
  }
  return { ok: true, riderArrivalAtPickupMs: riderArrivalMs, waitS };
}

export interface DetourEstimate {
  distanceM: number;
  durationS: number;
}

/**
 * A cheap detour estimate used on every candidate. Since Xa/Xb are on the
 * rider's route, the extra driven distance is dominated by reaching the
 * passenger's actual pickup/drop (either walking or a small deviation).
 */
export function estimateDetour(pair: SelectedPair, meta: OfferMeta): DetourEstimate {
  const offRoute = pair.walkPickupM + pair.walkDropM;
  const distanceM = Math.round(offRoute * 1.5);
  return { distanceM, durationS: Math.round(distanceM / 7) };
}

export function checkDetour(
  detour: DetourEstimate,
  pair: SelectedPair,
  meta: OfferMeta,
  config: MatchConfig,
): ConditionResult {
  if (detour.distanceM > meta.maxDetourM) {
    return {
      ok: false,
      code: 'DETOUR_EXCEEDED',
      message: `Detour ${Math.round(detour.distanceM)} m exceeds rider limit`,
      details: { detourM: detour.distanceM, maxDetourM: meta.maxDetourM },
    };
  }
  if (detour.durationS > config.detourTimeCapS) {
    return {
      ok: false,
      code: 'DETOUR_TIME_EXCEEDED',
      message: 'Detour takes too long',
      details: { detourS: detour.durationS },
    };
  }
  return PASS;
}

export function checkSharedDistance(pair: SelectedPair, config: MatchConfig): ConditionResult {
  const shared = pair.xb.cumDistM - pair.xa.cumDistM;
  if (shared < config.minSharedM) {
    return {
      ok: false,
      code: 'SHARED_DISTANCE_TOO_SHORT',
      message: `Shared distance ${Math.round(shared)} m is below minimum`,
      details: { sharedDistanceM: Math.round(shared) },
    };
  }
  return PASS;
}

export function paperScore(pair: SelectedPair): number {
  return (pair.walkPickupM + pair.walkDropM) / 2;
}

export function trimRequestedTime(request: MatchRequest, config: MatchConfig): MatchRequest {
  return { ...request, requestedTimeMs: request.requestedTimeMs + config.timeMarginS * 0 };
}
