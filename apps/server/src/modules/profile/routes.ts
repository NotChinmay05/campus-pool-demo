import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  UpdateMeRequestSchema,
  EmergencyContactSchema,
  ConsentsSchema,
  IdParamSchema,
} from '@campus-pool/shared';
import { z } from 'zod';
import { badRequest, notFound } from '../../services/errors.js';
import {
  parseConsents,
  parseEmergencyContacts,
  toUserSummary,
  toVehicle,
  dateIso,
} from '../../services/serializers.js';
import { campusData } from '../../services/places.js';

async function loadMe(app: Parameters<FastifyPluginAsync>[0], userId: string) {
  const user = await app.prisma.user.findUnique({
    where: { id: userId },
    include: { riderProfile: true, vehicles: true },
  });
  if (!user) throw notFound('User not found');
  const primaryVehicle = user.vehicles[0];
  return {
    ...toUserSummary(user, { riderProfile: user.riderProfile }),
    emergency_contacts: parseEmergencyContacts(user.emergencyContacts),
    consents: parseConsents(user.consents),
    licence_valid_till: dateIso(user.riderProfile?.licenceValidTill),
    insurance_valid_till: dateIso(primaryVehicle?.insuranceValidTill),
    vehicles: user.vehicles.map(toVehicle),
  };
}

const profileRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/me', { preHandler: [app.authenticate] }, async (request) => {
    return loadMe(app, request.authUser!.id);
  });

  r.patch(
    '/me',
    { preHandler: [app.authenticate], schema: { body: UpdateMeRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      const body = request.body;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');

      const consents = body.consents
        ? { ...parseConsents(user.consents), ...body.consents }
        : undefined;

      await app.prisma.user.update({
        where: { id: auth.id },
        data: {
          displayName: body.display_name,
          avatarUrl: body.avatar_url,
          gender: body.gender,
          department: body.department,
          year: body.year,
          emergencyContacts: body.emergency_contacts
            ? (body.emergency_contacts as object[])
            : undefined,
          consents: consents as object | undefined,
        },
      });
      return loadMe(app, auth.id);
    },
  );

  r.put(
    '/me/emergency-contacts',
    {
      preHandler: [app.authenticate],
      schema: { body: z.object({ contacts: z.array(EmergencyContactSchema).max(3) }) },
    },
    async (request) => {
      const auth = request.authUser!;
      await app.prisma.user.update({
        where: { id: auth.id },
        data: { emergencyContacts: request.body.contacts as object[] },
      });
      return { contacts: request.body.contacts };
    },
  );

  r.get('/me/saved-places', { preHandler: [app.authenticate] }, async () => {
    return {
      places: campusData.places
        .filter((p) => p.saved)
        .map((p) => ({ place_id: p.id, label: p.label, lat: p.lat, lng: p.lng, kind: p.kind })),
    };
  });

  r.put(
    '/me/saved-places/:id',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request) => {
      const place = campusData.places.find((p) => p.id === request.params.id);
      if (!place) throw notFound('Saved place not found');
      return { place_id: place.id, label: place.label, lat: place.lat, lng: place.lng, kind: place.kind };
    },
  );

  r.post(
    '/me/blocks/:id',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request) => {
      const auth = request.authUser!;
      if (request.params.id === auth.id) throw badRequest('You cannot block yourself');
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      const blocked = new Set(user.blockedUserIds);
      blocked.add(request.params.id);
      await app.prisma.user.update({
        where: { id: auth.id },
        data: { blockedUserIds: [...blocked] },
      });
      return { blocked: [...blocked] };
    },
  );

  r.delete(
    '/me/blocks/:id',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request) => {
      const auth = request.authUser!;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      const blocked = user.blockedUserIds.filter((id) => id !== request.params.id);
      await app.prisma.user.update({
        where: { id: auth.id },
        data: { blockedUserIds: blocked },
      });
      return { blocked };
    },
  );

  r.get('/me/consents', { preHandler: [app.authenticate] }, async (request) => {
    const user = await app.prisma.user.findUnique({ where: { id: request.authUser!.id } });
    if (!user) throw notFound('User not found');
    return { consents: parseConsents(user.consents) };
  });

  r.put(
    '/me/consents',
    { preHandler: [app.authenticate], schema: { body: ConsentsSchema.partial() } },
    async (request) => {
      const auth = request.authUser!;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      const consents = { ...parseConsents(user.consents), ...request.body };
      await app.prisma.user.update({
        where: { id: auth.id },
        data: { consents: consents as object },
      });
      return { consents };
    },
  );

  r.post('/me/deactivate', { preHandler: [app.authenticate] }, async (request, reply) => {
    const auth = request.authUser!;
    await app.prisma.user.update({
      where: { id: auth.id },
      data: { status: 'DEACTIVATED', deletedAt: new Date() },
    });
    await app.prisma.refreshToken.updateMany({
      where: { userId: auth.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return reply.status(204).send();
  });
};

export default profileRoutes;
