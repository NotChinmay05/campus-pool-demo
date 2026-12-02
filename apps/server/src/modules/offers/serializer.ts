import type { Prisma } from '@prisma/client';
import { decodePolyline, OfferPreferencesSchema, type OfferResponse } from '@campus-pool/shared';

export type OfferForResponse = Prisma.RideOfferGetPayload<{
  include: {
    routeNodes: true;
    vehicle: true;
    rider: { include: { riderProfile: true } };
  };
}>;

const DEFAULT_PREFERENCES = {
  women_only: false,
  same_department: false,
  must_be_on_route: false,
  max_walk_m: 400,
};

export function offerResponse(offer: OfferForResponse): OfferResponse {
  const prefs = OfferPreferencesSchema.parse({
    ...DEFAULT_PREFERENCES,
    ...((offer.preferences ?? {}) as Record<string, unknown>),
  });
  const nodes = offer.routeNodes.slice().sort((a, b) => a.order - b.order);
  return {
    offer_id: offer.id,
    rider_id: offer.riderId,
    vehicle_id: offer.vehicleId,
    start: { lat: offer.startLat, lng: offer.startLng, label: offer.startLabel ?? undefined },
    destination: {
      lat: offer.destLat,
      lng: offer.destLng,
      label: offer.destLabel ?? undefined,
    },
    depart_time: offer.departTime.toISOString(),
    free_seats: offer.freeSeats,
    total_seats: offer.totalSeats,
    max_detour_m: offer.maxDetourM,
    preferences: prefs,
    state: offer.state as OfferResponse['state'],
    accepting: offer.accepting,
    progress_order: offer.progressOrder,
    route: {
      distance_m: offer.routeDistanceM,
      duration_s: offer.routeDurationS,
      node_count: nodes.length,
      polyline: offer.routePolyline,
      coordinates: offer.routePolyline ? decodePolyline(offer.routePolyline, 6) : [],
      source: 'osrm',
    },
    created_at: offer.createdAt.toISOString(),
  };
}
