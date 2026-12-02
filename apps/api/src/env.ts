import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const here = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(here, '../../../.env');

// Load the repo-root .env once. Real process variables keep precedence.
dotenv.config({ path: rootEnvPath, quiet: true });

const csvList = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const optionalUrl = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.string().url().optional(),
);

const optionalString = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.string().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_BASE_URL: z.string().url(),

  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ADMIN_SEED_EMAIL: z.string().email(),
  ADMIN_SEED_PASSWORD: z.string().min(8),
  ALLOWED_EMAIL_DOMAINS: z
    .string()
    .min(1)
    .transform(csvList)
    .refine((domains) => domains.length > 0, 'must contain at least one domain'),

  OSRM_URL: z.string().url(),
  OSRM_FOOT_URL: optionalUrl,
  NOMINATIM_URL: z.string().url(),
  NOMINATIM_CONTACT_EMAIL: z.string().email(),
  CAMPUS_CENTER_LAT: z.coerce.number().min(-90).max(90),
  CAMPUS_CENTER_LNG: z.coerce.number().min(-180).max(180),
  SERVICE_BBOX: optionalString,

  EMERGENCY_NUMBER: z.string().min(3).default('112'),
  DEV_OTP_ECHO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:8081,http://localhost:5173,http://localhost:3000')
    .transform(csvList)
    .refine((origins) => origins.length > 0, 'must contain at least one origin'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates the environment. Throws a readable error listing only variable
 * names and validation messages, never the supplied values.
 */
export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment. Fix .env (see .env.example):\n${details}`);
  }
  return result.data;
}

let cached: Env | undefined;

export function loadEnv(): Env {
  cached ??= parseEnv();
  return cached;
}
