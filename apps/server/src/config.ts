import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const rootEnv = path.resolve(serverRoot, '../../.env');
const localEnv = path.resolve(serverRoot, '.env');

if (existsSync(rootEnv)) dotenv.config({ path: rootEnv });
if (existsSync(localEnv)) dotenv.config({ path: localEnv, override: true });

function int(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isDev: (process.env.NODE_ENV ?? 'development') !== 'production',
  port: int('PORT', 4000),
  host: process.env.HOST ?? '0.0.0.0',
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? 'http://localhost:4000',
  databaseUrl: process.env.DATABASE_URL ?? '',
  accessSecret: process.env.JWT_ACCESS_SECRET ?? 'dev-access-secret',
  refreshSecret: process.env.JWT_REFRESH_SECRET ?? 'dev-refresh-secret',
  accessTtl: process.env.ACCESS_TOKEN_TTL ?? '15m',
  refreshTtlDays: int('REFRESH_TOKEN_TTL_DAYS', 30),
  osrmCarUrl: process.env.OSRM_CAR_URL ?? 'http://localhost:5000',
  osrmFootUrl: process.env.OSRM_FOOT_URL ?? 'http://localhost:5001',
  osrmTimeoutMs: int('OSRM_TIMEOUT_MS', 5000),
  nominatimUrl: process.env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org',
  nominatimUserAgent: process.env.NOMINATIM_USER_AGENT ?? 'campus-pool-demo',
  nominatimEnabled: bool('NOMINATIM_ENABLED', true),
  collegeName: process.env.COLLEGE_NAME ?? 'Demo Institute of Technology',
  collegeEmailDomain: (process.env.COLLEGE_EMAIL_DOMAIN ?? 'college.edu').toLowerCase(),
  campusLat: Number(process.env.CAMPUS_LAT ?? 12.9141),
  campusLng: Number(process.env.CAMPUS_LNG ?? 77.6101),
  campusRadiusM: int('CAMPUS_RADIUS_M', 15000),
  campusAnchored: bool('CAMPUS_ANCHORED', true),
  otpDevMode: bool('OTP_DEV_MODE', true),
  uploadDir: path.isAbsolute(process.env.UPLOAD_DIR ?? '')
    ? (process.env.UPLOAD_DIR as string)
    : path.resolve(serverRoot, process.env.UPLOAD_DIR ?? 'uploads'),
  serverRoot,
  dataDir: path.resolve(serverRoot, '../../data'),
};

export type AppEnv = typeof env;
