# Campus Pool demo script

A reproducible walkthrough for two phones plus the admin console. It exercises
the real API and matching engine — nothing is hard-coded.

> The campus anchor (`12.9141, 77.6101`) and college name are placeholders
> (`TODO(config)`). Use demo accounts only; do not upload real identity
> documents. Payments, OCR, liveness and calls are simulated (`DEMO-STUB`).

## 0. What you need

- Laptop with Node.js 20+, npm and Docker.
- Two phones with **Expo Go** installed (or two simulators).
- All devices on the same Wi-Fi/LAN as the laptop.
- Optional but recommended: OSRM data prepared for road-following routes.

## 1. One-time setup

```bash
npm install
cp .env.example .env
docker compose up -d db
npm run db:migrate
npm run db:seed
```

Set the laptop LAN IP in `apps/mobile/.env` before starting Expo:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.10:4000   # replace with your LAN IP
```

`localhost` works for simulators only. Android emulators can use
`http://10.0.2.2:4000`.

Optional OSRM (otherwise the server uses a clearly labelled straight-line
fallback):

```bash
npm run osrm:prepare
docker compose --profile osrm up -d osrm-car osrm-foot
npm run osrm:check
```

## 2. Start the three terminals

```bash
# terminal 1
npm run dev:server        # http://localhost:4000

# terminal 2
npm run dev:admin         # http://localhost:5173

# terminal 3
npm run dev:mobile        # scan the QR code with Expo Go
```

Sanity checks:

```bash
curl http://localhost:4000/v1/health
# open http://localhost:5173 and sign in as admin
```

## 3. Accounts

| Role       | Email               | Phone         | Use                          |
| ---------- | ------------------- | ------------- | ---------------------------- |
| Admin      | admin@college.edu   | —             | Admin console (`CampusPool@123`) |
| Rider      | meera@college.edu   | +919000000101 | Four-wheeler offer           |
| Rider      | arjun@college.edu   | +919000000102 | Two-wheeler offer (race)     |
| Rider      | priya@college.edu   | +919000000103 | Extra offer                  |
| Passenger  | kabir@college.edu   | +919000000104 | Manual request               |
| Passenger  | sana@college.edu    | +919000000105 | Seeded demo request          |
| Passenger  | rohan@college.edu   | +919000000106 | Wallet / history             |

Sign-in is phone-first: choose **Sign in**, enter the phone number, then the
OTP. In development the OTP is shown in the app and printed by the server.

For the verification demo, create a **new** account with any unused
`@college.edu` address (for example `newstudent@college.edu`) and a new phone.
Only the email domain is checked at signup.

## 4. Demo checklist

### A. Admin signs in and sees the live map

1. Open `http://localhost:5173`.
2. Sign in with `admin@college.edu` / `CampusPool@123`.
3. Confirm the **Live map** loads with OpenStreetMap tiles and shows active
   rides/offers/requests as they are created.

### B. Student verification (phone A + admin)

1. On phone A, create a new account with `newstudent@college.edu` and a new
   phone number; use the displayed OTPs.
2. Open **Profile → Complete student verification**.
3. Enter a name/roll number that is **not** in the seeded registry, add ID
   front/back and a selfie (any image), and submit.
4. Admin console → **Verification**: the new case appears in the pending queue.
   Open it, inspect the uploads and approve with a note.
5. Phone A updates live to verified; the admin decision is written to **Audit**.

Expected result: an unmatched registry case requires manual review; a matched
case can auto-approve. Both paths write an audit entry.

### C. Rider publishes an offer (phone B)

1. On phone B sign in as Meera (`+919000000101`).
2. Switch to **Rider** mode on Home and tap **Create**.
3. Pick a start and destination (for example Hostel Block A → Metro Station),
   keep 2–3 seats, accept the declarations and publish.
4. On the offer screen tap **Start matching**.
5. Admin **Live map** now shows the offer.

To verify indexing:

```bash
# admin token from the browser network tab or login response
curl -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:4000/v1/debug/state
```

The index should report at least one offer and a non-zero node count. Restart
the server and confirm the index rebuilds from persisted route nodes.

### D. Passenger requests a pooled ride (phone A or C)

1. On the passenger phone sign in as Kabir (`+919000000104`).
2. Home → **Find a pooled ride**, choose pickup **Central Library** and drop
   **Metro Station**, set the departure time and submit.
3. The searching screen shows the request window and proposal count.
4. On the rider phone the request appears under **Passenger
   recommendations**, with pickup/drop walk distances, detour, ETA and fare.

To show the ranked reasons explicitly:

```bash
curl -s -X POST http://localhost:4000/v1/matching/explain \
  -H "Authorization: Bearer $PASSENGER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"request_id":"req_...","include_rejected":true}' | jq
```

Candidates are ranked by score and include the node pair, walk metres, detour
and per-check reasons. Rejected offers explain why (direction, timing, detour,
walk, seats, preferences, etc.).

### E. Accept and the atomic seat claim

1. On the rider phone tap **Accept** on the best recommendation.
2. The response creates the ride in `PICKUP_PENDING`; the passenger searching
   screen replaces itself with the live ride screen.
3. If a second rider offer also has a proposal for the same request, accepting
   one removes the other. The seat claim is a transaction and is covered by the
   `atomic-accept` test (concurrent accept race).

```bash
npm test -- atomic-accept
```

### F. Pickup, OTP and live tracking

1. Passenger ride screen shows a 4-digit pickup code.
2. Rider taps **I have arrived at pickup**.
3. Rider enters the passenger's code to start the ride.
4. Rider location streams every few seconds; passenger sees the moving marker
   and ETA. Admin **Live map** shows the ride position.
5. Try **Share live trip** on the passenger phone to produce a share link.
6. Open the in-ride chat and send a message from each side (Socket.IO).

### G. Complete, fare and ledger

1. Rider taps **Complete trip**.
2. Server recomputes the fare, debits the passenger wallet and credits the rider
   (platform split) through the double-entry ledger.
3. Passenger is taken to the receipt screen; both sides can rate the trip.
4. Open **Wallet** on both phones: passenger shows a debit, rider a credit; the
   balances reconcile. The ledger is simulated — no real money moves.

### H. SOS to admin

1. On the active ride screen tap **SOS** and confirm.
2. Admin **Incidents** shows the SOS with ride, reporter and location; the live
   map marks it.
3. Resolve the incident from the admin console.

### I. Config and audit

1. Admin → **Config**, change a value (for example the matching request window)
   and provide a reason.
2. Admin → **Audit** shows the config update with before/after values and actor.
3. Change it back and confirm a second audit entry.

### J. Empty and error states

- New passenger with no rides → **Rides** shows an empty state.
- New wallet → **Wallet** shows zero balance and no activity.
- Pause matching on an offer → recommendations empty state.
- Stop the server and pull-to-refresh → the mobile error banner appears instead
  of a crash.

## 5. Simulator alternative

If you do not have two phones, drive the real API from the terminal:

```bash
# while the server is running
npm run seed:demo          # 3 active offers + 1 searching request
npm run sim:rider          # logs in as Meera, waits for proposals, accepts best
npm run sim:passenger      # logs in as Sana and creates a live request
```

Useful environment overrides:

```bash
RIDER_EMAIL=arjun@college.edu RIDER_PHONE=+919000000102 npm run sim:rider
PASSENGER_EMAIL=rohan@college.edu PASSENGER_PHONE=+919000000106 npm run sim:passenger
PICKUP=library DROP=metro npm run sim:passenger
```

## 6. Reset between demos

```bash
npm run db:seed            # idempotent reference data, users, wallets
npm run seed:demo          # deactivates live offers, creates fresh offers + request
```

`seed:demo` does not cancel an active ride from a previous run; finish or cancel
it on the phone first (or reset the database below).

For a completely clean database (drops all data):

```bash
cd apps/server
npx prisma migrate reset --force --skip-seed
cd ../..
npm run db:seed
npm run seed:demo          # optional: live offers for the admin map
```

## 7. Definition-of-done checks

- [ ] `docker compose up -d db` is healthy.
- [ ] `npm run dev:server`, `npm run dev:admin`, `npm run dev:mobile` start clean.
- [ ] Verification uploads reach the admin queue and decisions reach the phone.
- [ ] Offer indexing is visible in `/v1/debug/state` and survives a restart.
- [ ] Passenger request produces ranked rider proposals with reasons.
- [ ] Accept creates a ride and the competing proposal disappears.
- [ ] Live tracking, OTP start, completion and receipt work.
- [ ] Wallet debit/credit reconciles.
- [ ] Ratings submit.
- [ ] SOS appears on admin incidents and live map.
- [ ] Config update and audit entry appear.
- [ ] No paid service, API key or real money is required.
