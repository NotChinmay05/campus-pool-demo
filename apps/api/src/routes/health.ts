import type { HealthResponse } from '@campus-pool/shared';
import type { FastifyPluginAsync } from 'fastify';

export interface HealthDependencies {
  checkDatabase: () => Promise<boolean>;
  checkRouting: () => Promise<boolean>;
}

/**
 * Real status of the API, database and routing engine. The mobile status chip
 * and the admin shell both read this endpoint.
 */
export const healthRoutes: FastifyPluginAsync<{ deps: HealthDependencies }> = async (
  app,
  { deps },
) => {
  app.get('/health', async (request): Promise<HealthResponse> => {
    const [databaseOk, routingOk] = await Promise.all([
      deps.checkDatabase(),
      deps.checkRouting(),
    ]);

    const database = databaseOk ? 'ok' : 'down';
    const routing = routingOk ? 'ok' : 'down';
    const status = databaseOk && routingOk ? 'ok' : 'degraded';

    if (status === 'degraded') {
      request.log.warn({ database, routing }, 'health check degraded');
    }

    return {
      status,
      checks: { api: 'ok', database, routing },
      timestamp: new Date().toISOString(),
    };
  });
};
