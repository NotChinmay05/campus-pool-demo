/**
 * Phase 1 seed: the test admin from env and a couple of demo students.
 * Offers, requests, proposals, rides, ratings and location points are never seeded.
 */
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/crypto.js';
import { loadEnv } from '../src/env.js';

interface DemoUser {
  localPart: string;
  name: string;
  department: string;
}

const DEMO_USERS: DemoUser[] = [
  { localPart: 'demo.passenger', name: 'Demo Passenger', department: 'Computer Science' },
  { localPart: 'demo.rider', name: 'Demo Rider', department: 'Electronics' },
];

async function main(): Promise<void> {
  const env = loadEnv();
  const prisma = new PrismaClient();
  const adminEmail = env.ADMIN_SEED_EMAIL.trim().toLowerCase();
  const passwordHash = await hashPassword(env.ADMIN_SEED_PASSWORD);

  if (!adminEmail || !env.ADMIN_SEED_PASSWORD) {
    throw new Error(
      'ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD must be set in .env before seeding.',
    );
  }

  try {
    const admin = await prisma.user.upsert({
      where: { email: adminEmail },
      update: {
        isAdmin: true,
        passwordHash,
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      },
      create: {
        email: adminEmail,
        name: 'Campus Pool Admin',
        isAdmin: true,
        passwordHash,
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      },
    });
    console.log(`Admin ready: ${admin.email}`);

    const domain = env.ALLOWED_EMAIL_DOMAINS[0];
    if (!domain) {
      throw new Error('ALLOWED_EMAIL_DOMAINS must contain at least one college domain.');
    }

    for (const demo of DEMO_USERS) {
      const email = `${demo.localPart}@${domain}`.toLowerCase();
      const user = await prisma.user.upsert({
        where: { email },
        update: {
          name: demo.name,
          department: demo.department,
          isDemo: true,
          emailVerifiedAt: new Date(),
        },
        create: {
          email,
          name: demo.name,
          department: demo.department,
          isDemo: true,
          emailVerifiedAt: new Date(),
        },
      });
      console.log(`Demo user ready: ${user.email}`);
    }

    console.log('Seed complete. No rides, offers, requests or locations were seeded.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed:\n${message}`);
  process.exit(1);
});
