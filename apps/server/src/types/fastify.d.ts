import type { PrismaClient } from '@prisma/client';
import type { Server as SocketServer } from 'socket.io';
import type { ConfigService } from '../services/configService.js';
import type { RouteIndex } from '../matching/invertedIndex.js';
import type { Dispatcher } from '../matching/dispatcher.js';
import '@fastify/multipart';

export interface AccessClaims {
  sub: string;
  kind: 'user' | 'admin';
  role?: string;
  email?: string;
  name?: string;
}

export interface AdminClaims {
  sub: string;
  kind: 'admin';
  role: string;
  email: string;
  name: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    io: SocketServer;
    configService: ConfigService;
    routeIndex: RouteIndex;
    dispatcher: Dispatcher;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (roles: string[]) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }

  interface FastifyRequest {
    authUser?: { id: string; kind: 'user' | 'admin'; role?: string; email?: string; name?: string };
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AccessClaims;
    user: AccessClaims;
  }
}
