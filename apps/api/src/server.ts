import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';
import { checkDatabase, checkRouting } from './health/checks.js';

const here = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const env = loadEnv();
  const prisma = new PrismaClient();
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
