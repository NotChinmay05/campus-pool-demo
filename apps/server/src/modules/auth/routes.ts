import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  EmailOtpRequestSchema,
  VerifyEmailRequestSchema,
  PhoneOtpRequestSchema,
  VerifyPhoneRequestSchema,
  RefreshRequestSchema,
  LogoutRequestSchema,
  OtpChallengeResponseSchema,
  VerifyEmailResponseSchema,
  AuthTokensSchema,
  DeviceInfoSchema,
  IdParamSchema,
} from '@campus-pool/shared';
import { env } from '../../config.js';
import { badRequest, conflict, unauthenticated } from '../../services/errors.js';
import { createOtp, verifyOtp } from '../../services/otp.js';
import {
  signUserAccessToken,
  signSignupToken,
  verifySignupToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
} from '../../services/tokens.js';
import { toUserSummary } from '../../services/serializers.js';
import { getOrCreateUserWallet } from '../../services/ledger.js';

const authRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/auth/email/otp',
    { schema: { body: EmailOtpRequestSchema } },
    async (request, reply) => {
      const email = request.body.email.toLowerCase().trim();
      if (env.collegeEmailDomain && !email.endsWith(`@${env.collegeEmailDomain}`)) {
        throw badRequest(`Use your college email (@${env.collegeEmailDomain})`);
      }
      const challenge = await createOtp(app.prisma, 'email', email, 'email_signup');
      return reply.send(
        OtpChallengeResponseSchema.parse({
          challenge_id: challenge.challengeId,
          expires_at: challenge.expiresAt.toISOString(),
          dev_code: challenge.devCode,
        }),
      );
    },
  );

  r.post(
    '/auth/email/verify',
    { schema: { body: VerifyEmailRequestSchema } },
    async (request) => {
      const result = await verifyOtp(app.prisma, request.body.challenge_id, request.body.code);
      if (result.purpose !== 'email_signup') throw badRequest('Wrong code purpose');
      return VerifyEmailResponseSchema.parse({
        signup_token: signSignupToken(app, result.target),
        email: result.target,
      });
    },
  );

  r.post(
    '/auth/phone/otp',
    { schema: { body: PhoneOtpRequestSchema } },
    async (request) => {
      const phone = request.body.phone.trim();
      let email: string | undefined;
      if (request.body.signup_token) {
        email = verifySignupToken(app, request.body.signup_token).email;
      } else {
        const existing = await app.prisma.user.findUnique({ where: { phone } });
        if (!existing) throw badRequest('Sign up with your college email first');
        email = existing.collegeEmail;
      }
      const challenge = await createOtp(app.prisma, 'phone', phone, 'phone_auth', { email });
      return OtpChallengeResponseSchema.parse({
        challenge_id: challenge.challengeId,
        expires_at: challenge.expiresAt.toISOString(),
        dev_code: challenge.devCode,
      });
    },
  );

  r.post(
    '/auth/phone/verify',
    { schema: { body: VerifyPhoneRequestSchema } },
    async (request) => {
      const result = await verifyOtp(app.prisma, request.body.challenge_id, request.body.code);
      if (result.purpose !== 'phone_auth') throw badRequest('Wrong code purpose');
      const phone = result.target;
      const email = (result.meta.email as string | undefined)?.toLowerCase();
      if (!email) throw badRequest('Email sign-up step is missing');

      const [byEmail, byPhone] = await Promise.all([
        app.prisma.user.findUnique({ where: { collegeEmail: email } }),
        app.prisma.user.findUnique({ where: { phone } }),
      ]);
      if (byEmail && byPhone && byEmail.id !== byPhone.id) {
        throw conflict('This phone number is already linked to another account');
      }

      let user = byEmail ?? byPhone;
      let isNewUser = false;
      if (!user) {
        const registry = await app.prisma.collegeRegistry.findFirst({ where: { email } });
        user = await app.prisma.user.create({
          data: {
            collegeEmail: email,
            phone,
            displayName: registry?.name ?? email.split('@')[0] ?? 'Student',
            rollNo: registry?.rollNo,
            department: registry?.department,
            status: 'PHONE_VERIFIED',
            verificationTier: 'NONE',
            emailVerified: true,
            phoneVerified: true,
            consents: {
              location_during_rides: true,
              contact_for_sharing: false,
              marketing: false,
              terms_accepted: true,
              safety_code_accepted: true,
            },
          },
        });
        await getOrCreateUserWallet(app.prisma, user.id, user.displayName);
        isNewUser = true;
      } else {
        user = await app.prisma.user.update({
          where: { id: user.id },
          data: { phone, phoneVerified: true, emailVerified: true, lastActive: new Date() },
        });
      }

      const accessToken = signUserAccessToken(app, user);
      const refreshToken = await issueRefreshToken(
        app.prisma,
        user.id,
        (request.body.device_info ?? {}) as Record<string, unknown>,
      );
      return AuthTokensSchema.parse({
        access_token: accessToken,
        refresh_token: refreshToken,
        user: toUserSummary(user),
        is_new_user: isNewUser,
      });
    },
  );

  r.post(
    '/auth/refresh',
    { schema: { body: RefreshRequestSchema } },
    async (request) => {
      const rotated = await rotateRefreshToken(app.prisma, request.body.refresh_token);
      const user = await app.prisma.user.findUnique({
        where: { id: rotated.userId },
        include: { riderProfile: true },
      });
      if (!user) throw unauthenticated('Account not found');
      return AuthTokensSchema.parse({
        access_token: signUserAccessToken(app, user),
        refresh_token: rotated.refreshToken,
        user: toUserSummary(user, { riderProfile: user.riderProfile }),
      });
    },
  );

  r.post(
    '/auth/logout',
    { schema: { body: LogoutRequestSchema } },
    async (request, reply) => {
      if (request.body.refresh_token) {
        await revokeRefreshToken(app.prisma, request.body.refresh_token);
      }
      return reply.status(204).send();
    },
  );

  r.post(
    '/auth/device/register',
    { preHandler: [app.authenticate], schema: { body: DeviceInfoSchema } },
    async (request) => {
      const auth = request.authUser!;
      if (request.body.push_token) {
        const latest = await app.prisma.refreshToken.findFirst({
          where: { userId: auth.id, revokedAt: null },
          orderBy: { createdAt: 'desc' },
        });
        if (latest) {
          await app.prisma.refreshToken.update({
            where: { id: latest.id },
            data: { deviceInfo: { ...(latest.deviceInfo as object), ...request.body, push_token: request.body.push_token } },
          });
        }
      }
      return { registered: true };
    },
  );

  r.get('/auth/sessions', { preHandler: [app.authenticate] }, async (request) => {
    const auth = request.authUser!;
    const sessions = await app.prisma.refreshToken.findMany({
      where: { userId: auth.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, deviceInfo: true, createdAt: true, expiresAt: true },
    });
    return {
      sessions: sessions.map((s) => ({
        id: s.id,
        device_info: s.deviceInfo,
        created_at: s.createdAt.toISOString(),
        expires_at: s.expiresAt.toISOString(),
      })),
    };
  });

  r.delete(
    '/auth/sessions/:id',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request, reply) => {
      const auth = request.authUser!;
      await app.prisma.refreshToken.updateMany({
        where: { id: request.params.id, userId: auth.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return reply.status(204).send();
    },
  );
};

export default authRoutes;
