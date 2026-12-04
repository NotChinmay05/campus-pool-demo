/**
 * Seed data: campus places from seed/places.json, the test admin from env and a
 * couple of demo students. Offers, requests, proposals, rides, ratings and
 * location points are never seeded.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { hashPassword } from '../src/auth/crypto.js';
import { loadEnv } from '../src/env.js';

const here = dirname(fileURLToPath(import.meta.url));
const PLACES_PATH = resolve(here, '../../../seed/places.json');

interface DemoUser {
  localPart: string;
  name: string;
  department: string;
}

const DEMO_USERS: DemoUser[] = [
  { localPart: 'demo.passenger', name: 'Demo Passenger', department: 'Computer Science' },
  { localPart: 'demo.rider', name: 'Demo Rider', department: 'Electronics' },
];

const placeSeedSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const placesSeedSchema = z.array(placeSeedSchema).min(1);

/** Replaces the SEED rows only; cached Nominatim rows are left untouched. */
async function seedPlaces(prisma: PrismaClient): Promise<number> {
  const raw = JSON.parse(readFileSync(PLACES_PATH, 'utf8')) as unknown;
  const places = placesSeedSchema.parse(raw);

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM places WHERE source = 'SEED'`;
    for (const place of places) {
      await tx.$executeRaw`
        INSERT INTO places (id, name, category, geom, source, query_key, created_at, updated_at)
        VALUES (
          ${randomUUID()}::uuid,
          ${place.name},
          ${place.category},
          ST_SetSRID(ST_MakePoint(${place.lng}, ${place.lat}), 4326),
          'SEED',
          NULL,
          now(),
          now()
        )
      `;
    }
  });

  return places.length;
}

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

    const placeCount = await seedPlaces(prisma);
    console.log(`Campus places ready: ${placeCount} from seed/places.json`);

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
