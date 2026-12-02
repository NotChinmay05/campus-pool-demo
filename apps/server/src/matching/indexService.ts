import type { PrismaClient, Prisma } from '@prisma/client';
import { OFFER_ACTIVE_STATES } from '@campus-pool/shared';
import { RouteIndex, type OfferMeta } from './invertedIndex.js';
import type { RouteNode } from './nodeGeneration.js';

export type OfferWithRelations = Prisma.RideOfferGetPayload<{
  include: {
    routeNodes: true;
    rider: { include: { riderProfile: true } };
    vehicle: true;
  };
}>;

export function toOfferMeta(offer: OfferWithRelations): OfferMeta {
  const prefs = (offer.preferences ?? {}) as Record<string, unknown>;
  return {
    offerId: offer.id,
    riderId: offer.riderId,
    vehicleId: offer.vehicleId,
    vehicleType: offer.vehicle.type,
    seatsFree: offer.freeSeats,
    totalSeats: offer.totalSeats,
    state: offer.state,
    maxDetourM: offer.maxDetourM,
    progressOrder: offer.progressOrder,
    departTimeMs: offer.departTime.getTime(),
    womenOnly: Boolean(prefs.women_only),
    sameDepartment: Boolean(prefs.same_department),
    mustBeOnRoute: Boolean(prefs.must_be_on_route),
    maxWalkM: Number(prefs.max_walk_m ?? 400),
    routeDistanceM: offer.routeDistanceM,
    routeDurationS: offer.routeDurationS,
    startLat: offer.startLat,
    startLng: offer.startLng,
    destLat: offer.destLat,
    destLng: offer.destLng,
    riderRating: offer.rider.riderProfile?.ratingAvg ?? 5,
    riderReliability: offer.rider.riderProfile?.reliabilityScore ?? 0.8,
    riderDepartment: offer.rider.department,
    riderGender: offer.rider.gender,
  };
}

export function dbNodesToRouteNodes(
  nodes: Array<{ nodeId: string; order: number; lat: number; lng: number; cumDistM: number; cumTimeS: number }>,
): RouteNode[] {
  return nodes
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((n) => ({
      nodeId: n.nodeId,
      order: n.order,
      lat: n.lat,
      lng: n.lng,
      cumDistM: n.cumDistM,
      cumTimeS: n.cumTimeS,
    }));
}

export async function indexOfferById(
  prisma: PrismaClient,
  index: RouteIndex,
  offerId: string,
): Promise<OfferMeta | null> {
  const offer = await prisma.rideOffer.findUnique({
    where: { id: offerId },
    include: { routeNodes: true, rider: { include: { riderProfile: true } }, vehicle: true },
  });
  if (!offer) return null;
  if (!OFFER_ACTIVE_STATES.includes(offer.state as (typeof OFFER_ACTIVE_STATES)[number])) {
    index.removeOffer(offerId);
    return null;
  }
  const meta = toOfferMeta(offer);
  index.insertOffer(offerId, dbNodesToRouteNodes(offer.routeNodes), meta);
  return meta;
}

export async function rebuildIndex(prisma: PrismaClient, index: RouteIndex): Promise<void> {
  const offers = await prisma.rideOffer.findMany({
    where: { state: { in: [...OFFER_ACTIVE_STATES] } },
    include: { routeNodes: true, rider: { include: { riderProfile: true } }, vehicle: true },
  });
  for (const offer of offers) {
    const meta = toOfferMeta(offer);
    index.insertOffer(offer.id, dbNodesToRouteNodes(offer.routeNodes), meta);
  }
}
