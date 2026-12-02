/**
 * Small HTTP client used by the demo seed/simulator scripts. The scripts talk
 * to the real API so they exercise auth, verification checks, OSRM routing and
 * the matching dispatcher exactly like the mobile app does.
 */

export const API_URL = process.env.API_URL ?? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
export const V1 = `${API_URL}/v1`;

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  user: { id: string; display_name: string; status: string; verification_tier: string };
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const res = await fetch(`${V1}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: unknown } }).error;
    throw new ApiError(res.status, error?.code ?? 'UNKNOWN', error?.message ?? res.statusText, error?.details);
  }
  return data as T;
}

/**
 * Demo login: email OTP -> signup token -> phone OTP -> access token. The
 * server prints every OTP to its terminal; in development it also returns
 * `dev_code`, which is what the scripts use.
 */
export async function devLogin(email: string, phone: string): Promise<AuthSession> {
  const emailOtp = await api<{ challenge_id: string; dev_code?: string }>('/auth/email/otp', {
    method: 'POST',
    body: { email },
  });
  if (!emailOtp.dev_code) throw new Error('OTP_DEV_MODE must be enabled for demo scripts');
  const emailVerify = await api<{ signup_token: string }>('/auth/email/verify', {
    method: 'POST',
    body: { challenge_id: emailOtp.challenge_id, code: emailOtp.dev_code },
  });
  const phoneOtp = await api<{ challenge_id: string; dev_code?: string }>('/auth/phone/otp', {
    method: 'POST',
    body: { phone, signup_token: emailVerify.signup_token },
  });
  if (!phoneOtp.dev_code) throw new Error('OTP_DEV_MODE must be enabled for demo scripts');
  return api<AuthSession>('/auth/phone/verify', {
    method: 'POST',
    body: { challenge_id: phoneOtp.challenge_id, code: phoneOtp.dev_code, device_info: { script: 'demo' } },
  });
}

export function log(...args: unknown[]): void {
  console.log(...args);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const DEMO_PEOPLE = {
  meera: { email: 'meera@college.edu', phone: '+919000000101' },
  arjun: { email: 'arjun@college.edu', phone: '+919000000102' },
  priya: { email: 'priya@college.edu', phone: '+919000000103' },
  kabir: { email: 'kabir@college.edu', phone: '+919000000104' },
  sana: { email: 'sana@college.edu', phone: '+919000000105' },
  rohan: { email: 'rohan@college.edu', phone: '+919000000106' },
} as const;

export const PLACES = {
  hostelA: { lat: 12.9124, lng: 77.6072, label: 'Hostel Block A' },
  mainGate: { lat: 12.9141, lng: 77.6101, label: 'Campus Main Gate' },
  cseBlock: { lat: 12.9154, lng: 77.6116, label: 'Computer Science Block' },
  library: { lat: 12.9158, lng: 77.6095, label: 'Central Library' },
  metro: { lat: 12.9352, lng: 77.6245, label: 'Metro Station' },
  cityMall: { lat: 12.9278, lng: 77.6301, label: 'City Mall' },
  techPark: { lat: 12.9254, lng: 77.6210, label: 'Tech Park Gate' },
} as const;
