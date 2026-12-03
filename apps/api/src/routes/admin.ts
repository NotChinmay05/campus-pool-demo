import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  adminLoginRequestSchema,
  adminLoginResponseSchema,
  adminUserListResponseSchema,
} from '@campus-pool/shared';
import { adminAuth } from '../auth/request-auth.js';
import { toProfile, type AuthService } from '../auth/service.js';

export interface AdminRouteDependencies {
  service: AuthService;
  adminAccessTokenTtlSeconds: number;
  adminLoginRateLimitMax: number;
}

export const adminRoutes: FastifyPluginAsyncZod<{ deps: AdminRouteDependencies }> = async (
  app,
  { deps },
) => {
  const requireAdmin = adminAuth(deps.service);

  app.post(
    '/v1/admin/auth/login',
    {
      schema: {
        body: adminLoginRequestSchema,
        response: { 200: adminLoginResponseSchema },
      },
      config: { rateLimit: { max: deps.adminLoginRateLimitMax, timeWindow: '1 minute' } },
    },
    async (request) => {
      const admin = await deps.service.loginAdmin(
        request.body.email,
        request.body.password,
      );
      return {
        accessToken: app.jwt.sign(
          { sub: admin.id, role: 'admin', aud: 'campus-pool-admin' },
          { expiresIn: deps.adminAccessTokenTtlSeconds },
        ),
        accessExpiresInS: deps.adminAccessTokenTtlSeconds,
        admin: toProfile(admin),
      };
    },
  );

  app.get(
    '/v1/admin/users',
    {
      preHandler: requireAdmin,
      schema: { response: { 200: adminUserListResponseSchema } },
    },
    async () => {
      const users = await deps.service.listUsers();
      return { users: users.map(toProfile) };
    },
  );
};
