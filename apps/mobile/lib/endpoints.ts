import { z } from 'zod';
import {
  AuthTokensSchema,
  MeResponseSchema,
  OfferResponseSchema,
  OtpChallengeResponseSchema,
  PlaceSearchResponseSchema,
  ProposalSummarySchema,
  ReceiptSchema,
  RequestResponseSchema,
  RideDetailSchema,
  TopupResponseSchema,
  TrackResponseSchema,
  UploadResponseSchema,
  VerificationStatusSchema,
  WalletResponseSchema,
  VerifyEmailResponseSchema,
  type AuthTokens,
  type MeResponse,
  type OfferResponse,
  type OtpChallenge,
  type PlaceSearchResult,
  type ProposalSummary,
  type Receipt,
  type RequestResponse,
  type RideDetail,
  type TrackResponse,
  type UploadResponse,
  type VerificationStatus,
  type WalletResponse,
} from '@campus-pool/shared';
import { api, uploadFile } from './api';

export const IdSubmitResponseSchema = z.object({
  case_id: z.string(),
  decision: z.string(),
  status: z.string(),
  registry_match: z.boolean(),
  face_match_score: z.number(),
});
export type IdSubmitResponse = z.infer<typeof IdSubmitResponseSchema>;

export const RiderStageResponseSchema = z.object({
  case_id: z.string(),
  rider_status: z.string().optional(),
  vehicle: z
    .object({
      id: z.string(),
      plate: z.string(),
      status: z.string(),
    })
    .optional(),
  decision: z.string().optional(),
});
export type RiderStageResponse = z.infer<typeof RiderStageResponseSchema>;

export const AcceptProposalResponseSchema = z.object({
  proposal_id: z.string(),
  ride_id: z.string(),
  state: z.string(),
});
export type AcceptProposalResponse = z.infer<typeof AcceptProposalResponseSchema>;

export const RideListResponseSchema = z.object({ rides: z.array(RideDetailSchema) });
export type RideListResponse = z.infer<typeof RideListResponseSchema>;

export const RequestListResponseSchema = z.object({ requests: z.array(RequestResponseSchema) });
export type RequestListResponse = z.infer<typeof RequestListResponseSchema>;

export const OfferListResponseSchema = z.object({ offers: z.array(OfferResponseSchema) });
export type OfferListResponse = z.infer<typeof OfferListResponseSchema>;

export const ProposalListResponseSchema = z.object({ proposals: z.array(ProposalSummarySchema) });
export type ProposalListResponse = z.infer<typeof ProposalListResponseSchema>;

export const MessageListResponseSchema = z.object({
  messages: z.array(
    z.object({
      id: z.string(),
      ride_id: z.string(),
      sender_id: z.string(),
      body: z.string(),
      created_at: z.string(),
    }),
  ),
});
export type RideMessage = z.infer<typeof MessageListResponseSchema>['messages'][number];

export const TrackRouteSchema = z.object({
  distance_m: z.number(),
  duration_s: z.number(),
  polyline: z.string(),
  coordinates: z.array(z.object({ lat: z.number(), lng: z.number() })),
  source: z.enum(['osrm', 'fallback']),
});
export type PreviewRoute = z.infer<typeof TrackRouteSchema>;

export const SosResponseSchema = z.object({ incident_id: z.string(), created_at: z.string() });

export const ShareResponseSchema = z.object({ token: z.string(), url: z.string(), expires_at: z.string() });

const VerificationUploadSchema = UploadResponseSchema;

export const mobileApi = {
  async requestEmailOtp(email: string): Promise<OtpChallenge> {
    const raw = await api<unknown>('/auth/email/otp', { method: 'POST', body: { email }, auth: false });
    return OtpChallengeResponseSchema.parse(raw);
  },
  async verifyEmail(challengeId: string, code: string): Promise<z.infer<typeof VerifyEmailResponseSchema>> {
    const raw = await api<unknown>('/auth/email/verify', {
      method: 'POST',
      body: { challenge_id: challengeId, code },
      auth: false,
    });
    return VerifyEmailResponseSchema.parse(raw);
  },
  async requestPhoneOtp(phone: string, signupToken?: string): Promise<OtpChallenge> {
    const raw = await api<unknown>('/auth/phone/otp', {
      method: 'POST',
      body: { phone, signup_token: signupToken },
      auth: false,
    });
    return OtpChallengeResponseSchema.parse(raw);
  },
  async verifyPhone(challengeId: string, code: string): Promise<AuthTokens> {
    const raw = await api<unknown>('/auth/phone/verify', {
      method: 'POST',
      body: {
        challenge_id: challengeId,
        code,
        device_info: { platform: 'expo', app_version: '1.0.0' },
      },
      auth: false,
    });
    return AuthTokensSchema.parse(raw);
  },
  async me(): Promise<MeResponse> {
    return MeResponseSchema.parse(await api<unknown>('/me'));
  },
  async updateMe(body: Record<string, unknown>): Promise<MeResponse> {
    return MeResponseSchema.parse(await api<unknown>('/me', { method: 'PATCH', body }));
  },
  async logout(refreshToken?: string): Promise<void> {
    await api('/auth/logout', { method: 'POST', body: { refresh_token: refreshToken }, auth: false });
  },
  async verificationStatus(): Promise<VerificationStatus> {
    return VerificationStatusSchema.parse(await api<unknown>('/verification/status'));
  },
  async vehicles(): Promise<
    Array<{
      id: string;
      type: 'TWO_WHEELER' | 'FOUR_WHEELER';
      make_model: string;
      colour: string;
      plate: string;
      status: string;
      insurance_valid_till?: string | null;
    }>
  > {
    return (
      await api<{
        vehicles: Array<{
          id: string;
          type: 'TWO_WHEELER' | 'FOUR_WHEELER';
          make_model: string;
          colour: string;
          plate: string;
          status: string;
          insurance_valid_till?: string | null;
        }>;
      }>('/vehicles')
    ).vehicles;
  },
  async upload(kind: string, file: { uri: string; name: string; type: string }): Promise<UploadResponse> {
    return VerificationUploadSchema.parse(await uploadFile(kind, file));
  },
  async submitId(body: {
    front_ref: string;
    back_ref: string;
    selfie_ref: string;
    confirmed_fields: Record<string, unknown>;
    liveness_session_id?: string;
  }): Promise<IdSubmitResponse> {
    return IdSubmitResponseSchema.parse(await api<unknown>('/verification/id/submit', { method: 'POST', body }));
  },
  async submitLicence(body: Record<string, unknown>): Promise<RiderStageResponse> {
    return RiderStageResponseSchema.parse(
      await api<unknown>('/verification/rider/licence', { method: 'POST', body }),
    );
  },
  async submitVehicle(body: Record<string, unknown>): Promise<RiderStageResponse> {
    return RiderStageResponseSchema.parse(
      await api<unknown>('/verification/rider/vehicle', { method: 'POST', body }),
    );
  },
  async submitInsurance(body: Record<string, unknown>): Promise<RiderStageResponse> {
    return RiderStageResponseSchema.parse(
      await api<unknown>('/verification/rider/insurance', { method: 'POST', body }),
    );
  },
  async submitDeclarations(declarationIds: string[]): Promise<{ accepted: boolean }> {
    return api<{ accepted: boolean }>('/verification/rider/declarations', {
      method: 'POST',
      body: { declaration_ids: declarationIds },
    });
  },
  async placeSearch(query: string, near?: { lat: number; lng: number }): Promise<PlaceSearchResult[]> {
    const params = new URLSearchParams({ q: query, limit: '8' });
    if (near) params.set('near', `${near.lat},${near.lng}`);
    const raw = await api<unknown>(`/places/search?${params.toString()}`, { auth: false });
    return PlaceSearchResponseSchema.parse(raw).results;
  },
  async savedPlaces(): Promise<Array<{ place_id: string; label: string; lat: number; lng: number; kind: string }>> {
    return (
      await api<{ places: Array<{ place_id: string; label: string; lat: number; lng: number; kind: string }> }>(
        '/me/saved-places',
      )
    ).places;
  },
  async pickupPoints(near?: { lat: number; lng: number }) {
    const params = near ? `?near=${near.lat},${near.lng}&radius_m=2500` : '';
    return (
      await api<{ pickup_points: Array<{ id: string; name: string; lat: number; lng: number; kind: string; distance_m?: number }> }>(
        `/places/pickup-points${params}`,
        { auth: false },
      )
    ).pickup_points;
  },
  async reverse(lat: number, lng: number): Promise<{ label: string; lat: number; lng: number }> {
    return api('/places/reverse', { method: 'POST', body: { lat, lng }, auth: false });
  },
  async snap(point: { lat: number; lng: number }, profile: 'car' | 'foot' = 'car') {
    return api<{
      snapped: { lat: number; lng: number };
      distance_m: number;
      suggested_pickup_points: Array<{ id: string; name: string; lat: number; lng: number; distance_m: number }>;
    }>('/places/snap', { method: 'POST', body: { point, profile }, auth: false });
  },
  async previewRoute(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }): Promise<PreviewRoute> {
    return TrackRouteSchema.parse(
      await api<unknown>('/routes/preview', { method: 'POST', body: { origin, destination, profile: 'car' }, auth: false }),
    );
  },
  async estimate(body: Record<string, unknown>) {
    return api<{
      fare_estimate: { min: number; max: number; currency: string; distance_m?: number };
      distance_m: number;
      duration_s: number;
      potential_riders: number;
      currency: string;
    }>('/requests/estimate', { method: 'POST', body });
  },
  async createRequest(body: Record<string, unknown>): Promise<RequestResponse> {
    return RequestResponseSchema.parse(await api<unknown>('/requests', { method: 'POST', body }));
  },
  async request(id: string): Promise<RequestResponse> {
    return RequestResponseSchema.parse(await api<unknown>(`/requests/${id}`));
  },
  async requests(): Promise<RequestResponse[]> {
    return RequestListResponseSchema.parse(await api<unknown>('/requests?limit=20')).requests;
  },
  async cancelRequest(id: string): Promise<void> {
    await api(`/requests/${id}/cancel`, { method: 'POST', body: {} });
  },
  async widenRequest(id: string): Promise<RequestResponse> {
    return RequestResponseSchema.parse(await api<unknown>(`/requests/${id}/widen`, { method: 'POST', body: {} }));
  },
  async requestProposals(id: string): Promise<ProposalSummary[]> {
    return ProposalListResponseSchema.parse(await api<unknown>(`/requests/${id}/proposals`)).proposals;
  },
  async createOffer(body: Record<string, unknown>): Promise<OfferResponse> {
    return OfferResponseSchema.parse(await api<unknown>('/offers', { method: 'POST', body }));
  },
  async offers(): Promise<OfferResponse[]> {
    return OfferListResponseSchema.parse(await api<unknown>('/offers')).offers;
  },
  async activateOffer(id: string): Promise<OfferResponse> {
    return OfferResponseSchema.parse(await api<unknown>(`/offers/${id}/activate`, { method: 'POST' }));
  },
  async deactivateOffer(id: string): Promise<OfferResponse> {
    return OfferResponseSchema.parse(await api<unknown>(`/offers/${id}/deactivate`, { method: 'POST' }));
  },
  async offer(id: string): Promise<OfferResponse> {
    return OfferResponseSchema.parse(await api<unknown>(`/offers/${id}`));
  },
  async offerLocation(id: string, lat: number, lng: number) {
    return api<{ progress_order: number }>(`/offers/${id}/location`, { method: 'POST', body: { lat, lng } });
  },
  async proposalsForOffer(offerId: string): Promise<ProposalSummary[]> {
    return ProposalListResponseSchema.parse(await api<unknown>(`/proposals?offer_id=${encodeURIComponent(offerId)}`))
      .proposals;
  },
  async acceptProposal(id: string): Promise<AcceptProposalResponse> {
    return AcceptProposalResponseSchema.parse(await api<unknown>(`/proposals/${id}/accept`, { method: 'POST' }));
  },
  async rejectProposal(id: string, reason = 'other'): Promise<void> {
    await api(`/proposals/${id}/reject`, { method: 'POST', body: { reason } });
  },
  async activeRides(): Promise<RideDetail[]> {
    return RideListResponseSchema.parse(await api<unknown>('/rides/active')).rides;
  },
  async rides(role: 'passenger' | 'rider' | 'all' = 'all'): Promise<RideDetail[]> {
    return RideListResponseSchema.parse(await api<unknown>(`/rides?role=${role}&limit=50`)).rides;
  },
  async ride(id: string): Promise<RideDetail> {
    return RideDetailSchema.parse(await api<unknown>(`/rides/${id}`));
  },
  async track(id: string): Promise<TrackResponse> {
    return TrackResponseSchema.parse(await api<unknown>(`/rides/${id}/track`));
  },
  async sendLocations(id: string, points: Array<{ lat: number; lng: number; speed?: number; heading?: number; ts?: string }>) {
    return api<{ accepted: number; eta_s: number | null }>(`/rides/${id}/locations`, {
      method: 'POST',
      body: { points },
    });
  },
  async arrived(id: string): Promise<RideDetail> {
    return RideDetailSchema.parse(await api<unknown>(`/rides/${id}/arrived`, { method: 'POST' }));
  },
  async startRide(id: string, otp: string): Promise<RideDetail> {
    return RideDetailSchema.parse(await api<unknown>(`/rides/${id}/start`, { method: 'POST', body: { otp } }));
  },
  async completeRide(id: string, distanceM?: number): Promise<RideDetail> {
    return RideDetailSchema.parse(
      await api<unknown>(`/rides/${id}/complete`, { method: 'POST', body: { distance_m: distanceM } }),
    );
  },
  async cancelRide(id: string, reason?: string): Promise<void> {
    await api(`/rides/${id}/cancel`, { method: 'POST', body: { reason } });
  },
  async shareRide(id: string): Promise<z.infer<typeof ShareResponseSchema>> {
    return ShareResponseSchema.parse(await api<unknown>(`/rides/${id}/share`, { method: 'POST' }));
  },
  async messages(id: string): Promise<RideMessage[]> {
    return MessageListResponseSchema.parse(await api<unknown>(`/rides/${id}/messages`)).messages;
  },
  async sendMessage(id: string, body: string): Promise<RideMessage> {
    return api<RideMessage>(`/rides/${id}/messages`, { method: 'POST', body: { body } });
  },
  async rate(id: string, stars: number, tags: string[], comment?: string) {
    return api<{ rating_id: string }>(`/rides/${id}/rating`, { method: 'POST', body: { stars, tags, comment } });
  },
  async receipt(id: string): Promise<Receipt> {
    return ReceiptSchema.parse(await api<unknown>(`/rides/${id}/receipt`));
  },
  async sos(rideId: string | undefined, location: { lat: number; lng: number }, mode: 'loud' | 'silent' = 'loud') {
    return SosResponseSchema.parse(
      await api<unknown>('/safety/sos', { method: 'POST', body: { ride_id: rideId, location, mode } }),
    );
  },
  async wallet(): Promise<WalletResponse> {
    return WalletResponseSchema.parse(await api<unknown>('/wallet'));
  },
  async topup(amountPaise: number): Promise<z.infer<typeof TopupResponseSchema>> {
    return TopupResponseSchema.parse(await api<unknown>('/wallet/topup', { method: 'POST', body: { amount: amountPaise } }));
  },
  async health(): Promise<{ status: string }> {
    return api<{ status: string }>('/health', { auth: false });
  },
};
