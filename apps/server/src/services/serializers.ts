import type { RiderProfile, User, Vehicle } from '@prisma/client';
import type { UserSummary } from '@campus-pool/shared';

export function dateIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function toUserSummary(
  user: User,
  opts: { riderProfile?: RiderProfile | null; isRider?: boolean } = {},
): UserSummary {
  return {
    id: user.id,
    college_email: user.collegeEmail,
    phone: user.phone,
    display_name: user.displayName,
    roll_no: user.rollNo,
    department: user.department,
    year: user.year,
    gender: user.gender,
    avatar_url: user.avatarUrl,
    status: user.status as UserSummary['status'],
    verification_tier: user.verificationTier as UserSummary['verification_tier'],
    email_verified: user.emailVerified,
    phone_verified: user.phoneVerified,
    rating_avg: opts.riderProfile?.ratingAvg ?? null,
    rider_status: opts.riderProfile?.riderStatus ?? null,
    is_rider: opts.isRider ?? user.verificationTier === 'RIDER',
    created_at: user.createdAt.toISOString(),
  };
}

export function toVehicle(vehicle: Vehicle) {
  return {
    id: vehicle.id,
    type: vehicle.type as 'TWO_WHEELER' | 'FOUR_WHEELER',
    make_model: vehicle.makeModel,
    colour: vehicle.colour,
    plate: vehicle.plate,
    insurance_valid_till: dateIso(vehicle.insuranceValidTill),
    pollution_valid_till: dateIso(vehicle.pollutionValidTill),
    photos: vehicle.photos,
    status: vehicle.status,
  };
}

export function parseEmergencyContacts(raw: unknown): Array<{ name: string; phone: string; relation?: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is { name: string; phone: string; relation?: string } => {
      return Boolean(c && typeof c === 'object' && 'name' in c && 'phone' in c);
    })
    .slice(0, 3);
}

export function parseConsents(raw: unknown) {
  const defaults = {
    location_during_rides: true,
    contact_for_sharing: false,
    marketing: false,
    terms_accepted: false,
    safety_code_accepted: false,
  };
  if (!raw || typeof raw !== 'object') return defaults;
  return { ...defaults, ...(raw as Record<string, boolean>) };
}
