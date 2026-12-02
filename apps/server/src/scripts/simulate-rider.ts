/**
 * Rider simulator: logs in, opens (or reuses) an active offer, waits for the
 * matching dispatcher to produce passenger proposals and accepts the best one.
 *
 *   npm run sim:rider                 # Meera, reuses her newest active offer
 *   OFFER_ID=off_xxx npm run sim:rider
 */
import { DEMO_PEOPLE, PLACES, api, devLogin, log, sleep } from './demoClient.js';

interface Offer {
  offer_id: string;
  state: string;
  route?: { coordinates: Array<{ lat: number; lng: number }> };
}

interface Proposal {
  proposal_id: string;
  passenger: { name: string };
  pickup: { label: string };
  drop: { label: string };
  fare: { amount: number };
  walk_to_pickup_m: number;
  pickup_eta_s: number;
}

const email = process.env.RIDER_EMAIL ?? DEMO_PEOPLE.meera.email;
const phone = process.env.RIDER_PHONE ?? DEMO_PEOPLE.meera.phone;

async function main() {
  const session = await devLogin(email, phone);
  const token = session.access_token;
  log(`Rider simulator: ${session.user.display_name}`);

  let offerId = process.env.OFFER_ID;
  if (!offerId) {
    const { offers } = await api<{ offers: Offer[] }>('/offers', { token });
    const active = offers.find((o) => ['ACTIVE', 'PARTIALLY_FILLED'].includes(o.state));
    if (active) {
      offerId = active.offer_id;
      log(`Reusing active offer ${offerId}`);
    } else {
      const { vehicles } = await api<{ vehicles: Array<{ id: string; status: string; type: string }> }>('/vehicles', {
        token,
      });
      const vehicle = vehicles.find((v) => v.status === 'APPROVED');
      if (!vehicle) throw new Error('No approved vehicle; run npm run db:seed');
      const offer = await api<Offer>('/offers', {
        method: 'POST',
        token,
        body: {
          vehicle_id: vehicle.id,
          start: PLACES.hostelA,
          destination: PLACES.metro,
          depart_time: new Date(Date.now() + 10 * 60_000).toISOString(),
          free_seats: 2,
          max_detour_m: 1500,
          preferences: { women_only: false, same_department: false, must_be_on_route: false, max_walk_m: 500 },
        },
      });
      await api(`/offers/${offer.offer_id}/activate`, { method: 'POST', token });
      offerId = offer.offer_id;
      log(`Created and activated offer ${offerId}`);
    }
  }

  const deadline = Date.now() + 5 * 60_000;
  let accepted: { ride_id: string } | null = null;
  while (Date.now() < deadline) {
    const { proposals } = await api<{ proposals: Proposal[] }>(`/proposals?offer_id=${offerId}`, { token });
    if (proposals.length > 0) {
      const best = proposals[0]!;
      log(
        `Proposal from ${best.passenger.name}: ${best.pickup.label} -> ${best.drop.label}, ` +
          `fare INR ${(best.fare.amount / 100).toFixed(0)}, walk ${best.walk_to_pickup_m} m`,
      );
      accepted = await api<{ ride_id: string }>(`/proposals/${best.proposal_id}/accept`, {
        method: 'POST',
        token,
        body: {},
      });
      log(`Accepted. Ride ${accepted.ride_id} is now PICKUP_PENDING.`);
      break;
    }
    await sleep(2000);
  }

  if (!accepted) {
    log('No proposals arrived. Start the passenger simulator or create a request in the app.');
    return;
  }

  // Optional: move along the offer route towards the passenger so the live map
  // and progress-gap logic can be observed.
  const { offers } = await api<{ offers: Offer[] }>('/offers', { token });
  const offer = offers.find((o) => o.offer_id === offerId);
  const coords = offer?.route?.coordinates ?? [];
  for (const [index, point] of coords.entries()) {
    await api(`/offers/${offerId}/location`, {
      method: 'POST',
      token,
      body: { lat: point.lat, lng: point.lng },
    }).catch(() => undefined);
    if (index % 5 === 0) log(`  rider progress ${index}/${coords.length}`);
    await sleep(1500);
  }
  log('Ride simulator finished.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
