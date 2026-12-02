import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  IdSubmitRequestSchema,
  LicenceSubmitRequestSchema,
  VehicleSubmitRequestSchema,
  InsuranceSubmitRequestSchema,
  DeclarationsSubmitRequestSchema,
  ResubmitRequestSchema,
  UploadResponseSchema,
  VerificationDecisionSchema,
  VehicleSchema,
  IdParamSchema,
} from '@campus-pool/shared';
import { env } from '../../config.js';
import { badRequest, conflict, forbidden, notFound } from '../../services/errors.js';
import { dateIso, toVehicle } from '../../services/serializers.js';
import {
  approvePassengerCase,
  emitVerificationUpdate,
  latestVerification,
} from './service.js';

const UploadKindSchema = z.enum(['id_front', 'id_back', 'selfie', 'licence_front', 'licence_back', 'rc', 'insurance', 'vehicle_photo']);

const verificationRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post('/verification/uploads', { preHandler: [app.authenticate] }, async (request) => {
    const query = z
      .object({ kind: UploadKindSchema.default('id_front') })
      .parse(request.query);
    const file = await request.file({ limits: { fileSize: 8 * 1024 * 1024 } });
    if (!file) throw badRequest('No file uploaded');
    if (!file.mimetype.startsWith('image/') && file.mimetype !== 'application/pdf') {
      throw badRequest('Only images/PDFs are accepted');
    }
    const buffer = await file.toBuffer();
    if (buffer.length === 0) throw badRequest('Empty file');
    const ext = path.extname(file.filename || '').toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(ext) ? ext : '.jpg';
    const ref = `${query.kind}_${Date.now()}_${randomUUID().slice(0, 8)}${safeExt}`;
    await writeFile(path.join(env.uploadDir, ref), buffer);
    return UploadResponseSchema.parse({
      ref,
      url: `/v1/files/${ref}`,
      kind: query.kind,
      size: buffer.length,
    });
  });

  r.post('/verification/id/uploads', { preHandler: [app.authenticate] }, async (request) => {
    const file = await request.file({ limits: { fileSize: 8 * 1024 * 1024 } });
    if (!file) throw badRequest('No file uploaded');
    const buffer = await file.toBuffer();
    const ext = path.extname(file.filename || '').toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    const ref = `id_${Date.now()}_${randomUUID().slice(0, 8)}${safeExt}`;
    await writeFile(path.join(env.uploadDir, ref), buffer);
    return UploadResponseSchema.parse({ ref, url: `/v1/files/${ref}`, kind: 'id', size: buffer.length });
  });

  r.post(
    '/verification/id/submit',
    { preHandler: [app.authenticate], schema: { body: IdSubmitRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      const user = await app.prisma.user.findUnique({ where: { id: auth.id } });
      if (!user) throw notFound('User not found');
      const fields = request.body.confirmed_fields;
      const registry = fields.roll_no
        ? await app.prisma.collegeRegistry.findUnique({ where: { rollNo: fields.roll_no.toUpperCase() } })
        : null;
      const nameMatches =
        !!registry && !!fields.name && registry.name.toLowerCase() === fields.name.toLowerCase();
      const registryMatch = Boolean(registry && nameMatches);
      const faceMatchScore = registryMatch ? 0.93 : 0.61;

      const verification = await app.prisma.identityVerification.create({
        data: {
          userId: auth.id,
          type: 'PASSENGER_ID',
          idFrontRef: request.body.front_ref,
          idBackRef: request.body.back_ref,
          selfieRef: request.body.selfie_ref,
          extracted: {
            ...fields,
            liveness_session_id: request.body.liveness_session_id ?? 'simulated',
          } as object,
          registryMatch,
          faceMatchScore,
          livenessResult: 'simulated_pass',
          decision: 'PENDING',
          notes: registryMatch ? null : 'Registry match failed or not found',
        },
      });

      await app.prisma.user.update({
        where: { id: auth.id },
        data: {
          displayName: fields.name ?? user.displayName,
          rollNo: fields.roll_no?.toUpperCase() ?? user.rollNo,
          department: fields.department ?? registry?.department ?? user.department,
          year: fields.year ?? user.year,
          status: 'ID_PENDING_REVIEW',
        },
      });

      const verificationConfig = await app.configService.getVerification();
      if (verificationConfig.autoApprove && registryMatch) {
        await approvePassengerCase(app, verification, 'system:auto', 'Auto-approved with registry match');
      } else {
        await emitVerificationUpdate(app, auth.id);
      }
      await app.prisma.auditLog.create({
        data: {
          adminId: 'system',
          action: 'verification.submitted',
          targetType: 'IdentityVerification',
          targetId: verification.id,
          after: { type: 'PASSENGER_ID', registryMatch, faceMatchScore } as object,
          reason: 'Passenger ID submission',
        },
      });
      return {
        case_id: verification.id,
        decision: verificationConfig.autoApprove && registryMatch ? 'APPROVED' : 'PENDING',
        status: verificationConfig.autoApprove && registryMatch ? 'VERIFIED_PASSENGER' : 'ID_PENDING_REVIEW',
        registry_match: registryMatch,
        face_match_score: faceMatchScore,
      };
    },
  );

  r.post(
    '/verification/liveness/session',
    { preHandler: [app.authenticate] },
    async () => {
      const actions = ['turn_head_left', 'blink_twice', 'smile'];
      return {
        session_id: `live_${randomUUID()}`,
        instructions: [actions[Math.floor(Math.random() * actions.length)]],
        simulated: true,
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      };
    },
  );

  r.get('/verification/status', { preHandler: [app.authenticate] }, async (request) => {
    const auth = request.authUser!;
    const user = await app.prisma.user.findUnique({
      where: { id: auth.id },
      include: { riderProfile: true, vehicles: true },
    });
    if (!user) throw notFound('User not found');
    const passengerCase = await latestVerification(app, auth.id, 'PASSENGER_ID');
    const riderCase = await latestVerification(app, auth.id, 'RIDER');
    const idVerified = user.status === 'VERIFIED_PASSENGER' || user.status === 'VERIFIED_RIDER';
    const passengerDecision = idVerified ? 'APPROVED' : (passengerCase?.decision ?? 'PENDING');
    const riderDecision = user.verificationTier === 'RIDER'
      ? 'APPROVED'
      : (riderCase?.decision ?? 'PENDING');
    const vehicle = user.vehicles[0];
    return {
      status: user.status,
      verification_tier: user.verificationTier,
      passenger: {
        decision: passengerDecision,
        submitted_at: dateIso(passengerCase?.createdAt),
        reason: passengerCase?.notes,
        steps: [
          { key: 'email', label: 'College email', status: user.emailVerified ? 'VERIFIED' : 'NOT_STARTED' },
          { key: 'phone', label: 'Phone number', status: user.phoneVerified ? 'VERIFIED' : 'NOT_STARTED' },
          {
            key: 'id_front',
            label: 'ID card front',
            status: passengerCase?.idFrontRef ? 'SUBMITTED' : 'NOT_STARTED',
          },
          {
            key: 'id_back',
            label: 'ID card back',
            status: passengerCase?.idBackRef ? 'SUBMITTED' : 'NOT_STARTED',
          },
          {
            key: 'selfie',
            label: 'Live selfie',
            status: passengerCase?.selfieRef ? 'SUBMITTED' : 'NOT_STARTED',
          },
          {
            key: 'review',
            label: 'Review',
            status:
              passengerDecision === 'APPROVED'
                ? 'VERIFIED'
                : passengerDecision === 'REJECTED'
                  ? 'REJECTED'
                  : passengerCase
                    ? 'IN_REVIEW'
                    : 'NOT_STARTED',
            reason: passengerCase?.notes ?? undefined,
          },
        ],
      },
      rider: {
        decision: riderDecision,
        reason: riderCase?.notes ?? user.riderProfile?.riderStatus,
        steps: [
          {
            key: 'licence',
            label: 'Driving licence',
            status: user.riderProfile?.licenceFrontRef
              ? user.riderProfile.riderStatus === 'APPROVED'
                ? 'VERIFIED'
                : 'SUBMITTED'
              : 'NOT_STARTED',
          },
          {
            key: 'vehicle',
            label: 'Vehicle + RC',
            status: vehicle
              ? vehicle.status === 'APPROVED'
                ? 'VERIFIED'
                : 'SUBMITTED'
              : 'NOT_STARTED',
          },
          {
            key: 'insurance',
            label: 'Insurance',
            status: vehicle?.insuranceValidTill ? 'SUBMITTED' : 'NOT_STARTED',
          },
          {
            key: 'review',
            label: 'Review',
            status:
              riderDecision === 'APPROVED'
                ? 'VERIFIED'
                : riderDecision === 'REJECTED'
                  ? 'REJECTED'
                  : riderCase || user.riderProfile
                    ? 'IN_REVIEW'
                    : 'NOT_STARTED',
            reason: riderCase?.notes ?? undefined,
          },
        ],
      },
      documents: [
        ...(user.riderProfile?.licenceValidTill
          ? [{ item: 'licence', valid_till: dateIso(user.riderProfile.licenceValidTill), status: 'VALID' }]
          : []),
        ...(vehicle?.insuranceValidTill
          ? [{ item: 'insurance', valid_till: dateIso(vehicle.insuranceValidTill), status: 'VALID' }]
          : []),
        ...(vehicle?.pollutionValidTill
          ? [{ item: 'pollution', valid_till: dateIso(vehicle.pollutionValidTill), status: 'VALID' }]
          : []),
      ],
    };
  });

  async function upsertRiderCase(
    userId: string,
    patch: Record<string, unknown>,
    refs: { selfieRef?: string; idFrontRef?: string } = {},
  ) {
    const existing = await app.prisma.identityVerification.findFirst({
      where: { userId, type: 'RIDER', decision: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    const merged = { ...((existing?.extracted as Record<string, unknown>) ?? {}), ...patch };
    if (existing) {
      return app.prisma.identityVerification.update({
        where: { id: existing.id },
        data: {
          extracted: merged as object,
          ...(refs.selfieRef ? { selfieRef: refs.selfieRef } : {}),
          ...(refs.idFrontRef ? { idFrontRef: refs.idFrontRef } : {}),
        },
      });
    }
    return app.prisma.identityVerification.create({
      data: {
        userId,
        type: 'RIDER',
        extracted: merged as object,
        livenessResult: 'simulated_pass',
        decision: 'PENDING',
        ...(refs.selfieRef ? { selfieRef: refs.selfieRef } : {}),
        ...(refs.idFrontRef ? { idFrontRef: refs.idFrontRef } : {}),
      },
    });
  }

  r.post(
    '/verification/rider/licence',
    { preHandler: [app.authenticate], schema: { body: LicenceSubmitRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      const body = request.body;
      const validTill = new Date(body.valid_till);
      if (Number.isNaN(validTill.getTime())) throw badRequest('Invalid licence validity date');
      const ageMs = body.date_of_birth ? Date.now() - new Date(body.date_of_birth).getTime() : null;
      if (ageMs !== null && ageMs / (365.25 * 24 * 3600 * 1000) < 18) {
        throw badRequest('Rider must be at least 18 years old');
      }
      const profile = await app.prisma.riderProfile.upsert({
        where: { userId: auth.id },
        create: {
          userId: auth.id,
          licenceNumberHash: `sha_${body.licence_number}`,
          licenceClasses: body.licence_classes,
          licenceValidTill: validTill,
          licenceFrontRef: body.front_ref,
          licenceBackRef: body.back_ref,
          riderStatus: 'PENDING_REVIEW',
        },
        update: {
          licenceNumberHash: `sha_${body.licence_number}`,
          licenceClasses: body.licence_classes,
          licenceValidTill: validTill,
          licenceFrontRef: body.front_ref,
          licenceBackRef: body.back_ref,
          riderStatus: 'PENDING_REVIEW',
        },
      });
      await app.prisma.user.update({
        where: { id: auth.id },
        data: { status: 'VEHICLE_PENDING_REVIEW' },
      });
      const verification = await upsertRiderCase(
        auth.id,
        {
          licence_number: body.licence_number,
          licence_classes: body.licence_classes,
          licence_valid_till: body.valid_till,
          licence_front: body.front_ref,
          licence_back: body.back_ref,
        },
        { selfieRef: body.front_ref },
      );
      await emitVerificationUpdate(app, auth.id);
      return { case_id: verification.id, rider_status: profile.riderStatus, decision: 'PENDING' };
    },
  );

  r.post(
    '/verification/rider/vehicle',
    { preHandler: [app.authenticate], schema: { body: VehicleSubmitRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      const body = request.body;
      const plate = body.plate.toUpperCase().replace(/\s+/g, '');
      const duplicate = await app.prisma.vehicle.findUnique({ where: { plate } });
      if (duplicate && duplicate.ownerUserId !== auth.id) {
        throw conflict('This vehicle plate is already registered to another account');
      }
      if (!/^[A-Z]{2}[0-9A-Z]{4,12}$/.test(plate)) {
        throw badRequest('Plate format looks invalid (example: KA01AB1234)');
      }
      const insuranceTill = body.insurance_valid_till ? new Date(body.insurance_valid_till) : null;
      const pollutionTill = body.pollution_valid_till ? new Date(body.pollution_valid_till) : null;
      const vehicle = duplicate
        ? await app.prisma.vehicle.update({
            where: { id: duplicate.id },
            data: {
              type: body.type,
              makeModel: body.make_model,
              colour: body.colour,
              rcRef: body.rc_ref,
              insuranceRef: body.insurance_ref,
              insuranceValidTill: insuranceTill,
              pollutionValidTill: pollutionTill,
              photos: body.photos,
              ownerDeclarationRef: body.owner_declaration_ref,
              status: 'PENDING_REVIEW',
            },
          })
        : await app.prisma.vehicle.create({
            data: {
              ownerUserId: auth.id,
              type: body.type,
              makeModel: body.make_model,
              colour: body.colour,
              plate,
              rcRef: body.rc_ref,
              insuranceRef: body.insurance_ref,
              insuranceValidTill: insuranceTill,
              pollutionValidTill: pollutionTill,
              photos: body.photos,
              ownerDeclarationRef: body.owner_declaration_ref,
              status: 'PENDING_REVIEW',
            },
          });
      await app.prisma.user.update({
        where: { id: auth.id },
        data: {
          status: 'VEHICLE_PENDING_REVIEW',
          ...(auth.id ? {} : {}),
        },
      });
      const verification = await upsertRiderCase(auth.id, {
        plate,
        vehicle_type: body.type,
        make_model: body.make_model,
        colour: body.colour,
        rc_ref: body.rc_ref,
        insurance_ref: body.insurance_ref,
        insurance_valid_till: body.insurance_valid_till,
        pollution_valid_till: body.pollution_valid_till,
        vehicle_photos: body.photos,
        owner_declaration_ref: body.owner_declaration_ref,
      });
      await emitVerificationUpdate(app, auth.id);
      return {
        case_id: verification.id,
        vehicle: toVehicle(vehicle),
        decision: 'PENDING',
      };
    },
  );

  r.post(
    '/verification/rider/insurance',
    { preHandler: [app.authenticate], schema: { body: InsuranceSubmitRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      const vehicle = await app.prisma.vehicle.findUnique({ where: { id: request.body.vehicle_id } });
      if (!vehicle || vehicle.ownerUserId !== auth.id) throw forbidden('Vehicle not found for this account');
      const validTill = new Date(request.body.valid_till);
      if (Number.isNaN(validTill.getTime())) throw badRequest('Invalid insurance validity date');
      const updated = await app.prisma.vehicle.update({
        where: { id: vehicle.id },
        data: { insuranceRef: request.body.policy_ref, insuranceValidTill: validTill, status: 'PENDING_REVIEW' },
      });
      const verification = await upsertRiderCase(auth.id, {
        insurance_ref: request.body.policy_ref,
        insurance_valid_till: request.body.valid_till,
        insurance_vehicle_id: vehicle.id,
      });
      await emitVerificationUpdate(app, auth.id);
      return { case_id: verification.id, vehicle: toVehicle(updated) };
    },
  );

  r.post(
    '/verification/rider/declarations',
    { preHandler: [app.authenticate], schema: { body: DeclarationsSubmitRequestSchema } },
    async (request) => {
      const auth = request.authUser!;
      await app.prisma.user.update({
        where: { id: auth.id },
        data: {
          consents: {
            ...((await app.prisma.user.findUnique({ where: { id: auth.id } }))?.consents as object),
            safety_code_accepted: true,
          } as object,
        },
      });
      const verification = await upsertRiderCase(auth.id, {
        declarations: request.body.declaration_ids,
        declarations_accepted_at: new Date().toISOString(),
      });
      return { case_id: verification.id, accepted: true };
    },
  );

  r.post(
    '/verification/resubmit/:id',
    { preHandler: [app.authenticate], schema: { body: ResubmitRequestSchema, params: IdParamSchema } },
    async (request) => {
      const auth = request.authUser!;
      const verification = await app.prisma.identityVerification.findUnique({
        where: { id: request.params.id },
      });
      if (!verification) throw notFound('Verification case not found');
      if (verification.userId !== auth.id) throw forbidden('Not your case');
      const merged = {
        ...((verification.extracted as Record<string, unknown>) ?? {}),
        ...(request.body.refs ?? {}),
      };
      const updated = await app.prisma.identityVerification.update({
        where: { id: verification.id },
        data: { decision: 'PENDING', extracted: merged as object, notes: request.body.note ?? null },
      });
      await emitVerificationUpdate(app, auth.id);
      return { case_id: updated.id, decision: 'PENDING' };
    },
  );

  // ---- Vehicles -----------------------------------------------------------
  r.get('/vehicles', { preHandler: [app.authenticate] }, async (request) => {
    const vehicles = await app.prisma.vehicle.findMany({
      where: { ownerUserId: request.authUser!.id },
      orderBy: { createdAt: 'desc' },
    });
    return { vehicles: vehicles.map(toVehicle) };
  });

  r.patch(
    '/vehicles/:id',
    {
      preHandler: [app.authenticate],
      schema: {
        params: IdParamSchema,
        body: z.object({
          make_model: z.string().min(1).max(80).optional(),
          colour: z.string().min(1).max(40).optional(),
          photos: z.array(z.string()).optional(),
        }),
      },
    },
    async (request) => {
      const auth = request.authUser!;
      const vehicle = await app.prisma.vehicle.findUnique({ where: { id: request.params.id } });
      if (!vehicle || vehicle.ownerUserId !== auth.id) throw notFound('Vehicle not found');
      const updated = await app.prisma.vehicle.update({
        where: { id: vehicle.id },
        data: {
          makeModel: request.body.make_model,
          colour: request.body.colour,
          photos: request.body.photos,
          status: 'PENDING_REVIEW',
        },
      });
      return { vehicle: toVehicle(updated) };
    },
  );

  r.delete(
    '/vehicles/:id',
    { preHandler: [app.authenticate], schema: { params: IdParamSchema } },
    async (request, reply) => {
      const auth = request.authUser!;
      const vehicle = await app.prisma.vehicle.findUnique({ where: { id: request.params.id } });
      if (!vehicle || vehicle.ownerUserId !== auth.id) throw notFound('Vehicle not found');
      await app.prisma.vehicle.update({ where: { id: vehicle.id }, data: { status: 'ARCHIVED' } });
      return reply.status(204).send();
    },
  );
};

export default verificationRoutes;
