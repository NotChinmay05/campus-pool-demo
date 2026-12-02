import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  CreateOfferRequestSchema,
  OfferLocationRequestSchema,
  OfferPreferencesSchema,
  OFFER_STATES,
  decodePolyline,
  type OfferState,
} from '@campus-pool/shared';
import { z } from 'zod';
import { validateServiceArea } from '../../services/places.js';
import { getRoute } from '../../services/osrm.js';
import { generateRouteNodes, nearestNode } from '../../matching/nodeGeneration.js';
import { indexOfferById } from '../../matching/indexService.js';
import { newId } from '../../services/id.js';
import { badRequest, forbidden, notFound, unverified } from '../../services/errors.js';
import { offerResponse } from './serializer.js';

const offerRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post('/offers', { preHandler: [app.authenticate], schema: { body: CreateOfferRequestSchema } }, async (request) => {
    const auth = request.authUser!;
    const body = request.body;
    const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
    if (!user) throw notFound('User not found');
    if (user.verificationTier !== 'RIDER' && user.status !== 'VERIFIED_RIDER') {
      throw unverified('Complete rider verification before offering rides');
    }
    const vehicle = await app.prisma.vehicle.findUnique({ where: { id: body.vehicle_id } });
    if (!vehicle || vehicle.ownerUserId !== auth.id) throw forbidden('Vehicle does not belong to you');
    if (vehicle.status !== 'APPROVED') throw unverified('Vehicle is not approved');
    if (vehicle.insuranceValidTill && vehicle.insuranceValidTill.getTime() < Date.now()) {
      throw unverified('Vehicle insurance has expired');
    }

    const departTime = new Date(body.depart_time);
    if (Number.isNaN(departTime.getTime())) throw badRequest('Invalid departure time');
    if (departTime.getTime() < Date.now() - 10 * 60 * 1000) {
      throw badRequest('Departure time is in the past');
    }
    if (departTime.getTime() > Date.now() + 7 * 24 * 3600 * 1000) {
      throw badRequest('Scheduled offers can be at most 7 days ahead');
    }
    const capacity = vehicle.type === 'TWO_WHEELER' ? 1 : 4;
    if (body.free_seats > capacity) throw badRequest(`This vehicle supports at most ${capacity} passenger(s)`);

    const area = await validateServiceArea(
      [
        { lat: body.start.lat, lng: body.start.lng },
        { lat: body.destination.lat, lng: body.destination.lng },
      ],
      app.configService,
    );
    if (!area.valid) throw badRequest(area.message ?? 'Outside service area', { area });

    const route = await getRoute('car', [
      { lat: body.start.lat, lng: body.start.lng },
      { lat: body.destination.lat, lng: body.destination.lng },
    ]);
    const nodes = generateRouteNodes(route.coordinates, route.durationS, 75);
    if (nodes.length < 2) throw badRequest('Route is too short to offer a ride');

    const offer = await app.prisma.rideOffer.create({
      data: {
        id: newId('off'),
        riderId: auth.id,
        vehicleId: vehicle.id,
        startLat: body.start.lat,
        startLng: body.start.lng,
        startLabel: body.start.label,
        destLat: body.destination.lat,
        destLng: body.destination.lng,
        destLabel: body.destination.label,
        departTime,
        freeSeats: body.free_seats,
        totalSeats: body.free_seats,
        maxDetourM: body.max_detour_m,
        preferences: body.preferences as object,
        state: 'INACTIVE',
        routeDistanceM: route.distanceM,
        routeDurationS: route.durationS,
        routePolyline: route.polyline,
        progressOrder: 0,
        routeNodes: {
          createMany: {
            data: nodes.map((n) => ({
              order: n.order,
              nodeId: n.nodeId,
              lat: n.lat,
              lng: n.lng,
              cumDistM: n.cumDistM,
              cumTimeS: n.cumTimeS,
            })),
          },
        },
      },
      include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
    });
    return { ...offerResponse(offer), route: { ...offerResponse(offer).route!, coordinates: route.coordinates, source: route.source } };
  });

  r.get('/offers', { preHandler: [app.authenticate] }, async (request) => {
    const auth = request.authUser!;
    const query = z
      .object({ state: z.enum(OFFER_STATES).optional(), from: z.string().optional(), to: z.string().optional() })
      .parse(request.query);
    const offers = await app.prisma.rideOffer.findMany({
      where: {
        riderId: auth.id,
        ...(query.state ? { state: query.state } : {}),
        ...(query.from || query.to
          ? {
              departTime: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { offers: offers.map((o) => offerResponse(o)) };
  });

  r.get('/offers/:id', { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } }, async (request) => {
    const offer = await app.prisma.rideOffer.findUnique({
      where: { id: request.params.id },
      include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
    });
    if (!offer) throw notFound('Offer not found');
    if (offer.riderId !== request.authUser!.id) throw forbidden('Not your offer');
    return offerResponse(offer);
  });

  r.patch(
    '/offers/:id',
    {
      preHandler: [app.authenticate],
      schema: {
        params: z.object({ id: z.string() }),
        body: z.object({
          depart_time: z.string().optional(),
          free_seats: z.number().int().min(1).max(4).optional(),
          max_detour_m: z.number().int().min(0).max(10000).optional(),
          preferences: OfferPreferencesSchema.partial().optional(),
        }),
      },
    },
    async (request) => {
      const auth = request.authUser!;
      const offer = await app.prisma.rideOffer.findUnique({
        where: { id: request.params.id },
        include: { vehicle: true },
      });
      if (!offer) throw notFound('Offer not found');
      if (offer.riderId !== auth.id) throw forbidden('Not your offer');
      if (!['INACTIVE', 'ACTIVE', 'PARTIALLY_FILLED'].includes(offer.state)) {
        throw badRequest('This offer can no longer be edited');
      }
      const departTime = request.body.depart_time ? new Date(request.body.depart_time) : undefined;
      if (departTime && Number.isNaN(departTime.getTime())) throw badRequest('Invalid departure time');
      const prefs = request.body.preferences
        ? { ...(offer.preferences as object), ...request.body.preferences }
        : undefined;
      const updated = await app.prisma.rideOffer.update({
        where: { id: offer.id },
        data: {
          departTime,
          freeSeats: request.body.free_seats,
          maxDetourM: request.body.max_detour_m,
          preferences: prefs as object | undefined,
        },
        include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
      });
      if (['ACTIVE', 'PARTIALLY_FILLED'].includes(updated.state)) {
        await indexOfferById(app.prisma, app.routeIndex, updated.id);
      }
      return offerResponse(updated);
    },
  );

  r.post('/offers/:id/activate', { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } }, async (request) => {
    const auth = request.authUser!;
    const offer = await app.prisma.rideOffer.findUnique({
      where: { id: request.params.id },
      include: { vehicle: true },
    });
    if (!offer) throw notFound('Offer not found');
    if (offer.riderId !== auth.id) throw forbidden('Not your offer');
    if (offer.state === 'CANCELLED' || offer.state === 'COMPLETED' || offer.state === 'EXPIRED') {
      throw badRequest('This offer can no longer be activated');
    }
    if (offer.freeSeats <= 0) throw badRequest('No free seats');
    if (offer.vehicle.status !== 'APPROVED') throw unverified('Vehicle is no longer approved');
    if (offer.vehicle.insuranceValidTill && offer.vehicle.insuranceValidTill.getTime() < Date.now()) {
      throw unverified('Vehicle insurance expired; rider mode disabled');
    }
    const updated = await app.prisma.rideOffer.update({
      where: { id: offer.id },
      data: { state: 'ACTIVE', accepting: true, activatedAt: new Date() },
      include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
    });
    const meta = await indexOfferById(app.prisma, app.routeIndex, updated.id);
    app.emitEvent(`offer/${updated.id}`, 'offer.state_changed', { offer_id: updated.id, state: updated.state });
    app.emitEvent(`user/${auth.id}`, 'offer.state_changed', { offer_id: updated.id, state: updated.state });
    if (meta) await app.dispatcher.reverseMatch(updated.id);
    return offerResponse(updated);
  });

  r.post('/offers/:id/deactivate', { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } }, async (request) => {
    const auth = request.authUser!;
    const offer = await app.prisma.rideOffer.findUnique({ where: { id: request.params.id } });
    if (!offer) throw notFound('Offer not found');
    if (offer.riderId !== auth.id) throw forbidden('Not your offer');
    const updated = await app.prisma.rideOffer.update({
      where: { id: offer.id },
      data: { state: 'INACTIVE', accepting: false },
      include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
    });
    app.routeIndex.removeOffer(updated.id);
    await app.dispatcher.withdrawProposalsForOffer(updated.id, 'offer_deactivated');
    app.emitEvent(`offer/${updated.id}`, 'offer.state_changed', { offer_id: updated.id, state: updated.state });
    app.emitEvent(`user/${auth.id}`, 'offer.state_changed', { offer_id: updated.id, state: updated.state });
    return offerResponse(updated);
  });

  r.delete('/offers/:id', { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } }, async (request) => {
    const auth = request.authUser!;
    const offer = await app.prisma.rideOffer.findUnique({ where: { id: request.params.id } });
    if (!offer) throw notFound('Offer not found');
    if (offer.riderId !== auth.id) throw forbidden('Not your offer');
    const updated = await app.prisma.rideOffer.update({
      where: { id: offer.id },
      data: { state: 'CANCELLED', accepting: false },
      include: { routeNodes: true, vehicle: true, rider: { include: { riderProfile: true } } },
    });
    app.routeIndex.removeOffer(updated.id);
    await app.dispatcher.withdrawProposalsForOffer(updated.id, 'offer_cancelled');
    app.emitEvent(`offer/${updated.id}`, 'offer.state_changed', { offer_id: updated.id, state: updated.state });
    return offerResponse(updated);
  });

  r.get(
    '/offers/:id/recommendations',
    { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const auth = request.authUser!;
      const offer = await app.prisma.rideOffer.findUnique({ where: { id: request.params.id } });
      if (!offer) throw notFound('Offer not found');
      if (offer.riderId !== auth.id) throw forbidden('Not your offer');
      const proposals = await app.prisma.matchProposal.findMany({
        where: { offerId: offer.id, state: 'OFFERED' },
        include: {
          request: { include: { passenger: true } },
          offer: { include: { vehicle: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      const { serializeProposal } = await import('../proposals/serializer.js');
      return { proposals: proposals.map((p) => serializeProposal(p)) };
    },
  );

  r.post(
    '/offers/:id/location',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: OfferLocationRequestSchema },
    },
    async (request) => {
      const auth = request.authUser!;
      const offer = await app.prisma.rideOffer.findUnique({
        where: { id: request.params.id },
        include: { routeNodes: true },
      });
      if (!offer) throw notFound('Offer not found');
      if (offer.riderId !== auth.id) throw forbidden('Not your offer');
      const nearest = nearestNode(offer.routeNodes, { lat: request.body.lat, lng: request.body.lng });
      if (!nearest) throw badRequest('Offer has no route nodes');
      const progressOrder = nearest.node.order;
      await app.prisma.rideOffer.update({ where: { id: offer.id }, data: { progressOrder } });
      app.routeIndex.updateProgress(offer.id, progressOrder);
      app.emitEvent(`offer/${offer.id}`, 'offer.progress', {
        offer_id: offer.id,
        progress_order: progressOrder,
        position: { lat: request.body.lat, lng: request.body.lng },
      });
      if (offer.accepting) await app.dispatcher.reverseMatch(offer.id);
      return {
        offer_id: offer.id,
        progress_order: progressOrder,
        nearest_node_id: nearest.node.nodeId,
        distance_from_route_m: Math.round(nearest.distanceM),
      };
    },
  );

  r.get('/offers/:id/debug-index', { preHandler: [app.authenticate], schema: { params: z.object({ id: z.string() }) } }, async (request) => {
    const offer = await app.prisma.rideOffer.findUnique({
      where: { id: request.params.id },
      include: { routeNodes: true },
    });
    if (!offer) throw notFound('Offer not found');
    const nodes = offer.routeNodes.slice().sort((a, b) => a.order - b.order);
    return {
      offer_id: offer.id,
      state: offer.state,
      indexed: app.routeIndex.hasOffer(offer.id),
      index_stats: app.routeIndex.stats(),
      node_count: nodes.length,
      sample_nodes: nodes.slice(0, 5),
      progress_order: offer.progressOrder,
      dispatcher: app.dispatcher.getDebugState(),
    };
  });

  // Referenced so the shared constant is part of the endpoint contract in one place.
  void (OFFER_STATES as readonly OfferState[]);
};

export default offerRoutes;
