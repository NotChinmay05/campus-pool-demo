import { z } from 'zod';
import {
  ADMIN_ROLES,
  INCIDENT_STATES,
  INCIDENT_TYPES,
  OFFER_STATES,
  PROPOSAL_STATES,
  REQUEST_STATES,
  RIDE_STATES,
  USER_STATUSES,
  VEHICLE_TYPES,
  VERIFICATION_DECISIONS,
  VERIFICATION_TIERS,
} from './constants';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------
export const LatLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof LatLngSchema>;

export const PlaceSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  label: z.string().max(160).optional(),
  place_id: z.string().optional(),
  kind: z.string().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

export const MoneySchema = z.object({
  amount: z.number().int().nonnegative(),
  currency: z.string().default('INR'),
});
export type Money = z.infer<typeof MoneySchema>;

export const FareEstimateSchema = z.object({
  min: z.number().int().nonnegative(),
  max: z.number().int().nonnegative(),
  currency: z.string().default('INR'),
  auto_comparison: z.number().int().nonnegative().optional(),
  distance_m: z.number().nonnegative().optional(),
});
export type FareEstimate = z.infer<typeof FareEstimateSchema>;

export const ErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
    request_id: z.string().optional(),
  }),
});

export const PaginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const IdParamSchema = z.object({ id: z.string().min(1) });

// ---------------------------------------------------------------------------
// Users / auth
// ---------------------------------------------------------------------------
export const DeviceInfoSchema = z.object({
  platform: z.string().max(40).optional(),
  app_version: z.string().max(40).optional(),
  device_name: z.string().max(120).optional(),
  push_token: z.string().max(400).optional(),
});
export type DeviceInfo = z.infer<typeof DeviceInfoSchema>;

export const EmergencyContactSchema = z.object({
  name: z.string().min(1).max(80),
  phone: z.string().min(6).max(20),
  relation: z.string().max(40).optional(),
});
export type EmergencyContact = z.infer<typeof EmergencyContactSchema>;

export const ConsentsSchema = z.object({
  location_during_rides: z.boolean().default(true),
  contact_for_sharing: z.boolean().default(false),
  marketing: z.boolean().default(false),
  terms_accepted: z.boolean().default(false),
  safety_code_accepted: z.boolean().default(false),
});
export type Consents = z.infer<typeof ConsentsSchema>;

export const UserSummarySchema = z.object({
  id: z.string(),
  college_email: z.string(),
  phone: z.string(),
  display_name: z.string(),
  roll_no: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
  year: z.number().int().nullable().optional(),
  gender: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  status: z.enum(USER_STATUSES),
  verification_tier: z.enum(VERIFICATION_TIERS),
  email_verified: z.boolean(),
  phone_verified: z.boolean(),
  rating_avg: z.number().nullable().optional(),
  rider_status: z.string().nullable().optional(),
  is_rider: z.boolean().optional(),
  created_at: z.string(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const MeResponseSchema = UserSummarySchema.extend({
  emergency_contacts: z.array(EmergencyContactSchema).default([]),
  consents: ConsentsSchema,
  licence_valid_till: z.string().nullable().optional(),
  insurance_valid_till: z.string().nullable().optional(),
  vehicles: z.array(z.lazy(() => VehicleSchema)).optional(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

export const EmailOtpRequestSchema = z.object({
  email: z.string().email(),
});
export const OtpChallengeResponseSchema = z.object({
  challenge_id: z.string(),
  expires_at: z.string(),
  dev_code: z.string().optional(),
});
export type OtpChallenge = z.infer<typeof OtpChallengeResponseSchema>;
export const VerifyEmailRequestSchema = z.object({
  challenge_id: z.string(),
  code: z.string().min(4).max(8),
});
export const VerifyEmailResponseSchema = z.object({
  signup_token: z.string(),
  email: z.string(),
});
export type VerifyEmailResponse = z.infer<typeof VerifyEmailResponseSchema>;
export const PhoneOtpRequestSchema = z.object({
  phone: z.string().min(6).max(20),
  signup_token: z.string().optional(),
});
export const VerifyPhoneRequestSchema = z.object({
  challenge_id: z.string(),
  code: z.string().min(4).max(8),
  device_info: DeviceInfoSchema.optional(),
});
export const AuthTokensSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  user: UserSummarySchema,
  is_new_user: z.boolean().optional(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;
export const RefreshRequestSchema = z.object({ refresh_token: z.string() });
export const LogoutRequestSchema = z.object({ refresh_token: z.string().optional() });

export const UpdateMeRequestSchema = z.object({
  display_name: z.string().min(1).max(80).optional(),
  avatar_url: z.string().max(500).optional(),
  gender: z.string().max(30).optional(),
  department: z.string().max(80).optional(),
  year: z.number().int().min(1).max(8).optional(),
  emergency_contacts: z.array(EmergencyContactSchema).max(3).optional(),
  consents: ConsentsSchema.partial().optional(),
});

// ---------------------------------------------------------------------------
// Verification / vehicles
// ---------------------------------------------------------------------------
export const UploadResponseSchema = z.object({
  ref: z.string(),
  url: z.string(),
  kind: z.string(),
  size: z.number().optional(),
});
export type UploadResponse = z.infer<typeof UploadResponseSchema>;

export const ExtractedIdFieldsSchema = z.object({
  name: z.string().optional(),
  roll_no: z.string().optional(),
  department: z.string().optional(),
  programme: z.string().optional(),
  year: z.number().int().optional(),
  valid_till: z.string().optional(),
});
export type ExtractedIdFields = z.infer<typeof ExtractedIdFieldsSchema>;

export const IdSubmitRequestSchema = z.object({
  front_ref: z.string().min(1),
  back_ref: z.string().min(1),
  selfie_ref: z.string().min(1),
  liveness_session_id: z.string().optional(),
  confirmed_fields: ExtractedIdFieldsSchema,
});
export const VerificationStepSchema = z.object({
  key: z.string(),
  label: z.string(),
  status: z.enum(['NOT_STARTED', 'SUBMITTED', 'IN_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED']),
  reason: z.string().optional(),
  action: z.string().optional(),
});
export const VerificationStatusSchema = z.object({
  status: z.enum(USER_STATUSES),
  verification_tier: z.enum(VERIFICATION_TIERS),
  passenger: z.object({
    decision: z.enum(VERIFICATION_DECISIONS),
    steps: z.array(VerificationStepSchema),
    reason: z.string().nullable().optional(),
    submitted_at: z.string().nullable().optional(),
  }),
  rider: z.object({
    decision: z.enum(VERIFICATION_DECISIONS),
    steps: z.array(VerificationStepSchema),
    reason: z.string().nullable().optional(),
  }),
  documents: z.array(
    z.object({
      item: z.string(),
      valid_till: z.string().nullable().optional(),
      status: z.string(),
    }),
  ),
});
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const VehicleSchema = z.object({
  id: z.string(),
  type: z.enum(VEHICLE_TYPES),
  make_model: z.string(),
  colour: z.string(),
  plate: z.string(),
  insurance_valid_till: z.string().nullable().optional(),
  pollution_valid_till: z.string().nullable().optional(),
  photos: z.array(z.string()).default([]),
  status: z.string(),
});
export type Vehicle = z.infer<typeof VehicleSchema>;

export const LicenceSubmitRequestSchema = z.object({
  front_ref: z.string().min(1),
  back_ref: z.string().min(1),
  licence_number: z.string().min(4).max(40),
  licence_classes: z.array(z.string()).default([]),
  valid_till: z.string(),
  date_of_birth: z.string().optional(),
  confirmed_fields: z.record(z.string(), z.unknown()).optional(),
});

export const VehicleSubmitRequestSchema = z.object({
  type: z.enum(VEHICLE_TYPES),
  plate: z.string().min(4).max(20),
  make_model: z.string().min(1).max(80),
  colour: z.string().min(1).max(40),
  rc_ref: z.string().min(1),
  insurance_ref: z.string().optional(),
  insurance_valid_till: z.string().optional(),
  pollution_valid_till: z.string().optional(),
  photos: z.array(z.string()).default([]),
  owner_declaration_ref: z.string().optional(),
});

export const InsuranceSubmitRequestSchema = z.object({
  vehicle_id: z.string().min(1),
  policy_ref: z.string().min(1),
  valid_till: z.string(),
});

export const DeclarationsSubmitRequestSchema = z.object({
  declaration_ids: z.array(z.string()).min(1),
});

export const ResubmitRequestSchema = z.object({
  item: z.string().min(1),
  refs: z.record(z.string(), z.string()).optional(),
  note: z.string().max(1000).optional(),
});

// ---------------------------------------------------------------------------
// Places / routing
// ---------------------------------------------------------------------------
export const PlaceSearchQuerySchema = z.object({
  q: z.string().min(1).max(120),
  near: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});
export const PlaceSearchResultSchema = z.object({
  place_id: z.string(),
  label: z.string(),
  lat: z.number(),
  lng: z.number(),
  kind: z.string().optional(),
  source: z.enum(['campus', 'nominatim']),
});
export const PlaceSearchResponseSchema = z.object({
  results: z.array(PlaceSearchResultSchema),
});
export type PlaceSearchResult = z.infer<typeof PlaceSearchResultSchema>;
export const ReverseRequestSchema = LatLngSchema;
export const ReverseResponseSchema = z.object({
  label: z.string(),
  lat: z.number(),
  lng: z.number(),
  source: z.string(),
});
export const SnapRequestSchema = z.object({
  point: LatLngSchema,
  profile: z.enum(['car', 'foot']).default('car'),
});
export const SnapResponseSchema = z.object({
  snapped: LatLngSchema,
  distance_m: z.number(),
  suggested_pickup_points: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        lat: z.number(),
        lng: z.number(),
        distance_m: z.number(),
      }),
    )
    .default([]),
});
export const RoutePreviewRequestSchema = z.object({
  origin: LatLngSchema,
  destination: LatLngSchema,
  waypoints: z.array(LatLngSchema).max(8).optional(),
  profile: z.enum(['car', 'foot']).default('car'),
});
export const RoutePreviewResponseSchema = z.object({
  distance_m: z.number(),
  duration_s: z.number(),
  polyline: z.string(),
  coordinates: z.array(LatLngSchema),
  source: z.enum(['osrm', 'fallback']),
});
export type RoutePreview = z.infer<typeof RoutePreviewResponseSchema>;

export const ServiceAreaValidateRequestSchema = z.object({
  points: z.array(LatLngSchema).min(1).max(4),
});
export const ServiceAreaValidateResponseSchema = z.object({
  valid: z.boolean(),
  message: z.string().optional(),
  mode: z.enum(['campus_anchored', 'open_city']),
  checked: z.array(
    z.object({ lat: z.number(), lng: z.number(), valid: z.boolean(), distance_to_campus_m: z.number() }),
  ),
});

export const PickupPointSchema = z.object({
  id: z.string(),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  kind: z.string(),
  distance_m: z.number().optional(),
});

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------
export const OfferPreferencesSchema = z.object({
  women_only: z.boolean().default(false),
  same_department: z.boolean().default(false),
  must_be_on_route: z.boolean().default(false),
  max_walk_m: z.number().int().min(100).max(1500).default(400),
  vehicle: z.enum(['any', 'TWO_WHEELER', 'FOUR_WHEELER']).optional(),
});
export type OfferPreferences = z.infer<typeof OfferPreferencesSchema>;

export const CreateOfferRequestSchema = z.object({
  vehicle_id: z.string().min(1),
  start: PlaceSchema,
  destination: PlaceSchema,
  depart_time: z.string(),
  free_seats: z.number().int().min(1).max(4),
  max_detour_m: z.number().int().min(0).max(10000).default(1500),
  preferences: OfferPreferencesSchema.default({
    women_only: false,
    same_department: false,
    must_be_on_route: false,
    max_walk_m: 400,
  }),
});
export type CreateOfferRequest = z.infer<typeof CreateOfferRequestSchema>;

export const OfferRouteSchema = z.object({
  distance_m: z.number(),
  duration_s: z.number(),
  node_count: z.number(),
  polyline: z.string(),
  coordinates: z.array(LatLngSchema).optional(),
  source: z.enum(['osrm', 'fallback']).optional(),
});

export const OfferResponseSchema = z.object({
  offer_id: z.string(),
  rider_id: z.string(),
  vehicle_id: z.string(),
  start: PlaceSchema,
  destination: PlaceSchema,
  depart_time: z.string(),
  free_seats: z.number(),
  total_seats: z.number(),
  max_detour_m: z.number(),
  preferences: OfferPreferencesSchema,
  state: z.enum(OFFER_STATES),
  accepting: z.boolean(),
  progress_order: z.number(),
  route: OfferRouteSchema.extend({ coordinates: z.array(LatLngSchema) }).optional(),
  created_at: z.string(),
});
export type OfferResponse = z.infer<typeof OfferResponseSchema>;

export const OfferLocationRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const OfferLocationResponseSchema = z.object({
  offer_id: z.string(),
  progress_order: z.number(),
  nearest_node_id: z.string().nullable(),
  distance_from_route_m: z.number().nullable(),
});

export const ProposalReasonsSchema = z.record(z.string(), z.string());

export const ProposalSummarySchema = z.object({
  proposal_id: z.string(),
  request_id: z.string(),
  offer_id: z.string(),
  state: z.enum(PROPOSAL_STATES),
  passenger: z.object({
    id: z.string(),
    name: z.string(),
    rating: z.number().nullable().optional(),
    verified: z.boolean(),
    department: z.string().nullable().optional(),
    avatar_url: z.string().nullable().optional(),
  }),
  pickup: PlaceSchema,
  drop: PlaceSchema,
  pickup_node: z.object({ node_id: z.string(), order: z.number(), lat: z.number(), lng: z.number() }),
  drop_node: z.object({ node_id: z.string(), order: z.number(), lat: z.number(), lng: z.number() }),
  walk_to_pickup_m: z.number(),
  walk_from_drop_m: z.number(),
  score_m: z.number(),
  detour: z.object({ distance_m: z.number(), duration_s: z.number() }),
  fare: MoneySchema,
  pickup_eta_s: z.number(),
  seats: z.number().default(1),
  decision_deadline: z.string().nullable().optional(),
  reasons: ProposalReasonsSchema,
  created_at: z.string(),
});
export type ProposalSummary = z.infer<typeof ProposalSummarySchema>;

export const RecommendResponseSchema = z.object({ proposals: z.array(ProposalSummarySchema) });

export const RejectProposalRequestSchema = z.object({
  reason: z
    .enum(['too_far', 'wrong_timing', 'uncomfortable', 'other'])
    .default('other'),
  note: z.string().max(300).optional(),
});

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------
export const RequestPreferencesSchema = z.object({
  vehicle: z.enum(['any', 'TWO_WHEELER', 'FOUR_WHEELER']).default('any'),
  women_only: z.boolean().default(false),
  max_walk_m: z.number().int().min(100).max(1500).default(400),
});
export type RequestPreferences = z.infer<typeof RequestPreferencesSchema>;

export const EstimateRequestSchema = z.object({
  pickup: PlaceSchema,
  drop: PlaceSchema,
  requested_time: z.string().optional(),
  seats: z.number().int().min(1).max(3).default(1),
  preferences: RequestPreferencesSchema.optional(),
});
export const EstimateResponseSchema = z.object({
  fare_estimate: FareEstimateSchema,
  distance_m: z.number(),
  duration_s: z.number(),
  potential_riders: z.number(),
  currency: z.string().default('INR'),
});

export const CreateRequestSchema = z.object({
  pickup: PlaceSchema,
  drop: PlaceSchema,
  requested_time: z.string(),
  seats: z.number().int().min(1).max(3).default(1),
  preferences: RequestPreferencesSchema.default({ vehicle: 'any', women_only: false, max_walk_m: 400 }),
  payment_method: z.enum(['wallet', 'cash']).default('wallet'),
});
export type CreateRequest = z.infer<typeof CreateRequestSchema>;

export const RequestResponseSchema = z.object({
  request_id: z.string(),
  passenger_id: z.string(),
  pickup: PlaceSchema,
  drop: PlaceSchema,
  requested_time: z.string(),
  seats: z.number(),
  preferences: RequestPreferencesSchema,
  state: z.enum(REQUEST_STATES),
  valid_until: z.string().nullable(),
  widening_level: z.number(),
  fare_estimate: FareEstimateSchema.nullable().optional(),
  distance_m: z.number().nullable().optional(),
  duration_s: z.number().nullable().optional(),
  proposed_count: z.number().default(0),
  ride_id: z.string().nullable().optional(),
  created_at: z.string(),
});
export type RequestResponse = z.infer<typeof RequestResponseSchema>;

export const CancelRequestSchema = z.object({ reason: z.string().max(300).optional() });
export const WidenRequestSchema = z.object({ level: z.number().int().min(1).max(5).optional() });

// ---------------------------------------------------------------------------
// Rides
// ---------------------------------------------------------------------------
export const RidePartySchema = z.object({
  id: z.string(),
  name: z.string(),
  rating: z.number().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
  phone_masked: z.string().optional(),
  verified: z.boolean().optional(),
});

export const RideVehicleSchema = z.object({
  type: z.enum(VEHICLE_TYPES),
  make_model: z.string(),
  colour: z.string(),
  plate: z.string(),
  photo: z.string().nullable().optional(),
});

export const RideDetailSchema = z.object({
  ride_id: z.string(),
  request_id: z.string(),
  offer_id: z.string(),
  state: z.enum(RIDE_STATES),
  role: z.enum(['passenger', 'rider']),
  passenger: RidePartySchema,
  rider: RidePartySchema,
  vehicle: RideVehicleSchema,
  pickup: PlaceSchema,
  drop: PlaceSchema,
  pickup_node: z.object({ lat: z.number(), lng: z.number(), order: z.number() }).nullable().optional(),
  drop_node: z.object({ lat: z.number(), lng: z.number(), order: z.number() }).nullable().optional(),
  otp: z.string().nullable().optional(),
  fare_locked: z.number(),
  fare_final: z.number().nullable().optional(),
  distance_m: z.number().nullable().optional(),
  currency: z.string().default('INR'),
  walking_pickup_m: z.number().optional(),
  walking_drop_m: z.number().optional(),
  eta_s: z.number().nullable().optional(),
  created_at: z.string(),
  arrived_at: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  share_token: z.string().nullable().optional(),
});
export type RideDetail = z.infer<typeof RideDetailSchema>;

export const StartRideSchema = z.object({
  otp: z.string().regex(/^\d{4}$/),
  location: LatLngSchema.optional(),
});
export const CompleteRideSchema = z.object({
  location: LatLngSchema.optional(),
  distance_m: z.number().nonnegative().optional(),
});
export const EndEarlySchema = z.object({
  location: LatLngSchema.optional(),
  distance_m: z.number().nonnegative().optional(),
  reason: z.string().max(300),
});
export const CancelRideSchema = z.object({
  reason: z.string().max(300).optional(),
  by: z.enum(['passenger', 'rider']).optional(),
});
export const LocationPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().optional(),
  speed: z.number().nonnegative().optional(),
  heading: z.number().optional(),
  ts: z.string().optional(),
});
export const LocationsBatchSchema = z.object({
  points: z.array(LocationPointSchema).min(1).max(500),
});
export const TrackResponseSchema = z.object({
  ride_id: z.string(),
  state: z.enum(RIDE_STATES),
  position: LatLngSchema.nullable(),
  heading: z.number().nullable().optional(),
  speed_kmh: z.number().nullable().optional(),
  eta_s: z.number().nullable().optional(),
  last_update: z.string().nullable(),
  connection: z.enum(['ok', 'weak', 'unknown']).default('unknown'),
});
export type TrackResponse = z.infer<typeof TrackResponseSchema>;
export const RideMessageSchema = z.object({
  id: z.string(),
  ride_id: z.string(),
  sender_id: z.string(),
  body: z.string().max(1000),
  created_at: z.string(),
});
export const SendMessageSchema = z.object({ body: z.string().min(1).max(1000) });
export const MaskedCallResponseSchema = z.object({
  session_id: z.string(),
  proxy_number: z.string(),
  expires_at: z.string(),
  demo: z.boolean(),
});
export const RatingRequestSchema = z.object({
  stars: z.number().int().min(1).max(5),
  tags: z.array(z.string()).max(8).default([]),
  comment: z.string().max(500).optional(),
});
export const ReportRequestSchema = z.object({
  category: z.enum(['safety', 'behaviour', 'payment', 'lost_item', 'vehicle_mismatch', 'other']),
  details: z.string().max(1500),
  attachments: z.array(z.string()).max(5).default([]),
});
export const ReceiptSchema = z.object({
  ride_id: z.string(),
  fare_locked: z.number(),
  fare_final: z.number(),
  currency: z.string(),
  breakdown: z.array(z.object({ label: z.string(), amount: z.number() })),
  paid_at: z.string().nullable(),
  passenger: z.string().optional(),
  rider: z.string().optional(),
});
export type Receipt = z.infer<typeof ReceiptSchema>;
export const ShareResponseSchema = z.object({ token: z.string(), url: z.string(), expires_at: z.string() });

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------
export const SosRequestSchema = z.object({
  ride_id: z.string().optional(),
  location: LatLngSchema,
  mode: z.enum(['loud', 'silent']).default('loud'),
});
export const SosResponseSchema = z.object({ incident_id: z.string(), created_at: z.string() });
export const CheckinRespondSchema = z.object({ response: z.enum(['ok', 'help']) });

// ---------------------------------------------------------------------------
// Wallet
// ---------------------------------------------------------------------------
export const WalletResponseSchema = z.object({
  wallet_id: z.string(),
  balance: z.number(),
  currency: z.string().default('INR'),
  holds: z.number().default(0),
  entries: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      direction: z.enum(['DEBIT', 'CREDIT']),
      amount: z.number(),
      status: z.string(),
      description: z.string().nullable().optional(),
      ride_id: z.string().nullable().optional(),
      created_at: z.string(),
    }),
  ),
});
export type WalletResponse = z.infer<typeof WalletResponseSchema>;
export const TopupRequestSchema = z.object({ amount: z.number().int().min(1000).max(500000) });
export const TopupResponseSchema = z.object({
  wallet_id: z.string(),
  amount: z.number(),
  balance: z.number(),
  simulated: z.boolean().default(true),
});

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
export const AdminLoginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
export const AdminLoginResponseSchema = z.object({
  access_token: z.string(),
  admin: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    role: z.enum(ADMIN_ROLES),
    mfa_required: z.boolean().default(false),
  }),
});
export const AdminMfaSchema = z.object({ challenge_id: z.string(), code: z.string() });

export const VerificationCaseSchema = z.object({
  id: z.string(),
  user: UserSummarySchema,
  type: z.enum(['PASSENGER_ID', 'RIDER']),
  status: z.enum(VERIFICATION_DECISIONS),
  submitted_at: z.string(),
  sla_due_at: z.string().nullable().optional(),
  extracted: z.record(z.string(), z.unknown()).default({}),
  registry_match: z.boolean().nullable().optional(),
  face_match_score: z.number().nullable().optional(),
  liveness_result: z.string().nullable().optional(),
  documents: z.array(z.object({ key: z.string(), url: z.string(), label: z.string() })),
  flags: z.array(z.string()).default([]),
  notes: z.string().nullable().optional(),
});
export type VerificationCase = z.infer<typeof VerificationCaseSchema>;
export const VerificationDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'request_changes']),
  reason_codes: z.array(z.string()).default([]),
  notes: z.string().max(1000).optional(),
  type: z.enum(['PASSENGER_ID', 'RIDER']).default('PASSENGER_ID'),
});

export const AdminUserActionSchema = z.object({
  action: z.enum(['warn', 'suspend', 'restore', 'ban', 'force_reverify']),
  reason: z.string().min(1).max(1000),
});

export const AdminConfigUpdateSchema = z.object({
  value: z.unknown(),
  reason: z.string().min(1).max(500),
});

export const AdminLiveMapSchema = z.object({
  rides: z.array(
    z.object({
      ride_id: z.string(),
      state: z.enum(RIDE_STATES),
      rider: z.string(),
      passenger: z.string(),
      position: LatLngSchema.nullable(),
      last_seen: z.string().nullable(),
      pickup: PlaceSchema,
      drop: PlaceSchema,
    }),
  ),
  offers: z.array(
    z.object({
      offer_id: z.string(),
      rider: z.string(),
      state: z.enum(OFFER_STATES),
      free_seats: z.number(),
      start: PlaceSchema,
      destination: PlaceSchema,
    }),
  ),
  requests: z.array(
    z.object({
      request_id: z.string(),
      passenger: z.string(),
      state: z.enum(REQUEST_STATES),
      pickup: PlaceSchema,
      drop: PlaceSchema,
      created_at: z.string(),
    }),
  ),
});

export const IncidentSchema = z.object({
  id: z.string(),
  ride_id: z.string().nullable().optional(),
  type: z.enum(INCIDENT_TYPES),
  severity: z.string(),
  state: z.enum(INCIDENT_STATES),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  notes: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  ride: z
    .object({
      ride_id: z.string(),
      rider: z.string(),
      passenger: z.string(),
      state: z.enum(RIDE_STATES),
    })
    .nullable()
    .optional(),
});
export const IncidentActionSchema = z.object({
  action: z.enum(['acknowledge', 'resolve', 'false_alarm', 'escalate', 'note']),
  notes: z.string().max(2000).optional(),
  classification: z.string().max(120).optional(),
});

export const AuditLogEntrySchema = z.object({
  id: z.string(),
  admin_id: z.string(),
  action: z.string(),
  target_type: z.string(),
  target_id: z.string(),
  reason: z.string().nullable().optional(),
  before: z.unknown().nullable().optional(),
  after: z.unknown().nullable().optional(),
  created_at: z.string(),
});

export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export const AdminConfigEntrySchema = z.object({
  key: z.string(),
  value: z.unknown(),
  version: z.number(),
  updated_at: z.string(),
  changed_by: z.string().nullable().optional(),
});
export type AdminConfigEntry = z.infer<typeof AdminConfigEntrySchema>;

// ---------------------------------------------------------------------------
// Real-time event contracts
// ---------------------------------------------------------------------------
export const SocketEventSchema = z.object({
  event: z.string(),
  seq: z.number().optional(),
  ts: z.string().optional(),
});

export const ProposalCreatedEventSchema = ProposalSummarySchema;
export const ProposalWithdrawnEventSchema = z.object({
  proposal_id: z.string(),
  request_id: z.string(),
  offer_id: z.string(),
  reason: z.string().optional(),
});
export const RequestStateChangedEventSchema = z.object({
  request_id: z.string(),
  state: z.enum(REQUEST_STATES),
  ride_id: z.string().nullable().optional(),
});
export const RequestWidenedEventSchema = z.object({
  request_id: z.string(),
  widening_level: z.number(),
  radius_m: z.number(),
  time_margin_s: z.number(),
  message: z.string(),
});
export const RequestAcceptedEventSchema = z.object({
  request_id: z.string(),
  ride: z.object({
    ride_id: z.string(),
    rider: RidePartySchema,
    vehicle: RideVehicleSchema,
    pickup: PlaceSchema,
    pickup_eta_s: z.number(),
    fare: z.number(),
  }),
});
export const RideStateChangedEventSchema = z.object({
  ride_id: z.string(),
  state: z.enum(RIDE_STATES),
  at: z.string().optional(),
});
export const RideLocationEventSchema = z.object({
  ride_id: z.string(),
  pos: LatLngSchema,
  heading: z.number().optional(),
  speed_kmh: z.number().optional(),
  eta_s: z.number().nullable().optional(),
  actor: z.enum(['rider', 'passenger']).default('rider'),
  ts: z.string(),
});
export const RideEtaUpdatedEventSchema = z.object({
  ride_id: z.string(),
  eta_s: z.number(),
  reason: z.string().optional(),
});
export const RideDeviationEventSchema = z.object({
  ride_id: z.string(),
  deviation_m: z.number(),
  duration_s: z.number(),
  state: z.string(),
});
export const SosCreatedEventSchema = z.object({
  incident_id: z.string(),
  ride_id: z.string().nullable().optional(),
  user_id: z.string().optional(),
  location: LatLngSchema,
  mode: z.enum(['loud', 'silent']),
  created_at: z.string(),
});
export const VerificationUpdatedEventSchema = z.object({
  user_id: z.string(),
  status: z.enum(USER_STATUSES),
  verification_tier: z.enum(VERIFICATION_TIERS),
  decision: z.enum(VERIFICATION_DECISIONS),
  reason: z.string().nullable().optional(),
});
export const WalletUpdatedEventSchema = z.object({
  wallet_id: z.string(),
  balance: z.number(),
  delta: z.number(),
  reason: z.string(),
});

// ---------------------------------------------------------------------------
// Socket channel subscriptions
// ---------------------------------------------------------------------------
export const SubscribeMessageSchema = z.object({
  channel: z.string().min(1).max(120),
});
export const LocationUpdateMessageSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().optional(),
  speed: z.number().optional(),
  heading: z.number().optional(),
  ts: z.string().optional(),
  ride_id: z.string().optional(),
  offer_id: z.string().optional(),
});
