import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { buildApp } from './app.js';
import { createEtherealMailer } from './auth/mailer.js';
import { createPrismaAuthStore } from './auth/prisma-store.js';
import { AuthService } from './auth/service.js';
import { loadEnv } from './env.js';
import { checkDatabase, checkRouting } from './health/checks.js';
import { PrismaPlacesStore } from './modules/places/prisma-store.js';
import { PlacesService } from './modules/places/service.js';
import { NominatimGeocodingProvider } from './providers/geocoding.js';
import { OsrmRoutingProvider } from './providers/routing.js';

const here = dirname(fileURLToPath(import.meta.url));

const OTP_TTL_SECONDS = 10 * 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_MAX_PER_HOUR = 5;
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

async function main(): Promise<void> {
  const env = loadEnv();
  const prisma = new PrismaClient();
  const authService = new AuthService({
    store: createPrismaAuthStore(prisma),
    mailer: createEtherealMailer(),
    config: {
      allowedEmailDomains: env.ALLOWED_EMAIL_DOMAINS,
      hashingSecret: env.JWT_ACCESS_SECRET,
      refreshHashingSecret: env.JWT_REFRESH_SECRET,
      devOtpEcho: env.DEV_OTP_ECHO,
      emailOtpTtlSeconds: OTP_TTL_SECONDS,
      phoneOtpTtlSeconds: OTP_TTL_SECONDS,
      maxOtpAttempts: OTP_MAX_ATTEMPTS,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      maxOtpPerHour: OTP_MAX_PER_HOUR,
      refreshTtlSeconds: REFRESH_TTL_SECONDS,
    },
  });
  const routingProvider = new OsrmRoutingProvider({
    baseUrl: env.OSRM_URL,
    ...(env.OSRM_FOOT_URL ? { footUrl: env.OSRM_FOOT_URL } : {}),
  });
  const geocodingProvider = new NominatimGeocodingProvider({
    baseUrl: env.NOMINATIM_URL,
    contactEmail: env.NOMINATIM_CONTACT_EMAIL,
    appUrl: env.PUBLIC_BASE_URL,
  });
  const placesService = new PlacesService({
    store: new PrismaPlacesStore(prisma),
    geocoding: geocodingProvider,
    routing: routingProvider,
  });

  const app = await buildApp({
    checkDatabase: () => checkDatabase(prisma),
    checkRouting: () =>
      checkRouting(env.OSRM_URL, {
        lat: env.CAMPUS_CENTER_LAT,
        lng: env.CAMPUS_CENTER_LNG,
      }),
    corsOrigins: env.CORS_ORIGINS,
    logger: true,
    adminDistDir: resolve(here, '../../admin/dist'),
    auth: { service: authService, accessSecret: env.JWT_ACCESS_SECRET },
    places: { service: placesService },
    routingPreview: { provider: routingProvider },
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.HOST, port: env.PORT });
  app.log.info(
    {
      health: `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}/health`,
      admin: `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}/admin`,
    },
    'Campus Pool API ready',
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Campus Pool API failed to start:\n${message}`);
  process.exit(1);
});
