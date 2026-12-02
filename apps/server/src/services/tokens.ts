import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient, User } from '@prisma/client';
import { env } from '../config.js';
import { unauthenticated } from './errors.js';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

export function signUserAccessToken(app: FastifyInstance, user: Pick<User, 'id' | 'collegeEmail' | 'displayName'>): string {
  return app.jwt.sign(
    { sub: user.id, kind: 'user', email: user.collegeEmail, name: user.displayName },
    { expiresIn: env.accessTtl },
  );
}

export function signAdminAccessToken(
  app: FastifyInstance,
  admin: { id: string; email: string; name: string; role: string },
): string {
  return app.jwt.sign(
    { sub: admin.id, kind: 'admin', role: admin.role, email: admin.email, name: admin.name },
    { expiresIn: '8h' },
  );
}

export function signSignupToken(app: FastifyInstance, email: string): string {
  return app.jwt.sign({ sub: email, kind: 'user', email }, { expiresIn: '30m' });
}

export function verifySignupToken(app: FastifyInstance, token: string): { email: string } {
  try {
    const payload = app.jwt.verify<{ sub: string; email?: string; kind?: string }>(token);
    return { email: payload.email ?? payload.sub };
  } catch {
    throw unauthenticated('Invalid or expired sign-up token');
  }
}

export async function issueRefreshToken(
  prisma: PrismaClient,
  userId: string,
  deviceInfo: Record<string, unknown> = {},
): Promise<string> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + env.refreshTtlDays * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: { userId, tokenHash: sha256(token), deviceInfo: deviceInfo as object, expiresAt },
  });
  return token;
}

export async function rotateRefreshToken(
  prisma: PrismaClient,
  rawToken: string,
  deviceInfo: Record<string, unknown> = {},
): Promise<{ userId: string; refreshToken: string }> {
  const tokenHash = sha256(rawToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing || existing.revokedAt || existing.expiresAt < new Date()) {
    throw unauthenticated('Invalid refresh token');
  }
  await prisma.refreshToken.update({ where: { id: existing.id }, data: { revokedAt: new Date() } });
  const refreshToken = await issueRefreshToken(prisma, existing.userId, deviceInfo);
  return { userId: existing.userId, refreshToken };
}

export async function revokeRefreshToken(prisma: PrismaClient, rawToken: string): Promise<void> {
  const tokenHash = sha256(rawToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
