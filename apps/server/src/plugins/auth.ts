import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { env } from '../config.js';
import { forbidden, unauthenticated } from '../services/errors.js';

export default fp(async (app) => {
  await app.register(fastifyJwt, { secret: env.accessSecret });

  app.decorate('authenticate', async (request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const payload = await request.jwtVerify<{
        sub: string;
        kind: 'user' | 'admin';
        role?: string;
        email?: string;
        name?: string;
      }>();
      if (payload.kind !== 'user') throw unauthenticated('User token required');
      request.authUser = {
        id: payload.sub,
        kind: payload.kind,
        role: payload.role,
        email: payload.email,
        name: payload.name,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      throw unauthenticated();
    }
  });

  app.decorate('requireAdmin', async (request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const payload = await request.jwtVerify<{
        sub: string;
        kind: 'user' | 'admin';
        role?: string;
        email?: string;
        name?: string;
      }>();
      if (payload.kind !== 'admin') throw forbidden('Admin token required');
      request.authUser = {
        id: payload.sub,
        kind: payload.kind,
        role: payload.role,
        email: payload.email,
        name: payload.name,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      throw unauthenticated('Admin authentication required');
    }
  });

  app.decorate('requireRole', (roles: string[]) => {
    return async (request: FastifyRequest, _reply: FastifyReply) => {
      try {
        const payload = await request.jwtVerify<{
          sub: string;
          kind: 'user' | 'admin';
          role?: string;
          email?: string;
          name?: string;
        }>();
        if (payload.kind !== 'admin') throw forbidden('Admin token required');
        if (payload.role && !roles.includes(payload.role)) throw forbidden('Admin role not permitted');
        request.authUser = {
          id: payload.sub,
          kind: payload.kind,
          role: payload.role,
          email: payload.email,
          name: payload.name,
        };
      } catch (err) {
        if (err instanceof Error && err.name === 'AppError') throw err;
        throw unauthenticated('Admin authentication required');
      }
    };
  });
});
