import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { profileSchema, updateProfileSchema } from '@campus-pool/shared';
import { getRequestUser, userAuth } from '../auth/request-auth.js';
import { toProfile, type AuthService } from '../auth/service.js';

export interface MeRouteDependencies {
  service: AuthService;
}

export const meRoutes: FastifyPluginAsyncZod<{ deps: MeRouteDependencies }> = async (
  app,
  { deps },
) => {
  const requireUser = userAuth(deps.service);

  app.get(
    '/v1/me',
    {
      preHandler: requireUser,
      schema: { response: { 200: profileSchema } },
    },
    async (request) => toProfile(getRequestUser(request)),
  );

  app.patch(
    '/v1/me',
    {
      preHandler: requireUser,
      schema: {
        body: updateProfileSchema,
        response: { 200: profileSchema },
      },
    },
    async (request) => {
      const user = await deps.service.updateProfile(getRequestUser(request).id, {
        ...(request.body.name !== undefined ? { name: request.body.name } : {}),
        ...(request.body.gender !== undefined ? { gender: request.body.gender } : {}),
        ...(request.body.department !== undefined
          ? { department: request.body.department }
          : {}),
      });
      return toProfile(user);
    },
  );
};
