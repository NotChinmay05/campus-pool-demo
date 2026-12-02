import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CancelRequestSchema,
  CreateRequestSchema,
  EstimateRequestSchema,
  REQUEST_STATES,
  RequestPreferencesSchema,
  WidenRequestSchema,
  assertRequestTransition,
  estimateFareRange,
  type RequestState,
} from '@campus-pool/shared';
import { badRequest, forbidden, notFound } from '../../services/errors.js';
import { validateServiceArea } from '../../services/places.js';
import { getRoute } from '../../services/osrm.js';
import { findCandidates } from '../../matching/matcher.js';
import type { MatchConfig, MatchRequest } from '../../matching/conditions.js';
import { requestResponse } from './serializer.js';

const requestInclude = {
  proposals: { select: { id: true, state: true } },
  ride: { select: { id: true } },
} as const;

function parseRequestedTime(raw: string | undefined, windowS: number): { requestedTime: Date; validUntil: Date } {
  const requested = raw ? new Date(raw) : new Date();
  if (Number.isNaN(requested.getTime())) throw badRequest('Invalid requested_time');
  const now = Date.now();
  if (requested.getTime() < now - 60_000) throw badRequest('Requested time is in the past');
  if (requested.getTime() > now + 7 * 24 * 3600 * 1000) {
    throw badRequest('Requests can be at most 7 days ahead');
  }
  // Instant requests stay open for the request window. Scheduled requests stay
  // open until shortly after their departure time.
  const base = Math.max(now, requested.getTime());
  return { requestedTime: requested, validUntil: new Date(base + windowS * 1000) };
}

const requestRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/requests/estimate',
    { preHandler: [app.authenticate], schema: { body: EstimateRequestSchema } },
    async (request) => {
      const body = request.body;
      const prefs = RequestPreferencesSchema.parse(body.preferences ?? {});
      const matching = await app.configService.getMatching();
      const fareConfig = await app.configService.getFare();

      const area = await validateServiceArea(
        [
          { lat: body.pickup.lat, lng: body.pickup.lng },
          { lat: body.drop.lat, lng: body.drop.lng },
        ],
        app.configService,
      );
      if (!area.valid) throw badRequest(area.message ?? 'Outside service area', { area });

      const route = await getRoute('car', [
        { lat: body.pickup.lat, lng: body.pickup.lng },
        { lat: body.drop.lat, lng: body.drop.lng },
      ]);
      const range = estimateFareRange(route.distanceM, 'FOUR_WHEELER');

      const requestedTime = body.requested_time ? new Date(body.requested_time) : new Date();
      const matchRequest: MatchRequest = {
        passengerId: request.authUser!.id,
        pickup: { lat: body.pickup.lat, lng: body.pickup.lng },
        drop: { lat: body.drop.lat, lng: body.drop.lng },
        requestedTimeMs: Number.isNaN(requestedTime.getTime()) ? Date.now() : requestedTime.getTime(),
        seats: body.seats,
        preferences: {
          vehicle: prefs.vehicle,
          womenOnly: prefs.women_only,
          maxWalkM: prefs.max_walk_m,
        },
      };
      const matchConfig: MatchConfig = {
        radiusM: matching.radiusM,
        timeMarginS: matching.timeMarginS,
        maxWalkM: matching.maxWalkM,
        minSharedM: matching.minSharedM,
        detourTimeCapS: matching.detourTimeCapS,
        safetyGapNodes: matching.safetyGapNodes,
        pairSelection: matching.pairSelection,
        scoreEpsilonM: matching.scoreEpsilonM,
        topK: matching.topK,
        nowMs: Date.now(),
      };
      const candidates = await findCandidates(matchRequest, app.routeIndex, matchConfig, {
        fareConfig: fareConfig as never,
        nowMs: Date.now(),
      });

      return {
        fare_estimate: {
          min: range.min,
          max: range.max,
          currency: 'INR',
          auto_comparison: range.auto_comparison,
          distance_m: range.distance_m,
        },
        distance_m: route.distanceM,
        duration_s: route.durationS,
        potential_riders: candidates.length,
        currency: 'INR',
      };
    },
  );

  r.post(
    '/requests',
    { preHandler: [app.authenticate], schema: { body: CreateRequestSchema } },
    async (request, reply) => {
      const auth = request.authUser!;
      const body = request.body;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      if (user.status !== 'VERIFIED_PASSENGER' && user.status !== 'VERIFIED_RIDER') {
        throw forbidden('Complete student verification before requesting a ride');
      }

      const prefs = RequestPreferencesSchema.parse(body.preferences);
      const matching = await app.configService.getMatching();
      const { requestedTime, validUntil } = parseRequestedTime(
        body.requested_time,
        matching.requestWindowS,
      );

      const area = await validateServiceArea(
        [
          { lat: body.pickup.lat, lng: body.pickup.lng },
          { lat: body.drop.lat, lng: body.drop.lng },
        ],
        app.configService,
      );
      if (!area.valid) throw badRequest(area.message ?? 'Outside service area', { area });

      const route = await getRoute('car', [
        { lat: body.pickup.lat, lng: body.pickup.lng },
        { lat: body.drop.lat, lng: body.drop.lng },
      ]);
      if (route.distanceM < matching.minSharedM) {
        throw badRequest('This trip is too short to pool');
      }
      if (route.distanceM > 60_000) throw badRequest('This trip is too long for the demo');

      const range = estimateFareRange(route.distanceM, 'FOUR_WHEELER');
      const rideRequest = await app.prisma.rideRequest.create({
        data: {
          passengerId: auth.id,
          pickupLat: body.pickup.lat,
          pickupLng: body.pickup.lng,
          pickupLabel: body.pickup.label,
          dropLat: body.drop.lat,
          dropLng: body.drop.lng,
          dropLabel: body.drop.label,
          requestedTime,
          seats: body.seats,
          preferences: prefs as object,
          state: 'SEARCHING',
          validUntil,
          wideningLevel: 0,
          paymentMethod: body.payment_method,
          distanceM: route.distanceM,
          durationS: route.durationS,
          fareMin: range.min,
          fareMax: range.max,
        },
        include: requestInclude,
      });

      app.emitEvent(`request/${rideRequest.id}`, 'request.state_changed', {
        request_id: rideRequest.id,
        state: 'SEARCHING',
      });
      await app.dispatcher.scheduleRequest(rideRequest.id, validUntil);
      await app.dispatcher.dispatchRequest(rideRequest.id);

      const fresh = await app.prisma.rideRequest.findUnique({
        where: { id: rideRequest.id },
        include: requestInclude,
      });
      return reply.status(201).send(requestResponse(fresh ?? rideRequest));
    },
  );

  r.get(
    '/requests',
    {
      preHandler: [app.authenticate],
      schema: {
        querystring: z.object({ state: z.enum(REQUEST_STATES).optional(), limit: z.coerce.number().int().min(1).max(100).default(20) }),
      },
    },
    async (request) => {
      const rows = await app.prisma.rideRequest.findMany({
        where: {
          passengerId: request.authUser!.id,
          ...(request.query.state ? { state: request.query.state } : {}),
        },
        include: requestInclude,
        orderBy: { createdAt: 'desc' },
        take: request.query.limit,
      });
      return { requests: rows.map(requestResponse) };
    },
  );

  r.get(
    '/requests/:id',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const row = await app.prisma.rideRequest.findUnique({
        where: { id: request.params.id },
        include: requestInclude,
      });
      if (!row) throw notFound('Request not found');
      if (row.passengerId !== request.authUser!.id) throw forbidden('Not your request');
      return requestResponse(row);
    },
  );

  r.post(
    '/requests/:id/cancel',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: CancelRequestSchema },
    },
    async (request) => {
      const auth = request.authUser!;
      const row = await app.prisma.rideRequest.findUnique({
        where: { id: request.params.id },
        include: { ride: true },
      });
      if (!row) throw notFound('Request not found');
      if (row.passengerId !== auth.id) throw forbidden('Not your request');
      if (row.ride) {
        const { cancelRide } = await import('../rides/service.js');
        const ride = await cancelRide(app, row.ride.id, auth.id, request.body.reason);
        return { request_id: row.id, state: 'CANCELLED_BY_PASSENGER', ride };
      }
      if (['COMPLETED', 'EXPIRED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_RIDER'].includes(row.state)) {
        return requestResponse(
          await app.prisma.rideRequest.findUniqueOrThrow({ where: { id: row.id }, include: requestInclude }),
        );
      }
      assertRequestTransition(row.state as RequestState, 'CANCELLED_BY_PASSENGER');
      await app.prisma.rideRequest.update({
        where: { id: row.id },
        data: { state: 'CANCELLED_BY_PASSENGER' },
      });
      await app.prisma.matchProposal.updateMany({
        where: { requestId: row.id, state: 'OFFERED' },
        data: { state: 'WITHDRAWN' },
      });
      app.emitEvent(`request/${row.id}`, 'request.state_changed', {
        request_id: row.id,
        state: 'CANCELLED_BY_PASSENGER',
      });
      const updated = await app.prisma.rideRequest.findUniqueOrThrow({
        where: { id: row.id },
        include: requestInclude,
      });
      return requestResponse(updated);
    },
  );

  r.post(
    '/requests/:id/widen',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: WidenRequestSchema },
    },
    async (request) => {
      const auth = request.authUser!;
      const row = await app.prisma.rideRequest.findUnique({ where: { id: request.params.id } });
      if (!row) throw notFound('Request not found');
      if (row.passengerId !== auth.id) throw forbidden('Not your request');
      if (['COMPLETED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_RIDER', 'IN_PROGRESS'].includes(row.state)) {
        throw badRequest(`Request is ${row.state}`);
      }
      const matching = await app.configService.getMatching();
      const level = Math.min(5, request.body.level ?? row.wideningLevel + 1);
      const validUntil = new Date(Date.now() + matching.requestWindowS * 1000);

      // Widening an expired request is an explicit user retry, so it is the one
      // place where EXPIRED may re-enter SEARCHING.
      await app.prisma.rideRequest.update({
        where: { id: row.id },
        data: {
          state: 'SEARCHING',
          wideningLevel: Math.max(row.wideningLevel, level),
          validUntil,
        },
      });
      app.emitEvent(`request/${row.id}`, 'request.widened', {
        request_id: row.id,
        widening_level: Math.max(row.wideningLevel, level),
        radius_m: Math.min(matching.radiusMaxM, matching.radiusM + level * 200),
        time_margin_s: matching.timeMarginS + Math.max(0, level - 1) * 300,
        message: 'Search widened at your request',
      });
      await app.dispatcher.scheduleRequest(row.id, validUntil);
      await app.dispatcher.dispatchRequest(row.id);
      const updated = await app.prisma.rideRequest.findUniqueOrThrow({
        where: { id: row.id },
        include: requestInclude,
      });
      return requestResponse(updated);
    },
  );

  r.post(
    '/requests/:id/watch',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request, reply) => {
      const auth = request.authUser!;
      const row = await app.prisma.rideRequest.findUnique({ where: { id: request.params.id } });
      if (!row) throw notFound('Request not found');
      if (row.passengerId !== auth.id) throw forbidden('Not your request');
      // DEMO-STUB: watches are represented by the normal live request socket
      // channel. A production build would persist and deliver a push when a
      // matching offer appears after expiry.
      return reply.status(202).send({
        request_id: row.id,
        watching: true,
        message: 'Keep the app open; you will be notified on the request channel',
      });
    },
  );

  r.post(
    '/requests/recurring',
    { preHandler: [app.authenticate] },
    async (_request, reply) => {
      // DEMO-STUB: recurring request templates are out of demo scope.
      return reply.status(501).send({
        error: {
          code: 'NOT_IMPLEMENTED',
          message: 'Recurring requests are not part of the demo build',
        },
      });
    },
  );
};

export default requestRoutes;
