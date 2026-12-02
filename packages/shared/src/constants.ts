export const USER_STATUSES = [
  'UNREGISTERED',
  'EMAIL_VERIFIED',
  'PHONE_VERIFIED',
  'ID_PENDING_REVIEW',
  'VERIFIED_PASSENGER',
  'VEHICLE_PENDING_REVIEW',
  'VERIFIED_RIDER',
  'REJECTED',
  'SUSPENDED',
  'BANNED',
  'EXPIRED_DOCUMENTS',
  'DEACTIVATED',
] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const VERIFICATION_TIERS = ['NONE', 'PASSENGER', 'RIDER'] as const;
export type VerificationTier = (typeof VERIFICATION_TIERS)[number];

export const REQUEST_STATES = [
  'DRAFT',
  'SEARCHING',
  'OFFERED',
  'ACCEPTED',
  'PICKUP_PENDING',
  'ARRIVED',
  'IN_PROGRESS',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED_BY_PASSENGER',
  'CANCELLED_BY_RIDER',
  'INTERRUPTED',
  'DISPUTED',
] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const OFFER_STATES = [
  'INACTIVE',
  'ACTIVE',
  'PARTIALLY_FILLED',
  'FULL',
  'IN_TRANSIT',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type OfferState = (typeof OFFER_STATES)[number];

export const PROPOSAL_STATES = [
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'WITHDRAWN',
] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

export const RIDE_STATES = [
  'PICKUP_PENDING',
  'ARRIVED',
  'IN_PROGRESS',
  'COMPLETED',
  'INTERRUPTED',
  'CANCELLED',
  'DISPUTED',
] as const;
export type RideState = (typeof RIDE_STATES)[number];

export const VEHICLE_TYPES = ['TWO_WHEELER', 'FOUR_WHEELER'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const VERIFICATION_DECISIONS = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CHANGES_REQUESTED',
] as const;

export const INCIDENT_TYPES = ['SOS', 'DEVIATION', 'LONG_STOP', 'SPEED', 'EARLY_END', 'REPORT'] as const;
export const INCIDENT_STATES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'FALSE_ALARM'] as const;

export const ADMIN_ROLES = [
  'VERIFICATION_REVIEWER',
  'SUPPORT_AGENT',
  'SAFETY_OFFICER',
  'SUPER_ADMIN',
] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  NO_LONGER_AVAILABLE: 'NO_LONGER_AVAILABLE',
  SEAT_UNAVAILABLE: 'SEAT_UNAVAILABLE',
  UNVERIFIED: 'UNVERIFIED',
  BAD_STATE: 'BAD_STATE',
  OUTSIDE_SERVICE_AREA: 'OUTSIDE_SERVICE_AREA',
  RATE_LIMITED: 'RATE_LIMITED',
  DOCUMENT_EXPIRED: 'DOCUMENT_EXPIRED',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL: 'INTERNAL',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const APP_CONFIG_DEFAULTS = {
  matching: {
    radiusM: 400,
    radiusMinM: 250,
    radiusMaxM: 1200,
    timeMarginS: 900,
    maxWalkM: 400,
    minSharedM: 300,
    topK: 3,
    decisionTimeoutS: 40,
    requestWindowS: 150,
    safetyGapNodes: 2,
    detourTimeCapS: 480,
    scoreEpsilonM: 15,
    pairSelection: 'strict' as 'strict' | 'relaxed',
    adaptiveRadius: true,
  },
  service: {
    campusLat: 12.9141,
    campusLng: 77.6101,
    campusRadiusM: 15000,
    campusAnchored: true,
    cityRadiusM: 40000,
  },
  fare: {
    currency: 'INR',
    baseFare: 1500,
    minFare: 2000,
    maxFare: 30000,
    roundTo: 100,
    ratesPerKm: {
      TWO_WHEELER: 650,
      FOUR_WHEELER: 1050,
    },
    fuelCostPaisePerKm: {
      TWO_WHEELER: 320,
      FOUR_WHEELER: 700,
    },
    fuelCapMultiplier: 2.2,
    autoBenchmarkPerKm: 1800,
    platformFeePercent: 10,
    riderSharePercent: 90,
    detourCompensationPerKm: 200,
  },
  verification: {
    autoApprove: false,
    autoApproveSamplePercent: 100,
    registryRequired: true,
  },
  defaults: {
    maxWalkM: 400,
    maxDetourM: 1500,
    seatsTwoWheeler: 1,
    seatsFourWheeler: 3,
  },
} as const;

export const REQUEST_TERMINAL_STATES: RequestState[] = [
  'COMPLETED',
  'EXPIRED',
  'CANCELLED_BY_PASSENGER',
  'CANCELLED_BY_RIDER',
  'DISPUTED',
];

export const OFFER_ACTIVE_STATES: OfferState[] = ['ACTIVE', 'PARTIALLY_FILLED', 'IN_TRANSIT'];

export const NODE_SPACING_M = 75;
export const NODE_QUANTISATION = 4000; // ~25 m at the equator. See nodeGeneration.ts.
