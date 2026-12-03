import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { compare as bcryptCompare, hash as bcryptHash } from 'bcryptjs';
import type { OtpChannel } from '@campus-pool/shared';

const OTP_MODULUS = 1_000_000;
const BCRYPT_ROUNDS = 10;

/** Six-digit numeric OTP, zero-padded, generated with a CSPRNG. */
export function generateOtp(): string {
  return randomInt(0, OTP_MODULUS).toString().padStart(6, '0');
}

/**
 * OTPs are stored as a keyed hash (never plaintext). The channel and target are
 * part of the input so a hash cannot be replayed against another challenge.
 */
export function hashOtp(
  secret: string,
  channel: OtpChannel,
  target: string,
  code: string,
): string {
  return createHmac('sha256', secret).update(`${channel}:${target}:${code}`).digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function hashesMatch(expectedHex: string, candidateHex: string): boolean {
  const expected = Buffer.from(expectedHex, 'hex');
  const candidate = Buffer.from(candidateHex, 'hex');
  if (expected.length !== candidate.length || expected.length === 0) return false;
  return timingSafeEqual(expected, candidate);
}

/** Random 256-bit refresh token, URL-safe for JSON transport. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Refresh tokens are stored as a keyed hash; a database leak alone cannot be
 * replayed without the server-side secret.
 */
export function hashRefreshToken(secret: string, token: string): string {
  return createHmac('sha256', secret).update(token).digest('hex');
}

export function hashPassword(password: string): Promise<string> {
  return bcryptHash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcryptCompare(password, passwordHash);
}
