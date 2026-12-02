import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import {
  assertRequestTransition,
  calculateFare,
  type RequestState,
  type VehicleType,
} from '@campus-pool/shared';
import type { RouteIndex } from './invertedIndex.js';
import { findCandidates, type Candidate } from './matcher.js';
import {
  estimateDetour,
  type MatchConfig,
  type MatchRequest,
  type SelectedPair,
} from './conditions.js';
import { sha256 } from '../services/tokens.js';
import { newId, newOtp } from '../services/id.js';
import { noLongerAvailable, notFound, badState, forbidden, insufficientFunds } from '../services/errors.js';
import { walletBalance, getOrCreateUserWallet } from '../services/ledger.js';
import { indexOfferById } from './indexService.js';
import { notifyUser } from '../services/notifications.js';
import { exactDetour, walkingDistance } from '../services/osrm.js';

type ProposalRow = {
  id: string;
  requestId: string;
  offerId: string;
  xaNodeId: string;
  xbNodeId: string;
  xaOrder: number;
  xbOrder: number;
  xaLat: number;
  xaLng: number;
  xbLat: number;
  xbLng: number;
  walkPickupM: number;
  walkDropM: number;
  scoreM: number;
  detourM: number;
  detourS: number;
  pickupEtaS: number;
  sharedDistanceM: number;
  fareEstimate: number;
  seats: number;
  reasons: unknown;
  decisionDeadline: Date | null;
  createdAt: Date;
};

export interface ProposalDecisionResult {
  rideId?: string;
  otp?: string;
}

export class Dispatcher {
  private softHolds = new Map<string, number>();
  private proposalTimers = new Map<string, NodeJS.Timeout>();
  private requestTimers = new Map<string, NodeJS.Timeout[]>();
  private cascadeTimers = new Map<string, NodeJS.Timeout>();
  private stopped = false;

  constructor(
    private readonly app: FastifyInstance,
    private readonly index: RouteIndex,
  ) {}

  private get prisma() {
    return this.app.prisma;
  }

  async dispatchRequest(requestId: string): Promise<void> {
    if (this.stopped) return;
    const request = await this.prisma.rideRequest.findUnique({
      where: { id: requestId },
      include: { passenger: true },
    });
    if (!request) return;
    if (!['SEARCHING', 'OFFERED'].includes(request.state)) return;
    if (request.validUntil && request.validUntil.getTime() < Date.now()) {
      await this.expireRequest(requestId);
      return;
    }

    const [matching, fareConfig] = await Promise.all([
      this.app.configService.getMatching(),
      this.app.configService.getFare(),
    ]);
    const openCount = await this.prisma.matchProposal.count({
      where: { requestId, state: 'OFFERED' },
    });
    const slots = Math.max(0, matching.topK - openCount);
    if (slots === 0) return;

    const existing = await this.prisma.matchProposal.findMany({
      where: { requestId },
      select: { offerId: true },
    });
    const seenOffers = new Set(existing.map((p) => p.offerId));
    const prefs = (request.preferences ?? {}) as {
      vehicle?: 'any' | 'TWO_WHEELER' | 'FOUR_WHEELER';
      women_only?: boolean;
      max_walk_m?: number;
    };

    const radiusM = Math.min(
      matching.radiusMaxM,
      matching.radiusM + request.wideningLevel * 200,
    );
    const matchConfig: MatchConfig = {
      radiusM,
      timeMarginS: matching.timeMarginS + Math.max(0, request.wideningLevel - 1) * 300,
      maxWalkM: prefs.max_walk_m ?? matching.maxWalkM,
      minSharedM: matching.minSharedM,
      detourTimeCapS: matching.detourTimeCapS,
      safetyGapNodes: matching.safetyGapNodes,
      pairSelection: matching.pairSelection,
      scoreEpsilonM: matching.scoreEpsilonM,
      topK: matching.topK,
      nowMs: Date.now(),
    };

    const matchRequest: MatchRequest = {
      passengerId: request.passengerId,
      pickup: { lat: request.pickupLat, lng: request.pickupLng },
      drop: { lat: request.dropLat, lng: request.dropLng },
      requestedTimeMs: request.requestedTime.getTime(),
      seats: request.seats,
      preferences: {
        vehicle: prefs.vehicle ?? 'any',
        womenOnly: Boolean(prefs.women_only),
        maxWalkM: prefs.max_walk_m ?? matching.maxWalkM,
      },
      passengerDepartment: request.passenger.department,
      passengerGender: request.passenger.gender,
      blockedRiderIds: request.passenger.blockedUserIds,
    };

    const candidates = await findCandidates(matchRequest, this.index, matchConfig, {
      fareConfig: fareConfig as never,
      nowMs: Date.now(),
      // Only the top few candidates are refined, so this stays cheap.
      walkDistance: walkingDistance,
      exactDetour,
    });

    const fresh = candidates.filter((candidate) => {
      if (seenOffers.has(candidate.offerId)) return false;
      if (candidate.meta.riderId === request.passengerId) return false;
      const held = this.softHolds.get(candidate.offerId) ?? 0;
      return candidate.meta.seatsFree - held >= request.seats;
    });

    if (fresh.length === 0) {
      this.app.emitEvent(`request/${requestId}`, 'request.proposed_count', {
        request_id: requestId,
        proposed_count: openCount,
        message: 'No additional riders available yet',
      });
      return;
    }

    const selected = fresh.slice(0, slots);
    const decisionTimeoutS = matching.decisionTimeoutS;
    let created = 0;
    for (const candidate of selected) {
      const proposal = await this.createProposal(requestId, request.seats, candidate, decisionTimeoutS);
      if (proposal) created++;
    }

    if (created > 0) {
      if (request.state === 'SEARCHING') {
        assertRequestTransition(request.state as RequestState, 'OFFERED');
        await this.prisma.rideRequest.update({ where: { id: requestId }, data: { state: 'OFFERED' } });
        this.app.emitEvent(`request/${requestId}`, 'request.state_changed', {
          request_id: requestId,
          state: 'OFFERED',
        });
      }
      this.app.emitEvent(`request/${requestId}`, 'request.proposed_count', {
        request_id: requestId,
        proposed_count: openCount + created,
      });
    }
  }

  private async createProposal(
    requestId: string,
    seats: number,
    candidate: Candidate,
    decisionTimeoutS: number,
  ) {
    const deadline = new Date(Date.now() + decisionTimeoutS * 1000);
    try {
      const proposal = await this.prisma.matchProposal.create({
        data: {
          requestId,
          offerId: candidate.offerId,
          xaNodeId: candidate.pair.xa.nodeId,
          xaOrder: candidate.pair.xa.order,
          xaLat: candidate.pair.xa.lat,
          xaLng: candidate.pair.xa.lng,
          xbNodeId: candidate.pair.xb.nodeId,
          xbOrder: candidate.pair.xb.order,
          xbLat: candidate.pair.xb.lat,
          xbLng: candidate.pair.xb.lng,
          walkPickupM: candidate.walkPickupM,
          walkDropM: candidate.walkDropM,
          scoreM: candidate.scoreM,
          detourM: candidate.detourM,
          detourS: candidate.detourS,
          pickupEtaS: candidate.pickupEtaS,
          sharedDistanceM: candidate.sharedDistanceM,
          fareEstimate: candidate.fareEstimate,
          seats,
          reasons: candidate.reasons,
          state: 'OFFERED',
          decisionDeadline: deadline,
        },
      });
      this.addHold(candidate.offerId, seats);

      const request = await this.prisma.rideRequest.findUnique({
        where: { id: requestId },
        include: { passenger: true },
      });
      if (!request) return null;
      const payload = this.proposalPayload(proposal, request, candidate);
      this.app.emitEvent(`offer/${candidate.offerId}`, 'proposal.created', payload);
      this.app.emitEvent(`user/${candidate.meta.riderId}`, 'proposal.created', payload);
      notifyUser(this.app, candidate.meta.riderId, 'notification.created', {
        title: 'New ride request',
        body: `${request.passenger.displayName} needs a ride`,
        kind: 'proposal',
        proposal_id: proposal.id,
      });

      const timer = setTimeout(() => {
        void this.expireProposal(proposal.id);
      }, Math.max(1000, decisionTimeoutS * 1000 + 500));
      timer.unref();
      this.proposalTimers.set(proposal.id, timer);
      return proposal;
    } catch (err) {
      this.app.log.warn({ err, offerId: candidate.offerId }, 'proposal create failed');
      return null;
    }
  }

  private proposalPayload(
    proposal: ProposalRow,
    request: {
      id: string;
      pickupLat: number;
      pickupLng: number;
      pickupLabel: string | null;
      dropLat: number;
      dropLng: number;
      dropLabel: string | null;
      passenger: {
        id: string;
        displayName: string;
        department: string | null;
        avatarUrl: string | null;
        status: string;
      };
    },
    candidate: Candidate,
  ) {
    return {
      proposal_id: proposal.id,
      request_id: request.id,
      offer_id: proposal.offerId,
      state: 'OFFERED',
      passenger: {
        id: request.passenger.id,
        name: request.passenger.displayName,
        // Passenger ratings are not part of the demo ranking model; use the
        // neutral prior so the rider-facing card never shows a rider's score.
        rating: 5,
        verified: request.passenger.status.includes('VERIFIED'),
        department: request.passenger.department,
        avatar_url: request.passenger.avatarUrl,
      },
      pickup: {
        lat: request.pickupLat,
        lng: request.pickupLng,
        label: request.pickupLabel ?? 'Pickup',
      },
      drop: { lat: request.dropLat, lng: request.dropLng, label: request.dropLabel ?? 'Drop' },
      pickup_node: {
        node_id: proposal.xaNodeId,
        order: proposal.xaOrder,
        lat: proposal.xaLat,
        lng: proposal.xaLng,
      },
      drop_node: {
        node_id: proposal.xbNodeId,
        order: proposal.xbOrder,
        lat: proposal.xbLat,
        lng: proposal.xbLng,
      },
      walk_to_pickup_m: proposal.walkPickupM,
      walk_from_drop_m: proposal.walkDropM,
      score_m: proposal.scoreM,
      detour: { distance_m: proposal.detourM, duration_s: proposal.detourS },
      fare: { amount: proposal.fareEstimate, currency: 'INR' },
      pickup_eta_s: proposal.pickupEtaS,
      seats: proposal.seats,
      decision_deadline: proposal.decisionDeadline?.toISOString() ?? null,
      reasons: proposal.reasons as Record<string, string>,
      created_at: proposal.createdAt.toISOString(),
    };
  }

  async acceptProposal(
    proposalId: string,
    riderId: string,
    idempotencyKey?: string,
  ): Promise<ProposalDecisionResult> {
    const proposal = await this.prisma.matchProposal.findUnique({
      where: { id: proposalId },
      include: {
        request: { include: { passenger: true } },
        offer: { include: { rider: { include: { riderProfile: true } }, vehicle: true } },
      },
    });
    if (!proposal) throw notFound('Proposal not found');
    if (proposal.offer.riderId !== riderId) throw forbidden('This proposal belongs to another rider');
    if (proposal.state !== 'OFFERED') throw noLongerAvailable();

    const fare = proposal.fareEstimate;
    const passengerWallet = await getOrCreateUserWallet(
      this.prisma,
      proposal.request.passengerId,
      proposal.request.passenger.displayName,
    );
    const balance = await walletBalance(this.prisma, passengerWallet.id);
    if (balance < fare) {
      throw insufficientFunds('Passenger wallet balance is too low for this ride');
    }

    const rideId = newId('ride');
    const otp = newOtp();
    const otpHash = sha256(`${otp}:${rideId}:${proposal.requestId}`);
    const seats = proposal.seats;

    const result = await this.prisma.$transaction(async (tx) => {
      const offerRows = await tx.$queryRaw<Array<{ id: string; freeSeats: number; state: string }>>`
        UPDATE "RideOffer"
        SET "freeSeats" = "freeSeats" - ${seats},
            "state" = CASE WHEN "freeSeats" - ${seats} <= 0 THEN 'FULL' ELSE 'PARTIALLY_FILLED' END,
            "updatedAt" = NOW()
        WHERE id = ${proposal.offerId}
          AND "freeSeats" >= ${seats}
          AND state IN ('ACTIVE', 'PARTIALLY_FILLED')
        RETURNING id, "freeSeats", state
      `;
      if (offerRows.length === 0) throw noLongerAvailable('Seats were just taken');

      const requestRows = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE "RideRequest"
        SET state = 'ACCEPTED', "updatedAt" = NOW()
        WHERE id = ${proposal.requestId}
          AND state IN ('SEARCHING', 'OFFERED')
        RETURNING id
      `;
      if (requestRows.length === 0) throw noLongerAvailable('Request is no longer available');

      const claim = await tx.matchProposal.updateMany({
        where: { id: proposalId, state: 'OFFERED' },
        data: { state: 'ACCEPTED' },
      });
      if (claim.count !== 1) throw noLongerAvailable();

      const others = await tx.matchProposal.findMany({
        where: { requestId: proposal.requestId, state: 'OFFERED', id: { not: proposalId } },
        select: { id: true, offerId: true, offer: { select: { riderId: true } } },
      });
      await tx.matchProposal.updateMany({
        where: { requestId: proposal.requestId, state: 'OFFERED', id: { not: proposalId } },
        data: { state: 'WITHDRAWN' },
      });

      const ride = await tx.ride.create({
        data: {
          id: rideId,
          requestId: proposal.requestId,
          offerId: proposal.offerId,
          proposalId: proposal.id,
          passengerId: proposal.request.passengerId,
          riderId,
          state: 'PICKUP_PENDING',
          otpHash,
          otpCode: otp,
          pickupLat: proposal.request.pickupLat,
          pickupLng: proposal.request.pickupLng,
          dropLat: proposal.request.dropLat,
          dropLng: proposal.request.dropLng,
          distanceM: proposal.sharedDistanceM,
          fareLocked: fare,
        },
      });
      // ACCEPTED is a short-lived transition: once the ride exists the request
      // is immediately in the pickup phase.
      await tx.rideRequest.update({
        where: { id: proposal.requestId },
        data: { state: 'PICKUP_PENDING' },
      });
      return { ride, freeSeats: offerRows[0]!.freeSeats, others };
    });

    // In-memory bookkeeping.
    this.releaseHold(proposal.offerId, seats);
    this.clearProposalTimer(proposalId);
    for (const other of result.others) {
      this.releaseHold(other.offerId, seats);
      this.clearProposalTimer(other.id);
      const payload = {
        proposal_id: other.id,
        request_id: proposal.requestId,
        offer_id: other.offerId,
        reason: 'accepted_elsewhere',
      };
      this.app.emitEvent(`offer/${other.offerId}`, 'proposal.withdrawn', payload);
      this.app.emitEvent(`user/${other.offer.riderId}`, 'proposal.withdrawn', payload);
    }
    this.clearRequestTimers(proposal.requestId);

    if (result.freeSeats <= 0) {
      this.index.removeOffer(proposal.offerId);
    } else {
      this.index.updateSeats(proposal.offerId, result.freeSeats);
      this.index.updateState(proposal.offerId, 'PARTIALLY_FILLED');
    }

    const offer = proposal.offer;
    const fareResult = calculateFare({
      vehicleType: offer.vehicle.type as VehicleType,
      sharedDistanceM: proposal.sharedDistanceM,
      detourM: proposal.detourM,
    });
    const riderParty = {
      id: offer.riderId,
      name: offer.rider.displayName,
      rating: offer.rider.riderProfile?.ratingAvg ?? 5,
      avatar_url: offer.rider.avatarUrl,
      department: offer.rider.department,
      phone_masked: maskPhone(offer.rider.phone),
      verified: true,
    };
    const vehicle = {
      type: offer.vehicle.type as VehicleType,
      make_model: offer.vehicle.makeModel,
      colour: offer.vehicle.colour,
      plate: offer.vehicle.plate,
      photo: offer.vehicle.photos[0] ?? null,
    };
    const acceptedPayload = {
      request_id: proposal.requestId,
      ride: {
        ride_id: result.ride.id,
        rider: riderParty,
        vehicle,
        pickup: {
          lat: proposal.request.pickupLat,
          lng: proposal.request.pickupLng,
          label: proposal.request.pickupLabel ?? 'Pickup',
        },
        pickup_eta_s: proposal.pickupEtaS,
        fare: fareResult.total,
      },
    };
    this.app.emitEvent(`request/${proposal.requestId}`, 'request.state_changed', {
      request_id: proposal.requestId,
      state: 'ACCEPTED',
      ride_id: result.ride.id,
    });
    this.app.emitEvent(`request/${proposal.requestId}`, 'request.state_changed', {
      request_id: proposal.requestId,
      state: 'PICKUP_PENDING',
      ride_id: result.ride.id,
    });
    this.app.emitEvent(`request/${proposal.requestId}`, 'request.accepted', acceptedPayload);
    this.app.emitEvent(`user/${proposal.request.passengerId}`, 'request.accepted', acceptedPayload);
    this.app.emitEvent(`ride/${result.ride.id}`, 'ride.state_changed', {
      ride_id: result.ride.id,
      state: 'PICKUP_PENDING',
    });
    // The passenger needs the pickup code before the rider arrives.
    this.app.emitEvent(`user/${proposal.request.passengerId}`, 'ride.otp', {
      ride_id: result.ride.id,
      otp,
    });
    notifyUser(this.app, proposal.request.passengerId, 'notification.created', {
      title: 'Ride confirmed',
      body: `${offer.rider.displayName} accepted your request`,
      ride_id: result.ride.id,
      kind: 'ride_accepted',
    });
    notifyUser(this.app, riderId, 'notification.created', {
      title: 'Request accepted',
      body: `Heading to ${proposal.request.pickupLabel ?? 'pickup'}`,
      ride_id: result.ride.id,
      kind: 'ride_accepted',
    });

    return { rideId: result.ride.id, otp };
  }

  async rejectProposal(proposalId: string, riderId: string, reason?: string): Promise<void> {
    const proposal = await this.prisma.matchProposal.findUnique({
      where: { id: proposalId },
      include: { offer: { select: { riderId: true, id: true } } },
    });
    if (!proposal) throw notFound('Proposal not found');
    if (proposal.offer.riderId !== riderId) throw forbidden('This proposal belongs to another rider');
    if (proposal.state !== 'OFFERED') return;

    await this.prisma.matchProposal.update({
      where: { id: proposalId },
      data: { state: 'REJECTED' },
    });
    this.releaseHold(proposal.offerId, proposal.seats);
    this.clearProposalTimer(proposalId);
    this.app.emitEvent(`offer/${proposal.offerId}`, 'proposal.withdrawn', {
      proposal_id: proposalId,
      request_id: proposal.requestId,
      offer_id: proposal.offerId,
      reason: reason ?? 'rejected',
    });
    await this.refreshRequestAfterProposalDecision(proposal.requestId);
  }

  async expireProposal(proposalId: string): Promise<void> {
    const proposal = await this.prisma.matchProposal.findUnique({
      where: { id: proposalId },
      include: { offer: { select: { riderId: true } } },
    });
    if (!proposal || proposal.state !== 'OFFERED') {
      this.clearProposalTimer(proposalId);
      return;
    }
    await this.prisma.matchProposal.update({
      where: { id: proposalId },
      data: { state: 'EXPIRED' },
    });
    this.releaseHold(proposal.offerId, proposal.seats);
    this.clearProposalTimer(proposalId);
    this.app.emitEvent(`offer/${proposal.offerId}`, 'proposal.withdrawn', {
      proposal_id: proposalId,
      request_id: proposal.requestId,
      offer_id: proposal.offerId,
      reason: 'expired',
    });
    await this.refreshRequestAfterProposalDecision(proposal.requestId);
  }

  private async refreshRequestAfterProposalDecision(requestId: string): Promise<void> {
    const request = await this.prisma.rideRequest.findUnique({ where: { id: requestId } });
    if (!request) return;
    if (!['SEARCHING', 'OFFERED'].includes(request.state)) return;
    const open = await this.prisma.matchProposal.count({
      where: { requestId, state: 'OFFERED' },
    });
    this.app.emitEvent(`request/${requestId}`, 'request.proposed_count', {
      request_id: requestId,
      proposed_count: open,
    });
    if (open > 0) return;
    if (request.state === 'OFFERED') {
      await this.prisma.rideRequest.update({ where: { id: requestId }, data: { state: 'SEARCHING' } });
      this.app.emitEvent(`request/${requestId}`, 'request.state_changed', {
        request_id: requestId,
        state: 'SEARCHING',
      });
    }
    if (!request.validUntil || request.validUntil.getTime() > Date.now()) {
      this.scheduleCascade(requestId);
    }
  }

  private scheduleCascade(requestId: string): void {
    if (this.stopped) return;
    const existing = this.cascadeTimers.get(requestId);
    if (existing) return;
    const timer = setTimeout(() => {
      this.cascadeTimers.delete(requestId);
      void this.dispatchRequest(requestId);
    }, 500);
    timer.unref();
    this.cascadeTimers.set(requestId, timer);
  }

  async scheduleRequest(requestId: string, validUntil: Date): Promise<void> {
    if (this.stopped) return;
    this.clearRequestTimers(requestId);
    const now = Date.now();
    const totalMs = Math.max(15_000, validUntil.getTime() - now);
    const timers: NodeJS.Timeout[] = [];

    const add = (delayMs: number, fn: () => Promise<void>) => {
      if (delayMs <= 0 || delayMs >= totalMs) return;
      const timer = setTimeout(() => void fn(), delayMs);
      timer.unref();
      timers.push(timer);
    };

    add(Math.round(totalMs * 0.28), () => this.widen(requestId, 1));
    add(Math.round(totalMs * 0.55), () => this.widen(requestId, 2));
    add(Math.round(totalMs * 0.78), () => this.widen(requestId, 3));
    const expireTimer = setTimeout(() => void this.expireRequest(requestId), totalMs);
    expireTimer.unref();
    timers.push(expireTimer);

    this.requestTimers.set(requestId, timers);
  }

  private async widen(requestId: string, level: number): Promise<void> {
    const request = await this.prisma.rideRequest.findUnique({ where: { id: requestId } });
    if (!request) return;
    if (!['SEARCHING', 'OFFERED'].includes(request.state)) return;
    if (request.wideningLevel >= level) return;
    if (request.validUntil && request.validUntil.getTime() <= Date.now()) return;
    const matching = await this.app.configService.getMatching();
    await this.prisma.rideRequest.update({
      where: { id: requestId },
      data: { wideningLevel: level },
    });
    const radiusM = Math.min(matching.radiusMaxM, matching.radiusM + level * 200);
    const timeMarginS = matching.timeMarginS + Math.max(0, level - 1) * 300;
    this.app.emitEvent(`request/${requestId}`, 'request.widened', {
      request_id: requestId,
      widening_level: level,
      radius_m: radiusM,
      time_margin_s: timeMarginS,
      message:
        level === 1
          ? `Widening search to ${Math.round(radiusM)} m`
          : level === 2
            ? `Allowing a wider time window (±${Math.round(timeMarginS / 60)} min)`
            : 'Trying a slightly larger detour allowance',
    });
    await this.dispatchRequest(requestId);
  }

  async expireRequest(requestId: string): Promise<void> {
    const request = await this.prisma.rideRequest.findUnique({ where: { id: requestId } });
    if (!request) return;
    if (!['SEARCHING', 'OFFERED', 'DRAFT'].includes(request.state)) return;
    const updated = await this.prisma.rideRequest.updateMany({
      where: { id: requestId, state: { in: ['SEARCHING', 'OFFERED', 'DRAFT'] } },
      data: { state: 'EXPIRED' },
    });
    if (updated.count === 0) return;

    const openProposals = await this.prisma.matchProposal.findMany({
      where: { requestId, state: 'OFFERED' },
      select: { id: true, offerId: true, seats: true, offer: { select: { riderId: true } } },
    });
    await this.prisma.matchProposal.updateMany({
      where: { requestId, state: 'OFFERED' },
      data: { state: 'EXPIRED' },
    });
    for (const proposal of openProposals) {
      this.releaseHold(proposal.offerId, proposal.seats);
      this.clearProposalTimer(proposal.id);
      this.app.emitEvent(`offer/${proposal.offerId}`, 'proposal.withdrawn', {
        proposal_id: proposal.id,
        request_id: requestId,
        offer_id: proposal.offerId,
        reason: 'request_expired',
      });
      this.app.emitEvent(`user/${proposal.offer.riderId}`, 'proposal.withdrawn', {
        proposal_id: proposal.id,
        request_id: requestId,
        offer_id: proposal.offerId,
        reason: 'request_expired',
      });
    }
    this.clearRequestTimers(requestId);
    this.app.emitEvent(`request/${requestId}`, 'request.state_changed', {
      request_id: requestId,
      state: 'EXPIRED',
    });
    this.app.emitEvent(`request/${requestId}`, 'request.expired', {
      request_id: requestId,
    });
    this.app.emitEvent(`user/${request.passengerId}`, 'request.expired', {
      request_id: requestId,
    });
    notifyUser(this.app, request.passengerId, 'notification.created', {
      title: 'No rider found',
      body: 'Your request expired. Try again or schedule a ride.',
      request_id: requestId,
      kind: 'request_expired',
    });
  }

  async withdrawProposalsForOffer(offerId: string, reason = 'offer_deactivated'): Promise<void> {
    const open = await this.prisma.matchProposal.findMany({
      where: { offerId, state: 'OFFERED' },
      select: { id: true, requestId: true, seats: true, offer: { select: { riderId: true } } },
    });
    if (open.length === 0) return;
    await this.prisma.matchProposal.updateMany({
      where: { offerId, state: 'OFFERED' },
      data: { state: 'WITHDRAWN' },
    });
    for (const proposal of open) {
      this.releaseHold(offerId, proposal.seats);
      this.clearProposalTimer(proposal.id);
      const payload = {
        proposal_id: proposal.id,
        request_id: proposal.requestId,
        offer_id: offerId,
        reason,
      };
      this.app.emitEvent(`offer/${offerId}`, 'proposal.withdrawn', payload);
      this.app.emitEvent(`user/${proposal.offer.riderId}`, 'proposal.withdrawn', payload);
      await this.refreshRequestAfterProposalDecision(proposal.requestId);
    }
  }

  async reverseMatch(offerId: string): Promise<void> {
    const meta = this.index.getOfferMeta(offerId);
    if (!meta) return;
    const requests = await this.prisma.rideRequest.findMany({
      where: {
        state: { in: ['SEARCHING', 'OFFERED'] },
        validUntil: { gt: new Date() },
      },
      select: { id: true },
      take: 100,
    });
    for (const request of requests) {
      const open = await this.prisma.matchProposal.count({
        where: { requestId: request.id, state: 'OFFERED' },
      });
      const matching = await this.app.configService.getMatching();
      if (open < matching.topK) await this.dispatchRequest(request.id);
    }
  }

  async recover(): Promise<void> {
    const now = new Date();
    const staleProposals = await this.prisma.matchProposal.findMany({
      where: { state: 'OFFERED', decisionDeadline: { lt: now } },
      select: { id: true, offerId: true, seats: true },
    });
    if (staleProposals.length > 0) {
      await this.prisma.matchProposal.updateMany({
        where: { id: { in: staleProposals.map((p) => p.id) } },
        data: { state: 'EXPIRED' },
      });
    }
    const staleRequests = await this.prisma.rideRequest.findMany({
      where: {
        state: { in: ['SEARCHING', 'OFFERED'] },
        validUntil: { lt: now },
      },
      select: { id: true },
    });
    for (const request of staleRequests) await this.expireRequest(request.id);

    const active = await this.prisma.rideRequest.findMany({
      where: {
        state: { in: ['SEARCHING', 'OFFERED'] },
        validUntil: { gt: now },
      },
      select: { id: true, validUntil: true },
    });
    for (const request of active) {
      const open = await this.prisma.matchProposal.count({
        where: { requestId: request.id, state: 'OFFERED' },
      });
      if (request.validUntil) await this.scheduleRequest(request.id, request.validUntil);
      if (open === 0) await this.dispatchRequest(request.id);
    }
  }

  async shutdown(): Promise<void> {
    this.stopped = true;
    for (const timer of this.proposalTimers.values()) clearTimeout(timer);
    for (const timers of this.requestTimers.values()) for (const timer of timers) clearTimeout(timer);
    for (const timer of this.cascadeTimers.values()) clearTimeout(timer);
    this.proposalTimers.clear();
    this.requestTimers.clear();
    this.cascadeTimers.clear();
  }

  private addHold(offerId: string, seats: number): void {
    this.softHolds.set(offerId, (this.softHolds.get(offerId) ?? 0) + seats);
  }

  private releaseHold(offerId: string, seats: number): void {
    const next = Math.max(0, (this.softHolds.get(offerId) ?? 0) - seats);
    if (next === 0) this.softHolds.delete(offerId);
    else this.softHolds.set(offerId, next);
  }

  private clearProposalTimer(proposalId: string): void {
    const timer = this.proposalTimers.get(proposalId);
    if (timer) clearTimeout(timer);
    this.proposalTimers.delete(proposalId);
  }

  private clearRequestTimers(requestId: string): void {
    const timers = this.requestTimers.get(requestId);
    if (timers) for (const timer of timers) clearTimeout(timer);
    this.requestTimers.delete(requestId);
    const cascade = this.cascadeTimers.get(requestId);
    if (cascade) clearTimeout(cascade);
    this.cascadeTimers.delete(requestId);
  }

  getDebugState() {
    return {
      softHolds: Object.fromEntries(this.softHolds),
      proposalTimers: this.proposalTimers.size,
      requestTimers: this.requestTimers.size,
    };
  }
}

function maskPhone(phone: string): string {
  if (phone.length <= 4) return '••••';
  return `${phone.slice(0, 2)}••••${phone.slice(-2)}`;
}
