import type { Prisma } from '@prisma/client';
import { RequestPreferencesSchema, type RequestResponse } from '@campus-pool/shared';

export type RequestForResponse = Prisma.RideRequestGetPayload<{
  include: { proposals: { select: { id: true; state: true } }; ride: { select: { id: true } } };
}>;

export function requestResponse(request: RequestForResponse): RequestResponse {
  const prefs = RequestPreferencesSchema.parse({
    vehicle: 'any',
    women_only: false,
    max_walk_m: 400,
    ...((request.preferences ?? {}) as Record<string, unknown>),
  });
  return {
    request_id: request.id,
    passenger_id: request.passengerId,
    pickup: {
      lat: request.pickupLat,
      lng: request.pickupLng,
      label: request.pickupLabel ?? undefined,
    },
    drop: {
      lat: request.dropLat,
      lng: request.dropLng,
      label: request.dropLabel ?? undefined,
    },
    requested_time: request.requestedTime.toISOString(),
    seats: request.seats,
    preferences: prefs,
    state: request.state as RequestResponse['state'],
    valid_until: request.validUntil?.toISOString() ?? null,
    widening_level: request.wideningLevel,
    fare_estimate:
      request.fareMin !== null && request.fareMax !== null
        ? {
            min: request.fareMin,
            max: request.fareMax,
            currency: 'INR',
            distance_m: request.distanceM ?? undefined,
          }
        : null,
    distance_m: request.distanceM,
    duration_s: request.durationS,
    proposed_count: request.proposals?.filter((p) => p.state === 'OFFERED').length ?? 0,
    ride_id: request.ride?.id ?? null,
    created_at: request.createdAt.toISOString(),
  };
}
