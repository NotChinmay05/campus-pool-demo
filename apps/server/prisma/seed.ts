import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topUpWallet, getOrCreateUserWallet, walletBalance } from '../src/services/ledger.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const dataDir = path.join(root, 'data');

const prisma = new PrismaClient();

interface CampusData {
  places: Array<{ id: string; label: string; lat: number; lng: number; kind: string; saved?: boolean }>;
  pickup_points: Array<{ id: string; name: string; lat: number; lng: number; kind: string }>;
}

interface RegistryRow {
  roll_no: string;
  name: string;
  department: string;
  programme: string;
  valid_till: string;
  email: string;
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(dataDir, file), 'utf8')) as T;
}

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@college.edu';
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'CampusPool@123';
  const admin = await prisma.adminUser.upsert({
    where: { email },
    create: {
      email,
      name: 'Campus Pool Admin',
      passwordHash: await bcrypt.hash(password, 10),
      role: 'SUPER_ADMIN',
    },
    update: { role: 'SUPER_ADMIN' },
  });
  console.log(`  admin        ${admin.email} / ${password}`);
  return admin;
}

const people = [
  {
    key: 'meera',
    email: 'meera@college.edu',
    phone: '+919000000101',
    name: 'Meera Sharma',
    rollNo: 'CS21B001',
    department: 'Computer Science',
    year: 4,
    gender: 'female',
    rider: true,
    vehicle: { type: 'FOUR_WHEELER', makeModel: 'Maruti Swift', colour: 'White', plate: 'KA01DEMO01' },
  },
  {
    key: 'arjun',
    email: 'arjun@college.edu',
    phone: '+919000000102',
    name: 'Arjun Rao',
    rollNo: 'CS21B002',
    department: 'Computer Science',
    year: 4,
    gender: 'male',
    rider: true,
    vehicle: { type: 'TWO_WHEELER', makeModel: 'Honda Activa', colour: 'Grey', plate: 'KA01DEMO02' },
  },
  {
    key: 'priya',
    email: 'priya@college.edu',
    phone: '+919000000103',
    name: 'Priya Nair',
    rollNo: 'EC21B003',
    department: 'Electronics',
    year: 4,
    gender: 'female',
    rider: true,
    vehicle: { type: 'FOUR_WHEELER', makeModel: 'Hyundai i20', colour: 'Blue', plate: 'KA01DEMO03' },
  },
  {
    key: 'kabir',
    email: 'kabir@college.edu',
    phone: '+919000000104',
    name: 'Kabir Khan',
    rollNo: 'ME21B004',
    department: 'Mechanical',
    year: 4,
    gender: 'male',
    rider: false,
  },
  {
    key: 'sana',
    email: 'sana@college.edu',
    phone: '+919000000105',
    name: 'Sana Iqbal',
    rollNo: 'CS22B005',
    department: 'Computer Science',
    year: 3,
    gender: 'female',
    rider: false,
  },
  {
    key: 'rohan',
    email: 'rohan@college.edu',
    phone: '+919000000106',
    name: 'Rohan Gupta',
    rollNo: 'EE21B006',
    department: 'Electrical',
    year: 4,
    gender: 'male',
    rider: false,
  },
];

async function seedPeople() {
  const ids: Record<string, string> = {};
  for (const person of people) {
    const user = await prisma.user.upsert({
      where: { collegeEmail: person.email },
      create: {
        collegeEmail: person.email,
        phone: person.phone,
        displayName: person.name,
        rollNo: person.rollNo,
        department: person.department,
        year: person.year,
        gender: person.gender,
        status: person.rider ? 'VERIFIED_RIDER' : 'VERIFIED_PASSENGER',
        verificationTier: person.rider ? 'RIDER' : 'PASSENGER',
        emailVerified: true,
        phoneVerified: true,
        emergencyContacts: [
          { name: 'Campus Security', phone: '+919000000999', relation: 'security' },
        ],
        consents: { safety: true, location: true, terms: true, demo: true },
      },
      update: {
        displayName: person.name,
        phone: person.phone,
        department: person.department,
        year: person.year,
        gender: person.gender,
        status: person.rider ? 'VERIFIED_RIDER' : 'VERIFIED_PASSENGER',
        verificationTier: person.rider ? 'RIDER' : 'PASSENGER',
        emailVerified: true,
        phoneVerified: true,
      },
    });
    ids[person.key] = user.id;

    const wallet = await getOrCreateUserWallet(prisma, user.id, person.name);
    await topUpWallet(prisma, user.id, person.name, person.rider ? 20000 : 50000, `seed:topup:${person.key}`);
    const balance = await walletBalance(prisma, wallet.id);
    console.log(
      `  ${person.rider ? 'rider     ' : 'passenger '} ${person.email} wallet=${(balance / 100).toFixed(0)} INR`,
    );

    if (person.rider && person.vehicle) {
      await prisma.riderProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          licenceNumberHash: 'demo-licence-hash',
          licenceClasses: ['LMV'],
          licenceValidTill: new Date('2030-12-31'),
          licenceFrontRef: 'demo/licence-front.pdf',
          licenceBackRef: 'demo/licence-back.pdf',
          riderStatus: 'APPROVED',
          reliabilityScore: 0.92,
          ratingAvg: 4.8,
          ratingCount: 24,
          acceptanceRate: 0.87,
        },
        update: { riderStatus: 'APPROVED' },
      });

      const vehicle = await prisma.vehicle.upsert({
        where: { plate: person.vehicle.plate },
        create: {
          ownerUserId: user.id,
          type: person.vehicle.type,
          makeModel: person.vehicle.makeModel,
          colour: person.vehicle.colour,
          plate: person.vehicle.plate,
          rcRef: 'demo/rc.pdf',
          insuranceRef: 'demo/insurance.pdf',
          insuranceValidTill: new Date('2030-12-31'),
          pollutionValidTill: new Date('2030-12-31'),
          photos: ['demo/vehicle-front.jpg', 'demo/vehicle-side.jpg'],
          ownerDeclarationRef: 'demo/declaration.pdf',
          status: 'APPROVED',
        },
        update: { status: 'APPROVED', ownerUserId: user.id },
      });
      console.log(`             vehicle ${vehicle.plate} (${vehicle.type})`);
    }
  }
  return ids;
}

async function seedRegistry() {
  const csv = readFileSync(path.join(dataDir, 'college-registry.csv'), 'utf8').trim().split('\n');
  const header = csv.shift()!.split(',');
  let count = 0;
  for (const line of csv) {
    const values = line.split(',');
    const row = Object.fromEntries(header.map((key, i) => [key, values[i]])) as unknown as RegistryRow;
    if (!row.roll_no) continue;
    await prisma.collegeRegistry.upsert({
      where: { rollNo: row.roll_no },
      create: {
        rollNo: row.roll_no,
        name: row.name,
        department: row.department,
        programme: row.programme,
        validTill: row.valid_till ? new Date(row.valid_till) : null,
        email: row.email,
      },
      update: {
        name: row.name,
        department: row.department,
        programme: row.programme,
        validTill: row.valid_till ? new Date(row.valid_till) : null,
        email: row.email,
      },
    });
    count += 1;
  }
  console.log(`  registry     ${count} rows`);
}

async function seedPickupPoints(campus: CampusData) {
  for (const point of campus.pickup_points) {
    await prisma.pickupPoint.upsert({
      where: { id: point.id },
      create: { id: point.id, name: point.name, lat: point.lat, lng: point.lng, kind: point.kind, active: true },
      update: { name: point.name, lat: point.lat, lng: point.lng, kind: point.kind, active: true },
    });
  }
  console.log(`  pickup points ${campus.pickup_points.length}`);
}

async function seedConfig() {
  const rows: Array<{ key: string; value: object }> = [
    {
      key: 'matching',
      value: {
        radiusM: 400,
        radiusMinM: 250,
        radiusMaxM: 1200,
        timeMarginS: 900,
        maxWalkM: 400,
        minSharedM: 300,
        topK: 3,
        decisionTimeoutS: 40,
        requestWindowS: 150,
        safetyGapNodes: 2,
        detourTimeCapS: 480,
        scoreEpsilonM: 15,
        pairSelection: 'strict',
        adaptiveRadius: true,
      },
    },
  ];
  for (const row of rows) {
    await prisma.config.upsert({
      where: { key: row.key },
      create: { key: row.key, value: row.value, version: 1, changedBy: 'seed' },
      update: {},
    });
  }
  console.log(`  config       ${rows.map((r) => r.key).join(', ')}`);
}

async function main() {
  console.log('Seeding campus-pool demo data...');
  const campus = readJson<CampusData>('campus-places.json');
  await seedAdmin();
  const ids = await seedPeople();
  await seedPickupPoints(campus);
  await seedRegistry();
  await seedConfig();
  console.log('');
  console.log('Demo accounts (log in with email OTP; the code is printed by the server):');
  for (const person of people) {
    console.log(`  ${person.rider ? 'RIDER    ' : 'PASSENGER'} ${person.email}  ${person.phone}  ${ids[person.key]}`);
  }
  console.log('');
  console.log('Admin console: admin@college.edu / CampusPool@123');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
