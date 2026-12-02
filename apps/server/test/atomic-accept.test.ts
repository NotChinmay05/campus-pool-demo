import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import '../src/config.js';
import { Dispatcher } from '../src/matching/dispatcher.js';
import { RouteIndex } from '../src/matching/invertedIndex.js';
import { topUpWallet } from '../src/services/ledger.js';
import { AppError } from '../src/services/errors.js';

const prisma = new PrismaClient();
const suffix = randomUUID().slice(0, 8);

const createdUserIds: string[] = [];
const createdOfferIds: string[] = [];
const createdRequestIds: string[] = [];

interface Fixture {
  dispatcher: Dispatcher;
  requestId: string;
  proposalIds: string[];
  offerIds: string[];
}

async function buildFixture(): Promise<Fixture> {
  const passenger = await prisma.user.create({
    data: {
      collegeEmail: `race-passenger-${suffix}@college.edu`,
      phone: `+9199${suffix.replace(/\D/g, '').padEnd(8, '0').slice(0, 8)}`,
      displayName: 'Race Passenger',
      status: 'VERIFIED_PASSENGER',
      verificationTier: 'PASSENGER',
      emailVerified: true,
      phoneVerified: true,
    },
  });
  createdUserIds.push(passenger.id);
  await topUpWallet(prisma, passenger.id, passenger.displayName, 50_000, `race:topup:${suffix}`);

  const pickup = { lat: 12.915, lng: 77.612 };
  const drop = { lat: 12.932, lng: 77.628 };

  const request = await prisma.rideRequest.create({
    data: {
      passengerId: passenger.id,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      pickupLabel: 'Race pickup',
      dropLat: drop.lat,
      dropLng: drop.lng,
      dropLabel: 'Race drop',
      requestedTime: new Date(),
      state: 'SEARCHING',
      validUntil: new Date(Date.now() + 5 * 60 * 1000),
    },
  });
  createdRequestIds.push(request.id);

  const proposalIds: string[] = [];
  const offerIds: string[] = [];

  for (let i = 0; i < 2; i++) {
    const rider = await prisma.user.create({
      data: {
        collegeEmail: `race-rider-${i}-${suffix}@college.edu`,
        phone: `+9188${i}${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}`,
        displayName: `Race Rider ${i}`,
        status: 'VERIFIED_RIDER',
        verificationTier: 'RIDER',
        emailVerified: true,
        phoneVerified: true,
      },
    });
    createdUserIds.push(rider.id);
    await prisma.riderProfile.create({
      data: { userId: rider.id, riderStatus: 'APPROVED' },
    });
    const vehicle = await prisma.vehicle.create({
      data: {
        ownerUserId: rider.id,
        type: 'FOUR_WHEELER',
        makeModel: 'Test Car',
        colour: 'White',
        plate: `RACE${i}${suffix.slice(0, 4).toUpperCase()}`,
        status: 'APPROVED',
      },
    });
    const offer = await prisma.rideOffer.create({
      data: {
        riderId: rider.id,
        vehicleId: vehicle.id,
        startLat: pickup.lat,
        startLng: pickup.lng,
        destLat: drop.lat,
        destLng: drop.lng,
        departTime: new Date(Date.now() + 10 * 60 * 1000),
        freeSeats: 1,
        totalSeats: 4,
        maxDetourM: 1500,
        state: 'ACTIVE',
        accepting: true,
        routeDistanceM: 3000,
        routeDurationS: 600,
      },
    });
    createdOfferIds.push(offer.id);
    offerIds.push(offer.id);

    const proposal = await prisma.matchProposal.create({
      data: {
        requestId: request.id,
        offerId: offer.id,
        xaNodeId: `race_a_${i}`,
        xaOrder: 1,
        xbNodeId: `race_b_${i}`,
        xbOrder: 10,
        xaLat: pickup.lat,
        xaLng: pickup.lng,
        xbLat: drop.lat,
        xbLng: drop.lng,
        walkPickupM: 20,
        walkDropM: 20,
        scoreM: 20,
        detourM: 50,
        detourS: 10,
        pickupEtaS: 300,
        sharedDistanceM: 2000,
        fareEstimate: 2500,
        seats: 1,
        state: 'OFFERED',
        decisionDeadline: new Date(Date.now() + 40_000),
      },
    });
    proposalIds.push(proposal.id);
  }

  const emitted: Array<{ room: string; event: string }> = [];
  const fakeApp = {
    prisma,
    emitEvent: (room: string, event: string) => {
      emitted.push({ room, event });
    },
    log: { info: () => {}, warn: () => {}, error: () => {} },
  } as unknown as FastifyInstance;

  const dispatcher = new Dispatcher(fakeApp, new RouteIndex());
  return { dispatcher, requestId: request.id, proposalIds, offerIds };
}

afterAll(async () => {
  if (createdRequestIds.length > 0) {
    await prisma.ride.deleteMany({ where: { requestId: { in: createdRequestIds } } });
    await prisma.matchProposal.deleteMany({ where: { requestId: { in: createdRequestIds } } });
    await prisma.rideRequest.deleteMany({ where: { id: { in: createdRequestIds } } });
  }
  if (createdOfferIds.length > 0) {
    await prisma.rideOffer.deleteMany({ where: { id: { in: createdOfferIds } } });
  }
  if (createdUserIds.length > 0) {
    await prisma.vehicle.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await prisma.$disconnect();
});

describe('atomic seat + request claim', () => {
  it('lets exactly one of two concurrent accepts win', async () => {
    const fixture = await buildFixture();
    const riders = await prisma.user.findMany({
      where: { id: { in: createdUserIds } },
      orderBy: { createdAt: 'asc' },
    });
    // Resolve the rider that owns each proposal.
    const proposals = await prisma.matchProposal.findMany({
      where: { id: { in: fixture.proposalIds } },
      include: { offer: { select: { riderId: true } } },
    });

    const results = await Promise.allSettled(
      proposals.map((p) => fixture.dispatcher.acceptProposal(p.id, p.offer.riderId, `race-${suffix}`)),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const rejection = rejected[0] as PromiseRejectedResult;
    expect(rejection.reason).toBeInstanceOf(AppError);
    expect((rejection.reason as AppError).code).toBe('NO_LONGER_AVAILABLE');

    const rides = await prisma.ride.findMany({ where: { requestId: fixture.requestId } });
    expect(rides).toHaveLength(1);
    expect(rides[0]!.state).toBe('PICKUP_PENDING');

    const request = await prisma.rideRequest.findUnique({ where: { id: fixture.requestId } });
    expect(request?.state).toBe('PICKUP_PENDING');

    const offers = await prisma.rideOffer.findMany({ where: { id: { in: fixture.offerIds } } });
    const seats = offers.map((o) => o.freeSeats).sort();
    expect(seats).toEqual([0, 1]);
    expect(offers.filter((o) => o.state === 'FULL')).toHaveLength(1);

    const accepted = await prisma.matchProposal.count({
      where: { requestId: fixture.requestId, state: 'ACCEPTED' },
    });
    const withdrawn = await prisma.matchProposal.count({
      where: { requestId: fixture.requestId, state: 'WITHDRAWN' },
    });
    expect(accepted).toBe(1);
    expect(withdrawn).toBe(1);

    // Both riders remain in the database untouched by the race.
    expect(riders.length).toBeGreaterThanOrEqual(2);
  }, 30_000);
});
