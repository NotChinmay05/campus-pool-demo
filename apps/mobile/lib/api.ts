import { config } from './config';
import { deleteItem, getItem, setItem } from './storage';
import { File } from 'expo-file-system';

const ACCESS_KEY = 'cp.access_token';
const REFRESH_KEY = 'cp.refresh_token';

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

let accessToken: string | null = null;
let refreshToken: string | null = null;
let refreshing: Promise<string | null> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export async function loadTokens(): Promise<void> {
  accessToken = await getItem(ACCESS_KEY);
  refreshToken = await getItem(REFRESH_KEY);
}

export async function setTokens(tokens: { access_token: string; refresh_token: string }): Promise<void> {
  accessToken = tokens.access_token;
  refreshToken = tokens.refresh_token;
  await setItem(ACCESS_KEY, tokens.access_token);
  await setItem(REFRESH_KEY, tokens.refresh_token);
}

export async function clearTokens(): Promise<void> {
  accessToken = null;
  refreshToken = null;
  await deleteItem(ACCESS_KEY);
  await deleteItem(REFRESH_KEY);
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

export function fileUrl(ref: string | null | undefined): string | undefined {
  if (!ref) return undefined;
  if (/^https?:\/\//i.test(ref)) return ref;
  if (ref.startsWith('/v1/files/')) return `${config.apiUrl}${ref}`;
  return `${config.apiUrl}/v1/files/${encodeURIComponent(ref)}`;
}

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshToken) return null;
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${config.apiUrl}/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok || !data?.access_token || !data?.refresh_token) {
          await clearTokens();
          unauthorizedHandler?.();
          return null;
        }
        await setTokens({ access_token: data.access_token, refresh_token: data.refresh_token });
        return data.access_token as string;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

export async function api<T>(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const auth = init.auth !== false;
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.body !== undefined) headers['content-type'] = headers['content-type'] ?? 'application/json';
  if (auth && accessToken) headers.authorization = `Bearer ${accessToken}`;

  const doFetch = () =>
    fetch(`${config.apiUrl}/v1${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

  let res = await doFetch();
  if (res.status === 401 && auth && refreshToken && !path.startsWith('/auth/')) {
    const next = await refreshAccessToken();
    if (next) {
      headers.authorization = `Bearer ${next}`;
      res = await doFetch();
    }
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (res.status === 401 && auth) {
    await clearTokens();
    unauthorizedHandler?.();
  }
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'UNKNOWN', err.message ?? res.statusText, err.details);
  }
  return data as T;
}
export async function uploadFile(
  kind: string,
  file: { uri: string; name: string; type: string },
): Promise<{ ref: string; url: string; kind: string }> {
  const form = new FormData();
  form.append('file', new File(file.uri));

  const headers: Record<string, string> = {};
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const res = await fetch(`${config.apiUrl}/v1/verification/uploads?kind=${encodeURIComponent(kind)}`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'UPLOAD_FAILED', err.message ?? 'Upload failed', err.details);
  }
  return data;
}
