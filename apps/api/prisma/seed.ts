/**
 * Phase 0 seed: only verifies the database connection.
 * Campus places, the test admin and demo users arrive with their phases.
 */
import { PrismaClient } from '@prisma/client';
import { loadEnv } from '../src/env.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const prisma = new PrismaClient();
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log('Database reachable. No seed data is defined for Phase 0.');
    console.log(`Configured college domains: ${env.ALLOWED_EMAIL_DOMAINS.join(', ')}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed:\n${message}`);
  process.exit(1);
});
