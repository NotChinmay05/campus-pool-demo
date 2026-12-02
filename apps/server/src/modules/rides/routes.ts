import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  CancelRideSchema,
  CompleteRideSchema,
  EndEarlySchema,
  LocationsBatchSchema,
  RatingRequestSchema,
  ReportRequestSchema,
  SendMessageSchema,
  StartRideSchema,
  haversineM,
} from '@campus-pool/shared';
import { badRequest, badState, forbidden, notFound } from '../../services/errors.js';
import { env } from '../../config.js';
import { newId } from '../../services/id.js';
import {
  assertParty,
  cancelRide,
  completeRide,
  endRideEarly,
  getRideOrThrow,
  markArrived,
  receiptFor,
  rideInclude,
  serializeRide,
  startRide,
  type RideWithRelations,
} from './service.js';

function trackEta(ride: RideWithRelations, point: { lat: number; lng: number } | null): number | null {
  if (!point) return null;
  const target =
    ride.state === 'PICKUP_PENDING' || ride.state === 'ARRIVED'
      ? { lat: ride.pickupLat, lng: ride.pickupLng }
      : { lat: ride.dropLat, lng: ride.dropLng };
  return Math.max(0, Math.round(haversineM(point, target) / 7.5));
}

const rideRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/rides/active', { preHandler: [app.authenticate] }, async (request) => {
    const userId = request.authUser!.id;
    const rides = await app.prisma.ride.findMany({
      where: {
        state: { in: ['PICKUP_PENDING', 'ARRIVED', 'IN_PROGRESS'] },
        OR: [{ passengerId: userId }, { riderId: userId }],
      },
      include: rideInclude,
      orderBy: { createdAt: 'desc' },
    });
    return {
      rides: rides.map((ride) =>
        serializeRide(ride, ride.passengerId === userId ? 'passenger' : 'rider'),
      ),
    };
  });

  r.get(
    '/rides',
    {
      preHandler: [app.authenticate],
      schema: {
        querystring: z.object({
          role: z.enum(['passenger', 'rider', 'all']).default('all'),
          from: z.string().optional(),
          to: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(20),
        }),
      },
    },
    async (request) => {
      const userId = request.authUser!.id;
      const role = request.query.role;
      const from = request.query.from ? new Date(request.query.from) : undefined;
      const to = request.query.to ? new Date(request.query.to) : undefined;
      const rides = await app.prisma.ride.findMany({
        where: {
          ...(role === 'passenger'
            ? { passengerId: userId }
            : role === 'rider'
              ? { riderId: userId }
              : { OR: [{ passengerId: userId }, { riderId: userId }] }),
          ...(from || to
            ? {
                createdAt: {
                  ...(from ? { gte: from } : {}),
                  ...(to ? { lte: to } : {}),
                },
              }
            : {}),
        },
        include: rideInclude,
        orderBy: { createdAt: 'desc' },
        take: request.query.limit,
      });
      return {
        rides: rides.map((ride) =>
          serializeRide(ride, ride.passengerId === userId ? 'passenger' : 'rider'),
        ),
      };
    },
  );

  r.get(
    '/rides/:id',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      const role = assertParty(ride, request.authUser!.id);
      return serializeRide(ride, role);
    },
  );

  r.post(
    '/rides/:id/arrived',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => markArrived(app, request.params.id, request.authUser!.id),
  );

  r.post(
    '/rides/:id/start',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: StartRideSchema },
    },
    async (request) =>
      startRide(app, request.params.id, request.authUser!.id, request.body.otp),
  );

  r.post(
    '/rides/:id/complete',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: CompleteRideSchema },
    },
    async (request) =>
      completeRide(app, request.params.id, request.authUser!.id, {
        distanceM: request.body.distance_m,
      }),
  );

  r.post(
    '/rides/:id/end-early',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: EndEarlySchema },
    },
    async (request) =>
      endRideEarly(app, request.params.id, request.authUser!.id, {
        distanceM: request.body.distance_m,
        reason: request.body.reason,
      }),
  );

  r.post(
    '/rides/:id/cancel',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: CancelRideSchema },
    },
    async (request) =>
      cancelRide(app, request.params.id, request.authUser!.id, request.body.reason),
  );

  r.post(
    '/rides/:id/locations',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: LocationsBatchSchema },
    },
    async (request) => {
      const userId = request.authUser!.id;
      const ride = await getRideOrThrow(app, request.params.id);
      const role = assertParty(ride, userId);
      if (['COMPLETED', 'CANCELLED'].includes(ride.state)) {
        throw badState(`Ride is ${ride.state}`);
      }
      const actor = role;
      await app.prisma.tripLocation.createMany({
        data: request.body.points.map((point) => ({
          rideId: ride.id,
          actorId: userId,
          actor,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          speed: point.speed,
          heading: point.heading,
          ts: point.ts ? new Date(point.ts) : new Date(),
        })),
      });
      const last = request.body.points[request.body.points.length - 1]!;
      const etaS = trackEta(ride, { lat: last.lat, lng: last.lng });
      app.emitEvent(`ride/${ride.id}`, 'ride.location', {
        ride_id: ride.id,
        pos: { lat: last.lat, lng: last.lng },
        heading: last.heading,
        speed_kmh: last.speed === undefined ? undefined : Math.round(last.speed * 3.6 * 10) / 10,
        eta_s: etaS,
        actor,
        ts: new Date().toISOString(),
      });
      app.emitEvent('admin:live', 'admin.ride_location', {
        ride_id: ride.id,
        state: ride.state,
        pos: { lat: last.lat, lng: last.lng },
        actor,
        ts: new Date().toISOString(),
      });
      return { accepted: request.body.points.length, eta_s: etaS };
    },
  );

  r.get(
    '/rides/:id/track',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      const locations = await app.prisma.tripLocation.findMany({
        where: { rideId: ride.id },
        orderBy: { ts: 'desc' },
        take: 1,
      });
      const point = locations[0] ?? null;
      const ageS = point ? (Date.now() - point.ts.getTime()) / 1000 : null;
      return {
        ride_id: ride.id,
        state: ride.state,
        position: point ? { lat: point.lat, lng: point.lng } : null,
        heading: point?.heading ?? null,
        speed_kmh: point?.speed === null || point?.speed === undefined ? null : Math.round(point.speed * 3.6 * 10) / 10,
        eta_s: trackEta(ride, point),
        last_update: point?.ts.toISOString() ?? null,
        connection: ageS === null ? 'unknown' : ageS < 30 ? 'ok' : ageS < 120 ? 'weak' : 'unknown',
      };
    },
  );

  r.post(
    '/rides/:id/share',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      if (['COMPLETED', 'CANCELLED'].includes(ride.state)) {
        throw badState('This ride has ended');
      }
      const token = ride.shareToken ?? newId('share');
      const expiresAt = new Date(Date.now() + 6 * 3600 * 1000);
      await app.prisma.ride.update({
        where: { id: ride.id },
        data: { shareToken: token, shareExpiresAt: expiresAt },
      });
      return {
        token,
        url: `${env.publicBaseUrl}/v1/share/${token}`,
        expires_at: expiresAt.toISOString(),
      };
    },
  );

  // Public, unauthenticated, limited view for the live-trip share link.
  r.get(
    '/share/:token',
    { schema: { params: z.object({ token: z.string() }) } },
    async (request) => {
      const ride = await app.prisma.ride.findUnique({
        where: { shareToken: request.params.token },
        include: { rider: true, offer: { include: { vehicle: true } } },
      });
      if (!ride || !ride.shareExpiresAt || ride.shareExpiresAt.getTime() < Date.now()) {
        throw notFound('Share link expired or invalid');
      }
      const location = await app.prisma.tripLocation.findFirst({
        where: { rideId: ride.id },
        orderBy: { ts: 'desc' },
      });
      return {
        ride_id: ride.id,
        state: ride.state,
        rider_name: ride.rider.displayName,
        vehicle: {
          make_model: ride.offer.vehicle.makeModel,
          colour: ride.offer.vehicle.colour,
          plate: ride.offer.vehicle.plate,
        },
        pickup: { lat: ride.pickupLat, lng: ride.pickupLng },
        drop: { lat: ride.dropLat, lng: ride.dropLng },
        position: location ? { lat: location.lat, lng: location.lng } : null,
        last_update: location?.ts.toISOString() ?? null,
        expires_at: ride.shareExpiresAt.toISOString(),
      };
    },
  );

  r.get(
    '/rides/:id/messages',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      const messages = await app.prisma.rideMessage.findMany({
        where: { rideId: ride.id },
        orderBy: { createdAt: 'asc' },
        take: 200,
      });
      return {
        messages: messages.map((m) => ({
          id: m.id,
          ride_id: m.rideId,
          sender_id: m.senderId,
          body: m.body,
          created_at: m.createdAt.toISOString(),
        })),
      };
    },
  );

  r.post(
    '/rides/:id/messages',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: SendMessageSchema },
    },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      if (['COMPLETED', 'CANCELLED'].includes(ride.state)) throw badState('Ride has ended');
      const message = await app.prisma.rideMessage.create({
        data: { rideId: ride.id, senderId: request.authUser!.id, body: request.body.body },
      });
      const payload = {
        id: message.id,
        ride_id: ride.id,
        sender_id: message.senderId,
        body: message.body,
        created_at: message.createdAt.toISOString(),
      };
      app.emitEvent(`ride/${ride.id}`, 'ride.message', payload);
      return payload;
    },
  );

  r.post(
    '/rides/:id/masked-call',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      // DEMO-STUB: real telephony provider not used. The app opens in-ride chat.
      return {
        session_id: newId('call'),
        proxy_number: '+91-80-0000-0000',
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        demo: true,
      };
    },
  );

  r.post(
    '/rides/:id/rating',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: RatingRequestSchema },
    },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      const role = assertParty(ride, request.authUser!.id);
      if (!['COMPLETED', 'INTERRUPTED', 'DISPUTED'].includes(ride.state)) {
        throw badState('Ratings are available after the ride');
      }
      const toUserId = role === 'passenger' ? ride.riderId : ride.passengerId;
      const existing = await app.prisma.rating.findUnique({
        where: { rideId_fromUserId: { rideId: ride.id, fromUserId: request.authUser!.id } },
      });
      if (existing) throw badRequest('You already rated this ride');
      const rating = await app.prisma.rating.create({
        data: {
          rideId: ride.id,
          fromUserId: request.authUser!.id,
          toUserId,
          stars: request.body.stars,
          tags: request.body.tags,
          comment: request.body.comment,
        },
      });
      if (role === 'passenger') {
        const profile = await app.prisma.riderProfile.findUnique({ where: { userId: toUserId } });
        if (profile) {
          const count = profile.ratingCount + 1;
          const avg = (profile.ratingAvg * profile.ratingCount + request.body.stars) / count;
          await app.prisma.riderProfile.update({
            where: { userId: toUserId },
            data: { ratingAvg: Math.round(avg * 100) / 100, ratingCount: count },
          });
        }
      }
      return { rating_id: rating.id, stars: rating.stars, to_user_id: toUserId };
    },
  );

  r.post(
    '/rides/:id/report',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: ReportRequestSchema },
    },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      const incident = await app.prisma.incident.create({
        data: {
          rideId: ride.id,
          type: 'REPORT',
          severity: 'MEDIUM',
          reportedBy: request.authUser!.id,
          state: 'OPEN',
          notes: JSON.stringify({
            category: request.body.category,
            details: request.body.details,
            attachments: request.body.attachments,
          }),
        },
      });
      app.emitEvent('admin:live', 'incident.updated', {
        incident_id: incident.id,
        ride_id: ride.id,
        type: incident.type,
        state: incident.state,
      });
      return { incident_id: incident.id, created_at: incident.createdAt.toISOString() };
    },
  );

  r.get(
    '/rides/:id/receipt',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await getRideOrThrow(app, request.params.id);
      assertParty(ride, request.authUser!.id);
      if (!['COMPLETED', 'INTERRUPTED'].includes(ride.state)) {
        throw badState('Receipt is available after completion');
      }
      return receiptFor(ride, await app.configService.getFare());
    },
  );
};

export default rideRoutes;
