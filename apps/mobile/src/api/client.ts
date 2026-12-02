import { healthResponseSchema, type HealthResponse } from '@campus-pool/shared';

const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL?.trim() ?? '';

/** Trailing slashes are removed so paths can be appended safely. */
export const apiBaseUrl = configuredBaseUrl.replace(/\/+$/, '');
export const isApiConfigured = apiBaseUrl.length > 0;

const HEALTH_TIMEOUT_MS = 5000;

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
