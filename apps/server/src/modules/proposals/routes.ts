import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  IdParamSchema,
  RejectProposalRequestSchema,
  RecommendResponseSchema,
} from '@campus-pool/shared';
import { forbidden, notFound } from '../../services/errors.js';
import { serializeProposal } from './serializer.js';

const proposalInclude = {
  request: { include: { passenger: true } },
  offer: true,
} as const;

const proposalRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // Rider recommendation list for one offer. Equivalent to the offer route but
  // kept here too because it is the primary rider-facing endpoint.
  r.get(
    '/proposals',
    {
      preHandler: [app.authenticate],
      schema: { querystring: z.object({ offer_id: z.string().min(1) }) },
    },
    async (request) => {
      const auth = request.authUser!;
      const offer = await app.prisma.rideOffer.findUnique({
        where: { id: request.query.offer_id },
        select: { riderId: true },
      });
      if (!offer) throw notFound('Offer not found');
      if (offer.riderId !== auth.id) throw forbidden('Not your offer');
      const proposals = await app.prisma.matchProposal.findMany({
        where: { offerId: request.query.offer_id, state: 'OFFERED' },
        include: proposalInclude,
        orderBy: { createdAt: 'desc' },
      });
      return RecommendResponseSchema.parse({
        proposals: proposals.map(serializeProposal),
      });
    },
  );

  r.get(
    '/proposals/:id',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request) => {
      const auth = request.authUser!;
      const proposal = await app.prisma.matchProposal.findUnique({
        where: { id: request.params.id },
        include: proposalInclude,
      });
      if (!proposal) throw notFound('Proposal not found');
      const allowed =
        proposal.offer.riderId === auth.id || proposal.request.passengerId === auth.id;
      if (!allowed) throw forbidden('Not your proposal');
      return serializeProposal(proposal);
    },
  );

  r.post(
    '/proposals/:id/accept',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request) => {
      const auth = request.authUser!;
      const idempotencyKey =
        (request.headers['idempotency-key'] as string | undefined) ??
        (request.headers['x-idempotency-key'] as string | undefined);
      const result = await app.dispatcher.acceptProposal(request.params.id, auth.id, idempotencyKey);
      return {
        proposal_id: request.params.id,
        ride_id: result.rideId,
        state: 'PICKUP_PENDING',
        // The passenger receives the OTP through the ride screen; riders must
        // ask for it at pickup.
      };
    },
  );

  r.post(
    '/proposals/:id/reject',
    {
      preHandler: [app.authenticate],
      schema: { params: IdParamSchema, body: RejectProposalRequestSchema },
    },
    async (request) => {
      const auth = request.authUser!;
      await app.dispatcher.rejectProposal(
        request.params.id,
        auth.id,
        request.body.note ?? request.body.reason,
      );
      return { proposal_id: request.params.id, state: 'REJECTED' };
    },
  );

  r.get(
    '/requests/:id/proposals',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request) => {
      const auth = request.authUser!;
      const rideRequest = await app.prisma.rideRequest.findUnique({
        where: { id: request.params.id },
        select: { passengerId: true },
      });
      if (!rideRequest) throw notFound('Request not found');
      if (rideRequest.passengerId !== auth.id) throw forbidden('Not your request');
      const proposals = await app.prisma.matchProposal.findMany({
        where: { requestId: request.params.id },
        include: proposalInclude,
        orderBy: { createdAt: 'desc' },
      });
      return { proposals: proposals.map(serializeProposal) };
    },
  );
};

export default proposalRoutes;
