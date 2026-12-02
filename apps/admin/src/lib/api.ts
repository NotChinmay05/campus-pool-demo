export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

const TOKEN_KEY = 'campus-pool-admin-token';
const ADMIN_KEY = 'campus-pool-admin-profile';

export interface AdminProfile {
  id: string;
  email: string;
  name: string;
  role: string;
  mfa_required: boolean;
}

export interface LoginResponse {
  access_token?: string;
  admin?: AdminProfile;
  mfa_required?: boolean;
  challenge_id?: string;
  expires_at?: string;
  dev_code?: string;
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

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getAdmin(): AdminProfile | null {
  const raw = localStorage.getItem(ADMIN_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AdminProfile;
  } catch {
    return null;
  }
}

export function setSession(token: string, admin: AdminProfile): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(ADMIN_KEY, JSON.stringify(admin));
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ADMIN_KEY);
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; raw?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  if (res.status === 401 && !path.startsWith('/admin/auth')) {
    clearSession();
    window.location.assign('/login');
  }
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: unknown } }).error;
    throw new ApiError(res.status, error?.code ?? 'UNKNOWN', error?.message ?? res.statusText, error?.details);
  }
  return data as T;
}

export function fileUrl(path: string | null | undefined, token = getToken()): string {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  const base = path.startsWith('/v1') ? path : `/v1/files/${encodeURIComponent(path)}`;
  const joined = `${API_BASE}${base}`;
  return token ? `${joined}${joined.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}` : joined;
}

export function money(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '—';
  return `₹${(paise / 100).toFixed(0)}`;
}

export function time(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
