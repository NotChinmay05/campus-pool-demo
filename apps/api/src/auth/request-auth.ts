import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AuthService } from './service.js';
import { AuthError, type UserRecord } from './types.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: UserRecord;
    authSessionId?: string;
    authAdmin?: UserRecord;
  }
}

export interface UserTokenPayload {
  sub: string;
  sid: string;
  role: 'user';
}

export interface AdminTokenPayload {
  sub: string;
  role: 'admin';
  aud: 'campus-pool-admin';
}

function bearerToken(request: FastifyRequest): string {
  const header = request.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new AuthError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  }
  return header.slice('Bearer '.length).trim();
}

function verify<T extends object>(app: FastifyInstance, request: FastifyRequest): T {
  try {
    return app.jwt.verify<T>(bearerToken(request));
  } catch {
    throw new AuthError(401, 'UNAUTHENTICATED', 'Your session is invalid or expired.');
  }
}

export function getRequestUser(request: FastifyRequest): UserRecord {
  if (!request.authUser) {
    throw new AuthError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  }
  return request.authUser;
}

export function getRequestSessionId(request: FastifyRequest): string {
  if (!request.authSessionId) {
    throw new AuthError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  }
  return request.authSessionId;
}

export function getRequestAdmin(request: FastifyRequest): UserRecord {
  if (!request.authAdmin) {
    throw new AuthError(403, 'FORBIDDEN', 'Administrator access is required.');
  }
  return request.authAdmin;
}

export function userAuth(service: AuthService) {
  return async (request: FastifyRequest): Promise<void> => {
    const payload = verify<UserTokenPayload>(request.server, request);
    if (payload.role !== 'user' || !payload.sub || !payload.sid) {
      throw new AuthError(401, 'UNAUTHENTICATED', 'Your session is invalid or expired.');
    }
    const user = await service.getActiveUser(payload.sub);
    await service.getValidSession(payload.sub, payload.sid);
    request.authUser = user;
    request.authSessionId = payload.sid;
  };
}

export function adminAuth(service: AuthService) {
  return async (request: FastifyRequest): Promise<void> => {
    const payload = verify<AdminTokenPayload>(request.server, request);
    if (payload.role !== 'admin' || !payload.sub || payload.aud !== 'campus-pool-admin') {
      throw new AuthError(403, 'FORBIDDEN', 'Administrator access is required.');
    }
    const user = await service.getActiveUser(payload.sub);
    if (!user.isAdmin) {
      throw new AuthError(403, 'FORBIDDEN', 'Administrator access is required.');
    }
    request.authAdmin = user;
  };
}
