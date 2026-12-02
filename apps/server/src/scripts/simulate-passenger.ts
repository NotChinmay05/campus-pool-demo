/**
 * Passenger simulator: logs in, creates a live ride request and watches the
 * matching engine produce proposals. Useful with simulate-rider.ts.
 *
 *   npm run sim:passenger
 *   PICKUP=library DROP=metro npm run sim:passenger
 */
import { DEMO_PEOPLE, PLACES, api, devLogin, log, sleep } from './demoClient.js';

interface Proposal {
  proposal_id: string;
  state: string;
  passenger: { name: string };
  fare: { amount: number };
  walk_to_pickup_m: number;
  detour: { distance_m: number };
  reasons: Record<string, string>;
}

const email = process.env.PASSENGER_EMAIL ?? DEMO_PEOPLE.sana.email;
const phone = process.env.PASSENGER_PHONE ?? DEMO_PEOPLE.sana.phone;
const pickup = PLACES[(process.env.PICKUP as keyof typeof PLACES) ?? 'library'] ?? PLACES.library;
const drop = PLACES[(process.env.DROP as keyof typeof PLACES) ?? 'metro'] ?? PLACES.metro;

async function main() {
  const session = await devLogin(email, phone);
  const token = session.access_token;
  log(`Passenger simulator: ${session.user.display_name}`);
  log(`Requesting ${pickup.label} -> ${drop.label}`);

  const estimate = await api<{ potential_riders: number; fare_estimate: { min: number; max: number } }>(
    '/requests/estimate',
    {
      method: 'POST',
      token,
      body: {
        pickup,
        drop,
        requested_time: new Date(Date.now() + 5 * 60_000).toISOString(),
        seats: 1,
        preferences: { vehicle: 'any', women_only: false, max_walk_m: 500 },
      },
    },
  );
  log(
    `Estimate: INR ${(estimate.fare_estimate.min / 100).toFixed(0)}-${(estimate.fare_estimate.max / 100).toFixed(0)}, ` +
      `${estimate.potential_riders} potential rider(s)`,
  );

  const request = await api<{ request_id: string; state: string }>('/requests', {
    method: 'POST',
    token,
    body: {
      pickup,
      drop,
      requested_time: new Date(Date.now() + 5 * 60_000).toISOString(),
      seats: 1,
      preferences: { vehicle: 'any', women_only: false, max_walk_m: 500 },
      payment_method: 'wallet',
    },
  });
  log(`Request ${request.request_id} is ${request.state}`);

  const deadline = Date.now() + 5 * 60_000;
  let lastCount = -1;
  while (Date.now() < deadline) {
    const detail = await api<{ state: string; ride_id?: string | null }>(`/requests/${request.request_id}`, { token });
    const { proposals } = await api<{ proposals: Proposal[] }>(`/requests/${request.request_id}/proposals`, {
      token,
    });

    if (proposals.length !== lastCount) {
      lastCount = proposals.length;
      log(`State ${detail.state}; ${proposals.length} proposal(s)`);
      for (const p of proposals) {
        log(
          `  ${p.proposal_id}: fare INR ${(p.fare.amount / 100).toFixed(0)}, ` +
            `walk ${p.walk_to_pickup_m} m, detour ${p.detour.distance_m} m`,
        );
        for (const [key, value] of Object.entries(p.reasons ?? {})) log(`    ${key}: ${value}`);
      }
    }
    if (detail.ride_id) {
      log(`Request accepted! Ride ${detail.ride_id}. Open the app to track it.`);
      break;
    }
    await sleep(2000);
  }

  if (lastCount <= 0) log('No proposals. Run npm run sim:rider or activate an offer in the app.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
