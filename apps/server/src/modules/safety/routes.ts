import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CheckinRespondSchema,
  ReportRequestSchema,
  SosRequestSchema,
} from '@campus-pool/shared';
import { badRequest, forbidden, notFound } from '../../services/errors.js';
import { notifyAdmins, notifyUser } from '../../services/notifications.js';

const sosRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/safety/sos',
    { preHandler: [app.authenticate], schema: { body: SosRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      let rideId: string | null = null;
      let passengerId: string | null = null;
      let riderId: string | null = null;
      if (request.body.ride_id) {
        const ride = await app.prisma.ride.findUnique({
          where: { id: request.body.ride_id },
          select: { id: true, passengerId: true, riderId: true, state: true },
        });
        if (!ride) throw notFound('Ride not found');
        if (ride.passengerId !== auth.id && ride.riderId !== auth.id) {
          throw forbidden('You are not part of this ride');
        }
        rideId = ride.id;
        passengerId = ride.passengerId;
        riderId = ride.riderId;
      }
      const incident = await app.prisma.incident.create({
        data: {
          rideId,
          type: 'SOS',
          severity: 'CRITICAL',
          reportedBy: auth.id,
          state: 'OPEN',
          lat: request.body.location.lat,
          lng: request.body.location.lng,
          notes: JSON.stringify({
            mode: request.body.mode,
            passenger_id: passengerId,
            rider_id: riderId,
            created_by: auth.id,
          }),
        },
      });
      const payload = {
        incident_id: incident.id,
        ride_id: rideId,
        user_id: auth.id,
        location: request.body.location,
        mode: request.body.mode,
        created_at: incident.createdAt.toISOString(),
      };
      notifyAdmins(app, 'sos.created', payload);
      app.emitEvent('admin:queue', 'sos.created', payload);
      if (rideId) {
        app.emitEvent(`ride/${rideId}`, 'sos.created', payload);
        const other = passengerId === auth.id ? riderId : passengerId;
        if (other) {
          notifyUser(app, other, 'notification.created', {
            title: 'SOS raised',
            body: 'The other person on this trip raised an SOS. Campus safety has been alerted.',
            ride_id: rideId,
            kind: 'sos',
          });
        }
      }
      app.log.warn({ incidentId: incident.id, userId: auth.id, mode: request.body.mode }, 'SOS raised');
      return { incident_id: incident.id, created_at: incident.createdAt.toISOString() };
    },
  );

  r.post(
    '/safety/sos/:id/cancel',
    {
      preHandler: [app.authenticate],
      schema: {
        params: z.object({ id: z.string() }),
        body: z.object({ confirmation_code: z.string().max(40).optional() }),
      },
    },
    async (request) => {
      const auth = request.authUser!;
      const incident = await app.prisma.incident.findUnique({ where: { id: request.params.id } });
      if (!incident) throw notFound('Incident not found');
      if (incident.reportedBy !== auth.id) throw forbidden('Not your SOS');
      if (incident.type !== 'SOS') throw badRequest('This is not an SOS incident');
      if (['RESOLVED', 'FALSE_ALARM'].includes(incident.state)) {
        return { incident_id: incident.id, state: incident.state };
      }
      const code = request.body.confirmation_code?.trim().toUpperCase();
      if (code !== 'CANCEL' && code !== 'FALSE_ALARM') {
        throw badRequest('Type CANCEL to confirm this was a false alarm');
      }
      const updated = await app.prisma.incident.update({
        where: { id: incident.id },
        data: { state: 'FALSE_ALARM' },
      });
      app.emitEvent('admin:live', 'sos.updated', {
        incident_id: updated.id,
        ride_id: updated.rideId,
        state: updated.state,
      });
      app.emitEvent('admin:queue', 'sos.updated', {
        incident_id: updated.id,
        ride_id: updated.rideId,
        state: updated.state,
      });
      return { incident_id: updated.id, state: updated.state };
    },
  );

  r.post(
    '/safety/checkin/:id/respond',
    {
      preHandler: [app.authenticate],
      schema: { params: z.object({ id: z.string() }), body: CheckinRespondSchema },
    },
    async (request) => {
      const auth = request.authUser!;
      const incident = await app.prisma.incident.findUnique({
        where: { id: request.params.id },
        include: { ride: { select: { passengerId: true, riderId: true } } },
      });
      if (!incident) throw notFound('Check-in not found');
      const allowed =
        incident.reportedBy === auth.id ||
        incident.ride?.passengerId === auth.id ||
        incident.ride?.riderId === auth.id;
      if (!allowed) throw forbidden('Not your check-in');
      if (['RESOLVED', 'FALSE_ALARM'].includes(incident.state)) {
        return { incident_id: incident.id, state: incident.state, escalated: false };
      }
      const help = request.body.response === 'help';
      const updated = await app.prisma.incident.update({
        where: { id: incident.id },
        data: {
          state: help ? 'ACKNOWLEDGED' : 'RESOLVED',
          severity: help ? 'CRITICAL' : incident.severity,
          notes: incident.notes,
        },
      });
      app.emitEvent('admin:live', 'incident.updated', {
        incident_id: updated.id,
        state: updated.state,
        severity: updated.severity,
        help,
      });
      if (help) {
        notifyAdmins(app, 'incident.escalated', {
          incident_id: updated.id,
          ride_id: updated.rideId,
          user_id: auth.id,
        });
      }
      return { incident_id: updated.id, state: updated.state, escalated: help };
    },
  );

  r.post(
    '/safety/reports',
    { preHandler: [app.authenticate], schema: { body: ReportRequestSchema.extend({ ride_id: z.string().optional() }) } },
    async (request) => {
      const auth = request.authUser!;
      if (request.body.ride_id) {
        const ride = await app.prisma.ride.findUnique({
          where: { id: request.body.ride_id },
          select: { passengerId: true, riderId: true },
        });
        if (!ride) throw notFound('Ride not found');
        if (ride.passengerId !== auth.id && ride.riderId !== auth.id) {
          throw forbidden('You are not part of this ride');
        }
      }
      const incident = await app.prisma.incident.create({
        data: {
          rideId: request.body.ride_id ?? null,
          type: 'REPORT',
          severity: 'MEDIUM',
          reportedBy: auth.id,
          state: 'OPEN',
          notes: JSON.stringify({
            category: request.body.category,
            details: request.body.details,
            attachments: request.body.attachments,
          }),
        },
      });
      app.emitEvent('admin:live', 'incident.updated', {
        incident_id: incident.id,
        ride_id: incident.rideId,
        type: incident.type,
        state: incident.state,
      });
      return { incident_id: incident.id, created_at: incident.createdAt.toISOString() };
    },
  );
};

export default sosRoutes;
