import type { PrismaClient } from '@prisma/client';
import { insufficientFunds } from './errors.js';

export interface LedgerPostInput {
  debitWalletId: string;
  creditWalletId: string;
  amount: number;
  type: string;
  idempotencyKey: string;
  description?: string;
  rideId?: string;
}

export async function getOrCreateUserWallet(prisma: PrismaClient, userId: string, name: string) {
  const existing = await prisma.walletAccount.findUnique({ where: { userId } });
  if (existing) return existing;
  return prisma.walletAccount.create({ data: { userId, kind: 'USER', name } });
}

export async function getOrCreateSystemWallet(prisma: PrismaClient, kind: 'GATEWAY' | 'PLATFORM', name: string) {
  const existing = await prisma.walletAccount.findFirst({ where: { kind, userId: null } });
  if (existing) return existing;
  return prisma.walletAccount.create({ data: { kind, name } });
}

export async function walletBalance(prisma: PrismaClient, walletId: string): Promise<number> {
  const [credits, debits] = await Promise.all([
    prisma.ledgerEntry.aggregate({
      where: { walletId, direction: 'CREDIT', status: 'POSTED' },
      _sum: { amount: true },
    }),
    prisma.ledgerEntry.aggregate({
      where: { walletId, direction: 'DEBIT', status: 'POSTED' },
      _sum: { amount: true },
    }),
  ]);
  return (credits._sum.amount ?? 0) - (debits._sum.amount ?? 0);
}

export async function postLedgerEntries(prisma: PrismaClient, input: LedgerPostInput): Promise<boolean> {
  if (input.amount <= 0) return false;
  const debitKey = `${input.idempotencyKey}:debit`;
  const creditKey = `${input.idempotencyKey}:credit`;
  const existing = await prisma.ledgerEntry.findFirst({
    where: { idempotencyKey: { in: [debitKey, creditKey] } },
    select: { id: true },
  });
  if (existing) return false;

  await prisma.$transaction([
    prisma.ledgerEntry.create({
      data: {
        walletId: input.debitWalletId,
        rideId: input.rideId,
        type: input.type,
        direction: 'DEBIT',
        amount: input.amount,
        description: input.description,
        idempotencyKey: debitKey,
      },
    }),
    prisma.ledgerEntry.create({
      data: {
        walletId: input.creditWalletId,
        rideId: input.rideId,
        type: input.type,
        direction: 'CREDIT',
        amount: input.amount,
        description: input.description,
        idempotencyKey: creditKey,
      },
    }),
  ]);
  return true;
}

export async function topUpWallet(
  prisma: PrismaClient,
  userId: string,
  name: string,
  amount: number,
  idempotencyKey: string,
) {
  const userWallet = await getOrCreateUserWallet(prisma, userId, name);
  const gateway = await getOrCreateSystemWallet(prisma, 'GATEWAY', 'Gateway clearing');
  await postLedgerEntries(prisma, {
    debitWalletId: gateway.id,
    creditWalletId: userWallet.id,
    amount,
    type: 'TOPUP',
    idempotencyKey,
    description: 'Simulated wallet top-up',
  });
  return { wallet: userWallet, balance: await walletBalance(prisma, userWallet.id) };
}

export interface RideSettlementInput {
  rideId: string;
  fare: number;
  passengerId: string;
  passengerName: string;
  riderId: string;
  riderName: string;
  platformFeePercent: number;
  idempotencyKey: string;
}

export async function settleRide(prisma: PrismaClient, input: RideSettlementInput) {
  const passengerWallet = await getOrCreateUserWallet(prisma, input.passengerId, input.passengerName);
  const riderWallet = await getOrCreateUserWallet(prisma, input.riderId, input.riderName);
  const platform = await getOrCreateSystemWallet(prisma, 'PLATFORM', 'Platform fee account');
  const balance = await walletBalance(prisma, passengerWallet.id);
  if (balance < input.fare) throw insufficientFunds();

  const platformFee = Math.round((input.fare * input.platformFeePercent) / 100);
  const riderShare = input.fare - platformFee;

  await postLedgerEntries(prisma, {
    debitWalletId: passengerWallet.id,
    creditWalletId: riderWallet.id,
    amount: riderShare,
    type: 'RIDE_FARE',
    idempotencyKey: `${input.idempotencyKey}:rider`,
    description: 'Ride fare share',
    rideId: input.rideId,
  });
  if (platformFee > 0) {
    await postLedgerEntries(prisma, {
      debitWalletId: passengerWallet.id,
      creditWalletId: platform.id,
      amount: platformFee,
      type: 'PLATFORM_FEE',
      idempotencyKey: `${input.idempotencyKey}:platform`,
      description: 'Platform fee',
      rideId: input.rideId,
    });
  }
  return {
    passengerBalance: await walletBalance(prisma, passengerWallet.id),
    riderBalance: await walletBalance(prisma, riderWallet.id),
    platformFee,
    riderShare,
  };
}

export async function refundRide(
  prisma: PrismaClient,
  input: {
    rideId: string;
    amount: number;
    passengerId: string;
    passengerName: string;
    idempotencyKey: string;
    description?: string;
  },
) {
  const passengerWallet = await getOrCreateUserWallet(prisma, input.passengerId, input.passengerName);
  const platform = await getOrCreateSystemWallet(prisma, 'PLATFORM', 'Platform fee account');
  await postLedgerEntries(prisma, {
    debitWalletId: platform.id,
    creditWalletId: passengerWallet.id,
    amount: input.amount,
    type: 'REFUND',
    idempotencyKey: input.idempotencyKey,
    description: input.description ?? 'Ride refund',
    rideId: input.rideId,
  });
  return walletBalance(prisma, passengerWallet.id);
}
