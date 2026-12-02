import type { SelectedPair } from './conditions.js';
import type { OfferMeta } from './invertedIndex.js';

export interface RankableCandidate {
  offerId: string;
  meta: OfferMeta;
  pair: SelectedPair;
  scoreM: number;
  detourM: number;
  detourS: number;
  pickupEtaS: number;
  sharedDistanceM: number;
  fareEstimate: number;
}

/**
 * SPEC 9.8. Lower average walk distance is better. Scores within epsilon are
 * effectively tied; deterministic production tie-breaks are then applied.
 */
export function rankCandidates<T extends RankableCandidate>(
  candidates: T[],
  options: { epsilonM: number; favouriteRiderIds?: string[]; nowMs?: number },
): T[] {
  const favourite = new Set(options.favouriteRiderIds ?? []);
  return [...candidates].sort((a, b) => {
    if (Math.abs(a.scoreM - b.scoreM) > options.epsilonM) return a.scoreM - b.scoreM;
    if (Math.abs(a.detourM - b.detourM) > 1) {
      return a.detourM - b.detourM;
    }
    if (Math.abs(a.meta.riderReliability - b.meta.riderReliability) > 0.001) {
      return b.meta.riderReliability - a.meta.riderReliability;
    }
    const af = favourite.has(a.meta.riderId) ? 0 : 1;
    const bf = favourite.has(b.meta.riderId) ? 0 : 1;
    if (af !== bf) return af - bf;
    if (a.pickupEtaS !== b.pickupEtaS) return a.pickupEtaS - b.pickupEtaS;
    if (Math.abs(a.meta.riderRating - b.meta.riderRating) > 0.001) {
      return b.meta.riderRating - a.meta.riderRating;
    }
    return a.offerId.localeCompare(b.offerId);
  });
}
