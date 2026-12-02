import type { Prisma } from '@prisma/client';
import type { ProposalSummary } from '@campus-pool/shared';

export type ProposalForResponse = Prisma.MatchProposalGetPayload<{
  include: {
    request: { include: { passenger: true } };
    offer: true;
  };
}>;

export function serializeProposal(proposal: ProposalForResponse): ProposalSummary {
  const request = proposal.request;
  return {
    proposal_id: proposal.id,
    request_id: proposal.requestId,
    offer_id: proposal.offerId,
    state: proposal.state as ProposalSummary['state'],
    passenger: {
      id: request.passenger.id,
      name: request.passenger.displayName,
      rating: 5,
      verified:
        request.passenger.status === 'VERIFIED_PASSENGER' ||
        request.passenger.status === 'VERIFIED_RIDER',
      department: request.passenger.department,
      avatar_url: request.passenger.avatarUrl,
    },
    pickup: {
      lat: request.pickupLat,
      lng: request.pickupLng,
      label: request.pickupLabel ?? 'Pickup',
    },
    drop: {
      lat: request.dropLat,
      lng: request.dropLng,
      label: request.dropLabel ?? 'Drop',
    },
    pickup_node: {
      node_id: proposal.xaNodeId,
      order: proposal.xaOrder,
      lat: proposal.xaLat,
      lng: proposal.xaLng,
    },
    drop_node: {
      node_id: proposal.xbNodeId,
      order: proposal.xbOrder,
      lat: proposal.xbLat,
      lng: proposal.xbLng,
    },
    walk_to_pickup_m: Math.round(proposal.walkPickupM),
    walk_from_drop_m: Math.round(proposal.walkDropM),
    score_m: Math.round(proposal.scoreM),
    detour: {
      distance_m: Math.round(proposal.detourM),
      duration_s: Math.round(proposal.detourS),
    },
    fare: { amount: proposal.fareEstimate, currency: 'INR' },
    pickup_eta_s: proposal.pickupEtaS,
    seats: proposal.seats,
    decision_deadline: proposal.decisionDeadline?.toISOString() ?? null,
    reasons: (proposal.reasons ?? {}) as Record<string, string>,
    created_at: proposal.createdAt.toISOString(),
  };
}
