import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  adminLoginResponseSchema,
  authSessionSchema,
  type AuthSession,
} from '@campus-pool/shared';
import { hashPassword } from '../src/auth/crypto.js';
import { AuthService } from '../src/auth/service.js';
import type { EmailOtpMessage, Mailer } from '../src/auth/types.js';
import { buildApp } from '../src/app.js';
import { MemoryAuthStore } from './support/memory-store.js';

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

interface TestContext {
  app: FastifyInstance;
  store: MemoryAuthStore;
  emails: EmailOtpMessage[];
  advanceSeconds: (seconds: number) => void;
}

async function makeApp(options?: { rateLimitMax?: number; devOtpEcho?: boolean }): Promise<TestContext> {
  let now = new Date('2026-12-03T10:00:00.000Z');
  const store = new MemoryAuthStore();
  const emails: EmailOtpMessage[] = [];
  const mailer: Mailer = {
    async sendEmailOtp(message) {
      emails.push(message);
      return { previewUrl: 'https://ethereal.example/preview' };
    },
  };
  const service = new AuthService({
    store,
    mailer,
    config: {
      allowedEmailDomains: ['college.edu'],
      hashingSecret: 'test-hashing-secret-at-least-32-chars',
      refreshHashingSecret: 'test-refresh-secret-at-least-32-chars',
      devOtpEcho: options?.devOtpEcho ?? true,
      emailOtpTtlSeconds: 600,
      phoneOtpTtlSeconds: 600,
      maxOtpAttempts: 5,
      resendCooldownSeconds: 30,
      maxOtpPerHour: 5,
      refreshTtlSeconds: 3_600,
    },
    clock: () => new Date(now),
    log: () => undefined,
  });

  const app = await buildApp({
    checkDatabase: async () => true,
    checkRouting: async () => true,
    corsOrigins: ['http://localhost:5173'],
    auth: {
      service,
      accessSecret: 'test-access-secret-at-least-32-characters',
      accessTokenTtlSeconds: 900,
      adminAccessTokenTtlSeconds: 3_600,
      otpRateLimitMax: options?.rateLimitMax ?? 50,
      adminLoginRateLimitMax: 50,
    },
  });
  apps.push(app);

  return {
    app,
    store,
    emails,
    advanceSeconds: (seconds) => {
      now = new Date(now.getTime() + seconds * 1_000);
    },
  };
}

async function seedAdmin(store: MemoryAuthStore): Promise<void> {
  const user = await store.createUser('admin@college.edu');
  user.isAdmin = true;
  user.passwordHash = await hashPassword('admin-password');
  user.emailVerifiedAt = new Date('2026-12-01T00:00:00.000Z');
}

async function requestEmailOtp(
  app: FastifyInstance,
  email: string,
): Promise<{ statusCode: number; body: { devCode?: string; error?: { code: string } } }> {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/email/otp',
    payload: { email },
  });
  return { statusCode: response.statusCode, body: response.json() };
}

async function signIn(app: FastifyInstance, email = 'student@college.edu'): Promise<AuthSession> {
  const otp = await requestEmailOtp(app, email);
  expect(otp.statusCode).toBe(200);
  expect(otp.body.devCode).toMatch(/^\d{6}$/);

  const verify = await app.inject({
    method: 'POST',
    url: '/v1/auth/email/verify',
    payload: { email, code: otp.body.devCode },
  });
  expect(verify.statusCode).toBe(200);
  return authSessionSchema.parse(verify.json());
}

function bearer(session: AuthSession): Record<string, string> {
  return { authorization: `Bearer ${session.accessToken}` };
}

describe('email OTP', () => {
  it('rejects a non-college email domain with a clear code', async () => {
    const { app } = await makeApp();
    const response = await requestEmailOtp(app, 'someone@gmail.com');
    expect(response.statusCode).toBe(403);
    expect(response.body.error?.code).toBe('EMAIL_DOMAIN_NOT_ALLOWED');
  });

  it('signs in, marks the email verified and serves GET /me', async () => {
    const { app } = await makeApp();
    const session = await signIn(app);
    expect(session.user.email).toBe('student@college.edu');
    expect(session.user.emailVerified).toBe(true);

    const me = await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(session) });
    expect(me.statusCode).toBe(200);
    expect(me.json().id).toBe(session.user.id);
  });

  it('enforces the 30 s resend cooldown', async () => {
    const { app, advanceSeconds } = await makeApp();
    expect((await requestEmailOtp(app, 'student@college.edu')).statusCode).toBe(200);

    const immediate = await requestEmailOtp(app, 'student@college.edu');
    expect(immediate.statusCode).toBe(429);
    expect(immediate.body.error?.code).toBe('OTP_COOLDOWN');

    advanceSeconds(31);
    expect((await requestEmailOtp(app, 'student@college.edu')).statusCode).toBe(200);
  });

  it('rejects an expired code', async () => {
    const { app, advanceSeconds } = await makeApp();
    const otp = await requestEmailOtp(app, 'student@college.edu');
    advanceSeconds(601);

    const verify = await app.inject({
      method: 'POST',
      url: '/v1/auth/email/verify',
      payload: { email: 'student@college.edu', code: otp.body.devCode },
    });
    expect(verify.statusCode).toBe(400);
    expect(verify.json().error.code).toBe('OTP_EXPIRED');
  });

  it('locks the challenge after five incorrect attempts', async () => {
    const { app } = await makeApp();
    const otp = await requestEmailOtp(app, 'student@college.edu');
    const wrong = otp.body.devCode === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/auth/email/verify',
        payload: { email: 'student@college.edu', code: wrong },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('OTP_INVALID');
      expect(response.json().error.details.attemptsRemaining).toBe(5 - attempt);
    }

    const fifth = await app.inject({
      method: 'POST',
      url: '/v1/auth/email/verify',
      payload: { email: 'student@college.edu', code: wrong },
    });
    expect(fifth.statusCode).toBe(429);
    expect(fifth.json().error.code).toBe('OTP_LOCKED');

    const correct = await app.inject({
      method: 'POST',
      url: '/v1/auth/email/verify',
      payload: { email: 'student@college.edu', code: otp.body.devCode },
    });
    expect(correct.statusCode).toBe(429);
    expect(correct.json().error.code).toBe('OTP_LOCKED');
  });
});

describe('phone OTP', () => {
  it('requires a session, normalizes the number and marks it verified', async () => {
    const { app } = await makeApp();
    const session = await signIn(app);

    const unauthenticated = await app.inject({
      method: 'POST',
      url: '/v1/auth/phone/otp',
      payload: { phone: '+91 98765 43210' },
    });
    expect(unauthenticated.statusCode).toBe(401);

    const otp = await app.inject({
      method: 'POST',
      url: '/v1/auth/phone/otp',
      headers: bearer(session),
      payload: { phone: '+91 98765 43210' },
    });
    expect(otp.statusCode).toBe(200);
    expect(otp.json().devCode).toMatch(/^\d{6}$/);

    const verify = await app.inject({
      method: 'POST',
      url: '/v1/auth/phone/verify',
      headers: bearer(session),
      payload: { phone: '+91 98765 43210', code: otp.json().devCode },
    });
    expect(verify.statusCode).toBe(200);
    expect(verify.json().phone).toBe('+919876543210');
    expect(verify.json().phoneVerified).toBe(true);
  });
});

describe('refresh tokens', () => {
  it('rotates on every use and revokes the family when an old token is reused', async () => {
    const { app } = await makeApp();
    const session = await signIn(app);

    const firstRefresh = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(firstRefresh.statusCode).toBe(200);
    const rotated = authSessionSchema.parse(firstRefresh.json());
    expect(rotated.refreshToken).not.toBe(session.refreshToken);

    const reuse = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json().error.code).toBe('REFRESH_REUSED');

    // Reuse revokes the whole family, including the freshly rotated token.
    const familyRevoked = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: rotated.refreshToken },
    });
    expect(familyRevoked.statusCode).toBe(401);

    // The original access token no longer works because its session was revoked.
    const me = await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(session) });
    expect(me.statusCode).toBe(401);
  });

  it('logout revokes the current access token immediately', async () => {
    const { app } = await makeApp();
    const session = await signIn(app);

    const logout = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: bearer(session),
    });
    expect(logout.statusCode).toBe(200);

    const me = await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(session) });
    expect(me.statusCode).toBe(401);
  });
});

describe('rate limiting', () => {
  it('limits OTP requests per IP', async () => {
    const { app } = await makeApp({ rateLimitMax: 2 });

    expect((await requestEmailOtp(app, 'one@college.edu')).statusCode).toBe(200);
    expect((await requestEmailOtp(app, 'two@college.edu')).statusCode).toBe(200);
    const limited = await requestEmailOtp(app, 'three@college.edu');
    expect(limited.statusCode).toBe(429);
    expect(limited.body.error?.code).toBe('RATE_LIMITED');
  });
});

describe('profile and authorization', () => {
  it('updates name, gender and department', async () => {
    const { app } = await makeApp();
    const session = await signIn(app);

    const patch = await app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(session),
      payload: { name: 'Asha Rao', gender: 'FEMALE', department: 'Computer Science' },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({
      name: 'Asha Rao',
      gender: 'FEMALE',
      department: 'Computer Science',
    });
  });

  it('rejects unauthenticated access and non-admin access to admin routes', async () => {
    const { app, store } = await makeApp();
    await seedAdmin(store);
    const session = await signIn(app);

    const anonymous = await app.inject({ method: 'GET', url: '/v1/me' });
    expect(anonymous.statusCode).toBe(401);

    const asUser = await app.inject({
      method: 'GET',
      url: '/v1/admin/users',
      headers: bearer(session),
    });
    expect(asUser.statusCode).toBe(403);
    expect(asUser.json().error.code).toBe('FORBIDDEN');
  });

  it('logs an admin in with a separate admin-audience token and lists users without secrets', async () => {
    const { app, store } = await makeApp();
    await seedAdmin(store);
    await signIn(app);

    const wrong = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/login',
      payload: { email: 'admin@college.edu', password: 'wrong-password' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe('INVALID_CREDENTIALS');

    const login = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/login',
      payload: { email: 'admin@college.edu', password: 'admin-password' },
    });
    expect(login.statusCode).toBe(200);
    const admin = adminLoginResponseSchema.parse(login.json());

    const users = await app.inject({
      method: 'GET',
      url: '/v1/admin/users',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(users.statusCode).toBe(200);
    const list = users.json().users as Array<Record<string, unknown>>;
    expect(list.length).toBeGreaterThanOrEqual(2);
    for (const user of list) {
      expect(user).not.toHaveProperty('passwordHash');
      expect(user).not.toHaveProperty('password_hash');
    }
  });
});
