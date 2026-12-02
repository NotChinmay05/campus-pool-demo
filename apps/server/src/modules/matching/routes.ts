import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RequestPreferencesSchema } from '@campus-pool/shared';
import { forbidden, notFound } from '../../services/errors.js';
import { explainMatching } from '../../matching/matcher.js';
import type { MatchConfig, MatchRequest } from '../../matching/conditions.js';
import { exactDetour, walkingDistance } from '../../services/osrm.js';

const matchingRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/matching/explain',
    {
      preHandler: [app.authenticate],
      schema: {
        body: z.object({
          request_id: z.string().min(1),
          offer_id: z.string().min(1).optional(),
          include_rejected: z.boolean().default(true),
        }),
      },
    },
    async (request) => {
      const auth = request.authUser!;
      const rideRequest = await app.prisma.rideRequest.findUnique({
        where: { id: request.body.request_id },
        include: { passenger: true },
      });
      if (!rideRequest) throw notFound('Request not found');
      const isPassenger = rideRequest.passengerId === auth.id;
      if (!isPassenger) {
        const offer = request.body.offer_id
          ? await app.prisma.rideOffer.findUnique({
              where: { id: request.body.offer_id },
              select: { riderId: true },
            })
          : null;
        if (offer?.riderId !== auth.id) throw forbidden('Not your request or offer');
      }

      const [matching, fareConfig] = await Promise.all([
        app.configService.getMatching(),
        app.configService.getFare(),
      ]);
      const prefs = RequestPreferencesSchema.parse(rideRequest.preferences ?? {});
      const config: MatchConfig = {
        radiusM: matching.radiusM + rideRequest.wideningLevel * 200,
        timeMarginS: matching.timeMarginS + Math.max(0, rideRequest.wideningLevel - 1) * 300,
        maxWalkM: matching.maxWalkM,
        minSharedM: matching.minSharedM,
        detourTimeCapS: matching.detourTimeCapS,
        safetyGapNodes: matching.safetyGapNodes,
        pairSelection: matching.pairSelection,
        scoreEpsilonM: matching.scoreEpsilonM,
        topK: matching.topK,
        nowMs: Date.now(),
      };
      const matchRequest: MatchRequest = {
        passengerId: rideRequest.passengerId,
        pickup: { lat: rideRequest.pickupLat, lng: rideRequest.pickupLng },
        drop: { lat: rideRequest.dropLat, lng: rideRequest.dropLng },
        requestedTimeMs: rideRequest.requestedTime.getTime(),
        seats: rideRequest.seats,
        preferences: {
          vehicle: prefs.vehicle,
          womenOnly: prefs.women_only,
          maxWalkM: prefs.max_walk_m,
        },
        passengerDepartment: rideRequest.passenger.department,
        passengerGender: rideRequest.passenger.gender,
        blockedRiderIds: rideRequest.passenger.blockedUserIds,
      };
      const result = await explainMatching(matchRequest, app.routeIndex, config, {
        fareConfig: fareConfig as never,
        nowMs: Date.now(),
        walkDistance: walkingDistance,
        exactDetour,
      });
      const filtered = request.body.offer_id
        ? result.candidates.filter((c) => c.offerId === request.body.offer_id)
        : result.candidates;
      const rejected = request.body.offer_id
        ? result.rejected.filter((c) => c.offerId === request.body.offer_id)
        : result.rejected;
      return {
        request_id: rideRequest.id,
        stats: result.stats,
        candidates: filtered.map((candidate, index) => ({
          rank: index + 1,
          offer_id: candidate.offerId,
          rider_id: candidate.meta.riderId,
          pickup_node: {
            node_id: candidate.pair.xa.nodeId,
            order: candidate.pair.xa.order,
            lat: candidate.pair.xa.lat,
            lng: candidate.pair.xa.lng,
          },
          drop_node: {
            node_id: candidate.pair.xb.nodeId,
            order: candidate.pair.xb.order,
            lat: candidate.pair.xb.lat,
            lng: candidate.pair.xb.lng,
          },
          walk_to_pickup_m: Math.round(candidate.walkPickupM),
          walk_from_drop_m: Math.round(candidate.walkDropM),
          score_m: Math.round(candidate.scoreM),
          detour: {
            distance_m: Math.round(candidate.detourM),
            duration_s: Math.round(candidate.detourS),
          },
          pickup_eta_s: candidate.pickupEtaS,
          shared_distance_m: candidate.sharedDistanceM,
          fare_estimate: candidate.fareEstimate,
          seats: candidate.seats,
          reasons: candidate.reasons,
        })),
        rejected: request.body.include_rejected ? rejected : [],
      };
    },
  );
};

export default matchingRoutes;
