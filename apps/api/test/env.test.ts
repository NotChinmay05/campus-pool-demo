import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.js';

const validEnv = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3100',
  PUBLIC_BASE_URL: 'http://localhost:3100',
  DATABASE_URL: 'postgresql://campus:secret@localhost:5432/campus_pool',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  ADMIN_SEED_EMAIL: 'admin@college.edu',
  ADMIN_SEED_PASSWORD: 'admin-password',
  ALLOWED_EMAIL_DOMAINS: 'college.edu, students.college.edu',
  OSRM_URL: 'http://localhost:5000',
  OSRM_FOOT_URL: '',
  NOMINATIM_URL: 'https://nominatim.openstreetmap.org',
  NOMINATIM_CONTACT_EMAIL: 'admin@college.edu',
  CAMPUS_CENTER_LAT: '12.901',
  CAMPUS_CENTER_LNG: '77.501',
  EMERGENCY_NUMBER: '112',
  DEV_OTP_ECHO: 'true',
  CORS_ORIGINS: 'http://localhost:5173, http://localhost:8081',
});

describe('parseEnv', () => {
  it('parses valid values and splits lists', () => {
    const env = parseEnv(validEnv());
    expect(env.PORT).toBe(3100);
    expect(env.CAMPUS_CENTER_LAT).toBe(12.901);
    expect(env.ALLOWED_EMAIL_DOMAINS).toEqual(['college.edu', 'students.college.edu']);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'http://localhost:8081']);
    expect(env.DEV_OTP_ECHO).toBe(true);
    expect(env.OSRM_FOOT_URL).toBeUndefined();
  });

  it('refuses to start when a required secret is missing', () => {
    const raw = validEnv();
    delete raw.JWT_ACCESS_SECRET;
    expect(() => parseEnv(raw)).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuses to start with a short refresh secret', () => {
    const raw = validEnv();
    raw.JWT_REFRESH_SECRET = 'too-short';
    expect(() => parseEnv(raw)).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('refuses an empty college-domain list', () => {
    const raw = validEnv();
    raw.ALLOWED_EMAIL_DOMAINS = '   ';
    expect(() => parseEnv(raw)).toThrow(/ALLOWED_EMAIL_DOMAINS/);
  });

  it('does not echo secret values in the error message', () => {
    const raw = validEnv();
    raw.JWT_ACCESS_SECRET = 'short-but-secret';
    let message = '';
    try {
      parseEnv(raw);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('JWT_ACCESS_SECRET');
    expect(message).not.toContain('short-but-secret');
  });

  it('rejects an out-of-range campus latitude', () => {
    const raw = validEnv();
    raw.CAMPUS_CENTER_LAT = '120';
    expect(() => parseEnv(raw)).toThrow(/CAMPUS_CENTER_LAT/);
  });
});
