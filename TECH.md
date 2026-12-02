# TECH.md: Campus Pool Tech Stack and Build Instructions

> **Instructions for the AI coding agent (OpenCode).**
> Read this file fully before writing any code. It defines the tech stack, repo layout, conventions and build order for the Campus Pool demo.
> The product behaviour is defined in `SPEC.md` (the full specification). If this file and `SPEC.md` disagree on **behaviour**, `SPEC.md` wins. If they disagree on **technology or scope**, `TECH.md` wins.

---

## 1. Goal and Constraints

Build a **working, real-world demonstration** of Campus Pool:

- A **React Native mobile app** (passengers and riders in one app, role-switch inside).
- A **Node.js backend server** that runs the real matching algorithm from `SPEC.md` section 9 (inverted index, node intersection, direction check, detour, ranking).
- A small **admin web console** (verification queue, live ride map, SOS list).

**It must work with real phones, real GPS and real road maps on a laptop.** It is **not deployed** for public users and **not a static mock with fake screens**. Sample data is allowed only for seeding (campus places, a test admin, demo users), never to fake the matching or tracking.

Hard constraints:

1. **Everything must be free** (open-source or free tier, no credit card).
2. **Everything must run locally** via Docker Compose and `npm` scripts.
3. **TypeScript everywhere.**
4. Prefer **popular, boring, well-documented** libraries. Do not introduce exotic tools.
5. Keep it **small**. This is a demo of the core flow, not the full spec.

---

## 2. Final Tech Stack (decisions are made; do not substitute)

### 2.1 Mobile app (`apps/mobile`)

| Concern               | Choice                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework             | **React Native + Expo** (latest stable SDK), **TypeScript**                                                                                 |
| Navigation            | **Expo Router** (file-based)                                                                                                                |
| Maps                  | **`react-native-maps`** with OpenStreetMap raster tiles via `UrlTile` (no API key). Must work in **Expo Go**.                               |
| Location              | **`expo-location`** (foreground; background only if it works in Expo Go, otherwise foreground with screen kept awake via `expo-keep-awake`) |
| State / data fetching | **TanStack Query** for server state, **Zustand** for small local state (auth, active ride)                                                  |
| Forms / validation    | **react-hook-form** + **Zod** resolvers                                                                                                     |
| Real-time             | **`socket.io-client`**                                                                                                                      |
| Camera / images       | **`expo-camera`**, **`expo-image-picker`** (for ID card and selfie upload)                                                                  |
| Secure storage        | **`expo-secure-store`** for tokens                                                                                                          |
| Push                  | **`expo-notifications`** (Expo Push service, free)                                                                                          |
| Styling               | Plain **StyleSheet** with a small shared theme file (no heavy UI kit).                                                                      |
| Polyline decoding     | **`@mapbox/polyline`**                                                                                                                      |

Do **not** use native modules that require a custom dev build unless unavoidable. If something forces a dev build, stop and ask before adding it.

### 2.2 Backend (`apps/server`)

| Concern                 | Choice                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Runtime                 | **Node.js LTS** (20 or newer), **TypeScript**, ESM                                                               |
| HTTP framework          | **Fastify** with `@fastify/cors`, `@fastify/jwt`, `@fastify/multipart`, `@fastify/rate-limit`, `@fastify/static` |
| Validation              | **Zod** (shared schemas from `packages/shared`) via `fastify-type-provider-zod`                                  |
| Real-time               | **Socket.IO** (rooms: `user:{id}`, `offer:{id}`, `request:{id}`, `ride:{id}`, `admin:live`)                      |
| Database                | **PostgreSQL 16 + PostGIS** (Docker image `postgis/postgis`)                                                     |
| ORM / migrations        | **Prisma** (use `$queryRaw` for PostGIS queries and for the atomic seat claim)                                   |
| Geo maths               | **`@turf/turf`** (`along`, `length`, `distance`, `lineString`, `nearestPointOnLine`, `bbox`)                     |
| Matching index          | **In-memory** `Map` in the Node process, rebuilt from the DB at startup (see section 6). **No Redis.**           |
| Job scheduling          | **`node-cron`** or `setInterval` (request expiry, document expiry, proposal timeouts). **No queue system.**      |
| Auth                    | **JWT** access token (15 min) + refresh token (stored hashed in DB, rotated on use). OTP by email.               |
| Email (OTP)             | **Nodemailer** with **Ethereal** test inbox, or just log the OTP to the console when `NODE_ENV=development`      |
| File storage            | Local disk folder `apps/server/uploads/` (served only through authenticated routes)                              |
| OCR (optional, stretch) | **`tesseract.js`** for ID card text extraction. Skip if it slows progress; mark fields as "manual entry".        |
| Logging                 | **`pino`** (built into Fastify)                                                                                  |
| Testing                 | **Vitest** (unit tests for matching, fare, state machines) and **Supertest or Fastify `inject`** for API tests   |
| Lint / format           | **ESLint + Prettier** (shared config at repo root)                                                               |

### 2.3 Admin console (`apps/admin`)

| Concern   | Choice                                       |
| --------- | -------------------------------------------- |
| Framework | **React + Vite + TypeScript**                |
| UI        | **Tailwind CSS** + **shadcn/ui**             |
| Maps      | **`react-leaflet`** with OpenStreetMap tiles |
| Data      | **TanStack Query**, **`socket.io-client`**   |
| Routing   | **React Router**                             |

Scope: login, verification queue and case view (approve / reject / request changes), live ride map, SOS and incident list, simple config page (matching radius, margin, max detour, fare rates).

### 2.4 Shared package (`packages/shared`)

- **Zod schemas** for every API request/response and socket event payload.
- Inferred **TypeScript types** exported for mobile, server and admin.
- Shared **constants** (state enums, default config values, error codes).
- Pure utility functions that must behave identically everywhere (for example fare estimation display helpers).

### 2.5 Free external services

| Need                            | Choice                                                                                                     | Notes                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Road routing**                | **OSRM** (self-hosted, Docker, car profile) with the **Karnataka OSM extract** from Geofabrik              | Gives route geometry, distance, duration, `nearest` (snap-to-road) and `route` with waypoints. |
| **Walking distance**            | A second **OSRM** container with the **foot profile** on a different port                                  | Used only for the top-ranked candidates (SPEC 9.4 step 4).                                     |
| **Map tiles (display)**         | OpenStreetMap standard tiles                                                                               | Fine for a demo. Include attribution text on screen. Do not hammer the tile server.            |
| **Geocoding / search**          | **Local campus places JSON** first, then **Nominatim** public API as fallback                              | Respect usage policy: max 1 request/second, send a custom `User-Agent`, cache results.         |
| **Push notifications**          | **Expo Push**                                                                                              | Free.                                                                                          |
| **Payments**                    | **Simulated wallet** using a **double-entry ledger** in Postgres. Optional: **Razorpay test mode** later.  | No real money anywhere.                                                                        |
| **Masked call/chat**            | **Mocked.** Button opens an in-app chat (Socket.IO) and shows a "Masked call (demo)" stub.                 |                                                                                                |
| **Face match / liveness**       | **Skipped or faked.** Selfie is stored and shown to the admin reviewer. Show a "liveness: simulated" flag. |                                                                                                |
| **Government/college registry** | **Seeded `college_registry` table** (roll number, name, validity) loaded from a CSV.                       | Used for the registry cross-check.                                                             |

> Library versions and free-tier limits change. Before installing anything, check current docs (Expo SDK compatibility table, OSRM docs, Nominatim usage policy) and pick the latest **stable** versions that work together. Use `npx expo install` for Expo-managed packages so versions match the SDK.

---

## 3. Repository Layout (npm workspaces monorepo)

```
campus-pool/
├── SPEC.md                    # the full product spec (copy of the provided document)
├── TECH.md                    # this file
├── AGENTS.md                  # short conventions for the AI agent (create from section 12)
├── package.json               # workspaces: apps/*, packages/*
├── tsconfig.base.json
├── .eslintrc.cjs / eslint.config.js
├── .prettierrc
├── .env.example
├── docker-compose.yml         # postgres+postgis, osrm-car, osrm-foot
├── infra/
│   └── osrm/                  # downloaded .osm.pbf and processed files (git-ignored)
├── data/
│   ├── campus-places.json     # seeded campus places and pickup points
│   ├── college-registry.csv   # fake enrolled students for registry cross-check
│   └── demo-routes/           # recorded GPS traces (GeoJSON) for the simulator
├── packages/
│   └── shared/
│       └── src/ (schemas, types, constants)
├── apps/
│   ├── server/
│   │   ├── prisma/ (schema.prisma, migrations, seed.ts)
│   │   └── src/
│   │       ├── index.ts, app.ts, config.ts
│   │       ├── plugins/ (auth, prisma, socket, rate-limit)
│   │       ├── modules/
│   │       │   ├── auth/  profile/  verification/  vehicles/
│   │       │   ├── places/  routing/
│   │       │   ├── offers/  requests/  proposals/  rides/
│   │       │   ├── wallet/  ratings/  safety/  admin/
│   │       ├── matching/
│   │       │   ├── nodeGeneration.ts     # polyline -> nodes (pure)
│   │       │   ├── invertedIndex.ts      # in-memory index (pure class)
│   │       │   ├── searchArea.ts         # bbox + exact radius filter (pure)
│   │       │   ├── matcher.ts            # findCandidates(...) (pure)
│   │       │   ├── conditions.ts         # seats, time, detour, preferences (pure)
│   │       │   ├── ranking.ts            # score + tie-breaks (pure)
│   │       │   ├── dispatcher.ts         # offer to top K, timers, cascade, widening
│   │       │   └── __tests__/
│   │       ├── realtime/ (socket handlers, event emitters)
│   │       ├── services/ (osrm client, nominatim client, fare, ledger, notifications)
│   │       └── scripts/ (simulate-rider.ts, simulate-passenger.ts, seed-demo.ts)
│   ├── mobile/ (Expo app: app/, components/, hooks/, lib/, store/)
│   └── admin/  (Vite app)
```

---

## 4. Environment and Infrastructure

### 4.1 Docker Compose (create `docker-compose.yml`)

Services:

1. **`db`**: `postgis/postgis:16-3.4` (or newer stable), port `5432`, named volume, env `POSTGRES_USER/PASSWORD/DB`.
2. **`osrm-car`**: image `ghcr.io/project-osrm/osrm-backend`, command `osrm-routed --algorithm mld /data/karnataka-latest.osrm`, port `5000`, volume `./infra/osrm/car:/data`.
3. **`osrm-foot`**: same image, foot-processed data, port `5001`, volume `./infra/osrm/foot:/data`.

The Node server runs on the host with `npm run dev` (not in Docker) for fast iteration.

### 4.2 OSRM data preparation (document as `infra/osrm/README.md` and a script `infra/osrm/prepare.sh`)

1. Download `karnataka-latest.osm.pbf` from Geofabrik (India > Karnataka). If the file is too heavy for the machine, **clip to Bengaluru** using `osmium extract` with a bounding box around the campus.
2. For each profile (car, foot) run the OSRM pipeline in Docker: `osrm-extract -p /opt/car.lua` (or `/opt/foot.lua`), then `osrm-partition`, then `osrm-customize`.
3. Place outputs in `infra/osrm/car/` and `infra/osrm/foot/`.
4. Verify with: `curl "http://localhost:5000/route/v1/driving/77.6101,12.9141;77.6245,12.9352?overview=full&geometries=polyline6"`.

> The coordinates in `SPEC.md` examples are placeholders near Bengaluru. **Ask the user for the real campus coordinates**, then update `data/campus-places.json` and config defaults.

### 4.3 `.env.example`

```
DATABASE_URL=postgresql://campus:campus@localhost:5432/campuspool
JWT_ACCESS_SECRET=change-me
JWT_REFRESH_SECRET=change-me-too
OSRM_CAR_URL=http://localhost:5000
OSRM_FOOT_URL=http://localhost:5001
NOMINATIM_URL=https://nominatim.openstreetmap.org
NOMINATIM_USER_AGENT=campus-pool-demo (contact: your-email@example.com)
COLLEGE_EMAIL_DOMAIN=college.edu
OTP_DEV_MODE=true            # log OTP to console instead of sending email
PUBLIC_BASE_URL=http://<laptop-lan-ip>:4000
PORT=4000
# Mobile (EXPO_PUBLIC_ prefix)
EXPO_PUBLIC_API_URL=http://<laptop-lan-ip>:4000
```

### 4.4 Running the demo

- Laptop and phones on the **same Wi-Fi**; mobile uses the laptop **LAN IP** (not `localhost`).
- Alternative when networks block device-to-device traffic: **Cloudflare Tunnel** or **ngrok** free tier to expose port 4000.
- Provide root scripts: `npm run infra:up`, `npm run db:migrate`, `npm run db:seed`, `npm run dev:server`, `npm run dev:mobile`, `npm run dev:admin`, `npm run sim:rider`, `npm run sim:passenger`, `npm test`.

---

## 5. Database (Prisma + PostGIS)

Model the entities in `SPEC.md` section 13, **trimmed to what the demo needs**:

`User`, `RefreshToken`, `IdentityVerification`, `CollegeRegistry`, `Vehicle`, `RiderProfile`, `RideOffer`, `RouteNode`, `RideRequest`, `MatchProposal`, `Ride`, `TripLocation`, `WalletAccount`, `LedgerEntry`, `Rating`, `Incident`, `AdminUser`, `AuditLog`, `Config`, `PickupPoint`.

Rules:

- IDs: **cuid or uuid** strings with readable prefixes in API responses (`off_`, `req_`, `ride_`) if easy; otherwise plain ids.
- Store **timestamps in UTC**. Money as **integer minor units** (paise).
- `RouteNode` rows are persisted so the in-memory index can be **rebuilt at startup**. Index: `(offerId, order)`, and `(nodeId)`.
- Use **PostGIS `geography(Point, 4326)`** columns where spatial queries are needed (pickup points, no-go zones, nearby active offers for the anonymous density heat indicator). Add them through raw SQL in a Prisma migration.
- **Atomic seat claim** must be a single transaction with a conditional update, for example:
  ```sql
  UPDATE "RideOffer" SET free_seats = free_seats - $seats
  WHERE id = $offerId AND free_seats >= $seats AND state IN ('ACTIVE','PARTIALLY_FILLED');
  ```
  and a conditional update of the request (`state IN ('SEARCHING','OFFERED')`). If either affects 0 rows, roll back and return `409 NO_LONGER_AVAILABLE`.
- **Ledger**: every money movement is a pair of `LedgerEntry` rows (debit and credit) with an `idempotencyKey` unique index. Wallet balances are **derived** (or cached and verified), never edited directly.
- `prisma/seed.ts` creates: 1 admin, ~6 demo users (3 passengers, 3 riders with approved vehicles), wallet balances, pickup points, campus places, college registry rows.

---

## 6. Matching Engine (the core; build with extreme care)

Implement as **pure, unit-tested TypeScript modules** in `apps/server/src/matching/`. Follow `SPEC.md` section 9 exactly. Summary of required behaviour:

### 6.1 Node generation (`nodeGeneration.ts`)

- Input: OSRM route polyline (decode `polyline6`), spacing in metres (default **75 m**).
- Output: `RouteNode[]` with `{ nodeId, order, lat, lng, cumDistM, cumTimeS }`.
- **Stable `nodeId`**: derive from a quantised coordinate (for example a geohash/grid key at roughly 20 to 30 m precision, such as `Math.round(lat*4000)_Math.round(lng*4000)`) so that two routes through the same road point share a node id. Document the quantisation choice in code comments.
- Use `@turf/turf` `along` to resample. Interpolate cumulative time proportionally from OSRM duration.

### 6.2 Inverted index (`invertedIndex.ts`)

```ts
class RouteIndex {
  insertOffer(offerId: string, nodes: RouteNode[]): void;
  removeOffer(offerId: string): void;
  updateProgress(offerId: string, progressOrder: number): void;
  lookup(nodeId: string): Array<{ offerId: string; order: number }>;
  nodesInBox(bbox: BBox): RouteNodeRef[]; // via grid-cell buckets
  getOfferMeta(offerId: string): OfferMeta; // seats, state, maxDetour, progress, prefs, departTime
}
```

- Storage: `Map<nodeId, Array<{offerId, order}>>` plus a **grid-cell bucket** `Map<cellKey, Set<nodeId>>` (cell about 200 m) for bounding-box queries.
- Rebuilt on server start from `RouteNode` rows of offers in states `ACTIVE`, `PARTIALLY_FILLED`, `IN_TRANSIT`.
- Must be kept in sync on offer activate / deactivate / cancel / complete / seat change / re-plan.

### 6.3 Search area (`searchArea.ts`)

- Bounding box of side `2r` around the point (min/max lat/lng), fetch nodes in the box from the grid buckets, then **exact radius refinement** (haversine) to remove corner nodes. Default `r = 400 m`.

### 6.4 Matcher (`matcher.ts`)

```ts
findCandidates(request: MatchRequest, index: RouteIndex, config: MatchConfig): Candidate[]
```

Pipeline in order (fail fast, record a **reason code** for every rejected offer):

1. Pre-filters: offer state, seats, preferences (women-only, vehicle type), blocks, verified status.
2. `C_S`, `C_D` from search areas; intersect via index lookups; offer must appear in **both**.
3. Closest nodes `X_a`, `X_b`. Strict mode is default; **relaxed pair selection** behind a config flag.
4. Direction check: `order(X_a) < order(X_b)` and `order(X_a) > progressOrder + safetyGap`.
5. Minimum shared distance (default 300 m).
6. Departure time margin including travel time to pickup (SPEC 9.7 item 2). Default margin 15 min.
7. Detour: cheap straight-line lower bound first, exact detour with OSRM only for survivors. Cache OSRM leg results.
8. Score `(d(R_S, X_a) + d(R_D, X_b)) / 2`, sort ascending, tie-break within epsilon (detour, reliability, favourite, arrival time).
9. For top K only: replace straight-line distances with **OSRM foot** walking distances and re-filter by max walk.

Return `{ offerId, Xa, Xb, walkPickupM, walkDropM, scoreM, detourM, detourS, pickupEtaS, sharedDistanceM, fareEstimate, reasons }`.

### 6.5 Dispatcher (`dispatcher.ts`)

- Offer to top `K = 3` riders in parallel, **decision timer 30 to 45 s** each, soft-hold seats during the timer.
- First accept wins via the **atomic transaction** in section 5. Losers receive `proposal.withdrawn`.
- Cascade to the next ranked candidates until the request window (default **150 s**) ends.
- **Widening schedule**: `radius +200 m`, then `time margin +5 min`, then `detour cap +500 m`; emit `request.widened`.
- Reverse matching: when an offer becomes ACTIVE, run `reverseMatch(offer)` against open requests (a simple in-memory list of SEARCHING requests is enough; same conditions).
- Timers must survive as in-memory `setTimeout`s with state persisted in DB so a restart can recover (on startup, expire stale proposals and requests).

### 6.6 Required unit tests (Vitest)

Cover at least: direction pass and fail, seat shortage, time margin pass and fail, detour limit, bounding-box corner rejection, tie-breaking, offer removal from index, progress-aware rejection (rider already passed pickup), relaxed pair selection, widening, atomic accept race (two concurrent accepts, exactly one wins; use an integration test against the real DB).

Also provide a **scenario fixture** (hand-made nodes and offers like the paper's X1..X4 example) so behaviour is easy to read.

---

## 7. API and Real-Time Contracts

- Implement the **subset** of `SPEC.md` section 15 listed below, under base path `/v1`, with the exact error shape `{ error: { code, message, details, request_id } }` and `Idempotency-Key` support on money and accept endpoints.

**Demo scope endpoints:**

- Auth: email OTP, phone OTP (log to console), verify, refresh, logout, `GET/PATCH /me`, emergency contacts.
- Verification: ID upload (front, back, selfie), submit, status; rider licence / vehicle / insurance submit (images + manual field entry); admin queue and decision.
- Places: search (campus JSON, then Nominatim), reverse, snap (OSRM `nearest`), pickup points, `routes/preview`, `service-area/validate`.
- Offers: create, get, activate, deactivate, cancel, recommendations, location update.
- Requests: estimate, create, get, cancel, widen.
- Proposals: list, get, accept, reject.
- Rides: get, active, arrived, start (OTP), complete, end-early, cancel, locations batch, track, rating, receipt.
- Safety: SOS trigger and cancel, check-in respond.
- Wallet: balance, simulated top-up, entries.
- Admin: login, verification queue/decision, live map, incidents, config get/put, audit log.

**Socket.IO events** (names and payloads exactly as `SPEC.md` section 16): `proposal.created`, `proposal.withdrawn`, `request.state_changed`, `request.widened`, `request.accepted`, `ride.state_changed`, `ride.location`, `ride.eta_updated`, `ride.deviation`, `sos.created`, `verification.updated`, `wallet.updated`. Authenticate the socket with the JWT at connection and authorise room joins server-side.

Define every payload in `packages/shared` as Zod schemas first, then implement.

---

## 8. Mobile App Screens (build in this order)

1. **Auth**: email, email OTP, phone, phone OTP.
2. **Verification**: ID capture, selfie, status tracker (live via socket).
3. **Home**: map, "Where to?", saved places, wallet chip, role switch (Passenger / Rider).
4. **Passenger**: set pickup/drop (pin snap + search), preferences, fare estimate, submit, **searching screen with countdown**, match found (rider, plate, ETA, fare), live tracking map, OTP display, SOS button, share trip, complete, rating.
5. **Rider**: become-a-rider form, offer creation (route preview on map, seats, max detour slider), **Accepting rides** toggle, recommendations list with **"Why this match?"** panel, accept/reject with countdown, navigation-to-pickup map, OTP entry, in-ride screen, complete.
6. **Wallet and history**: balance, ledger, past rides, receipts.

Mobile rules:

- All API calls go through one typed client in `lib/api.ts` using shared Zod schemas to parse responses.
- Location updates adaptive: 3 to 5 s during pickup/ride, 15 to 30 s when only accepting rides.
- Handle loss of network gracefully (buffer location points; retry).
- Show map attribution "© OpenStreetMap contributors".

---

## 9. Admin Console Pages

1. Login (seeded admin).
2. **Verification queue** and **case view** (images with zoom, extracted fields, registry match, approve / reject with reason / request changes).
3. **Live map** (rides in progress, active offers, open requests) via `admin:live` socket room.
4. **Incidents and SOS** list with detail, status change, notes.
5. **Config** (matching radius, time margin, max detour, K, fare rates).
6. **Audit log** viewer.

---

## 10. Demo Support Tools

- **`simulate-rider.ts`**: takes a recorded GeoJSON route (from `data/demo-routes/`), logs in as a demo rider, creates and activates an offer, then streams `location.update` events along the route at a configurable speed. This lets the demo run without physically moving.
- **`simulate-passenger.ts`**: creates a request near the route.
- **`seed-demo.ts`**: resets demo data.
- A `docs/DEMO.md` with a step-by-step demo script (2 phones + admin screen) and a checklist for what to show: verification, offer indexing, request, ranked candidates with reasons, accept race, live tracking, OTP, completion and fare, wallet ledger, SOS to admin.

---

## 11. Scope Control

**Build (core flow):** simplified verification, offers, requests, matching, proposals with atomic accept, live tracking, OTP start, completion, fare and ledger, rating, SOS, admin verification and live map.

**Stub or skip (leave clearly marked `// DEMO-STUB`):**

- Recurring rides, multi-passenger insertion (9.12), fraud detection (9.16), reputation scoring beyond simple average, real payments, masked calls, face match, document retention jobs, multi-language, cash payments, SMS.

**Never do:**

- Do not add Redis, Kafka, Kubernetes, GraphQL, microservices or any paid/cloud-only service.
- Do not call paid map APIs (Google Maps, Mapbox) or put any API key in the app.
- Do not skip the matching engine by returning hard-coded matches.
- Do not store secrets in the repo.

---

## 12. Conventions (also write these into `AGENTS.md`)

- Language: **TypeScript strict mode**. No `any` without a comment explaining why.
- **Pure functions for algorithms** (no DB or network inside `matching/*` except `dispatcher.ts` and the OSRM-backed detour/walk adapters, which are injected as interfaces so tests can mock them).
- Validate **all external input** with Zod. Never trust client-sent fares, distances or seat counts. Recompute on the server.
- Server time is authoritative. All timestamps UTC ISO 8601. Distances in metres. Money in integer paise.
- Every state change goes through a **state-machine helper** that rejects illegal transitions (request and offer states from `SPEC.md` 5.3 and 5.4).
- Every money movement goes through `ledger.ts` only.
- Every admin action writes an `AuditLog` row.
- Small commits, one feature per commit, conventional commit messages.
- After each slice: run `npm run lint`, `npm run typecheck`, `npm test`. Fix failures before moving on.
- Keep a `PROGRESS.md` with what is done, what is stubbed and known issues.

---

## 13. Build Order (vertical slices)

Complete each slice, run its tests, and confirm it works before starting the next. After each slice, tell me how to verify it manually.

| #   | Slice                                                                                                                                                          | Done when                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 0   | **Scaffold**: monorepo, tsconfig, lint, Docker Compose, Prisma init, `.env.example`, AGENTS.md, `/health` route, Expo app boots in Expo Go and calls `/health` | Phone shows "server OK"                                        |
| 1   | **OSRM**: prepare data, `osrm` client (`route`, `nearest`, `foot`), `routes/preview` and `places/snap` endpoints                                               | Preview route drawn on the mobile map                          |
| 2   | **Auth + profile**: OTP login, JWT/refresh, `/me`, seed data                                                                                                   | Login works on phone                                           |
| 3   | **Verification (simplified)**: uploads, registry cross-check, admin queue and decision, live status via socket                                                 | Admin approves; phone updates instantly                        |
| 4   | **Offers + node index**: create offer, route to nodes, activate/deactivate, index rebuild on restart, unit tests                                               | Index contents inspectable via a debug endpoint                |
| 5   | **Matching engine**: `findCandidates`, conditions, ranking, reasons, tests, scenario fixtures                                                                  | Test suite green; `matching/explain` returns pass/fail reasons |
| 6   | **Requests + dispatcher**: create request, parallel proposals, timers, atomic accept, widening, cascade; rider recommendation list                             | Two phones: request appears on rider phone, accept starts ride |
| 7   | **Rides + live tracking**: arrived, OTP start, location streaming, ETA, complete, end-early, cancel                                                            | Passenger sees rider moving live                               |
| 8   | **Fare, wallet, ledger, ratings, receipt**                                                                                                                     | Ledger balances reconcile after a ride                         |
| 9   | **Safety**: SOS, deviation and long-stop check-ins, admin live map and incident list                                                                           | SOS on phone shows on admin map                                |
| 10  | **Polish + demo tools**: simulators, `docs/DEMO.md`, error states, empty states, attribution, seed reset                                                       | Full demo runs end to end                                      |

---

## 14. How to Start

1. Read `SPEC.md` and this file completely.
2. Ask me (once, in a single message) for: the **campus name and exact coordinates**, the **college email domain**, and whether I have **2 or more physical phones** for testing. If unanswered, use sensible placeholders near Bengaluru and mark them as `TODO(config)`.
3. Create a short plan listing the files you will create for **Slice 0**, then execute Slice 0.
4. Stop after each slice, summarise what changed, how to run it, and how to verify it, then wait for me to say "next".

---

## 15. Definition of Done (whole project)

- [ ] `docker compose up` brings up Postgres/PostGIS and both OSRM servers.
- [ ] `npm run dev:server`, `npm run dev:mobile`, `npm run dev:admin` all start without errors.
- [ ] Two real phones can complete: sign in, rider creates and activates an offer, passenger requests, rider receives a ranked proposal with reasons, accepts, passenger tracks live, OTP starts the ride, ride completes, fare settles through the ledger, ratings are submitted.
- [ ] Admin can verify a user and see a live ride and an SOS.
- [ ] Matching unit tests and the accept-race integration test pass.
- [ ] No paid service, API key or real money is required anywhere.
- [ ] `docs/DEMO.md` lets someone else reproduce the demo.
