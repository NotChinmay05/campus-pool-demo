import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  routePreviewRequestSchema,
  routePreviewResponseSchema,
} from '@campus-pool/shared';
import { userAuth } from '../auth/request-auth.js';
import type { AuthService } from '../auth/service.js';
import type { RoutingProvider } from '../providers/routing.js';

export interface RoutePreviewDependencies {
  provider: RoutingProvider;
  authService: AuthService;
}

/** Road route preview between two or more points (APP.md Section 10). */
export const routePreviewRoutes: FastifyPluginAsyncZod<{
  deps: RoutePreviewDependencies;
}> = async (app, { deps }) => {
  const requireUser = userAuth(deps.authService);

  app.post(
    '/v1/routes/preview',
    {
      preHandler: requireUser,
      schema: {
        body: routePreviewRequestSchema,
        response: { 200: routePreviewResponseSchema },
      },
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    },
    async (request) => {
      const route = await deps.provider.route(request.body.waypoints);
      return {
        geometry: route.geometry,
        distanceM: Math.round(route.distanceM),
        durationS: Math.round(route.durationS),
      };
    },
  );
};
