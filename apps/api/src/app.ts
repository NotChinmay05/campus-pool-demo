import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { AuthService } from './auth/service.js';
import { AppError } from './errors.js';
import type { PlacesService } from './modules/places/service.js';
import type { RoutingProvider } from './providers/routing.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { meRoutes } from './routes/me.js';
import { placesRoutes } from './routes/places.js';
import { routePreviewRoutes } from './routes/routes.js';

export interface AuthAppDependencies {
  service: AuthService;
  accessSecret: string;
  accessTokenTtlSeconds?: number;
  adminAccessTokenTtlSeconds?: number;
  otpRateLimitMax?: number;
  adminLoginRateLimitMax?: number;
}

export interface AppDependencies {
  checkDatabase: () => Promise<boolean>;
  checkRouting: () => Promise<boolean>;
  corsOrigins: string[];
  logger?: boolean;
  /** Built admin console (apps/admin/dist). Omitted in unit tests. */
  adminDistDir?: string;
  /** Auth routes and plugins are registered only when provided. */
  auth?: AuthAppDependencies;
  /** Place search/snap endpoints; registered only together with auth. */
  places?: { service: PlacesService };
  /** Route preview endpoint; registered only together with auth. */
  routingPreview?: { provider: RoutingProvider };
}

const DEFAULT_ACCESS_TTL_S = 15 * 60;
const DEFAULT_ADMIN_ACCESS_TTL_S = 8 * 60 * 60;
const DEFAULT_OTP_RATE_LIMIT = 10;
const DEFAULT_ADMIN_LOGIN_RATE_LIMIT = 10;

class RateLimitExceeded extends Error {
  readonly statusCode = 429;
  readonly code = 'RATE_LIMITED';
  readonly details: { retryAfterSeconds: number };

  constructor(retryAfterSeconds: number) {
    super(`Too many requests. Try again in ${retryAfterSeconds}s.`);
    this.name = 'RateLimitExceeded';
    this.details = { retryAfterSeconds };
  }
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? false,
    requestIdHeader: 'x-request-id',
    genReqId: () => randomUUID(),
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, { origin: deps.corsOrigins });

  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      new RateLimitExceeded(Math.ceil(context.ttl / 1_000)),
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error({ err: error }, 'unhandled request error');
    }

    const appError = error instanceof AppError ? error : undefined;
    const validationFailed = Array.isArray(error.validation);
    const code = validationFailed
      ? 'VALIDATION_ERROR'
      : (appError?.code ?? error.code ?? (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'));
    const message = validationFailed
      ? 'Request validation failed'
      : appError
        ? appError.message
        : statusCode >= 500
          ? 'Internal server error'
          : error.message;
    const errorWithDetails = error as FastifyError & { details?: unknown };
    const details = validationFailed
      ? error.validation
      : appError
        ? appError.details
        : statusCode < 500
          ? errorWithDetails.details
          : undefined;

    reply.status(statusCode).send({
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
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

  if (deps.auth) {
    const auth = deps.auth;
    const accessTokenTtlSeconds = auth.accessTokenTtlSeconds ?? DEFAULT_ACCESS_TTL_S;
    const adminAccessTokenTtlSeconds =
      auth.adminAccessTokenTtlSeconds ?? DEFAULT_ADMIN_ACCESS_TTL_S;
    const otpRateLimitMax = auth.otpRateLimitMax ?? DEFAULT_OTP_RATE_LIMIT;
    const adminLoginRateLimitMax = auth.adminLoginRateLimitMax ?? DEFAULT_ADMIN_LOGIN_RATE_LIMIT;

    await app.register(jwt, { secret: auth.accessSecret });
    await app.register(authRoutes, {
      deps: { service: auth.service, accessTokenTtlSeconds, otpRateLimitMax },
    });
    await app.register(meRoutes, { deps: { service: auth.service } });
    await app.register(adminRoutes, {
      deps: { service: auth.service, adminAccessTokenTtlSeconds, adminLoginRateLimitMax },
    });

    if (deps.places) {
      await app.register(placesRoutes, {
        deps: { service: deps.places.service, authService: auth.service },
      });
    }
    if (deps.routingPreview) {
      await app.register(routePreviewRoutes, {
        deps: { provider: deps.routingPreview.provider, authService: auth.service },
      });
    }
  }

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
