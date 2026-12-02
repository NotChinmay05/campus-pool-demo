/**
 * Seed live demo offers/requests through the real API.
 *
 * Prerequisites:
 *   docker compose up -d db
 *   npm run db:migrate && npm run db:seed
 *   npm run dev:server
 * Then: npm run seed:demo
 */
import { DEMO_PEOPLE, PLACES, api, devLogin, log } from './demoClient.js';

interface Vehicle {
  id: string;
  type: string;
  make_model: string;
  plate: string;
  status: string;
}

async function riderOffer(
  person: { email: string; phone: string },
  options: {
    name: string;
    vehicleType: 'FOUR_WHEELER' | 'TWO_WHEELER';
    start: { lat: number; lng: number; label?: string };
    destination: { lat: number; lng: number; label?: string };
    seats: number;
    minutes: number;
  },
): Promise<string> {
  const session = await devLogin(person.email, person.phone);
  log(`  ${options.name}: logged in as ${session.user.display_name}`);

  const { vehicles } = await api<{ vehicles: Vehicle[] }>('/vehicles', { token: session.access_token });
  const vehicle = vehicles.find((v) => v.type === options.vehicleType && v.status === 'APPROVED');
  if (!vehicle) throw new Error(`${options.name} has no approved ${options.vehicleType} vehicle`);

  // Retire any live offers from a previous demo run so the map stays clean.
  for (const state of ['ACTIVE', 'PARTIALLY_FILLED'] as const) {
    const existing = await api<{ offers: Array<{ offer_id: string; state: string }> }>(
      `/offers?state=${state}`,
      { token: session.access_token },
    );
    for (const offer of existing.offers) {
      await api(`/offers/${offer.offer_id}/deactivate`, { method: 'POST', token: session.access_token });
    }
  }

  const offer = await api<{ offer_id: string; state: string }>('/offers', {
    method: 'POST',
    token: session.access_token,
    body: {
      vehicle_id: vehicle.id,
      start: options.start,
      destination: options.destination,
      depart_time: new Date(Date.now() + options.minutes * 60_000).toISOString(),
      free_seats: options.seats,
      max_detour_m: 1500,
      preferences: { women_only: false, same_department: false, must_be_on_route: false, max_walk_m: 500 },
    },
  });
  await api(`/offers/${offer.offer_id}/activate`, { method: 'POST', token: session.access_token });
  log(`    offer ${offer.offer_id} active: ${options.start.label} -> ${options.destination.label}`);
  return offer.offer_id;
}

async function passengerRequest(person: { email: string; phone: string }, name: string) {
  const session = await devLogin(person.email, person.phone);
  const existing = await api<{ requests: Array<{ request_id: string; state: string }> }>('/requests?state=SEARCHING', {
    token: session.access_token,
  });
  for (const request of existing.requests) {
    await api(`/requests/${request.request_id}/cancel`, {
      method: 'POST',
      token: session.access_token,
      body: { reason: 'demo reset' },
    });
  }
  const request = await api<{ request_id: string; state: string; proposals?: unknown[] }>('/requests', {
    method: 'POST',
    token: session.access_token,
    body: {
      pickup: PLACES.library,
      drop: PLACES.metro,
      requested_time: new Date(Date.now() + 8 * 60_000).toISOString(),
      seats: 1,
      preferences: { vehicle: 'any', women_only: false, max_walk_m: 500 },
      payment_method: 'wallet',
    },
  });
  log(`  ${name}: request ${request.request_id} (${request.state})`);
}

async function main() {
  log('Seeding live demo offers and one searching request...');
  await riderOffer(DEMO_PEOPLE.meera, {
    name: 'Meera',
    vehicleType: 'FOUR_WHEELER',
    start: PLACES.hostelA,
    destination: PLACES.metro,
    seats: 3,
    minutes: 12,
  });
  await riderOffer(DEMO_PEOPLE.arjun, {
    name: 'Arjun',
    vehicleType: 'TWO_WHEELER',
    start: PLACES.mainGate,
    destination: PLACES.cityMall,
    seats: 1,
    minutes: 8,
  });
  await riderOffer(DEMO_PEOPLE.priya, {
    name: 'Priya',
    vehicleType: 'FOUR_WHEELER',
    start: PLACES.cseBlock,
    destination: PLACES.techPark,
    seats: 2,
    minutes: 20,
  });
  await passengerRequest(DEMO_PEOPLE.sana, 'Sana');
  log('Done. Open the admin live map or the rider recommendations screen.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
