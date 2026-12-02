import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { PaginationQuerySchema, TopupRequestSchema } from '@campus-pool/shared';
import { notFound } from '../../services/errors.js';
import { getOrCreateUserWallet, topUpWallet, walletBalance } from '../../services/ledger.js';
import { newId } from '../../services/id.js';

function serializeEntry(entry: {
  id: string;
  type: string;
  direction: string;
  amount: number;
  status: string;
  description: string | null;
  rideId: string | null;
  createdAt: Date;
}) {
  return {
    id: entry.id,
    type: entry.type,
    direction: entry.direction as 'DEBIT' | 'CREDIT',
    amount: entry.amount,
    status: entry.status,
    description: entry.description,
    ride_id: entry.rideId,
    created_at: entry.createdAt.toISOString(),
  };
}

const walletRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/wallet', { preHandler: [app.authenticate] }, async (request) => {
    const auth = request.authUser!;
    const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
    if (!user) throw notFound('User not found');
    const wallet = await getOrCreateUserWallet(app.prisma, auth.id, user.displayName);
    const [balance, entries] = await Promise.all([
      walletBalance(app.prisma, wallet.id),
      app.prisma.ledgerEntry.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);
    return {
      wallet_id: wallet.id,
      balance,
      currency: 'INR',
      holds: 0,
      entries: entries.map(serializeEntry),
    };
  });

  r.post(
    '/wallet/topup',
    { preHandler: [app.authenticate], schema: { body: TopupRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      const idempotencyKey =
        (request.headers['idempotency-key'] as string | undefined) ??
        (request.headers['x-idempotency-key'] as string | undefined) ??
        newId('topup');
      const result = await topUpWallet(
        app.prisma,
        auth.id,
        user.displayName,
        request.body.amount,
        `topup:${idempotencyKey}`,
      );
      app.emitEvent(`user/${auth.id}`, 'wallet.updated', {
        wallet_id: result.wallet.id,
        balance: result.balance,
        delta: request.body.amount,
        reason: 'simulated_topup',
      });
      return {
        wallet_id: result.wallet.id,
        amount: request.body.amount,
        balance: result.balance,
        simulated: true,
      };
    },
  );

  r.get(
    '/wallet/entries',
    {
      preHandler: [app.authenticate],
      schema: { querystring: PaginationQuerySchema },
    },
    async (request) => {
      const auth = request.authUser!;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      const wallet = await getOrCreateUserWallet(app.prisma, auth.id, user.displayName);
      const entries = await app.prisma.ledgerEntry.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        take: request.query.limit + 1,
        ...(request.query.cursor ? { cursor: { id: request.query.cursor }, skip: 1 } : {}),
      });
      const hasMore = entries.length > request.query.limit;
      const page = hasMore ? entries.slice(0, request.query.limit) : entries;
      return {
        entries: page.map(serializeEntry),
        next_cursor: hasMore ? page[page.length - 1]?.id ?? null : null,
      };
    },
  );

  // Demo wallet is the only payment method. Real tokenized cards are out of scope.
  r.get('/payment-methods', { preHandler: [app.authenticate] }, async () => ({
    payment_methods: [
      { id: 'wallet', kind: 'WALLET', label: 'Campus Pool wallet', is_default: true },
      { id: 'cash', kind: 'CASH', label: 'Cash (demo only)', is_default: false },
    ],
  }));

  r.post('/payment-methods', { preHandler: [app.authenticate] }, async (_request, reply) =>
    reply.status(501).send({
      error: {
        code: 'NOT_IMPLEMENTED',
        message: 'Card tokenization is not part of the demo; use the simulated wallet',
      },
    }),
  );

  r.delete('/payment-methods/:id', { preHandler: [app.authenticate] }, async (_request, reply) =>
    reply.status(501).send({
      error: {
        code: 'NOT_IMPLEMENTED',
        message: 'Card tokenization is not part of the demo; use the simulated wallet',
      },
    }),
  );

  r.get('/payouts', { preHandler: [app.authenticate] }, async () => ({ payouts: [] }));
  r.post('/payouts', { preHandler: [app.authenticate] }, async (_request, reply) =>
    reply.status(501).send({
      error: {
        code: 'NOT_IMPLEMENTED',
        message: 'Payouts are simulated in the demo; the rider wallet is the balance of record',
      },
    }),
  );
};

export default walletRoutes;
