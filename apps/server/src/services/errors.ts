import { ERROR_CODES, type ErrorCode } from '@campus-pool/shared';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode | string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: Record<string, unknown>) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, details);
export const unauthenticated = (message = 'Authentication required') =>
  new AppError(401, ERROR_CODES.UNAUTHENTICATED, message);
export const forbidden = (message = 'Not allowed', details?: Record<string, unknown>) =>
  new AppError(403, ERROR_CODES.FORBIDDEN, message, details);
export const notFound = (message = 'Not found') => new AppError(404, ERROR_CODES.NOT_FOUND, message);
export const conflict = (message: string, details?: Record<string, unknown>) =>
  new AppError(409, ERROR_CODES.CONFLICT, message, details);
export const noLongerAvailable = (message = 'This ride is no longer available') =>
  new AppError(409, ERROR_CODES.NO_LONGER_AVAILABLE, message);
export const unverified = (message = 'Account is not verified for this action') =>
  new AppError(403, ERROR_CODES.UNVERIFIED, message);
export const badState = (message: string) => new AppError(409, ERROR_CODES.BAD_STATE, message);
export const serviceUnavailable = (message: string) =>
  new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, message);
export const insufficientFunds = (message = 'Insufficient wallet balance') =>
  new AppError(422, ERROR_CODES.INSUFFICIENT_FUNDS, message);
