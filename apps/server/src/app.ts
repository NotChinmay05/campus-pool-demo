import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import cron from 'node-cron';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { env } from './config.js';
import prismaPlugin from './plugins/prisma.js';
import authPlugin from './plugins/auth.js';
import errorsPlugin from './plugins/errors.js';
import socketPlugin from './plugins/socket.js';
import { ConfigService } from './services/configService.js';
import { RouteIndex } from './matching/invertedIndex.js';
import { Dispatcher } from './matching/dispatcher.js';
import { rebuildIndex } from './matching/indexService.js';
import authRoutes from './modules/auth/routes.js';
import profileRoutes from './modules/profile/routes.js';
import fileRoutes from './modules/files/routes.js';
import verificationRoutes from './modules/verification/routes.js';
import placeRoutes from './modules/places/routes.js';
import offerRoutes from './modules/offers/routes.js';
import requestRoutes from './modules/requests/routes.js';
import proposalRoutes from './modules/proposals/routes.js';
import rideRoutes from './modules/rides/routes.js';
import walletRoutes from './modules/wallet/routes.js';
import safetyRoutes from './modules/safety/routes.js';
import adminRoutes from './modules/admin/routes.js';
import matchingRoutes from './modules/matching/routes.js';

export interface BuildAppOptions {
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : env.isDev
          ? {
              level: 'info',
              transport: {
                target: 'pino-pretty',
                options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
              },
            }
          : { level: 'info' },
    trustProxy: true,
    bodyLimit: 10 * 1024 * 1024,
    genReqId: () => randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(errorsPlugin);
  await app.register(cors, {
    origin: true,
    credentials: true,
    exposedHeaders: ['x-request-id'],
  });
  await app.register(rateLimit, {
    max: env.isDev ? 2000 : 300,
    timeWindow: '1 minute',
    allowList: ['127.0.0.1', '::1'],
  });
  await app.register(multipart, {
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  });
  await app.register(prismaPlugin);
  await app.register(authPlugin);

  await mkdir(env.uploadDir, { recursive: true });

  const configService = new ConfigService(app.prisma);
  await configService.load();
  app.decorate('configService', configService);

  const index = new RouteIndex();
  app.decorate('routeIndex', index);
  await rebuildIndex(app.prisma, index);

  const dispatcher = new Dispatcher(app, index);
  app.decorate('dispatcher', dispatcher);

  await app.register(socketPlugin);

  const prefixes = { prefix: '/v1' } as const;
  await app.register(authRoutes, prefixes);
  await app.register(profileRoutes, prefixes);
  await app.register(fileRoutes, prefixes);
  await app.register(verificationRoutes, prefixes);
  await app.register(placeRoutes, prefixes);
  await app.register(offerRoutes, prefixes);
  await app.register(requestRoutes, prefixes);
  await app.register(proposalRoutes, prefixes);
  await app.register(rideRoutes, prefixes);
  await app.register(walletRoutes, prefixes);
  await app.register(safetyRoutes, prefixes);
  await app.register(adminRoutes, prefixes);
  await app.register(matchingRoutes, prefixes);

  // Health and readiness are intentionally unauthenticated.
  const health = async () => {
    let database = 'ok';
    try {
      await app.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }
    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      service: 'campus-pool-server',
      version: '1.0.0',
      env: env.nodeEnv,
      database,
      index: index.stats(),
      dispatcher: dispatcher.getDebugState(),
      time: new Date().toISOString(),
    };
  };
  app.get('/health', health);
  app.get('/v1/health', health);

  app.get(
    '/v1/debug/state',
    { preHandler: [app.requireAdmin] },
    async () => ({
      index: index.stats(),
      dispatcher: dispatcher.getDebugState(),
      matching: await configService.getMatching(),
    }),
  );

  app.addHook('onReady', async () => {
    await dispatcher.recover();
    const stats = index.stats();
    app.log.info({ offers: stats.offers, nodes: stats.nodes }, 'matching index rebuilt');
  });

  const jobs: Array<ReturnType<typeof cron.schedule>> = [];
  if (env.nodeEnv !== 'test') {
    jobs.push(
      cron.schedule('*/30 * * * * *', async () => {
        try {
          const now = new Date();
          const proposals = await app.prisma.matchProposal.findMany({
            where: { state: 'OFFERED', decisionDeadline: { lt: now } },
            select: { id: true },
          });
          for (const proposal of proposals) await dispatcher.expireProposal(proposal.id);

          const requests = await app.prisma.rideRequest.findMany({
            where: { state: { in: ['SEARCHING', 'OFFERED'] }, validUntil: { lt: now } },
            select: { id: true },
          });
          for (const request of requests) await dispatcher.expireRequest(request.id);
        } catch (err) {
          app.log.warn({ err }, 'expiry sweep failed');
        }
      }),
    );

    jobs.push(
      cron.schedule('*/2 * * * *', async () => {
        try {
          const cutoff = new Date(Date.now() - 30 * 60 * 1000);
          const stale = await app.prisma.rideOffer.findMany({
            where: {
              state: { in: ['ACTIVE', 'PARTIALLY_FILLED'] },
              departTime: { lt: cutoff },
            },
            select: { id: true },
          });
          for (const offer of stale) {
            await app.prisma.rideOffer.update({
              where: { id: offer.id },
              data: { state: 'EXPIRED', accepting: false },
            });
            index.removeOffer(offer.id);
            await dispatcher.withdrawProposalsForOffer(offer.id, 'offer_expired');
          }
        } catch (err) {
          app.log.warn({ err }, 'offer expiry sweep failed');
        }
      }),
    );
  }

  app.addHook('onClose', async () => {
    for (const job of jobs) job.stop();
    await dispatcher.shutdown();
  });

  return app;
}
