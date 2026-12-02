import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import {
  assertRideTransition,
  assertRequestTransition,
  assertOfferTransition,
  calculateFare,
  haversineM,
  platformSplit,
  type RideDetail,
  type RideState,
  type RequestState,
  type VehicleType,
} from '@campus-pool/shared';
import { badRequest, badState, forbidden, insufficientFunds, notFound } from '../../services/errors.js';
import { settleRide } from '../../services/ledger.js';
import { getOrCreateUserWallet, walletBalance } from '../../services/ledger.js';
import { notifyUser } from '../../services/notifications.js';
import { sha256 } from '../../services/tokens.js';
import { indexOfferById } from '../../matching/indexService.js';

export const rideInclude = {
  request: true,
  offer: { include: { vehicle: true } },
  passenger: { include: { riderProfile: true } },
  rider: { include: { riderProfile: true } },
} satisfies Prisma.RideInclude;

export type RideWithRelations = Prisma.RideGetPayload<{ include: typeof rideInclude }>;

export function rideParty(user: RideWithRelations['rider'], roleRating: number | null) {
  return {
    id: user.id,
    name: user.displayName,
    rating: roleRating,
    avatar_url: user.avatarUrl,
    department: user.department,
    phone_masked: maskPhone(user.phone),
    verified: user.status === 'VERIFIED_PASSENGER' || user.status === 'VERIFIED_RIDER',
  };
}

export function serializeRide(ride: RideWithRelations, role: 'passenger' | 'rider'): RideDetail {
  const vehicle = ride.offer.vehicle;
  return {
    ride_id: ride.id,
    request_id: ride.requestId,
    offer_id: ride.offerId,
    state: ride.state as RideState,
    role,
    passenger: rideParty(ride.passenger, ride.passenger.riderProfile?.ratingAvg ?? null),
    rider: rideParty(ride.rider, ride.rider.riderProfile?.ratingAvg ?? null),
    vehicle: {
      type: vehicle.type as VehicleType,
      make_model: vehicle.makeModel,
      colour: vehicle.colour,
      plate: vehicle.plate,
      photo: vehicle.photos[0] ?? null,
    },
    pickup: { lat: ride.pickupLat, lng: ride.pickupLng, label: ride.request.pickupLabel ?? undefined },
    drop: { lat: ride.dropLat, lng: ride.dropLng, label: ride.request.dropLabel ?? undefined },
    pickup_node: null,
    drop_node: null,
    // Only the passenger may see the pickup code.
    otp: role === 'passenger' ? (ride.otpCode ?? null) : null,
    fare_locked: ride.fareLocked,
    fare_final: ride.fareFinal,
    distance_m: ride.distanceM,
    currency: ride.currency,
    eta_s: estimateRideEta(ride),
    created_at: ride.createdAt.toISOString(),
    arrived_at: ride.arrivedAt?.toISOString() ?? null,
    started_at: ride.startedAt?.toISOString() ?? null,
    completed_at: ride.completedAt?.toISOString() ?? null,
  };
}

export function estimateRideEta(ride: Pick<RideWithRelations, 'state' | 'pickupLat' | 'pickupLng' | 'dropLat' | 'dropLng'>) {
  const target =
    ride.state === 'PICKUP_PENDING' || ride.state === 'ARRIVED'
      ? { lat: ride.pickupLat, lng: ride.pickupLng }
      : { lat: ride.dropLat, lng: ride.dropLng };
  const origin =
    ride.state === 'PICKUP_PENDING' || ride.state === 'ARRIVED'
      ? { lat: ride.pickupLat, lng: ride.pickupLng }
      : { lat: ride.pickupLat, lng: ride.pickupLng };
  return Math.max(0, Math.round(haversineM(origin, target) / 7.5));
}

export async function getRideOrThrow(app: FastifyInstance, rideId: string): Promise<RideWithRelations> {
  const ride = await app.prisma.ride.findUnique({ where: { id: rideId }, include: rideInclude });
  if (!ride) throw notFound('Ride not found');
  return ride;
}

export function assertParty(ride: Pick<RideWithRelations, 'passengerId' | 'riderId'>, userId: string, as?: 'passenger' | 'rider') {
  const role = ride.passengerId === userId ? 'passenger' : ride.riderId === userId ? 'rider' : null;
  if (!role) throw forbidden('You are not part of this ride');
  if (as && role !== as) throw forbidden(`Only the ${as} can do this`);
  return role;
}

export async function markArrived(app: FastifyInstance, rideId: string, userId: string) {
  const ride = await getRideOrThrow(app, rideId);
  assertParty(ride, userId, 'rider');
  if (ride.state !== 'PICKUP_PENDING') throw badState(`Ride is ${ride.state}`);
  assertRideTransition(ride.state as RideState, 'ARRIVED');
  assertRequestTransition(ride.request.state as RequestState, 'ARRIVED');
  const now = new Date();
  const [updated] = await app.prisma.$transaction([
    app.prisma.ride.update({ where: { id: ride.id }, data: { state: 'ARRIVED', arrivedAt: now }, include: rideInclude }),
    app.prisma.rideRequest.update({ where: { id: ride.requestId }, data: { state: 'ARRIVED' } }),
  ]);
  app.emitEvent(`ride/${ride.id}`, 'ride.state_changed', {
    ride_id: ride.id,
    state: 'ARRIVED',
    at: now.toISOString(),
  });
  app.emitEvent(`request/${ride.requestId}`, 'request.state_changed', {
    request_id: ride.requestId,
    state: 'ARRIVED',
    ride_id: ride.id,
  });
  notifyUser(app, ride.passengerId, 'notification.created', {
    title: 'Rider arrived',
    body: 'Your rider is at the pickup point. Share your 4-digit code.',
    ride_id: ride.id,
    kind: 'ride_arrived',
  });
  return serializeRide(updated, 'rider');
}

export async function startRide(
  app: FastifyInstance,
  rideId: string,
  userId: string,
  otp: string,
) {
  const ride = await getRideOrThrow(app, rideId);
  assertParty(ride, userId, 'rider');
  if (ride.state !== 'ARRIVED') throw badState('Mark yourself arrived before starting the ride');
  const expected = sha256(`${otp}:${ride.id}:${ride.requestId}`);
  if (expected !== ride.otpHash) throw badRequest('Incorrect pickup code');
  assertRideTransition(ride.state as RideState, 'IN_PROGRESS');
  assertRequestTransition(ride.request.state as RequestState, 'IN_PROGRESS');
  const offerState = ride.offer.state;
  if (['ACTIVE', 'PARTIALLY_FILLED', 'FULL'].includes(offerState)) {
    assertOfferTransition(offerState as never, 'IN_TRANSIT');
  }
  const now = new Date();
  const [updated] = await app.prisma.$transaction([
    app.prisma.ride.update({
      where: { id: ride.id },
      data: { state: 'IN_PROGRESS', startedAt: now },
      include: rideInclude,
    }),
    app.prisma.rideRequest.update({ where: { id: ride.requestId }, data: { state: 'IN_PROGRESS' } }),
    app.prisma.rideOffer.update({ where: { id: ride.offerId }, data: { state: 'IN_TRANSIT' } }),
  ]);
  app.routeIndex.updateState(ride.offerId, 'IN_TRANSIT');
  app.emitEvent(`ride/${ride.id}`, 'ride.state_changed', {
    ride_id: ride.id,
    state: 'IN_PROGRESS',
    at: now.toISOString(),
  });
  app.emitEvent(`request/${ride.requestId}`, 'request.state_changed', {
    request_id: ride.requestId,
    state: 'IN_PROGRESS',
    ride_id: ride.id,
  });
  notifyUser(app, ride.passengerId, 'notification.created', {
    title: 'Ride started',
    body: 'Your ride has started. Track it live.',
    ride_id: ride.id,
    kind: 'ride_started',
  });
  return serializeRide(updated, 'rider');
}

export async function completeRide(
  app: FastifyInstance,
  rideId: string,
  userId: string,
  opts: { distanceM?: number } = {},
) {
  const ride = await getRideOrThrow(app, rideId);
  const role = assertParty(ride, userId);
  if (ride.state !== 'IN_PROGRESS') throw badState(`Ride is ${ride.state}`);
  assertRideTransition(ride.state as RideState, 'COMPLETED');
  assertRequestTransition(ride.request.state as RequestState, 'COMPLETED');

  const fareConfig = await app.configService.getFare();
  const distance = Math.max(0, Math.round(opts.distanceM ?? ride.distanceM ?? 0));
  const fareFinal = distance > 0
    ? calculateFare(
        {
          vehicleType: ride.offer.vehicle.type as VehicleType,
          sharedDistanceM: distance,
        },
        fareConfig as never,
      ).total
    : ride.fareLocked;
  const now = new Date();

  // Check before mutating the ride so a low balance leaves the trip intact.
  const passengerWallet = await getOrCreateUserWallet(
    app.prisma,
    ride.passengerId,
    ride.passenger.displayName,
  );
  if ((await walletBalance(app.prisma, passengerWallet.id)) < fareFinal) {
    throw insufficientFunds('Passenger wallet balance is too low to complete this ride');
  }

  const [updated] = await app.prisma.$transaction([
    app.prisma.ride.update({
      where: { id: ride.id },
      data: { state: 'COMPLETED', completedAt: now, fareFinal, distanceM: distance },
      include: rideInclude,
    }),
    app.prisma.rideRequest.update({ where: { id: ride.requestId }, data: { state: 'COMPLETED' } }),
    app.prisma.rideOffer.update({ where: { id: ride.offerId }, data: { state: 'COMPLETED', accepting: false } }),
  ]);
  app.routeIndex.removeOffer(ride.offerId);

  await settleRide(app.prisma, {
    rideId: ride.id,
    fare: fareFinal,
    passengerId: ride.passengerId,
    passengerName: ride.passenger.displayName,
    riderId: ride.riderId,
    riderName: ride.rider.displayName,
    platformFeePercent: fareConfig.platformFeePercent,
    idempotencyKey: `ride:${ride.id}:settle`,
  });

  app.emitEvent(`ride/${ride.id}`, 'ride.state_changed', {
    ride_id: ride.id,
    state: 'COMPLETED',
    at: now.toISOString(),
  });
  app.emitEvent(`request/${ride.requestId}`, 'request.state_changed', {
    request_id: ride.requestId,
    state: 'COMPLETED',
    ride_id: ride.id,
  });
  app.emitEvent(`user/${ride.passengerId}`, 'wallet.updated', {
    wallet_id: 'wallet',
    balance: 0,
    delta: -fareFinal,
    reason: 'ride_completed',
  });
  notifyUser(app, ride.passengerId, 'notification.created', {
    title: 'Ride completed',
    body: `Fare settled: ₹${(fareFinal / 100).toFixed(2)}. Please rate your rider.`,
    ride_id: ride.id,
    kind: 'ride_completed',
  });
  notifyUser(app, ride.riderId, 'notification.created', {
    title: 'Trip completed',
    body: role === 'rider' ? 'Earnings added to your wallet.' : 'Your passenger completed the trip.',
    ride_id: ride.id,
    kind: 'ride_completed',
  });
  return serializeRide(updated, role);
}

export async function endRideEarly(
  app: FastifyInstance,
  rideId: string,
  userId: string,
  opts: { distanceM?: number; reason: string },
) {
  const ride = await getRideOrThrow(app, rideId);
  const role = assertParty(ride, userId);
  if (ride.state !== 'IN_PROGRESS') throw badState(`Ride is ${ride.state}`);
  assertRideTransition(ride.state as RideState, 'INTERRUPTED');
  assertRequestTransition(ride.request.state as RequestState, 'INTERRUPTED');

  const distance = Math.max(
    0,
    Math.round(opts.distanceM ?? (ride.distanceM ?? 0) * 0.6),
  );
  const fareConfig = await app.configService.getFare();
  const fareFinal = calculateFare(
    { vehicleType: ride.offer.vehicle.type as VehicleType, sharedDistanceM: distance },
    fareConfig as never,
  ).total;
  const now = new Date();
  // Move through INTERRUPTED to COMPLETED so the ledger records a final fare.
  const passengerWallet = await getOrCreateUserWallet(
    app.prisma,
    ride.passengerId,
    ride.passenger.displayName,
  );
  if ((await walletBalance(app.prisma, passengerWallet.id)) < fareFinal) {
    throw insufficientFunds('Passenger wallet balance is too low to settle this ride');
  }
  const [updated] = await app.prisma.$transaction([
    app.prisma.ride.update({
      where: { id: ride.id },
      data: {
        state: 'COMPLETED',
        completedAt: now,
        fareFinal,
        distanceM: distance,
        cancelReason: opts.reason,
      },
      include: rideInclude,
    }),
    app.prisma.rideRequest.update({ where: { id: ride.requestId }, data: { state: 'COMPLETED' } }),
    app.prisma.rideOffer.update({ where: { id: ride.offerId }, data: { state: 'COMPLETED', accepting: false } }),
  ]);
  app.routeIndex.removeOffer(ride.offerId);
  await settleRide(app.prisma, {
    rideId: ride.id,
    fare: fareFinal,
    passengerId: ride.passengerId,
    passengerName: ride.passenger.displayName,
    riderId: ride.riderId,
    riderName: ride.rider.displayName,
    platformFeePercent: fareConfig.platformFeePercent,
    idempotencyKey: `ride:${ride.id}:settle`,
  });
  app.emitEvent(`ride/${ride.id}`, 'ride.state_changed', {
    ride_id: ride.id,
    state: 'COMPLETED',
    at: now.toISOString(),
  });
  notifyUser(app, ride.riderId, 'notification.created', {
    title: 'Trip ended early',
    body: opts.reason,
    ride_id: ride.id,
    kind: 'ride_ended_early',
  });
  return serializeRide(updated, role);
}

export async function cancelRide(
  app: FastifyInstance,
  rideId: string,
  userId: string,
  reason?: string,
) {
  const ride = await getRideOrThrow(app, rideId);
  const role = assertParty(ride, userId);
  if (['COMPLETED', 'CANCELLED', 'DISPUTED'].includes(ride.state)) {
    throw badState(`Ride is already ${ride.state}`);
  }
  if (ride.state === 'IN_PROGRESS') {
    throw badState('Use end-early for a ride already in progress');
  }
  const requestTarget: RequestState =
    role === 'passenger' ? 'CANCELLED_BY_PASSENGER' : 'CANCELLED_BY_RIDER';
  assertRideTransition(ride.state as RideState, 'CANCELLED');
  assertRequestTransition(ride.request.state as RequestState, requestTarget);

  const now = new Date();
  const updated = await app.prisma.$transaction(async (tx) => {
    const next = await tx.ride.update({
      where: { id: ride.id },
      data: { state: 'CANCELLED', cancelledAt: now, cancelReason: reason ?? null },
      include: rideInclude,
    });
    await tx.rideRequest.update({ where: { id: ride.requestId }, data: { state: requestTarget } });
    // Give the seats back unless the rider cancelled the whole offer.
    if (role === 'passenger') {
      const offer = await tx.rideOffer.findUnique({ where: { id: ride.offerId } });
      if (offer) {
        const remaining = Math.min(offer.totalSeats, offer.freeSeats + 1);
        await tx.rideOffer.update({
          where: { id: offer.id },
          data: {
            state: remaining > 0 ? 'ACTIVE' : offer.state === 'FULL' ? 'ACTIVE' : offer.state,
            freeSeats: remaining,
          },
        });
      }
    } else {
      await tx.rideOffer.update({
        where: { id: ride.offerId },
        data: { state: 'CANCELLED', accepting: false },
      });
      app.routeIndex.removeOffer(ride.offerId);
    }
    return next;
  });

  if (role === 'passenger') await indexOfferById(app.prisma, app.routeIndex, ride.offerId);
  app.emitEvent(`ride/${ride.id}`, 'ride.state_changed', {
    ride_id: ride.id,
    state: 'CANCELLED',
    at: now.toISOString(),
  });
  app.emitEvent(`request/${ride.requestId}`, 'request.state_changed', {
    request_id: ride.requestId,
    state: requestTarget,
    ride_id: ride.id,
  });
  const other = role === 'passenger' ? ride.riderId : ride.passengerId;
  notifyUser(app, other, 'notification.created', {
    title: 'Ride cancelled',
    body: reason ?? 'The other party cancelled the ride.',
    ride_id: ride.id,
    kind: 'ride_cancelled',
  });
  return serializeRide(updated, role);
}

export function maskPhone(phone: string): string {
  if (phone.length <= 4) return '••••';
  return `${phone.slice(0, 2)}••••${phone.slice(-2)}`;
}

export function receiptFor(ride: RideWithRelations, fareConfig: Awaited<ReturnType<FastifyInstance['configService']['getFare']>>) {
  const final = ride.fareFinal ?? ride.fareLocked;
  const shared = ride.distanceM ?? 0;
  const breakdown = calculateFare(
    { vehicleType: ride.offer.vehicle.type as VehicleType, sharedDistanceM: shared },
    fareConfig as never,
  );
  const split = platformSplit(final);
  return {
    ride_id: ride.id,
    fare_locked: ride.fareLocked,
    fare_final: final,
    currency: ride.currency,
    breakdown: [
      { label: 'Base fare', amount: breakdown.base },
      { label: 'Distance share', amount: breakdown.distance },
      { label: 'Detour share', amount: breakdown.detour },
      { label: 'Platform fee (rider view)', amount: -(final - split.rider) },
      { label: 'Rider receives', amount: split.rider },
    ],
    paid_at: ride.completedAt?.toISOString() ?? null,
    passenger: ride.passenger.displayName,
    rider: ride.rider.displayName,
  };
}
