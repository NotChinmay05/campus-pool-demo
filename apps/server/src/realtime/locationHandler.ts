import type { FastifyInstance } from 'fastify';
import type { LocationUpdateMessageSchema } from '@campus-pool/shared';
import type { z } from 'zod';
import { haversineM } from '@campus-pool/shared';
import { nearestNode } from '../matching/nodeGeneration.js';

type LocationUpdate = z.infer<typeof LocationUpdateMessageSchema>;

/**
 * Socket location intake. Persists ride points for tracking, pushes the live
 * event to the ride room, and moves the rider's offer progress forward.
 */
export async function handleRealtimeLocation(
  app: FastifyInstance,
  userId: string,
  input: LocationUpdate,
): Promise<void> {
  const now = new Date();
  const ts = input.ts ? new Date(input.ts) : now;

  if (input.ride_id) {
    const ride = await app.prisma.ride.findUnique({
      where: { id: input.ride_id },
      select: {
        id: true,
        state: true,
        passengerId: true,
        riderId: true,
        dropLat: true,
        dropLng: true,
        offerId: true,
      },
    });
    if (!ride || (ride.passengerId !== userId && ride.riderId !== userId)) return;

    const actor = ride.riderId === userId ? 'rider' : 'passenger';
    await app.prisma.tripLocation.create({
      data: {
        rideId: ride.id,
        actorId: userId,
        actor,
        lat: input.lat,
        lng: input.lng,
        accuracy: input.accuracy,
        speed: input.speed,
        heading: input.heading,
        ts,
      },
    });

    const etaS = Math.max(
      0,
      Math.round(haversineM({ lat: input.lat, lng: input.lng }, { lat: ride.dropLat, lng: ride.dropLng }) / 7.5),
    );
    app.emitEvent(`ride/${ride.id}`, 'ride.location', {
      ride_id: ride.id,
      pos: { lat: input.lat, lng: input.lng },
      heading: input.heading,
      speed_kmh: input.speed === undefined ? undefined : Math.round(input.speed * 3.6 * 10) / 10,
      eta_s: etaS,
      actor,
      ts: ts.toISOString(),
    });
    if (actor === 'rider' && ['PICKUP_PENDING', 'ARRIVED', 'IN_PROGRESS'].includes(ride.state)) {
      app.emitEvent(`ride/${ride.id}`, 'ride.eta_updated', {
        ride_id: ride.id,
        eta_s: etaS,
        reason: 'location',
      });
    }

    // Keep the offer's progress in sync so matching never offers a pickup the
    // rider has already passed (SPEC 9.3).
    if (actor === 'rider' && ['PICKUP_PENDING', 'ARRIVED', 'IN_PROGRESS'].includes(ride.state)) {
      await updateOfferProgress(app, ride.offerId, input.lat, input.lng);
    }
    app.emitEvent('admin:live', 'admin.ride_location', {
      ride_id: ride.id,
      state: ride.state,
      pos: { lat: input.lat, lng: input.lng },
      actor,
      ts: ts.toISOString(),
    });
    return;
  }

  if (input.offer_id) {
    await updateOfferProgress(app, input.offer_id, input.lat, input.lng, userId);
  }
}

async function updateOfferProgress(
  app: FastifyInstance,
  offerId: string,
  lat: number,
  lng: number,
  riderId?: string,
): Promise<void> {
  const offer = await app.prisma.rideOffer.findUnique({
    where: { id: offerId },
    include: { routeNodes: true },
  });
  if (!offer) return;
  if (riderId && offer.riderId !== riderId) return;
  const nearest = nearestNode(offer.routeNodes, { lat, lng });
  if (!nearest) return;
  // Do not let a GPS jitter move progress backwards.
  const progressOrder = Math.max(offer.progressOrder, nearest.node.order);
  await app.prisma.rideOffer.update({ where: { id: offer.id }, data: { progressOrder } });
  app.routeIndex.updateProgress(offer.id, progressOrder);
  app.emitEvent(`offer/${offer.id}`, 'offer.progress', {
    offer_id: offer.id,
    progress_order: progressOrder,
    position: { lat, lng },
  });
  app.emitEvent('admin:live', 'admin.offer_progress', {
    offer_id: offer.id,
    rider_id: offer.riderId,
    progress_order: progressOrder,
    position: { lat, lng },
  });
}
