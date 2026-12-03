import type { ZodType } from 'zod';
import {
  apiErrorSchema,
  authSessionSchema,
  healthResponseSchema,
  type AuthSession,
  type HealthResponse,
} from '@campus-pool/shared';
import { useAuthStore } from '../auth/store';

const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL?.trim() ?? '';

/** Trailing slashes are removed so paths can be appended safely. */
export const apiBaseUrl = configuredBaseUrl.replace(/\/+$/, '');
export const isApiConfigured = apiBaseUrl.length > 0;

const HEALTH_TIMEOUT_MS = 5000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Reads GET /health and validates the response against the shared schema.
 * The status chip shows a real result; nothing is mocked.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  if (!isApiConfigured) {
    throw new Error('EXPO_PUBLIC_API_URL is not set. Add it to .env and restart Expo.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const response = await fetch(`${apiBaseUrl}/health`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Health check failed with HTTP ${response.status}`);
    }
    return healthResponseSchema.parse(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

interface ApiRequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Set false for the unauthenticated OTP request and refresh calls. */
  auth?: boolean;
  schema?: ZodType<T>;
}

async function toApiError(response: Response): Promise<ApiError> {
  let parsedBody: unknown;
  try {
    parsedBody = await response.json();
  } catch {
    parsedBody = undefined;
  }
  const parsed = apiErrorSchema.safeParse(parsedBody);
  if (parsed.success) {
    return new ApiError(
      response.status,
      parsed.data.error.code,
      parsed.data.error.message,
      parsed.data.error.details,
    );
  }
  return new ApiError(
    response.status,
    'HTTP_ERROR',
    `The server answered with HTTP ${response.status}.`,
  );
}

let refreshPromise: Promise<AuthSession> | null = null;

async function refreshSessionOnce(): Promise<AuthSession> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = useAuthStore.getState().refreshToken;
      if (!refreshToken) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      }
      const response = await fetch(`${apiBaseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) {
        const error = await toApiError(response);
        await useAuthStore.getState().signOut();
        throw error;
      }
      const session = authSessionSchema.parse(await response.json());
      await useAuthStore.getState().setSession(session);
      return session;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * REST is the source of truth. The access token is attached when needed and a
 * single transparent refresh + retry happens on 401 (APP.md 6.2).
 */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<T> {
  const { method = 'GET', body, auth = true, schema } = options;
  if (!isApiConfigured) {
    throw new ApiError(
      0,
      'NOT_CONFIGURED',
      'EXPO_PUBLIC_API_URL is not set. Add it to .env and restart Expo.',
    );
  }

  const run = async (token: string | null): Promise<Response> => {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (auth && token) headers.authorization = `Bearer ${token}`;

    try {
      return await fetch(`${apiBaseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Could not reach the Campus Pool server. Check Wi-Fi and the API address.',
      );
    }
  };

  const state = useAuthStore.getState();
  let response = await run(auth ? state.accessToken : null);

  if (response.status === 401 && auth && state.refreshToken && path !== '/v1/auth/refresh') {
    try {
      const refreshed = await refreshSessionOnce();
      response = await run(refreshed.accessToken);
    } catch {
      // The refresh helper already cleared the session; surface the original 401.
    }
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const json = (await response.json()) as unknown;
  return schema ? schema.parse(json) : (json as T);
}
