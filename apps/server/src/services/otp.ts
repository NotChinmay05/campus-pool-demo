import { randomInt } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { env } from '../config.js';
import { badRequest } from './errors.js';
import { sha256 } from './tokens.js';

export interface CreatedChallenge {
  challengeId: string;
  expiresAt: Date;
  devCode?: string;
}

export async function createOtp(
  prisma: PrismaClient,
  channel: 'email' | 'phone',
  target: string,
  purpose: string,
  meta: Record<string, unknown> = {},
): Promise<CreatedChallenge> {
  const code = String(randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  const challenge = await prisma.otpChallenge.create({
    data: {
      channel,
      target: target.toLowerCase(),
      purpose,
      codeHash: sha256(`${code}:${target.toLowerCase()}:${purpose}`),
      expiresAt,
      meta: meta as object,
    },
  });
  if (env.isDev || env.otpDevMode) {
    // Demo-friendly: OTP is logged and, in development, returned to the client.
    console.log(`[OTP] ${channel} ${target} purpose=${purpose} code=${code}`);
  }
  return {
    challengeId: challenge.id,
    expiresAt,
    devCode: env.isDev || env.otpDevMode ? code : undefined,
  };
}

export async function verifyOtp(
  prisma: PrismaClient,
  challengeId: string,
  code: string,
): Promise<{ target: string; purpose: string; meta: Record<string, unknown> }> {
  const challenge = await prisma.otpChallenge.findUnique({ where: { id: challengeId } });
  if (!challenge || challenge.consumedAt) throw badRequest('Invalid or already used code');
  if (challenge.expiresAt < new Date()) throw badRequest('Code expired; request a new one');
  const expected = sha256(`${code}:${challenge.target}:${challenge.purpose}`);
  if (expected !== challenge.codeHash) throw badRequest('Incorrect code');
  await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { consumedAt: new Date() } });
  return {
    target: challenge.target,
    purpose: challenge.purpose,
    meta: (challenge.meta ?? {}) as Record<string, unknown>,
  };
}
