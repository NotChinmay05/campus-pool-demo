import type {
  OtpChallenge as PrismaOtpChallenge,
  PrismaClient,
  Session as PrismaSession,
  User as PrismaUser,
} from '@prisma/client';
import type {
  AuthStore,
  NewOtpChallenge,
  NewSession,
  OtpChallengeRecord,
  ProfilePatch,
  SessionRecord,
  UserRecord,
} from './types.js';

const toUser = (user: PrismaUser): UserRecord => ({
  id: user.id,
  email: user.email,
  emailVerifiedAt: user.emailVerifiedAt,
  phone: user.phone,
  phoneVerifiedAt: user.phoneVerifiedAt,
  name: user.name,
  gender: user.gender,
  department: user.department,
  status: user.status,
  isAdmin: user.isAdmin,
  isDemo: user.isDemo,
  passwordHash: user.passwordHash,
  createdAt: user.createdAt,
});

const toChallenge = (challenge: PrismaOtpChallenge): OtpChallengeRecord => ({
  id: challenge.id,
  channel: challenge.channel,
  target: challenge.target,
  codeHash: challenge.codeHash,
  expiresAt: challenge.expiresAt,
  attempts: challenge.attempts,
  consumedAt: challenge.consumedAt,
  createdAt: challenge.createdAt,
});

const toSession = (session: PrismaSession): SessionRecord => ({
  id: session.id,
  userId: session.userId,
  familyId: session.familyId,
  refreshHash: session.refreshHash,
  expiresAt: session.expiresAt,
  revokedAt: session.revokedAt,
  rotatedFrom: session.rotatedFrom,
  createdAt: session.createdAt,
});

/** Prisma adapter for the auth store. */
export function createPrismaAuthStore(prisma: PrismaClient): AuthStore {
  return {
    async findUserById(id) {
      const user = await prisma.user.findUnique({ where: { id } });
      return user ? toUser(user) : null;
    },
    async findUserByEmail(email) {
      const user = await prisma.user.findUnique({ where: { email } });
      return user ? toUser(user) : null;
    },
    async findUserByPhone(phone) {
      const user = await prisma.user.findUnique({ where: { phone } });
      return user ? toUser(user) : null;
    },
    async createUser(email) {
      const user = await prisma.user.create({ data: { email } });
      return toUser(user);
    },
    async markEmailVerified(userId, at) {
      const user = await prisma.user.update({
        where: { id: userId },
        data: { emailVerifiedAt: at, needsReverify: false },
      });
      return toUser(user);
    },
    async setPhone(userId, phone, at) {
      const user = await prisma.user.update({
        where: { id: userId },
        data: { phone, phoneVerifiedAt: at },
      });
      return toUser(user);
    },
    async updateProfile(userId, patch: ProfilePatch) {
      const user = await prisma.user.update({
        where: { id: userId },
        data: {
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.gender !== undefined ? { gender: patch.gender } : {}),
          ...(patch.department !== undefined ? { department: patch.department } : {}),
        },
      });
      return toUser(user);
    },
    async listUsers() {
      const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
      return users.map(toUser);
    },

    async invalidateActiveChallenges(channel, target, at) {
      await prisma.otpChallenge.updateMany({
        where: { channel, target, consumedAt: null },
        data: { consumedAt: at },
      });
    },
    async createOtpChallenge(input: NewOtpChallenge) {
      const challenge = await prisma.otpChallenge.create({ data: input });
      return toChallenge(challenge);
    },
    async findLatestChallenge(channel, target) {
      const challenge = await prisma.otpChallenge.findFirst({
        where: { channel, target, consumedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      return challenge ? toChallenge(challenge) : null;
    },
    async incrementChallengeAttempts(id) {
      const challenge = await prisma.otpChallenge.update({
        where: { id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      return challenge.attempts;
    },
    async consumeChallenge(id, at) {
      await prisma.otpChallenge.update({
        where: { id },
        data: { consumedAt: at },
      });
    },
    async latestChallengeAt(channel, target) {
      const challenge = await prisma.otpChallenge.findFirst({
        where: { channel, target },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      return challenge?.createdAt ?? null;
    },
    async countChallengesSince(channel, target, since) {
      return prisma.otpChallenge.count({
        where: { channel, target, createdAt: { gte: since } },
      });
    },

    async createSession(input: NewSession) {
      const session = await prisma.session.create({ data: input });
      return toSession(session);
    },
    async findSessionById(sessionId) {
      const session = await prisma.session.findUnique({ where: { id: sessionId } });
      return session ? toSession(session) : null;
    },
    async findSessionByRefreshHash(refreshHash) {
      const session = await prisma.session.findUnique({ where: { refreshHash } });
      return session ? toSession(session) : null;
    },
    async rotateSession(oldSessionId, revokedAt, next) {
      return prisma.$transaction(async (tx) => {
        const revoked = await tx.session.updateMany({
          where: { id: oldSessionId, revokedAt: null },
          data: { revokedAt },
        });
        if (revoked.count === 0) return null;
        const session = await tx.session.create({ data: next });
        return toSession(session);
      });
    },
    async revokeSession(sessionId, at) {
      await prisma.session.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: at },
      });
    },
    async revokeFamily(familyId, at) {
      await prisma.session.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: at },
      });
    },
  };
}
