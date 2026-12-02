import type { FastifyInstance } from 'fastify';
import type { IdentityVerification } from '@prisma/client';
import { notFound } from '../../services/errors.js';
import { notifyUser } from '../../services/notifications.js';

export async function emitVerificationUpdate(app: FastifyInstance, userId: string) {
  const user = await app.prisma.user.findUnique({ where: { id: userId } });
  if (!user) return;
  const latest = await app.prisma.identityVerification.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
  app.emitEvent(`user/${userId}`, 'verification.updated', {
    user_id: userId,
    status: user.status,
    verification_tier: user.verificationTier,
    decision: latest?.decision ?? 'PENDING',
    reason: latest?.notes ?? null,
  });
  notifyUser(app, userId, 'verification.updated', {
    status: user.status,
    verification_tier: user.verificationTier,
    decision: latest?.decision ?? 'PENDING',
    reason: latest?.notes ?? null,
  });
}

export async function approvePassengerCase(
  app: FastifyInstance,
  verification: IdentityVerification,
  reviewerId: string,
  notes?: string,
): Promise<void> {
  await app.prisma.$transaction([
    app.prisma.identityVerification.update({
      where: { id: verification.id },
      data: {
        decision: 'APPROVED',
        reviewerId,
        notes: notes ?? 'Approved',
        decidedAt: new Date(),
      },
    }),
    app.prisma.user.update({
      where: { id: verification.userId },
      data: {
        status: 'VERIFIED_PASSENGER',
        verificationTier: verification.userId ? 'PASSENGER' : 'NONE',
      },
    }),
  ]);
  await emitVerificationUpdate(app, verification.userId);
}

export async function approveRiderCase(
  app: FastifyInstance,
  verification: IdentityVerification,
  reviewerId: string,
  notes?: string,
): Promise<void> {
  await app.prisma.$transaction([
    app.prisma.identityVerification.update({
      where: { id: verification.id },
      data: {
        decision: 'APPROVED',
        reviewerId,
        notes: notes ?? 'Rider documents approved',
        decidedAt: new Date(),
      },
    }),
    app.prisma.riderProfile.update({
      where: { userId: verification.userId },
      data: { riderStatus: 'APPROVED' },
    }),
    app.prisma.vehicle.updateMany({
      where: { ownerUserId: verification.userId, status: 'PENDING_REVIEW' },
      data: { status: 'APPROVED' },
    }),
    app.prisma.user.update({
      where: { id: verification.userId },
      data: { status: 'VERIFIED_RIDER', verificationTier: 'RIDER' },
    }),
  ]);
  await emitVerificationUpdate(app, verification.userId);
}

export async function rejectCase(
  app: FastifyInstance,
  verification: IdentityVerification,
  reviewerId: string,
  reasonCodes: string[],
  notes?: string,
): Promise<void> {
  const decision = reasonCodes.includes('REQUEST_CHANGES') ? 'CHANGES_REQUESTED' : 'REJECTED';
  await app.prisma.identityVerification.update({
    where: { id: verification.id },
    data: {
      decision,
      reviewerId,
      reasonCodes,
      notes: notes ?? reasonCodes.join(', '),
      decidedAt: new Date(),
    },
  });
  if (verification.type === 'PASSENGER_ID') {
    await app.prisma.user.update({
      where: { id: verification.userId },
      data: { status: 'REJECTED' },
    });
  } else {
    await app.prisma.riderProfile.updateMany({
      where: { userId: verification.userId },
      data: { riderStatus: decision === 'REJECTED' ? 'REJECTED' : 'CHANGES_REQUESTED' },
    });
  }
  await emitVerificationUpdate(app, verification.userId);
}

export async function latestVerification(app: FastifyInstance, userId: string, type: string) {
  return app.prisma.identityVerification.findFirst({
    where: { userId, type },
    orderBy: { createdAt: 'desc' },
  });
}

export async function getVerificationOrThrow(app: FastifyInstance, id: string) {
  const verification = await app.prisma.identityVerification.findUnique({ where: { id } });
  if (!verification) throw notFound('Verification case not found');
  return verification;
}
