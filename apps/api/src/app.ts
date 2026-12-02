import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { healthRoutes } from './routes/health.js';

export interface AppDependencies {
  checkDatabase: () => Promise<boolean>;
  checkRouting: () => Promise<boolean>;
  corsOrigins: string[];
  logger?: boolean;
  /** Built admin console (apps/admin/dist). Omitted in unit tests. */
  adminDistDir?: string;
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? false,
    requestIdHeader: 'x-request-id',
    genReqId: () => randomUUID(),
  });

  await app.register(cors, { origin: deps.corsOrigins });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error({ err: error }, 'unhandled request error');
    }
    reply.status(statusCode).send({
      error: {
        code: error.code ?? (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
        message: statusCode >= 500 ? 'Internal server error' : error.message,
        requestId: request.id,
      },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found`,
        requestId: request.id,
      },
    });
  });

  await app.register(healthRoutes, { deps });

  if (deps.adminDistDir && existsSync(deps.adminDistDir)) {
    await app.register(fastifyStatic, {
      root: deps.adminDistDir,
      prefix: '/admin/',
      decorateReply: false,
    });
    app.get('/admin', async (_request, reply) => reply.redirect('/admin/', 302));
  } else if (deps.adminDistDir) {
    app.log.warn(
      { adminDistDir: deps.adminDistDir },
      'admin console build not found; run npm run build:admin to serve /admin',
    );
  }

  return app;
}
