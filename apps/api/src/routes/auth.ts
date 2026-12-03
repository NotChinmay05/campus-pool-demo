import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  authSessionSchema,
  emailOtpRequestSchema,
  emailOtpVerifySchema,
  logoutResponseSchema,
  otpRequestResponseSchema,
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
  profileSchema,
  refreshRequestSchema,
} from '@campus-pool/shared';
import {
  getRequestSessionId,
  getRequestUser,
  userAuth,
} from '../auth/request-auth.js';
import { toProfile, type AuthService, type IssuedSession } from '../auth/service.js';

export interface AuthRouteDependencies {
  service: AuthService;
  accessTokenTtlSeconds: number;
  otpRateLimitMax: number;
}

function deviceInfo(request: { headers: Record<string, unknown> }): string | null {
  const agent = request.headers['user-agent'];
  return typeof agent === 'string' ? agent.slice(0, 200) : null;
}

export const authRoutes: FastifyPluginAsyncZod<{ deps: AuthRouteDependencies }> = async (
  app,
  { deps },
) => {
  const requireUser = userAuth(deps.service);

  const sessionResponse = (issued: IssuedSession) => ({
    accessToken: app.jwt.sign(
      { sub: issued.user.id, sid: issued.session.id, role: 'user' },
      { expiresIn: deps.accessTokenTtlSeconds },
    ),
    refreshToken: issued.refreshToken,
    accessExpiresInS: deps.accessTokenTtlSeconds,
    user: toProfile(issued.user),
  });

  app.post(
    '/v1/auth/email/otp',
    {
      schema: {
        body: emailOtpRequestSchema,
        response: { 200: otpRequestResponseSchema },
      },
      config: { rateLimit: { max: deps.otpRateLimitMax, timeWindow: '1 minute' } },
    },
    async (request) => {
      const result = await deps.service.requestEmailOtp(request.body.email);
      return { ok: true as const, ...result };
    },
  );

  app.post(
    '/v1/auth/email/verify',
    {
      schema: {
        body: emailOtpVerifySchema,
        response: { 200: authSessionSchema },
      },
      config: { rateLimit: { max: deps.otpRateLimitMax, timeWindow: '1 minute' } },
    },
    async (request) => {
      const issued = await deps.service.verifyEmailOtp(
        request.body.email,
        request.body.code,
        deviceInfo(request),
      );
      return sessionResponse(issued);
    },
  );

  app.post(
    '/v1/auth/phone/otp',
    {
      preHandler: requireUser,
      schema: {
        body: phoneOtpRequestSchema,
        response: { 200: otpRequestResponseSchema },
      },
      config: { rateLimit: { max: deps.otpRateLimitMax, timeWindow: '1 minute' } },
    },
    async (request) => {
      const result = await deps.service.requestPhoneOtp(
        getRequestUser(request).id,
        request.body.phone,
      );
      return { ok: true as const, ...result };
    },
  );

  app.post(
    '/v1/auth/phone/verify',
    {
      preHandler: requireUser,
      schema: {
        body: phoneOtpVerifySchema,
        response: { 200: profileSchema },
      },
      config: { rateLimit: { max: deps.otpRateLimitMax, timeWindow: '1 minute' } },
    },
    async (request) => {
      const user = await deps.service.verifyPhoneOtp(
        getRequestUser(request).id,
        request.body.phone,
        request.body.code,
      );
      return toProfile(user);
    },
  );

  app.post(
    '/v1/auth/refresh',
    {
      schema: {
        body: refreshRequestSchema,
        response: { 200: authSessionSchema },
      },
      config: { rateLimit: { max: deps.otpRateLimitMax * 3, timeWindow: '1 minute' } },
    },
    async (request) => {
      const issued = await deps.service.rotateRefreshToken(request.body.refreshToken);
      return sessionResponse(issued);
    },
  );

  app.post(
    '/v1/auth/logout',
    {
      preHandler: requireUser,
      schema: { response: { 200: logoutResponseSchema } },
    },
    async (request) => {
      await deps.service.logout(getRequestSessionId(request));
      return { ok: true as const };
    },
  );
};
