import type { FastifyPluginAsync, FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  ADMIN_ROLES,
  AdminConfigUpdateSchema,
  AdminLoginSchema,
  AdminMfaSchema,
  AdminUserActionSchema,
  INCIDENT_STATES,
  IncidentActionSchema,
  RIDE_STATES,
  VERIFICATION_DECISIONS,
  VerificationDecisionSchema,
  type AdminConfigEntry,
  type VerificationCase,
} from '@campus-pool/shared';
import { badRequest, forbidden, notFound, unauthenticated } from '../../services/errors.js';
import { createOtp, verifyOtp } from '../../services/otp.js';
import { signAdminAccessToken } from '../../services/tokens.js';
import { notifyUser } from '../../services/notifications.js';
import { refundRide } from '../../services/ledger.js';
import {
  approvePassengerCase,
  approveRiderCase,
  emitVerificationUpdate,
  rejectCase,
} from '../verification/service.js';
import { toUserSummary } from '../../services/serializers.js';

async function writeAudit(
  app: FastifyInstance,
  adminId: string,
  action: string,
  targetType: string,
  targetId: string,
  reason: string | null,
  before: unknown,
  after: unknown,
) {
  await app.prisma.auditLog.create({
    data: {
      adminId,
      action,
      targetType,
      targetId,
      reason,
      before: (before ?? undefined) as object | undefined,
      after: (after ?? undefined) as object | undefined,
    },
  });
}

function fileUrl(ref: string | null | undefined): string | null {
  if (!ref) return null;
  if (ref.startsWith('http')) return ref;
  if (ref.startsWith('/v1/files/')) return ref;
  return `/v1/files/${encodeURIComponent(ref)}`;
}

function caseResponse(
  verification: Prisma.IdentityVerificationGetPayload<{ include: { user: true } }>,
): VerificationCase {
  const extracted = (verification.extracted ?? {}) as Record<string, unknown>;
  const docs: Array<{ key: string; url: string; label: string }> = [];
  const add = (key: string, ref: unknown, label: string) => {
    if (typeof ref === 'string' && ref) {
      const url = fileUrl(ref);
      if (url) docs.push({ key, url, label });
    }
  };
  add('id_front', verification.idFrontRef, 'ID card front');
  add('id_back', verification.idBackRef, 'ID card back');
  add('selfie', verification.selfieRef, 'Selfie');
  add('licence_front', extracted.licence_front, 'Licence front');
  add('licence_back', extracted.licence_back, 'Licence back');
  add('rc', extracted.rc_ref, 'Registration certificate');
  add('insurance', extracted.insurance_ref, 'Insurance');
  if (Array.isArray(extracted.vehicle_photos)) {
    for (const [i, ref] of extracted.vehicle_photos.entries()) add(`vehicle_photo_${i}`, ref, 'Vehicle photo');
  }
  const flags: string[] = [];
  if (verification.registryMatch === false) flags.push('registry_mismatch');
  if (verification.faceMatchScore !== null && verification.faceMatchScore < 0.8) flags.push('low_face_match');
  if (verification.livenessResult && !verification.livenessResult.includes('pass')) flags.push('liveness');
  return {
    id: verification.id,
    user: toUserSummary(verification.user),
    type: verification.type as VerificationCase['type'],
    status: verification.decision as VerificationCase['status'],
    submitted_at: verification.createdAt.toISOString(),
    sla_due_at: new Date(verification.createdAt.getTime() + 24 * 3600 * 1000).toISOString(),
    extracted,
    registry_match: verification.registryMatch,
    face_match_score: verification.faceMatchScore,
    liveness_result: verification.livenessResult,
    documents: docs,
    flags,
    notes: verification.notes,
  };
}

const adminRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ---- Auth ---------------------------------------------------------------
  r.post('/admin/auth/login', { schema: { body: AdminLoginSchema } }, async (request) => {
    const admin = await app.prisma.adminUser.findUnique({
      where: { email: request.body.email.toLowerCase().trim() },
    });
    if (!admin || !(await bcrypt.compare(request.body.password, admin.passwordHash))) {
      throw unauthenticated('Invalid admin credentials');
    }
    if (admin.mfaEnabled) {
      const challenge = await createOtp(app.prisma, 'email', admin.email, 'admin_mfa');
      return {
        mfa_required: true,
        challenge_id: challenge.challengeId,
        expires_at: challenge.expiresAt.toISOString(),
        dev_code: challenge.devCode,
      };
    }
    return {
      access_token: signAdminAccessToken(app, admin),
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
        mfa_required: false,
      },
    };
  });

  r.post('/admin/auth/mfa', { schema: { body: AdminMfaSchema } }, async (request) => {
    const result = await verifyOtp(app.prisma, request.body.challenge_id, request.body.code);
    if (result.purpose !== 'admin_mfa') throw badRequest('Wrong MFA challenge');
    const admin = await app.prisma.adminUser.findUnique({ where: { email: result.target } });
    if (!admin) throw notFound('Admin not found');
    return {
      access_token: signAdminAccessToken(app, admin),
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
        mfa_required: false,
      },
    };
  });

  // ---- Verification -------------------------------------------------------
  r.get(
    '/admin/verification/queue',
    {
      preHandler: [app.requireRole(['VERIFICATION_REVIEWER', 'SUPER_ADMIN'])],
      schema: {
        querystring: z.object({
          type: z.enum(['PASSENGER_ID', 'RIDER']).optional(),
          status: z.enum(VERIFICATION_DECISIONS).default('PENDING'),
        }),
      },
    },
    async (request) => {
      const cases = await app.prisma.identityVerification.findMany({
        where: {
          decision: request.query.status,
          ...(request.query.type ? { type: request.query.type } : {}),
        },
        include: { user: true },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
      return { cases: cases.map(caseResponse) };
    },
  );

  r.get(
    '/admin/verification/cases/:id',
    {
      preHandler: [app.requireRole(['VERIFICATION_REVIEWER', 'SUPER_ADMIN'])],
      schema: { params: z.object({ id: z.string() }) },
    },
    async (request) => {
      const verification = await app.prisma.identityVerification.findUnique({
        where: { id: request.params.id },
        include: { user: true },
      });
      if (!verification) throw notFound('Verification case not found');
      const history = await app.prisma.identityVerification.findMany({
        where: { userId: verification.userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, type: true, decision: true, createdAt: true, notes: true },
      });
      return {
        ...caseResponse(verification),
        history: history.map((h) => ({
          id: h.id,
          type: h.type,
          decision: h.decision,
          created_at: h.createdAt.toISOString(),
          notes: h.notes,
        })),
      };
    },
  );

  r.post(
    '/admin/verification/cases/:id/decision',
    {
      preHandler: [app.requireRole(['VERIFICATION_REVIEWER', 'SUPER_ADMIN'])],
      schema: { params: z.object({ id: z.string() }), body: VerificationDecisionSchema },
    },
    async (request) => {
      const admin = request.authUser!;
      const verification = await app.prisma.identityVerification.findUnique({
        where: { id: request.params.id },
      });
      if (!verification) throw notFound('Verification case not found');
      if (verification.decision !== 'PENDING') {
        throw badRequest(`Case already ${verification.decision}`);
      }
      const reason = request.body.notes ?? request.body.reason_codes.join(', ');
      if (request.body.decision === 'approve') {
        if (verification.type === 'RIDER') {
          await approveRiderCase(app, verification, admin.id, reason || 'Rider approved');
        } else {
          await approvePassengerCase(app, verification, admin.id, reason || 'Passenger approved');
        }
      } else {
        const codes =
          request.body.decision === 'request_changes'
            ? ['REQUEST_CHANGES', ...request.body.reason_codes]
            : request.body.reason_codes.length
              ? request.body.reason_codes
              : ['DOCUMENT_UNCLEAR'];
        await rejectCase(app, verification, admin.id, codes, reason);
      }
      await writeAudit(
        app,
        admin.id,
        `verification.${request.body.decision}`,
        'IdentityVerification',
        verification.id,
        reason || null,
        { decision: verification.decision },
        { decision: request.body.decision, reason_codes: request.body.reason_codes },
      );
      const updated = await app.prisma.identityVerification.findUniqueOrThrow({
        where: { id: verification.id },
        include: { user: true },
      });
      app.emitEvent('admin:queue', 'verification.case_updated', {
        case_id: verification.id,
        decision: updated.decision,
      });
      return caseResponse(updated);
    },
  );

  // ---- Users --------------------------------------------------------------
  r.get(
    '/admin/users',
    {
      preHandler: [app.requireAdmin],
      schema: {
        querystring: z.object({
          q: z.string().optional(),
          status: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        }),
      },
    },
    async (request) => {
      const q = request.query.q?.trim();
      const users = await app.prisma.user.findMany({
        where: {
          ...(request.query.status ? { status: request.query.status } : {}),
          ...(q
            ? {
                OR: [
                  { displayName: { contains: q, mode: 'insensitive' } },
                  { collegeEmail: { contains: q, mode: 'insensitive' } },
                  { rollNo: { contains: q, mode: 'insensitive' } },
                  { phone: { contains: q } },
                ],
              }
            : {}),
        },
        include: { riderProfile: true },
        orderBy: { createdAt: 'desc' },
        take: request.query.limit,
      });
      return {
        users: users.map((u) => toUserSummary(u, { riderProfile: u.riderProfile })),
      };
    },
  );

  r.get(
    '/admin/users/:id',
    { preHandler: [app.requireAdmin], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const user = await app.prisma.user.findUnique({
        where: { id: request.params.id },
        include: {
          riderProfile: true,
          vehicles: true,
          identityVerifications: { orderBy: { createdAt: 'desc' }, take: 10 },
          ridesAsPassenger: { orderBy: { createdAt: 'desc' }, take: 10 },
          ridesAsRider: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
      });
      if (!user) throw notFound('User not found');
      return {
        ...toUserSummary(user, { riderProfile: user.riderProfile }),
        emergency_contacts: user.emergencyContacts,
        consents: user.consents,
        vehicles: user.vehicles.map((v) => ({
          id: v.id,
          type: v.type,
          make_model: v.makeModel,
          colour: v.colour,
          plate: v.plate,
          status: v.status,
          insurance_valid_till: v.insuranceValidTill?.toISOString() ?? null,
        })),
        verifications: user.identityVerifications.map((v) => ({
          id: v.id,
          type: v.type,
          decision: v.decision,
          created_at: v.createdAt.toISOString(),
          notes: v.notes,
        })),
        recent_rides: [
          ...user.ridesAsPassenger.map((r) => ({ ...r, role: 'passenger' })),
          ...user.ridesAsRider.map((r) => ({ ...r, role: 'rider' })),
        ]
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 10)
          .map((r) => ({
            ride_id: r.id,
            state: r.state,
            role: r.role,
            fare: r.fareFinal ?? r.fareLocked,
            created_at: r.createdAt.toISOString(),
          })),
        blocked_user_ids: user.blockedUserIds,
      };
    },
  );

  r.post(
    '/admin/users/:id/actions',
    {
      preHandler: [app.requireRole(['SUPPORT_AGENT', 'SAFETY_OFFICER', 'SUPER_ADMIN'])],
      schema: { params: z.object({ id: z.string() }), body: AdminUserActionSchema },
    },
    async (request) => {
      const admin = request.authUser!;
      const user = await app.prisma.user.findUnique({
        where: { id: request.params.id },
        include: { riderProfile: true },
      });
      if (!user) throw notFound('User not found');
      let status = user.status;
      switch (request.body.action) {
        case 'warn':
          notifyUser(app, user.id, 'notification.created', {
            title: 'Community guidelines reminder',
            body: request.body.reason,
            kind: 'warning',
          });
          break;
        case 'suspend':
          status = 'SUSPENDED';
          break;
        case 'restore':
          status =
            user.riderProfile?.riderStatus === 'APPROVED' ? 'VERIFIED_RIDER' : 'VERIFIED_PASSENGER';
          break;
        case 'ban':
          // DEMO-STUB: production requires a second approver. The audit row is
          // still written and the action is reversible by a super admin.
          status = 'BANNED';
          break;
        case 'force_reverify':
          status = 'ID_PENDING_REVIEW';
          await app.prisma.user.update({
            where: { id: user.id },
            data: { verificationTier: 'NONE' },
          });
          break;
      }
      const updated = await app.prisma.user.update({
        where: { id: user.id },
        data: { status },
      });
      if (status === 'SUSPENDED' || status === 'BANNED') {
        await app.prisma.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await writeAudit(
        app,
        admin.id,
        `user.${request.body.action}`,
        'User',
        user.id,
        request.body.reason,
        { status: user.status },
        { status },
      );
      await emitVerificationUpdate(app, user.id);
      return { user_id: updated.id, status: updated.status };
    },
  );

  r.post('/admin/approvals/:id/approve', { preHandler: [app.requireRole(['SUPER_ADMIN'])] }, async (request) => {
    // DEMO-STUB: dual-control approval workflow storage is not included.
    return { approval_id: (request.params as { id?: string }).id ?? null, approved: true };
  });

  // ---- Rides --------------------------------------------------------------
  r.get(
    '/admin/rides',
    {
      preHandler: [app.requireAdmin],
      schema: {
        querystring: z.object({
          state: z.enum(RIDE_STATES).optional(),
          from: z.string().optional(),
          to: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
      },
    },
    async (request) => {
      const rides = await app.prisma.ride.findMany({
        where: {
          ...(request.query.state ? { state: request.query.state } : {}),
          ...(request.query.from || request.query.to
            ? {
                createdAt: {
                  ...(request.query.from ? { gte: new Date(request.query.from) } : {}),
                  ...(request.query.to ? { lte: new Date(request.query.to) } : {}),
                },
              }
            : {}),
        },
        include: { passenger: true, rider: true, offer: { include: { vehicle: true } } },
        orderBy: { createdAt: 'desc' },
        take: request.query.limit,
      });
      return {
        rides: rides.map((ride) => ({
          ride_id: ride.id,
          state: ride.state,
          passenger: { id: ride.passengerId, name: ride.passenger.displayName },
          rider: { id: ride.riderId, name: ride.rider.displayName },
          vehicle: {
            make_model: ride.offer.vehicle.makeModel,
            plate: ride.offer.vehicle.plate,
          },
          fare_locked: ride.fareLocked,
          fare_final: ride.fareFinal,
          pickup: { lat: ride.pickupLat, lng: ride.pickupLng },
          drop: { lat: ride.dropLat, lng: ride.dropLng },
          created_at: ride.createdAt.toISOString(),
          completed_at: ride.completedAt?.toISOString() ?? null,
        })),
      };
    },
  );

  r.get(
    '/admin/rides/:id/timeline',
    { preHandler: [app.requireAdmin], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const ride = await app.prisma.ride.findUnique({
        where: { id: request.params.id },
        include: {
          passenger: true,
          rider: true,
          request: true,
          offer: { include: { vehicle: true } },
          locations: { orderBy: { ts: 'asc' } },
          incidents: true,
        },
      });
      if (!ride) throw notFound('Ride not found');
      const ledger = await app.prisma.ledgerEntry.findMany({
        where: { rideId: ride.id },
        orderBy: { createdAt: 'asc' },
      });
      const events: Array<{ at: string; event: string; details: Record<string, unknown> }> = [];
      events.push({ at: ride.createdAt.toISOString(), event: 'ride.created', details: {} });
      if (ride.arrivedAt) events.push({ at: ride.arrivedAt.toISOString(), event: 'ride.arrived', details: {} });
      if (ride.startedAt) events.push({ at: ride.startedAt.toISOString(), event: 'ride.started', details: {} });
      if (ride.completedAt) events.push({ at: ride.completedAt.toISOString(), event: 'ride.completed', details: {} });
      if (ride.cancelledAt) events.push({ at: ride.cancelledAt.toISOString(), event: 'ride.cancelled', details: { reason: ride.cancelReason } });
      for (const location of ride.locations) {
        events.push({
          at: location.ts.toISOString(),
          event: 'ride.location',
          details: { lat: location.lat, lng: location.lng, actor: location.actor },
        });
      }
      for (const entry of ledger) {
        events.push({
          at: entry.createdAt.toISOString(),
          event: `ledger.${entry.type}.${entry.direction.toLowerCase()}`,
          details: { amount: entry.amount, description: entry.description },
        });
      }
      events.sort((a, b) => a.at.localeCompare(b.at));
      return {
        ride: {
          ride_id: ride.id,
          state: ride.state,
          passenger: { id: ride.passengerId, name: ride.passenger.displayName, phone: ride.passenger.phone },
          rider: { id: ride.riderId, name: ride.rider.displayName, phone: ride.rider.phone },
          vehicle: { make_model: ride.offer.vehicle.makeModel, plate: ride.offer.vehicle.plate },
          pickup: { lat: ride.pickupLat, lng: ride.pickupLng, label: ride.request.pickupLabel },
          drop: { lat: ride.dropLat, lng: ride.dropLng, label: ride.request.dropLabel },
          fare_locked: ride.fareLocked,
          fare_final: ride.fareFinal,
        },
        events,
        incidents: ride.incidents.map((i) => ({
          id: i.id,
          type: i.type,
          state: i.state,
          created_at: i.createdAt.toISOString(),
        })),
      };
    },
  );

  r.get('/admin/live/map', { preHandler: [app.requireAdmin] }, async () => {
    const [rides, offers, requests] = await Promise.all([
      app.prisma.ride.findMany({
        where: { state: { in: ['PICKUP_PENDING', 'ARRIVED', 'IN_PROGRESS', 'DISPUTED'] } },
        include: {
          passenger: true,
          rider: true,
          request: true,
          locations: { orderBy: { ts: 'desc' }, take: 1 },
        },
        take: 200,
      }),
      app.prisma.rideOffer.findMany({
        where: { state: { in: ['ACTIVE', 'PARTIALLY_FILLED', 'IN_TRANSIT'] } },
        include: { rider: true },
        take: 200,
      }),
      app.prisma.rideRequest.findMany({
        where: { state: { in: ['SEARCHING', 'OFFERED'] } },
        include: { passenger: true },
        take: 200,
      }),
    ]);
    return {
      rides: rides.map((ride) => {
        const point = ride.locations[0];
        return {
          ride_id: ride.id,
          state: ride.state,
          rider: ride.rider.displayName,
          passenger: ride.passenger.displayName,
          position: point ? { lat: point.lat, lng: point.lng } : null,
          last_seen: point?.ts.toISOString() ?? null,
          pickup: { lat: ride.pickupLat, lng: ride.pickupLng, label: ride.request.pickupLabel ?? undefined },
          drop: { lat: ride.dropLat, lng: ride.dropLng, label: ride.request.dropLabel ?? undefined },
        };
      }),
      offers: offers.map((offer) => ({
        offer_id: offer.id,
        rider: offer.rider.displayName,
        state: offer.state,
        free_seats: offer.freeSeats,
        start: { lat: offer.startLat, lng: offer.startLng, label: offer.startLabel ?? undefined },
        destination: { lat: offer.destLat, lng: offer.destLng, label: offer.destLabel ?? undefined },
      })),
      requests: requests.map((req) => ({
        request_id: req.id,
        passenger: req.passenger.displayName,
        state: req.state,
        pickup: { lat: req.pickupLat, lng: req.pickupLng, label: req.pickupLabel ?? undefined },
        drop: { lat: req.dropLat, lng: req.dropLng, label: req.dropLabel ?? undefined },
        created_at: req.createdAt.toISOString(),
      })),
    };
  });

  // ---- Incidents ----------------------------------------------------------
  r.get(
    '/admin/incidents',
    {
      preHandler: [app.requireAdmin],
      schema: {
        querystring: z.object({
          state: z.enum(INCIDENT_STATES).optional(),
          type: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
      },
    },
    async (request) => {
      const incidents = await app.prisma.incident.findMany({
        where: {
          ...(request.query.state ? { state: request.query.state } : {}),
          ...(request.query.type ? { type: request.query.type } : {}),
        },
        include: {
          ride: { include: { rider: true, passenger: true } },
          reporter: true,
        },
        orderBy: { createdAt: 'desc' },
        take: request.query.limit,
      });
      return {
        incidents: incidents.map((incident) => ({
          id: incident.id,
          ride_id: incident.rideId,
          type: incident.type,
          severity: incident.severity,
          state: incident.state,
          lat: incident.lat,
          lng: incident.lng,
          notes: incident.notes,
          created_at: incident.createdAt.toISOString(),
          updated_at: incident.updatedAt.toISOString(),
          reporter: incident.reporter?.displayName ?? null,
          ride: incident.ride
            ? {
                ride_id: incident.ride.id,
                rider: incident.ride.rider.displayName,
                passenger: incident.ride.passenger.displayName,
                state: incident.ride.state,
              }
            : null,
        })),
      };
    },
  );

  r.get(
    '/admin/incidents/:id',
    { preHandler: [app.requireAdmin], schema: { params: z.object({ id: z.string() }) } },
    async (request) => {
      const incident = await app.prisma.incident.findUnique({
        where: { id: request.params.id },
        include: {
          ride: { include: { rider: true, passenger: true, request: true, locations: { orderBy: { ts: 'desc' }, take: 10 } } },
          reporter: true,
        },
      });
      if (!incident) throw notFound('Incident not found');
      return {
        id: incident.id,
        ride_id: incident.rideId,
        type: incident.type,
        severity: incident.severity,
        state: incident.state,
        lat: incident.lat,
        lng: incident.lng,
        notes: incident.notes,
        classification: incident.classification,
        created_at: incident.createdAt.toISOString(),
        updated_at: incident.updatedAt.toISOString(),
        reporter: incident.reporter
          ? { id: incident.reporter.id, name: incident.reporter.displayName, phone: incident.reporter.phone }
          : null,
        ride: incident.ride
          ? {
              ride_id: incident.ride.id,
              state: incident.ride.state,
              rider: { name: incident.ride.rider.displayName, phone: incident.ride.rider.phone },
              passenger: { name: incident.ride.passenger.displayName, phone: incident.ride.passenger.phone },
              pickup: { lat: incident.ride.pickupLat, lng: incident.ride.pickupLng },
              drop: { lat: incident.ride.dropLat, lng: incident.ride.dropLng },
              recent_locations: incident.ride.locations.map((l) => ({
                lat: l.lat,
                lng: l.lng,
                ts: l.ts.toISOString(),
                actor: l.actor,
              })),
            }
          : null,
      };
    },
  );

  r.post(
    '/admin/incidents/:id/actions',
    {
      preHandler: [app.requireRole(['SAFETY_OFFICER', 'SUPER_ADMIN', 'SUPPORT_AGENT'])],
      schema: { params: z.object({ id: z.string() }), body: IncidentActionSchema },
    },
    async (request) => {
      const admin = request.authUser!;
      const incident = await app.prisma.incident.findUnique({ where: { id: request.params.id } });
      if (!incident) throw notFound('Incident not found');
      const state =
        request.body.action === 'resolve'
          ? 'RESOLVED'
          : request.body.action === 'false_alarm'
            ? 'FALSE_ALARM'
            : request.body.action === 'acknowledge' || request.body.action === 'escalate'
              ? 'ACKNOWLEDGED'
              : incident.state;
      const noteParts = [incident.notes, request.body.notes].filter(Boolean);
      const updated = await app.prisma.incident.update({
        where: { id: incident.id },
        data: {
          state,
          severity: request.body.action === 'escalate' ? 'CRITICAL' : incident.severity,
          classification: request.body.classification ?? incident.classification,
          notes: noteParts.length ? noteParts.join('\n---\n') : null,
          assigneeId: request.body.action === 'acknowledge' ? admin.id : incident.assigneeId,
        },
      });
      await writeAudit(
        app,
        admin.id,
        `incident.${request.body.action}`,
        'Incident',
        incident.id,
        request.body.notes ?? null,
        { state: incident.state, severity: incident.severity },
        { state: updated.state, severity: updated.severity },
      );
      app.emitEvent('admin:live', 'incident.updated', {
        incident_id: updated.id,
        state: updated.state,
        severity: updated.severity,
      });
      if (incident.reportedBy && (state === 'RESOLVED' || state === 'ACKNOWLEDGED')) {
        notifyUser(app, incident.reportedBy, 'notification.created', {
          title: state === 'RESOLVED' ? 'Incident resolved' : 'Campus safety is on it',
          body: request.body.notes ?? 'Your report has been reviewed.',
          kind: 'incident_update',
        });
      }
      return {
        incident_id: updated.id,
        state: updated.state,
        severity: updated.severity,
      };
    },
  );

  // ---- Config -------------------------------------------------------------
  r.get(
    '/admin/config',
    { preHandler: [app.requireRole(['SUPER_ADMIN'])] },
    async () => {
      const keys = ['matching', 'service', 'fare', 'verification'] as const;
      const entries: AdminConfigEntry[] = [];
      for (const key of keys) {
        const raw = await app.configService.getRaw(key);
        const value = await app.configService.get(key);
        entries.push({
          key,
          value,
          version: raw.version,
          updated_at: raw.updatedAt?.toISOString() ?? new Date(0).toISOString(),
          changed_by: raw.version > 0 ? 'admin' : null,
        });
      }
      return { config: entries };
    },
  );

  r.put(
    '/admin/config/:key',
    {
      preHandler: [app.requireRole(['SUPER_ADMIN'])],
      schema: {
        params: z.object({ key: z.enum(['matching', 'service', 'fare', 'verification']) }),
        body: AdminConfigUpdateSchema,
      },
    },
    async (request) => {
      const admin = request.authUser!;
      const before = await app.configService.get(request.params.key);
      const current = await app.configService.getRaw(request.params.key);
      await app.configService.set(request.params.key, request.body.value, admin.email ?? admin.id);
      const after = await app.configService.get(request.params.key);
      await writeAudit(
        app,
        admin.id,
        'config.update',
        'Config',
        request.params.key,
        request.body.reason,
        before,
        after,
      );
      app.emitEvent('admin:queue', 'config.updated', { key: request.params.key });
      return {
        key: request.params.key,
        value: after,
        version: current.version + 1,
        reason: request.body.reason,
      };
    },
  );

  // ---- Audit log ----------------------------------------------------------
  r.get(
    '/admin/audit-log',
    {
      preHandler: [app.requireRole(['SUPER_ADMIN', 'SUPPORT_AGENT'])],
      schema: {
        querystring: z.object({
          actor: z.string().optional(),
          target: z.string().optional(),
          action: z.string().optional(),
          from: z.string().optional(),
          to: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
      },
    },
    async (request) => {
      const entries = await app.prisma.auditLog.findMany({
        where: {
          ...(request.query.actor ? { adminId: request.query.actor } : {}),
          ...(request.query.target ? { targetId: request.query.target } : {}),
          ...(request.query.action ? { action: { contains: request.query.action } } : {}),
          ...(request.query.from || request.query.to
            ? {
                createdAt: {
                  ...(request.query.from ? { gte: new Date(request.query.from) } : {}),
                  ...(request.query.to ? { lte: new Date(request.query.to) } : {}),
                },
              }
            : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: request.query.limit,
      });
      return {
        entries: entries.map((entry) => ({
          id: entry.id,
          admin_id: entry.adminId,
          action: entry.action,
          target_type: entry.targetType,
          target_id: entry.targetId,
          reason: entry.reason,
          before: entry.before,
          after: entry.after,
          created_at: entry.createdAt.toISOString(),
        })),
      };
    },
  );

  // ---- Pickup points / reports / finance ---------------------------------
  r.get('/admin/pickup-points', { preHandler: [app.requireAdmin] }, async () => {
    const points = await app.prisma.pickupPoint.findMany({ orderBy: { name: 'asc' } });
    return {
      pickup_points: points.map((p) => ({
        id: p.id,
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        kind: p.kind,
        active: p.active,
      })),
    };
  });

  r.post(
    '/admin/pickup-points',
    {
      preHandler: [app.requireRole(['SUPER_ADMIN'])],
      schema: {
        body: z.object({
          name: z.string().min(1).max(120),
          lat: z.number(),
          lng: z.number(),
          kind: z.string().max(40).default('campus'),
        }),
      },
    },
    async (request) => {
      const point = await app.prisma.pickupPoint.create({
        data: { name: request.body.name, lat: request.body.lat, lng: request.body.lng, kind: request.body.kind },
      });
      await writeAudit(app, request.authUser!.id, 'pickup_point.create', 'PickupPoint', point.id, null, null, request.body);
      return { id: point.id, name: point.name, lat: point.lat, lng: point.lng, kind: point.kind, active: point.active };
    },
  );

  r.patch(
    '/admin/pickup-points/:id',
    {
      preHandler: [app.requireRole(['SUPER_ADMIN'])],
      schema: {
        params: z.object({ id: z.string() }),
        body: z.object({
          name: z.string().min(1).max(120).optional(),
          lat: z.number().optional(),
          lng: z.number().optional(),
          kind: z.string().max(40).optional(),
          active: z.boolean().optional(),
        }),
      },
    },
    async (request) => {
      const before = await app.prisma.pickupPoint.findUnique({ where: { id: request.params.id } });
      if (!before) throw notFound('Pickup point not found');
      const point = await app.prisma.pickupPoint.update({
        where: { id: before.id },
        data: {
          name: request.body.name,
          lat: request.body.lat,
          lng: request.body.lng,
          kind: request.body.kind,
          active: request.body.active,
        },
      });
      await writeAudit(app, request.authUser!.id, 'pickup_point.update', 'PickupPoint', point.id, null, before, point);
      return { id: point.id, name: point.name, lat: point.lat, lng: point.lng, kind: point.kind, active: point.active };
    },
  );

  r.get('/admin/reports/summary', { preHandler: [app.requireAdmin] }, async () => {
    const [users, rides, incidents, completedRides, cancelledRides] = await Promise.all([
      app.prisma.user.count(),
      app.prisma.ride.count(),
      app.prisma.incident.count(),
      app.prisma.ride.count({ where: { state: 'COMPLETED' } }),
      app.prisma.ride.count({ where: { state: 'CANCELLED' } }),
    ]);
    const offers = await app.prisma.rideOffer.count();
    const requests = await app.prisma.rideRequest.count();
    return {
      users,
      rides,
      offers,
      requests,
      incidents,
      completed_rides: completedRides,
      cancelled_rides: cancelledRides,
      match_rate: requests > 0 ? Math.round((rides / requests) * 1000) / 10 : 0,
    };
  });

  r.get('/admin/reports/:report_id', { preHandler: [app.requireAdmin] }, async (request) => {
    const reportId = (request.params as { report_id: string }).report_id;
    if (reportId !== 'summary') throw notFound('Report not found');
    return { report_id: 'summary', generated_at: new Date().toISOString() };
  });

  r.get('/admin/finance/reconciliation', { preHandler: [app.requireRole(['SUPER_ADMIN', 'SUPPORT_AGENT'])] }, async () => {
    const grouped = await app.prisma.ledgerEntry.groupBy({
      by: ['type', 'direction'],
      _sum: { amount: true },
      _count: { _all: true },
    });
    const wallets = await app.prisma.walletAccount.findMany({ select: { id: true, kind: true } });
    const balances: Array<{ wallet_id: string; kind: string; balance: number }> = [];
    for (const wallet of wallets) {
      const [credits, debits] = await Promise.all([
        app.prisma.ledgerEntry.aggregate({ where: { walletId: wallet.id, direction: 'CREDIT', status: 'POSTED' }, _sum: { amount: true } }),
        app.prisma.ledgerEntry.aggregate({ where: { walletId: wallet.id, direction: 'DEBIT', status: 'POSTED' }, _sum: { amount: true } }),
      ]);
      balances.push({
        wallet_id: wallet.id,
        kind: wallet.kind,
        balance: (credits._sum.amount ?? 0) - (debits._sum.amount ?? 0),
      });
    }
    return {
      totals: grouped.map((g) => ({
        type: g.type,
        direction: g.direction,
        amount: g._sum.amount ?? 0,
        count: g._count._all,
      })),
      balances,
      balanced:
        balances.reduce((sum, b) => sum + b.balance, 0) === 0,
    };
  });

  r.post(
    '/admin/refunds',
    {
      preHandler: [app.requireRole(['SUPPORT_AGENT', 'SUPER_ADMIN'])],
      schema: {
        body: z.object({
          ride_id: z.string(),
          amount: z.number().int().min(1),
          reason: z.string().min(1).max(500),
        }),
      },
    },
    async (request) => {
      const admin = request.authUser!;
      const ride = await app.prisma.ride.findUnique({
        where: { id: request.body.ride_id },
        include: { passenger: true },
      });
      if (!ride) throw notFound('Ride not found');
      if (request.body.amount > (ride.fareFinal ?? ride.fareLocked)) {
        throw badRequest('Refund cannot exceed the fare');
      }
      const balance = await refundRide(app.prisma, {
        rideId: ride.id,
        amount: request.body.amount,
        passengerId: ride.passengerId,
        passengerName: ride.passenger.displayName,
        idempotencyKey: `refund:${ride.id}:${request.body.amount}:${Date.now()}`,
        description: request.body.reason,
      });
      await writeAudit(
        app,
        admin.id,
        'refund.create',
        'Ride',
        ride.id,
        request.body.reason,
        null,
        { amount: request.body.amount },
      );
      notifyUser(app, ride.passengerId, 'notification.created', {
        title: 'Refund issued',
        body: `₹${(request.body.amount / 100).toFixed(2)} was returned to your wallet.`,
        kind: 'refund',
      });
      return { ride_id: ride.id, amount: request.body.amount, wallet_balance: balance };
    },
  );

  r.get('/admin/tickets', { preHandler: [app.requireAdmin] }, async () => ({ tickets: [] }));
  r.post('/admin/tickets/:id/actions', { preHandler: [app.requireAdmin] }, async (_request, reply) =>
    reply.status(501).send({
      error: { code: 'NOT_IMPLEMENTED', message: 'Support ticket workflow is out of demo scope' },
    }),
  );

  // Keeps the admin role enum in the bundle for UI clients that import it.
  void ADMIN_ROLES;
};

export default adminRoutes;
