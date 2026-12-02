import type { OfferState, RequestState, RideState } from './constants';

const REQUEST_TRANSITIONS: Record<RequestState, RequestState[]> = {
  DRAFT: ['SEARCHING', 'CANCELLED_BY_PASSENGER'],
  SEARCHING: ['OFFERED', 'ACCEPTED', 'EXPIRED', 'CANCELLED_BY_PASSENGER'],
  OFFERED: ['SEARCHING', 'ACCEPTED', 'EXPIRED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_RIDER'],
  ACCEPTED: ['PICKUP_PENDING', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_RIDER', 'EXPIRED'],
  PICKUP_PENDING: ['ARRIVED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_RIDER', 'INTERRUPTED'],
  ARRIVED: ['IN_PROGRESS', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_RIDER', 'INTERRUPTED'],
  IN_PROGRESS: ['COMPLETED', 'INTERRUPTED', 'DISPUTED'],
  INTERRUPTED: ['COMPLETED', 'DISPUTED', 'CANCELLED_BY_RIDER'],
  COMPLETED: [],
  EXPIRED: [],
  CANCELLED_BY_PASSENGER: [],
  CANCELLED_BY_RIDER: [],
  DISPUTED: ['COMPLETED'],
};

const OFFER_TRANSITIONS: Record<OfferState, OfferState[]> = {
  INACTIVE: ['ACTIVE', 'CANCELLED', 'EXPIRED'],
  ACTIVE: ['PARTIALLY_FILLED', 'FULL', 'INACTIVE', 'IN_TRANSIT', 'CANCELLED', 'EXPIRED'],
  PARTIALLY_FILLED: ['ACTIVE', 'FULL', 'INACTIVE', 'IN_TRANSIT', 'CANCELLED', 'EXPIRED'],
  FULL: ['PARTIALLY_FILLED', 'ACTIVE', 'IN_TRANSIT', 'CANCELLED', 'EXPIRED'],
  IN_TRANSIT: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  EXPIRED: [],
};

const RIDE_TRANSITIONS: Record<RideState, RideState[]> = {
  PICKUP_PENDING: ['ARRIVED', 'CANCELLED', 'INTERRUPTED'],
  ARRIVED: ['IN_PROGRESS', 'CANCELLED', 'INTERRUPTED'],
  IN_PROGRESS: ['COMPLETED', 'INTERRUPTED', 'DISPUTED'],
  INTERRUPTED: ['COMPLETED', 'DISPUTED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  DISPUTED: ['COMPLETED'],
};

export class IllegalTransitionError extends Error {
  constructor(
    public readonly entity: string,
    public readonly from: string,
    public readonly to: string,
  ) {
    super(`Illegal ${entity} transition: ${from} -> ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

export function assertRequestTransition(from: RequestState, to: RequestState): void {
  if (!REQUEST_TRANSITIONS[from]?.includes(to)) throw new IllegalTransitionError('request', from, to);
}

export function assertOfferTransition(from: OfferState, to: OfferState): void {
  if (!OFFER_TRANSITIONS[from]?.includes(to)) throw new IllegalTransitionError('offer', from, to);
}

export function assertRideTransition(from: RideState, to: RideState): void {
  if (!RIDE_TRANSITIONS[from]?.includes(to)) throw new IllegalTransitionError('ride', from, to);
}

export function canRequestTransition(from: RequestState, to: RequestState): boolean {
  return REQUEST_TRANSITIONS[from]?.includes(to) ?? false;
}
