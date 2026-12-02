import { calculateFare, haversineM, type LatLng, type VehicleType } from '@campus-pool/shared';
import type { RouteIndex, NodeRef, OfferMeta } from './invertedIndex.js';
import { nodesAround, groupByOffer } from './searchArea.js';
import {
  checkDetour,
  checkPreferences,
  checkSeats,
  checkSharedDistance,
  checkTime,
  checkWalk,
  estimateDetour,
  PASS,
  paperScore,
  selectPair,
  type MatchConfig,
  type MatchRequest,
  type SelectedPair,
} from './conditions.js';
import { rankCandidates } from './ranking.js';
import type { DetourEstimate } from './conditions.js';

export interface Candidate {
  offerId: string;
  meta: OfferMeta;
  pair: SelectedPair;
  walkPickupM: number;
  walkDropM: number;
  scoreM: number;
  detourM: number;
  detourS: number;
  pickupEtaS: number;
  sharedDistanceM: number;
  fareEstimate: number;
  seats: number;
  reasons: Record<string, string>;
}

export interface Rejection {
  offerId: string;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface MatchResult {
  candidates: Candidate[];
  rejected: Rejection[];
  stats: { offersConsidered: number; pickupNodes: number; dropNodes: number; radiusM: number };
}

export interface MatchDeps {
  walkDistance?: (from: LatLng, to: LatLng) => Promise<number>;
  exactDetour?: (input: {
    start: LatLng;
    destination: LatLng;
    pickup: LatLng;
    drop: LatLng;
  }) => Promise<DetourEstimate>;
  fareConfig?: Parameters<typeof calculateFare>[1];
  nowMs?: number;
}

export async function findCandidates(
  request: MatchRequest,
  index: RouteIndex,
  config: MatchConfig,
  deps: MatchDeps = {},
): Promise<Candidate[]> {
  const result = await runMatching(request, index, config, deps, false);
  return result.candidates;
}

export async function explainMatching(
  request: MatchRequest,
  index: RouteIndex,
  config: MatchConfig,
  deps: MatchDeps = {},
): Promise<MatchResult> {
  return runMatching(request, index, config, deps, true);
}

async function runMatching(
  request: MatchRequest,
  index: RouteIndex,
  config: MatchConfig,
  deps: MatchDeps,
  includeRejected: boolean,
): Promise<MatchResult> {
  const nowMs = deps.nowMs ?? config.nowMs ?? Date.now();
  const pickupRefs = nodesAround(index, request.pickup, config.radiusM);
  const dropRefs = nodesAround(index, request.drop, config.radiusM);
  const pickupByOffer = groupByOffer(pickupRefs);
  const dropByOffer = groupByOffer(dropRefs);

  const rejected: Rejection[] = [];
  const candidates: Candidate[] = [];
  const candidateIds = new Set([...pickupByOffer.keys()].filter((id) => dropByOffer.has(id)));

  for (const offerId of candidateIds) {
    const meta = index.getOfferMeta(offerId);
    if (!meta) continue;
    if (!['ACTIVE', 'PARTIALLY_FILLED', 'IN_TRANSIT'].includes(meta.state)) {
      rejected.push({ offerId, code: 'OFFER_NOT_ACTIVE', message: `Offer state ${meta.state}` });
      continue;
    }
    const seats = checkSeats(meta, request.seats);
    if (!seats.ok) {
      rejected.push({ offerId, code: seats.code!, message: seats.message! });
      continue;
    }
    const pref = checkPreferences(meta, request);
    if (!pref.ok) {
      rejected.push({ offerId, code: pref.code!, message: pref.message! });
      continue;
    }

    const ss = pickupByOffer.get(offerId) ?? [];
    const sd = dropByOffer.get(offerId) ?? [];
    const pair = selectPair(ss, sd, request, meta, config);
    if (!pair) {
      rejected.push({
        offerId,
        code: 'WRONG_DIRECTION',
        message: 'No valid pickup/drop node pair in the rider direction',
      });
      continue;
    }

    const shared = checkSharedDistance(pair, config);
    if (!shared.ok) {
      rejected.push({ offerId, code: shared.code!, message: shared.message! });
      continue;
    }

    const walk = checkWalk(pair, request, meta, config);
    if (!walk.ok) {
      rejected.push({ offerId, code: walk.code!, message: walk.message!, details: walk.details });
      continue;
    }

    const progressTime = index.getNode(offerId, meta.progressOrder)?.cumTimeS ?? 0;
    const time = checkTime(request, meta, pair, { ...config, nowMs }, progressTime);
    if (!time.ok) {
      rejected.push({ offerId, code: time.code!, message: time.message!, details: time.details });
      continue;
    }

    const detour = estimateDetour(pair, meta);
    const detourCheck = checkDetour(detour, pair, meta, config);
    if (!detourCheck.ok) {
      rejected.push({ offerId, code: detourCheck.code!, message: detourCheck.message!, details: detourCheck.details });
      continue;
    }

    const scoreM = paperScore(pair);
    const pickupEtaS = Math.max(
      0,
      Math.round(((time.riderArrivalAtPickupMs ?? nowMs) - nowMs) / 1000),
    );
    const sharedDistanceM = Math.round(pair.xb.cumDistM - pair.xa.cumDistM);
    const fare = calculateFare(
      {
        vehicleType: meta.vehicleType as VehicleType,
        sharedDistanceM,
        detourM: detour.distanceM,
      },
      deps.fareConfig,
    ).total;

    candidates.push({
      offerId,
      meta,
      pair,
      walkPickupM: pair.walkPickupM,
      walkDropM: pair.walkDropM,
      scoreM,
      detourM: detour.distanceM,
      detourS: detour.durationS,
      pickupEtaS,
      sharedDistanceM,
      fareEstimate: fare,
      seats: request.seats,
      reasons: {
        direction: `pass (pickup #${pair.xa.order} before drop #${pair.xb.order})`,
        seats: `pass (${meta.seatsFree} free)`,
        detour: `pass (${detour.distanceM} m <= ${meta.maxDetourM} m)`,
        time: `pass (${time.waitS ?? 0} s from requested time)`,
        walk: `pass (${Math.round(pair.walkPickupM)} m + ${Math.round(pair.walkDropM)} m)`,
        shared: `pass (${sharedDistanceM} m along route)`,
      },
    });
  }

  let ranked = rankCandidates(candidates, {
    epsilonM: config.scoreEpsilonM,
    favouriteRiderIds: request.favouriteRiderIds,
    nowMs,
  });

  // Expensive refinement only for the top few (SPEC 9.4 step 4 / 9.7).
  const refineCount = Math.min(ranked.length, Math.max(config.topK, 3));
  const refined: Candidate[] = [];
  for (let i = 0; i < ranked.length; i++) {
    const candidate = ranked[i]!;
    if (i >= refineCount || (!deps.walkDistance && !deps.exactDetour)) {
      refined.push(candidate);
      continue;
    }
    let walkPickup = candidate.walkPickupM;
    let walkDrop = candidate.walkDropM;
    if (deps.walkDistance) {
      try {
        walkPickup = await deps.walkDistance(request.pickup, {
          lat: candidate.pair.xa.lat,
          lng: candidate.pair.xa.lng,
        });
        walkDrop = await deps.walkDistance(request.drop, {
          lat: candidate.pair.xb.lat,
          lng: candidate.pair.xb.lng,
        });
      } catch {
        // Keep straight-line values.
      }
    }
    const refinedPair: SelectedPair = { ...candidate.pair, walkPickupM: walkPickup, walkDropM: walkDrop };
    const walkCheck = checkWalk(refinedPair, request, candidate.meta, config);
    if (!walkCheck.ok) {
      rejected.push({
        offerId: candidate.offerId,
        code: 'WALK_TOO_FAR_WALKING_ROUTE',
        message: walkCheck.message!,
        details: walkCheck.details,
      });
      continue;
    }
    if (deps.exactDetour) {
      try {
        const detour = await deps.exactDetour({
          start: { lat: candidate.meta.startLat, lng: candidate.meta.startLng },
          destination: { lat: candidate.meta.destLat, lng: candidate.meta.destLng },
          pickup: request.pickup,
          drop: request.drop,
        });
        const detourCheck = checkDetour(detour, refinedPair, candidate.meta, config);
        if (!detourCheck.ok) {
          rejected.push({
            offerId: candidate.offerId,
            code: detourCheck.code!,
            message: detourCheck.message!,
            details: detourCheck.details,
          });
          continue;
        }
        refined.push({
          ...candidate,
          walkPickupM: walkPickup,
          walkDropM: walkDrop,
          pair: refinedPair,
          scoreM: (walkPickup + walkDrop) / 2,
          detourM: detour.distanceM,
          detourS: detour.durationS,
          reasons: {
            ...candidate.reasons,
            walk: `pass (walking route ${Math.round(walkPickup)} m + ${Math.round(walkDrop)} m)`,
            detour: `pass (${detour.distanceM} m <= ${candidate.meta.maxDetourM} m)`,
          },
        });
        continue;
      } catch {
        // Keep estimate.
      }
    }
    refined.push({
      ...candidate,
      walkPickupM: walkPickup,
      walkDropM: walkDrop,
      pair: refinedPair,
      scoreM: (walkPickup + walkDrop) / 2,
      reasons: {
        ...candidate.reasons,
        walk: `pass (walking route ${Math.round(walkPickup)} m + ${Math.round(walkDrop)} m)`,
      },
    });
  }

  ranked = rankCandidates(refined, {
    epsilonM: config.scoreEpsilonM,
    favouriteRiderIds: request.favouriteRiderIds,
    nowMs,
  });

  return {
    candidates: ranked,
    rejected: includeRejected ? rejected : [],
    stats: {
      offersConsidered: candidateIds.size,
      pickupNodes: pickupRefs.length,
      dropNodes: dropRefs.length,
      radiusM: config.radiusM,
    },
  };
}
