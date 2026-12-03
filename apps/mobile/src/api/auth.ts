import {
  authSessionSchema,
  logoutResponseSchema,
  otpRequestResponseSchema,
  profileSchema,
  type AuthSession,
  type EmailOtpRequest,
  type EmailOtpVerify,
  type LogoutResponse,
  type OtpRequestResponse,
  type PhoneOtpRequest,
  type PhoneOtpVerify,
  type Profile,
  type UpdateProfile,
} from '@campus-pool/shared';
import { useAuthStore } from '../auth/store';
import { apiRequest } from './client';

export function requestEmailOtp(input: EmailOtpRequest): Promise<OtpRequestResponse> {
  return apiRequest('/v1/auth/email/otp', {
    method: 'POST',
    body: input,
    auth: false,
    schema: otpRequestResponseSchema,
  });
}

export async function verifyEmailOtp(input: EmailOtpVerify): Promise<AuthSession> {
  const session = await apiRequest('/v1/auth/email/verify', {
    method: 'POST',
    body: input,
    auth: false,
    schema: authSessionSchema,
  });
  await useAuthStore.getState().setSession(session);
  return session;
}

export function requestPhoneOtp(input: PhoneOtpRequest): Promise<OtpRequestResponse> {
  return apiRequest('/v1/auth/phone/otp', {
    method: 'POST',
    body: input,
    schema: otpRequestResponseSchema,
  });
}

export async function verifyPhoneOtp(input: PhoneOtpVerify): Promise<Profile> {
  const profile = await apiRequest('/v1/auth/phone/verify', {
    method: 'POST',
    body: input,
    schema: profileSchema,
  });
  useAuthStore.getState().setUser(profile);
  return profile;
}

export function fetchMe(): Promise<Profile> {
  return apiRequest('/v1/me', { schema: profileSchema });
}

export function updateMe(input: UpdateProfile): Promise<Profile> {
  return apiRequest('/v1/me', { method: 'PATCH', body: input, schema: profileSchema });
}

export async function logout(): Promise<void> {
  try {
    await apiRequest<LogoutResponse>('/v1/auth/logout', {
      method: 'POST',
      schema: logoutResponseSchema,
    });
  } finally {
    await useAuthStore.getState().signOut();
  }
}
