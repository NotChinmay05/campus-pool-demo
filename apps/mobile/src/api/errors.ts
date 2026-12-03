import { ApiError } from './client';

const FRIENDLY_MESSAGES: Record<string, string> = {
  EMAIL_DOMAIN_NOT_ALLOWED: 'Use your college email address. Personal domains are not allowed.',
  OTP_COOLDOWN: 'Please wait a few seconds before requesting another code.',
  OTP_RATE_LIMITED: 'Too many codes requested. Please try again in a little while.',
  OTP_INVALID: 'That code is not correct. Check the server console and try again.',
  OTP_EXPIRED: 'That code has expired. Request a new one.',
  OTP_LOCKED: 'Too many incorrect attempts. Request a new code.',
  OTP_NOT_FOUND: 'Request a code first.',
  PHONE_IN_USE: 'That phone number is already registered to another account.',
  RATE_LIMITED: 'Too many requests. Wait a minute and try again.',
  NETWORK_ERROR: 'Could not reach the server. Check Wi-Fi and the API address.',
  NOT_CONFIGURED: 'EXPO_PUBLIC_API_URL is missing. Set it in .env and restart Expo.',
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  SESSION_REVOKED: 'Your session ended. Sign in again.',
  UNAUTHENTICATED: 'Sign in to continue.',
  ACCOUNT_BLOCKED: 'This account is not active. Contact the college administrator.',
};

/** Turns API and network errors into a short message suitable for a form. */
export function friendlyErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return FRIENDLY_MESSAGES[error.code] ?? error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}
