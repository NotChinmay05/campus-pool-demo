# Campus Pool: Product and Technical Specification

**Campus Pool** is a working, reliable, real-world ride-pooling system for one engineering college: a mobile app for passengers and riders, a backend that runs the matching engine, and a small admin web console. It runs on a laptop and is used from **real phones with real GPS on real road maps**. The goal is *correct and dependable*, not enterprise scale.

The matching logic is based on **Schreieck et al. (2016), "A Matching Algorithm for Dynamic Ridesharing"**: ride offers are broken into route nodes, stored in an inverted index, and requests are matched by node intersection, closest-node selection, direction check, matching conditions, and ranking. Section 7 specifies the implementation.

---

## 1. Product Summary

**Campus Pool** lets verified students of one college share rides on routes they already travel.

- **One mobile app, two roles.** A user can switch between **Passenger** and **Rider**. The Rider role is available only after a vehicle is added and approved by an admin.
- **Matching:** a rider turns on **Accepting rides** for a route (start, end, seats, maximum detour). A passenger requests a ride (pickup, drop). The engine finds compatible riders; the rider sees a ranked list of recommended requests and accepts or rejects; first acceptance wins.
- **Ride execution:** live GPS tracking, pickup OTP, SOS, completion, rating, history.
- **Cost sharing:** the trip's **fuel cost is split equally among everyone on board, including the rider**. No profit, no surge pricing. Money is **not** moved by the app (recorded fares only; users settle directly).
- **Admin console (web):** verification queue for riders' vehicles, user control, live ride map, and support.

### 1.0 Product principles
- **Real data only.** Every match shown comes from the matching engine run over real offers and requests; every position on a map comes from real device GPS. There are no canned matches and no simulated tracking.
- **Honest labelling.** Anything simulated or limited (phone OTP printed to the server console, no real money movement, no live-traffic data) is stated in the UI where relevant and in the README.
- **Minimal seed data.** Seeds contain only campus places, a test admin account and demo user accounts (see Section 16).
- **No heavy infrastructure.** The system is a single backend, one database and one routing engine, all free and runnable locally.

### 1.1 In scope
Instant rides (request is "now"); rider offers that depart now or within the next few hours; one to several passengers per car; real roads, real GPS, real-time updates; email-OTP login; college-email verification; vehicle verification; SOS; ratings; history and receipts; admin console.

### 1.2 Out of scope (list in README as "future enhancements")
Scanning/storing ID cards, licence verification, real payments, scheduled/recurring requests, push on Android Expo Go (see 13.7), public transport, live traffic, surge pricing, background location when not supported by Expo Go.

---

## 2. Repository Layout

A single monorepo with npm (or pnpm) workspaces:

```
campus-pool/
├── apps/
│   ├── api/                  # Fastify backend (TypeScript, ESM)
│   │   ├── prisma/           # schema.prisma, migrations (incl. raw SQL for PostGIS), seed.ts
│   │   ├── src/
│   │   │   ├── server.ts, app.ts, env.ts
│   │   │   ├── plugins/      # jwt, cors, rate-limit, multipart, static, socket
│   │   │   ├── modules/      # auth, users, vehicles, places, routes, offers, requests,
│   │   │   │                 # proposals, rides, tracking, sos, ratings, wallet, support, admin
│   │   │   ├── matching/     # THE ENGINE (Section 7): pure core + store adapters
│   │   │   ├── providers/    # routing, geocoding, mail (adapters behind interfaces)
│   │   │   ├── jobs/         # cron/interval jobs (Section 12)
│   │   │   └── realtime/     # Socket.IO setup, rooms, emit helpers
│   │   └── test/             # unit + API tests (Vitest, Fastify inject)
│   ├── admin/                # Small admin web console (static build served by the API)
│   └── mobile/               # Expo app (Expo Router, TypeScript)
├── packages/
│   └── shared/               # Zod schemas, DTO types, constants, pure geo + fare helpers
├── docker-compose.yml        # postgis + osrm (routing) only
├── scripts/                  # routing data prep, secret generation
├── .env.example
├── .eslintrc / eslint.config.js, .prettierrc   # shared config at repo root
└── README.md
```

---

## 3. Technology (as specified, plus the few additions needed)

### 3.1 Backend
| Concern | Choice |
|---|---|
| Runtime | Node.js LTS (20 or newer), TypeScript, ESM |
| HTTP | Fastify with `@fastify/cors`, `@fastify/jwt`, `@fastify/multipart`, `@fastify/rate-limit`, `@fastify/static` |
| Validation | Zod, schemas shared from `packages/shared`, via `fastify-type-provider-zod` |
| Real-time | Socket.IO. Rooms: `user:{id}`, `offer:{id}`, `request:{id}`, `ride:{id}`, `admin:live` |
| Database | PostgreSQL 16 + PostGIS (Docker image `postgis/postgis`) |
| ORM | Prisma. Use `$queryRaw` for PostGIS queries and for the atomic seat claim. PostGIS columns are declared with `Unsupported("geometry(...)")` and created/indexed in raw-SQL migrations |
| Jobs | `node-cron` or `setInterval` (request expiry, proposal timeouts, offer expiry, cleanup) |
| Auth | JWT access token (15 min) + refresh token (stored **hashed**, rotated on every use). OTP by email |
| Email | Nodemailer with an **Ethereal** test account; also **log the OTP to the console** (and print the Ethereal preview URL) |
| Logging | pino (Fastify built-in) with request ids |
| Tests | Vitest (matching, fare, state machines, geo helpers) + Fastify `inject` (or Supertest) for API tests |
| Lint/format | ESLint + Prettier, shared config at repo root |

### 3.2 Mobile
| Concern | Choice |
|---|---|
| Framework | React Native + **Expo (latest stable SDK at build time)**, TypeScript. Must run in **Expo Go** |
| Navigation | Expo Router (file-based) |
| Maps | `react-native-maps` with **OpenStreetMap raster tiles via `UrlTile`** (no API key) |
| Location | `expo-location` (foreground; keep awake with `expo-keep-awake` during active rides/offers) |
| Server state | TanStack Query. Local state: Zustand (auth, active ride) |
| Forms | `react-hook-form` + Zod resolvers |
| Camera/images | `expo-camera`, `expo-image-picker` |
| Secure storage | `expo-secure-store` (tokens) |
| Push | `expo-notifications` with Expo Push service (see 13.7 for the Expo Go caveat) |
| Styling | Plain `StyleSheet` + one small shared theme file. No UI kit |
| Realtime client | `socket.io-client` |

### 3.3 Additional components (free, local, needed for "real road maps")
1. **OSRM routing engine** as a second Docker container in `docker-compose.yml`, loaded with a local OpenStreetMap extract for the college's city. It supplies real road routes, nearest-road snapping and travel times. Optionally a second OSRM instance with the foot profile for walking distances. Access it **only** through a `RoutingProvider` interface so a different engine (or the public OSRM demo server, for dev only) can be swapped in.
2. **Nominatim (public OpenStreetMap instance)** for place-name search and reverse geocoding, behind a `GeocodingProvider` interface, with a server-side cache table, a 1 request/second queue, a valid User-Agent, and "© OpenStreetMap contributors" attribution. Campus places from the seed are searched first and need no external call.
3. **Admin console frontend:** Vite + React + TypeScript with **Leaflet** (OSM tiles) for the live map; built to static files and served by `@fastify/static`.
4. Small utility libraries (`bcryptjs`, `socket.io-client`, a date library, etc.). Every extra dependency is listed with its purpose in the README.

---

## 4. Local Environment

### 4.1 Containers
`docker-compose.yml` runs exactly: `db` (PostGIS 16) and `osrm` (routing; plus optional `osrm-foot`). The API, admin build and Expo dev server run on the host.

### 4.2 Routing data (one-time)
Provide `scripts/prepare-routing.*` plus README steps:
1. Download an OSM extract that covers the campus and surrounding city (`OSM_EXTRACT_URL` in env; the region is a configuration parameter, never hard-coded).
2. Optionally cut a smaller bounding box (`SERVICE_BBOX`) to keep it small and fast.
3. Prepare with the OSRM tools (extract with the car profile, partition, customize, then serve with the MLD algorithm on port 5000; the foot profile on port 5001 if enabled).

Notes: OSRM coordinate order is **longitude,latitude**. Use `/route/v1/driving/...?overview=full&geometries=geojson&annotations=distance,duration`, `/nearest/v1/driving/...`, and optionally `/table/v1/driving/...`.

### 4.3 Environment variables (`.env.example`, placeholders only)
`DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`, `ALLOWED_EMAIL_DOMAINS` (college domains), `OSRM_URL`, `OSRM_FOOT_URL` (optional), `NOMINATIM_URL`, `NOMINATIM_CONTACT_EMAIL`, `CAMPUS_CENTER_LAT/LNG`, `SERVICE_BBOX`, `EMERGENCY_NUMBER` (default `112`), `DEV_OTP_ECHO` (dev only: include OTP in API response), `CORS_ORIGINS`, `PUBLIC_BASE_URL`. Mobile: `EXPO_PUBLIC_API_URL` (laptop LAN address), `EXPO_PUBLIC_TILE_URL`.
Provide `npm run gen:secrets` that writes a gitignored `.env` with random secrets. The server must **refuse to start** without required secrets.

### 4.4 Running on real phones
- Laptop and phones on the **same Wi-Fi**; `EXPO_PUBLIC_API_URL=http://<laptop-LAN-IP>:<port>`; open the project in **Expo Go**.
- README must include a troubleshooting list: firewall, wrong IP, Android cleartext HTTP in Expo Go, location permission, GPS accuracy indoors.
- Root scripts: `db:up`, `routing:prepare`, `db:migrate`, `db:seed`, `dev:api`, `dev:admin`, `dev:mobile`, `test`, `lint`, `typecheck`.

---

## 5. Data Model (PostgreSQL + PostGIS via Prisma)

Use UUID primary keys, `created_at/updated_at`, and snake_case table names. Geometry columns use SRID 4326 with GiST indexes. Core tables:

| Table | Key fields |
|---|---|
| `users` | id, email (unique), email_verified_at, phone, phone_verified_at, name, gender (optional, self-declared), department, rating_avg, rating_count, reliability stats, role flags, status (`ACTIVE`, `SUSPENDED`, `BANNED`), `needs_reverify` |
| `otp_challenges` | id, channel (`EMAIL`/`PHONE`), target, code_hash, expires_at, attempts, consumed_at |
| `sessions` | id, user_id, refresh_hash, device_info, expires_at, revoked_at, rotated_from |
| `push_tokens` | user_id, token, platform |
| `vehicles` | id, owner_id, type (`BIKE`/`CAR`), plate (normalized, unique), make_model, colour, seats (bike = 1, car = 1-4), photo_path (optional), status (`PENDING`/`APPROVED`/`REJECTED`), reviewer_id, review_note |
| `places` | id, name, category, geom, source (`SEED`/`GEOCODE_CACHE`), query_key (cache), created_at |
| `saved_places` | user_id, label, lat, lng |
| `ride_offers` | id, rider_id, vehicle_id, start_geom, dest_geom, depart_at, free_seats, max_detour_m, prefs (json: passenger-gender filter, etc.), state (`INACTIVE`, `ACTIVE`, `COMPLETED`, `CANCELLED`), route_geom (LineString), route_distance_m, route_duration_s, progress_seq, last_position, last_position_at |
| **`route_nodes`** | **the inverted index**: `cell_key`, offer_id, seq, lat, lng, geom, cum_dist_m, cum_time_s. Index on `(cell_key)`, on `(offer_id, seq)`, GiST on geom |
| `ride_requests` | id, passenger_id, pickup_geom, pickup_label, drop_geom, drop_label, pickup_snapped, drop_snapped, seats, prefs (json), state (`SEARCHING`, `ACCEPTED`, `EXPIRED`, `CANCELLED`), valid_until, widen_level, created_at |
| `proposals` | id, request_id, offer_id, plan (`WALK`/`DRIVE`), pickup_node_seq (X_a), drop_node_seq (X_b), pickup_point, drop_point, walk_pickup_m, walk_drop_m, score_m, detour_m, rider_eta_s, fare_estimate, reasons (json), state (`PENDING`, `ACCEPTED`, `REJECTED`, `EXPIRED`, `WITHDRAWN`), decision_deadline |
| `rides` | id, request_id, offer_id, passenger_id, rider_id, state (`ACCEPTED`, `ARRIVED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), otp, otp_attempts, pickup_point, drop_point, fare_final, cancelled_by, timestamps |
| `ride_stops` | offer_id, ride_id, type (`PICKUP`/`DROP`), point, route_seq, done_at |
| `location_points` | ride_id or offer_id, user_id, lat, lng, accuracy, speed, heading, recorded_at |
| `ratings` | ride_id, from_user, to_user, stars, tags, comment |
| `incidents` | id, ride_id, user_id, type (`SOS`), lat, lng, state (`OPEN`, `ACKNOWLEDGED`, `RESOLVED`), notes |
| `tickets`, `ticket_messages` | support threads (user_id, ride_id optional, category, state) |
| `audit_log` | admin_id, action, target_type, target_id, before, after, reason, at |
| `config` | key, value (json). Matching and fare parameters (Section 7.10, 9) |

One active offer per rider and one active request/ride per passenger (enforce with partial unique indexes).

---

## 6. Authentication and Verification

### 6.1 Login flow (mobile)
1. **Email:** user enters email → backend checks domain against `ALLOWED_EMAIL_DOMAINS` → creates an OTP challenge → sends mail via Nodemailer/Ethereal, **logs the OTP to the console**, and logs the Ethereal preview URL.
2. **Email OTP:** verify code (6 digits, hashed at rest, 10 min expiry, max 5 attempts, resend cooldown 30 s) → issues tokens. Marks the college email verified.
3. **Phone:** user enters phone number.
4. **Phone OTP:** there is no SMS provider (no paid services). The OTP is **generated, hashed, and logged to the server console** (and optionally echoed in the response when `DEV_OTP_ECHO=true`). The UI must state "Development mode: code is shown in the server log". Document SMS as a future enhancement.
5. Rate limit all OTP endpoints (per IP and per target).

### 6.2 Tokens
- Access JWT (15 min) containing `sub`, `sid` (session id), `role`.
- Refresh token: random 256-bit value, stored **hashed**, **rotated on every use**; reuse of an old token revokes the whole session family.
- Mobile stores tokens in `expo-secure-store`; the API client refreshes transparently on 401 and retries once.
- Admin auth is separate: email + password (bcrypt hash; seeded from env) with an admin-audience JWT.

### 6.3 Verification screens and rules
1. **Passenger/college verification = email OTP on an allowed college domain.** This marks the user as a verified member. Until verified, the user cannot request or offer rides (API returns 403 `NOT_VERIFIED`).
2. **ID card step (UI only):** an optional screen with "Capture ID card" using `expo-camera` or `expo-image-picker`, showing the preview **locally**. It does **not** scan, upload or store anything. Label it clearly: *"ID scanning is coming soon. Nothing is uploaded or saved."*
3. **Rider verification (vehicle):** "Become a rider" form: vehicle type (bike/car), **registration number** (validated format, normalized, unique), make/model, colour, seats (car 1-4), optional vehicle photo, safety declaration checkbox. Submitting creates a `PENDING` vehicle.
4. An **admin approves or rejects** with a reason. The rider is notified in real time (socket) and by push where available. Only `APPROVED` vehicles can be used for offers.
5. Role switch rule: choosing **Rider** without an approved vehicle opens a prompt: "Verify your vehicle to start offering rides" → Become-a-rider form.
6. Admin can set `needs_reverify` on a user (forces the email OTP again) or suspend/ban.

---

## 7. The Matching Engine (core of the system)

Location: `apps/api/src/matching/`. Structure it as a **pure core** (no database or network calls inside the core functions) plus **adapters**:

- `IndexStore` interface: `insertRoute(offerId, nodes)`, `removeRoute(offerId)`, `lookupCells(cellKeys): IndexedNode[]`, `offerSnapshot(ids)`. Implementations: **Postgres** (production) and **in-memory** (unit tests).
- `RoutingProvider` interface: `route(waypoints)`, `nearest(point)`, `walkDistance(a, b)`.
- `matchRequest(request, config, deps)` and `matchOffer(offer, openRequests, config, deps)` orchestrate the stages below and return **ranked proposals with a full reason trace** (also used by the "Why this match?" panel and by tests).

### 7.0 Notation (same as the paper)

| Symbol | Meaning |
|---|---|
| `X = (X_S, X_D, X_T, X_F)` | Ride offer: start, destination, departure time, free seats |
| `R = (R_S, R_D, R_T)` | Ride request: pickup, drop, requested time (now) |
| `SP(X_S, X_D) = (X_1 … X_n)` | The offer's shortest road route as an ordered node list |
| `C_S`, `C_D` | Nodes in the search areas around `R_S` and `R_D` |
| `S_S = C_S ∩ SP`, `S_D = C_D ∩ SP` | Offer nodes inside each search area |
| `X_a`, `X_b` | Offer nodes closest to `R_S` and `R_D` |
| `seq(N)` | The node's order along the offer's route (1 = start) |

### 7.1 Stage A: Route → nodes (done when an offer is created or its route changes)

1. **Snap** the rider's start and end to the road network (`nearest`).
2. **Route** them with the routing provider: full geometry plus per-segment `distance` and `duration` annotations. This is the offer's **shortest path** (Dijkstra-class routing, as the paper uses). Store geometry, total distance, total duration.
3. **Densify** the geometry into nodes at a fixed spacing (config `nodeSpacingM`, default **50 m**): walk along the polyline accumulating distance; emit a node every 50 m by linear interpolation, **always including the first and last point**. For each node store: `seq` (1…n), `lat/lng`, `cum_dist_m` (distance from start along the route), `cum_time_s` (interpolated from per-segment durations).
4. **Cell key** (the inverted-index term). Project each node to local metres using an equirectangular projection around `CAMPUS_CENTER` (`x = R·Δlng·cos(lat0)`, `y = R·Δlat`), then `cell_key = floor(x / cellSizeM) + ":" + floor(y / cellSizeM)` with `cellSizeM = nodeSpacingM`. The same function (in `packages/shared`) is used for indexing and for querying.
5. **Insert** all nodes into `route_nodes` in one transaction. The offer becomes matchable only when `state = ACTIVE` (Accepting rides ON).

### 7.2 Stage B: Record-level inverted index

`route_nodes` *is* the paper's record-level inverted index:

```
term  = cell_key                       (a ~50 m geographic cell, the "node")
posting = (offer_id, seq, lat, lng, cum_dist_m, cum_time_s)
```

Looking up a term returns every offer whose route passes through that cell, **with the node's order** (the paper's "Node order" column), so direction can be checked without loading whole routes. The lookup is a primary-key-style B-tree lookup (`WHERE cell_key = ANY($1)`), so cost depends on the number of cells in the search area, **not** on the number of offers in the system.

Required DDL (raw-SQL migration):
```sql
CREATE TABLE route_nodes (
  offer_id uuid NOT NULL REFERENCES ride_offers(id) ON DELETE CASCADE,
  seq int NOT NULL,
  cell_key text NOT NULL,
  lat double precision NOT NULL, lng double precision NOT NULL,
  geom geometry(Point,4326) NOT NULL,
  cum_dist_m double precision NOT NULL, cum_time_s double precision NOT NULL,
  PRIMARY KEY (offer_id, seq)
);
CREATE INDEX route_nodes_cell_idx ON route_nodes (cell_key);
CREATE INDEX route_nodes_geom_idx ON route_nodes USING gist (geom);
```

**Moving riders (progress).** An ACTIVE offer stores `progress_seq`: the node nearest the rider's current GPS position, found by searching only a small window of `seq` values around the previous progress (cheap, monotonic). A node is a valid *pickup* only if `seq > progress_seq + safetyGapNodes` (the rider cannot go back). The index itself is **not** rewritten as the rider moves; progress is applied as a filter at query time.

### 7.3 Stage C: Search areas `C_S`, `C_D` (bounding box, as in the paper's optimization)

1. Snap the passenger's pickup/drop to roads (`R_S`, `R_D` keep the user's original points for distance scoring; snapped points `P`, `Q` are used for driving plans).
2. Radius `r` = request's max walk (default 400 m, as in the paper's evaluation), widened by the dispatch schedule (7.8).
3. Compute the **square bounding box** of side `2r` around the point, convert to the range of cell indices `[ix_min..ix_max] × [iy_min..iy_max]`, and generate the list of `cell_key`s (≈ 17 × 17 = 289 keys at r = 400 m, cell = 50 m).
4. **Exact refinement:** the square includes corners up to ≈ 41 % farther than `r`. After the lookup, discard postings whose real distance (haversine) from the point exceeds `r`. Only a small set remains, so this is cheap.

### 7.4 Stage D: Pre-filters (applied in SQL/in the index lookup, cheapest first)

Offer is `ACTIVE`; `free_seats ≥ request.seats`; rider ≠ passenger; neither user blocked/suspended; vehicle type matches the passenger's preference (bike/car/any); passenger-gender and rating filters satisfied (7.9); departure-time margin pre-check (`|depart_at − now| ≤ timeMargin` or rider already moving).

### 7.5 Stage E: Intersection

```
S_S(X) = C_S ∩ SP(X_S, X_D)      (paper eq. 3, 8)
S_D(X) = C_D ∩ SP(X_S, X_D)      (paper eq. 4, 9)
```
Run the lookup for the pickup cells and for the drop cells. Group the postings by `offer_id`. An offer is a **candidate only if both `S_S` and `S_D` are non-empty for that same offer**; all others are dropped with reason `NO_OVERLAP`.

### 7.6 Stage F: Closest nodes and direction check

- `X_a` = node in `S_S(X)` (with `seq > progress`) minimizing `haversine(R_S, node)`.
- `X_b` = node in `S_D(X)` minimizing `haversine(R_D, node)`.
- **Direction check (paper eq. 5):** `seq(X_a) < seq(X_b)`. Otherwise drop with reason `WRONG_DIRECTION` and record both sequence numbers.
- **Relaxed pair selection** (config `relaxedPairs`, default **on**): if the closest pair fails, choose the valid pair `(a ∈ S_S, b ∈ S_D, seq(a) < seq(b))` minimizing `d(R_S,a) + d(R_D,b)`. Needed for routes that loop. If no valid pair exists, reject as `WRONG_DIRECTION`. Setting it off reproduces the paper exactly.
- Minimum shared distance: `cum_dist(X_b) − cum_dist(X_a) ≥ minSharedM` (default 300 m), else `TOO_SHORT`.

### 7.7 Stage G: Matching conditions

Evaluated for direction-valid candidates, cheapest first; each failure records a reason code.

**1. Available seats.** `free_seats ≥ request.seats` (re-checked atomically at accept; paper: seats decrease when a passenger joins).

**2. Pickup/drop plan and driver detour** (the paper's "maximum detour distance defined by the driver"). Two plans are evaluated:

- **Plan WALK:** the passenger walks to the route: pickup = `X_a`, drop = `X_b`. Walking distances `w_p = d(R_S, X_a)`, `w_d = d(R_D, X_b)` (walking route via the foot routing instance if configured, else haversine × 1.3 labelled as an estimate) must each be ≤ passenger's max walk. **Driver detour = 0** (both points are on the rider's route).
- **Plan DRIVE:** the rider picks up and drops at the passenger's snapped points `P` and `Q`. Compute the exact insertion detour with the routing engine:

  ```
  detour = L(S_cur → P) + L(P → Q) + L(Q → D) − L_remaining(S_cur → D)
  ```
  where `S_cur` is the rider's current position (or `X_S` if not started), `L_remaining` comes from the stored `cum_dist` (route length from progress to the end), and `L(...)` for the three legs is **one routing call** with waypoints `[S_cur, P, Q, D]` (existing accepted stops are included in order of their route `seq`). Valid if `detour ≤ offer.max_detour_m`. Walking = 0.

Efficiency: before any routing call, apply a lower bound (`detour ≥ 0.8 · (d_straight(S_cur,P) + d_straight(P,Q) + d_straight(Q,D) − L_remaining)`) and skip plans that already exceed the limit. Only survivors (typically ≤ 5) trigger routing calls; cache results by endpoint pair.

**Plan choice:** among valid plans pick the one minimizing `cost = walk_total_m + detourWeight · detour_m` (`detourWeight` default 2). If neither plan is valid, reject with `DETOUR_TOO_LARGE` or `WALK_TOO_FAR`. The chosen plan, walking distances and detour are stored on the proposal and shown to both users.

**3. Departure-time margin** (paper: e.g. 08:30 ± 15 min, taking the driver's travel time to the pickup into account):
```
rider_eta  = (offer not started ? depart_at + cum_time(pickup) : now + (cum_time(pickup) − cum_time(progress)))
             (for plan DRIVE use the routed duration S_cur → P instead)
pax_ready  = now + walk_time(plan WALK ? w_p : 0)
valid if |rider_eta − pax_ready| ≤ timeMargin     (default 15 min)
```
Be honest in docs: ETAs use free-flow road speeds from OSRM (no live traffic).

**4. Preference filters:** female-rider-only, same-department, minimum rider rating (7.9).

### 7.8 Stage H: Multi-offer ranking (paper eq. 10) and dispatch

For each surviving offer:
```
score(X) = ( d(R_S, X_a) + d(R_D, X_b) ) / 2          lower is better
```
(`d` = straight-line distance from the passenger's real points to the chosen nodes; the paper's proxy for walking/detour.) Sort ascending. **Tie-break** when scores differ by less than ε (default 15 m): smaller detour → higher rider rating → earlier rider ETA. Keep the top `K` (default 3).

**Dispatch (mutual accept):**
1. Create a `PENDING` **proposal** for each of the top K offers (`decision_deadline = now + proposalTimeout`, default 40 s). The proposal appears in each rider's **recommendation list** (socket event `proposal.created`).
2. The rider accepts or rejects. Acceptance runs the **atomic claim** (7.11); the first accept wins; other pending proposals for that request become `WITHDRAWN` and those riders get `proposal.withdrawn`.
3. **Cascade + widening.** The request lives for `requestWindow` (default **150 s**, configurable 120-180). If all proposals reject/expire, the matcher re-runs with the next-ranked candidates, then **widens** in steps (at ≈ 0 s / 50 s / 100 s): radius 400 → 600 → 800 m, time margin 15 → 20 → 25 min. The passenger sees the current status text. After the window ends, the request becomes `EXPIRED` and the user may retry or widen manually.
4. **Reverse matching (rider side).** The matcher also runs when the supply changes: when an offer becomes ACTIVE, when seats free up, and every N seconds while an offer is ACTIVE with open requests nearby (`matchOffer`). It evaluates all `SEARCHING` requests whose pickup/drop lie within the offer route's bounding box, using the **same stages A-H**. This is what fills the rider's recommendation list when the rider turns on *Accepting rides after* a request already exists.

### 7.9 Preference semantics
- **Vehicle:** passenger chooses `BIKE`, `CAR`, `ANY`.
- **Female rider only:** only riders with self-declared gender `FEMALE`. Policy flag `FEMALE_ONLY_REQUIRES_FEMALE_PASSENGER` (default true): the option is offered to passengers whose profile gender is female. (This is a policy choice for the college to confirm.)
- **Rider passenger-filter:** rider may restrict offers to female passengers only (same policy applies).
- **Same department**, **minimum rider rating** (any / 4.0+), **max walk** (200/400/600 m).

### 7.10 Configuration (rows in `config`, with defaults)
`nodeSpacingM 50`, `cellSizeM 50`, `searchRadiusM 400`, `searchRadiusMaxM 800`, `timeMarginMin 15`, `minSharedM 300`, `topK 3`, `proposalTimeoutS 40`, `requestWindowS 150`, `detourWeight 2`, `tieEpsilonM 15`, `relaxedPairs true`, `safetyGapNodes 2`, `walkSpeedMps 1.3`, `maxDetourCapM 3000`.

### 7.11 Atomic seat claim (required SQL)

Accepting a proposal must be one transaction using `$queryRaw` so that two riders or a late cancellation can never double-book:

```sql
-- 1. claim the request (only one rider can win)
UPDATE ride_requests SET state = 'ACCEPTED'
 WHERE id = $request_id AND state = 'SEARCHING' AND valid_until > now()
RETURNING id;
-- 2. claim seats on the offer
UPDATE ride_offers SET free_seats = free_seats - $seats
 WHERE id = $offer_id AND state = 'ACTIVE' AND free_seats >= $seats
RETURNING id, free_seats;
-- if either returns no row: ROLLBACK and respond 409 NO_LONGER_AVAILABLE
-- 3. insert ride, ride_stops, withdraw other proposals, set proposal ACCEPTED
```

### 7.12 Multi-passenger offers (cars)
- An offer may host several concurrent rides. Each accepted ride adds a PICKUP and a DROP row to `ride_stops`, **ordered by route `seq`** (WALK plan uses `X_a/X_b`; DRIVE plan projects `P/Q` to the nearest route node). Seat availability uses the counter `free_seats` (simple and matches the paper). Interval-based seat reuse is a documented future enhancement.
- For a DRIVE plan, after acceptance the offer's **planned route is re-computed** through the ordered stops; re-densify (7.1) and replace the offer's `route_nodes` in one transaction, preserving `progress_seq` mapping (recompute from the rider's current position). WALK-plan rides do not change the route.
- The cumulative detour of all DRIVE stops must stay within `max_detour_m × (1 + 0.5·(passengers−1))`.

### 7.13 Worked example (include in README and as a unit test)
Rider route has 85 nodes (50 m apart). Passenger pickup lies 120 m from node `seq 14` and drop 90 m from node `seq 71`. Search radius 400 m. Lookup of the pickup cells returns nodes `seq 11…17` for offer A (S_S ≠ ∅) and the drop cells return `seq 68…74` (S_D ≠ ∅). `X_a = 14`, `X_b = 71`; `14 < 71` ✓ direction. Seats 1 ✓. Plan WALK: walks 120 m and 90 m, detour 0 ✓. Time: rider ETA to node 14 vs passenger ready: Δ = 3 min ✓. `score = (120 + 90)/2 = 105 m`. A second offer B with distances 250 m / 300 m scores 275 m → A is ranked first and shown first to the rider list/dispatch.

### 7.14 Performance targets
Engine stages A-H for one request: **p95 < 500 ms** with up to 200 active offers on a laptop (excluding network latency to OSRM, which is local). Provide a **test-only** benchmark that inserts synthetic routes generated by the real routing engine into a *test* database and logs timings per stage. It is never part of the running app.

---

## 8. Ride Lifecycle, OTP, Tracking, SOS

### 8.1 States
- **Request:** `SEARCHING → ACCEPTED | EXPIRED | CANCELLED`
- **Proposal:** `PENDING → ACCEPTED | REJECTED | EXPIRED | WITHDRAWN`
- **Offer:** `INACTIVE ⇄ ACTIVE → COMPLETED | CANCELLED` (`free_seats = 0` means unmatchable but still active)
- **Ride:** `ACCEPTED → ARRIVED → IN_PROGRESS → COMPLETED`; `CANCELLED` allowed from `ACCEPTED/ARRIVED` by either party (record who/why).
Implement the transitions as **explicit, unit-tested functions** that reject illegal moves (409).

### 8.2 OTP
At acceptance generate a 4-digit ride OTP. Only the **passenger** can read it. The rider enters it to start the ride (`IN_PROGRESS`). Max 5 attempts, then the ride requires a cancel or admin help.

### 8.3 Live tracking (real GPS only)
- The rider app reports location over the socket: every **3-5 s** while a ride is `ACCEPTED/ARRIVED/IN_PROGRESS`, every **10-15 s** while only *Accepting rides*. The passenger app reports every 5 s while waiting at pickup and during a ride.
- The server validates (accuracy < 100 m, plausible speed), stores points, updates the offer's `progress_seq`, computes remaining distance/ETA from the stored route, and broadcasts `ride.location` to `ride:{id}` and `admin:live`.
- **Privacy:** before acceptance, a passenger never sees individual rider positions. After acceptance the passenger sees the rider live; the rider sees the passenger's pickup point (and the passenger's live position only during pickup).
- Location points older than 7 days are deleted by a job.

### 8.4 SOS
`POST /sos` (or socket event): creates an `incident` with the user's last location and ride context, emits `sos.created` to `admin:live`, and notifies the other party. The app shows a confirmation, an "Call emergency (`EMERGENCY_NUMBER`)" button (opens the phone dialer), and the incident status. Admin can acknowledge/resolve with notes.

### 8.5 Completion and rating
The rider completes each passenger at their drop point; the server computes the final fare (Section 9), writes receipts, and prompts both users to rate (1-5 stars + optional tags/comment). Ratings update `rating_avg` (use a smoothed average with a small prior).

---

## 9. Fare: Fuel Cost Split Equally Among Everyone On Board

The fare is the **trip's fuel cost divided equally among all people in the vehicle, including the rider**.

```
fuel_cost(leg) = (leg_distance_km / mileage_km_per_litre[vehicle_type]) × fuel_price_per_litre
share_per_person(leg) = fuel_cost(leg) / (passengers_on_board(leg) + 1)      // +1 = the rider
passenger_fare = Σ over legs the passenger is on board of share_per_person(leg)
```

- Legs are the segments of the ride between consecutive stops (from `ride_stops`), so a passenger who rides only part of the trip pays only for their segments, and the cost of shared segments is split among everyone on board.
- Config rows: `mileage_km_per_litre` per vehicle type (defaults: BIKE 40, CAR 15), `fuel_price_per_litre` (set by admin), `currency` (INR), rounding (round **up** to the next whole rupee, never below ₹1).
- **Estimate (before matching):** use the routed distance `P → Q`. Show `≈ ₹X` assuming **one passenger + rider** (cost ÷ 2) and a note "gets cheaper if more people join". For `ANY` vehicle show a range (bike to car).
- **Final fare** is computed at completion from the final stop sequence and leg distances (planned route distances from the stored geometry). The rider's own share is recorded too (for the rider's "Total received/cost recovered" line). No real money moves: show "Pay your rider directly" on the receipt.
- Implement as a **pure function in `packages/shared`** with unit tests (single passenger, two passengers overlapping, two sequential passengers, partial overlap, early drop).

---

## 10. REST API (all inputs/outputs validated by shared Zod schemas)

Base path `/v1`. JSON, ISO-8601 UTC times, coordinates `{lat, lng}`, money in integer paise or whole rupees (pick one, state it). Errors: `{ error: { code, message, details?, requestId } }`. Authenticated routes require the access token; mutating routes accept an `Idempotency-Key` header where noted.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/email/otp`, `POST /auth/email/verify`, `POST /auth/phone/otp`, `POST /auth/phone/verify`, `POST /auth/refresh`, `POST /auth/logout`, `POST /push/register` |
| Me | `GET /me`, `PATCH /me` (name, gender, department), `GET/PUT /me/saved-places` |
| Vehicles | `POST /vehicles`, `GET /vehicles`, `PATCH /vehicles/:id`, `POST /vehicles/:id/photo` (multipart) |
| Places | `GET /places/search?q=`, `POST /places/snap` (snap to road + label), `POST /places/reverse`, `GET /places/pickup-suggestions?near=` |
| Routes | `POST /routes/preview` (waypoints → geometry, distance, duration) |
| Offers (rider) | `POST /offers`, `GET /offers/active`, `PATCH /offers/:id`, `POST /offers/:id/activate`, `POST /offers/:id/deactivate`, `POST /offers/:id/end`, `GET /offers/:id/proposals` |
| Requests (passenger) | `POST /requests/estimate`, `POST /requests`, `GET /requests/active`, `POST /requests/:id/cancel`, `POST /requests/:id/widen` |
| Proposals | `GET /proposals/:id` (incl. reason trace), `POST /proposals/:id/accept`, `POST /proposals/:id/reject` |
| Rides | `GET /rides/active`, `GET /rides/:id`, `POST /rides/:id/arrived`, `POST /rides/:id/start` (OTP), `POST /rides/:id/complete`, `POST /rides/:id/cancel`, `POST /rides/:id/rating` |
| Safety | `POST /sos`, `GET /sos/:id` |
| Wallet/history | `GET /wallet` (total spent, rider cost recovered), `GET /history?role=`, `GET /rides/:id/receipt` |
| Support | `POST /tickets`, `GET /tickets`, `GET /tickets/:id`, `POST /tickets/:id/messages` |
| Config | `GET /config/public` (service area, currency, limits) |
| Health | `GET /health` (API, database, routing engine status) |
| Admin (`/v1/admin`, admin JWT) | `POST /auth/login`, `GET /verification/vehicles?status=`, `POST /verification/vehicles/:id/decision`, `GET /users`, `GET /users/:id`, `POST /users/:id/actions` (suspend, restore, ban, force_reverify), `GET /rides?state=`, `GET /rides/:id/timeline`, `GET /live` (snapshot of offers, rides, incidents), `GET /incidents`, `POST /incidents/:id/actions`, `GET /tickets`, `POST /tickets/:id/messages`, `PATCH /tickets/:id`, `GET /config`, `PUT /config/:key`, `GET /audit-log` |

Plus: `@fastify/rate-limit` globally and stricter on OTP/auth; `@fastify/cors` with an allowlist; `@fastify/multipart` limited to small images (type + size checks) stored under a gitignored `uploads/` directory served by `@fastify/static` only for approved purposes.

---

## 11. Real-Time (Socket.IO)

- **Authentication:** the access token is sent in the handshake; reject invalid tokens. Authorize room joins on the server (a user can only join their own `user:{id}` and rooms of their own offers/requests/rides; only admins join `admin:live`).
- Delivery is at-least-once; events carry `id` and `ts`. On reconnect the client refetches state through REST (source of truth), then continues with events.

| Room | Events (server → client) |
|---|---|
| `user:{id}` | `vehicle.reviewed`, `account.updated`, `notification` |
| `offer:{id}` | `proposal.created`, `proposal.withdrawn`, `proposal.expired`, `offer.updated` |
| `request:{id}` | `request.status` (searching/widened/count), `request.accepted` (ride summary), `request.expired` |
| `ride:{id}` | `ride.state`, `ride.location`, `ride.eta`, `ride.stops` |
| `admin:live` | `ride.location`, `ride.state`, `offer.state`, `sos.created`, `sos.updated`, `verification.created` |

Client → server: `location.update {lat,lng,accuracy,speed,heading,ts,rideId?|offerId?}`, `presence.ping`. (Accept/reject, SOS and everything state-changing also exist as REST calls; REST is the source of truth.)

---

## 12. Background Jobs

Jobs read the database each tick (so they survive restarts); keep them idempotent.
- **Proposal timeout** (every 5 s): `PENDING` past `decision_deadline` → `EXPIRED`; trigger the cascade.
- **Request expiry/widening** (every 5 s): advance `widen_level` and re-run `matchRequest`; expire past `valid_until`.
- **Reverse matching tick** (every 10 s): `matchOffer` for active offers with open requests nearby.
- **Offer cleanup:** offers `ACTIVE` with no location update for N minutes are auto-deactivated (rider notified).
- **Retention cleanup:** old location points, expired OTP challenges, stale sessions.

---

## 13. Mobile App (Expo + React Native)

### 13.1 Design parity
Use **the same design as the earlier HTML prototype (Part 1: rider and passenger interface)**: same visual language, layout, copy and component hierarchy, adapted to native. If the earlier build prompt is available, follow its Section 4 and Section 3.1 for screens and tokens. Summary to apply:

- **Theme file** (`theme.ts`): colour tokens, spacing, radius, typography; rounded cards and bottom sheets over a full-screen map.
- **Semantic colours:** rider/active = green `#22c55e`; passenger = white dot with a bold dark ring and soft pulse (so it is visible on the light OSM map); accepted/best match = emerald/gold; rejected = red `#ef4444`; search area = translucent blue.
- **Patterns to reproduce:** start/role cards; "Where to?" bar; two-field pickup/drop request screen with fare estimate and "You save ₹X vs auto" style comparison removed (fare is fuel-share only); searching screen with pulse/radar and countdown; match card; rider recommendation cards with a **"Why this match?"** expandable chip and accept/reject; OTP card; SOS modal; rating screen.
- Remove prototype-only controls (demo speed, split view, reset buttons).

### 13.2 Navigation (Expo Router)
```
app/
├── _layout.tsx                 # providers: QueryClient, auth gate, socket, theme
├── index.tsx                   # redirect by auth/verification/role state
├── (auth)/ email.tsx, email-otp.tsx, phone.tsx, phone-otp.tsx
├── (verify)/ college.tsx, id-card.tsx, become-rider.tsx, rider-status.tsx
├── (tabs)/ home.tsx, wallet.tsx, profile.tsx
├── passenger/ request.tsx, searching.tsx, match.tsx, ride.tsx, rate.tsx
└── rider/ offer.tsx, recommendations.tsx, navigate.tsx, ride.tsx, rate.tsx
```
Route guards: unauthenticated → auth; unverified → verify; role screens only for allowed roles. Deep state restoration: on launch call `GET /rides/active`, `/requests/active`, `/offers/active` and resume the right screen.

### 13.3 Screens (behaviour)

1. **Auth:** email → email OTP → phone → phone OTP. Inline Zod validation (react-hook-form), resend timers, clear "development mode" note for phone OTP.
2. **Verification:** college-email status (verified by OTP), optional **ID card capture** screen (camera/gallery preview only; "coming soon", nothing uploaded), **Become a rider** form (vehicle type, registration number, make/model, colour, seats, optional photo, declaration), pending/approved/rejected status with the admin's reason and a resubmit option.
3. **Home:** full-screen OSM map with the user's live location; "Where to?" bar; **saved places** chips (add/edit/delete); **role switch** (Passenger / Rider). Rider without an approved vehicle gets the verify prompt.
4. **Passenger:**
   - **Request:** pickup defaults to current GPS; tap/long-press the map to drop a pin (**snaps to the nearest road** via `/places/snap` with a reverse-geocoded label); **search by name** (seed places first, then Nominatim, debounced ≥ 600 ms, minimum 3 characters); preferences (Bike / Car / Any; female rider only; same department; max walk; min rider rating); **fare estimate** (fuel cost split, Section 9); submit.
   - **Searching:** server-authoritative countdown (`valid_until`, corrected for clock skew), live status text ("Sent to 3 riders", "Widening search to 600 m"), cancel.
   - **Match found:** rider name, rating, vehicle type/colour/**plate**, ETA, pickup point (if Plan WALK, show the walking line and distance), fare estimate; **OTP shown prominently**.
   - **Live tracking:** map with rider marker moving in real time, route line, ETA, **SOS button always visible**, cancel (before pickup).
   - **Complete:** fare breakdown, "Pay your rider directly", **rating** screen.
5. **Rider:**
   - **Become-a-rider** (above).
   - **Offer creation:** start (current location default) and end (search/pin), **route preview polyline on the map** with distance/ETA (`/routes/preview`), seats (bike fixed 1, car 1-4), **max detour slider** (0-3 km, default 1 km), passenger preferences, depart now (or within the next 2 hours).
   - **Accepting rides toggle** (prominent). ON: activates the offer, starts location reporting, keeps the screen awake. OFF: deactivates and withdraws pending proposals.
   - **Recommendations list:** live, ranked, each card showing passenger name/rating, pickup → drop labels, walk distances, detour, fare share, ETA to pickup, a **decision countdown**, and the expandable **"Why this match?"** panel listing the engine's checks (direction ✓ with the seq numbers, seats ✓, detour ✓ with plan, time ✓). **Accept / Reject**.
   - **Navigate to pickup:** map with route to the pickup, passenger point, live ETA, button **"Open in Google Maps"** (universal link `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>&travelmode=driving`; no key needed), "I've arrived".
   - **OTP entry**, **in-ride** (map, ordered stop list, next stop, SOS), **Complete** per passenger, rating, then back to the recommendations list or "End offer".
6. **Wallet & history:** **Total Spent** (sum of final fares as passenger), past rides list (date, route labels, role, fare, rating), ride **receipt** (fuel-cost split breakdown). Riders also see "cost recovered" (their recorded received shares). State clearly that payments happen outside the app.

### 13.4 Maps
- `react-native-maps` + `UrlTile` with `EXPO_PUBLIC_TILE_URL` (default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`), `maximumZ=19`, tile caching where supported.
- Hide the platform base map: Android `mapType="none"`; iOS use `UrlTile` with `shouldReplaceMapContent`. Both behaviours must work in Expo Go without a development build.
- Show **"© OpenStreetMap contributors"** on every map. Note in README that the public OSM tile server has a usage policy (light, personal/pilot use); the tile URL is configurable for another provider.
- Markers: rider (green), passenger (white with ring), pickup/drop pins; polylines for route and walking leg; the search radius circle on the request screen optionally.

### 13.5 Location
- `expo-location`: request foreground permission with a clear rationale; `watchPositionAsync` with high accuracy during rides and balanced accuracy otherwise; send updates over the socket at the rates in 8.3.
- Keep awake (`expo-keep-awake`) while an offer is ACTIVE or a ride is in progress. **Background location is not assumed to work in Expo Go**: try it only if it works there; otherwise use foreground + keep-awake and tell the user in-app ("Keep Campus Pool open while accepting rides").
- Handle denied permission, GPS off, poor accuracy (show warning when accuracy > 50 m), and reconnects (buffer the last few points).

### 13.6 State
- **TanStack Query** for all server data (queries, mutations, optimistic cancel, refetch on socket events). **Zustand** for auth tokens (mirrored to SecureStore), role mode, and the active ride/offer/request ids.
- A single socket manager: connect after login, join rooms based on active ids, invalidate relevant queries on events.

### 13.7 Push notifications (Expo Push, free) and the Expo Go caveat
Registration and handling use `expo-notifications`, with the backend `push/register` endpoint and a small `sendPush()` helper that calls the Expo Push service. **Known limitation:** in recent Expo SDKs, **remote push notifications are not supported in Expo Go on Android** (a development build is required). Therefore:
1. Push is never a dependency of any flow. Real-time events over the socket plus **in-app banners and local notifications** are the primary channel; push is a progressive enhancement that is feature-detected and fails silently.
2. The app targets Expo Go only; supporting push on Android would require a development build and is out of scope unless the owner decides otherwise.
3. The actual behaviour for the installed SDK is documented in the README.

### 13.8 Forms and validation
All forms use `react-hook-form` with `@hookform/resolvers/zod` and the **same Zod schemas from `packages/shared`** as the API. Show field errors inline, disable submit while pending, handle server error codes with friendly messages.

### 13.9 Quality bar
Loading/empty/error states on every screen; offline/connection banner; no crashes on permission denial; accessible touch targets (≥ 44 px) and labels; works on small Android screens and iOS.

---

## 14. Admin Web Console (small, functional)

Vite + React + TypeScript SPA, built and served by the API under `/admin`. Login with the seeded admin (credentials from env). Pages:

1. **Verification queue:** table of `PENDING` vehicles (user, college email, vehicle type, **registration number**, make/model, colour, seats, optional photo, submitted time). Detail drawer with duplicate checks (same plate on another account, same phone). **Approve / Reject** (reason required). Decisions are audited and pushed to the user in real time.
2. **Users:** search by name/email/phone/plate; profile with verification state, vehicles, ride history, ratings, incidents/tickets; actions: **suspend, restore, ban, force re-verify** (reason required, written to `audit_log`; ban requires confirmation).
3. **Live ride map:** Leaflet + OSM tiles showing **active offers** (rider markers), **rides in progress** (rider + passenger markers, planned route line), **open SOS incidents** (flashing marker), updated from `admin:live` with an initial snapshot from `/admin/live`. Click a ride for a side panel (status, parties, ETA, timeline, last location age).
4. **SOS / incidents:** list with state; acknowledge, add notes, resolve; shows live location and a link to the ride timeline.
5. **Support:** ticket inbox (category, state, user, ride), thread view, reply, change state; **ride timeline** viewer (request → proposals → accept → OTP → locations → complete) for investigating disputes.
6. **Config & audit:** edit matching/fare parameters (validated, versioned), view the audit log.

Keep the UI plain and fast (tables, forms, one map). No design system required.

---

## 15. Testing

**Vitest unit tests (required):**
- `packages/shared`: geo helpers (haversine, projection, cell keys, bounding-box → cell range), **fare** (all cases in Section 9), route densification (spacing, first/last node, cumulative distance/time).
- **Matching engine** using the in-memory `IndexStore` and a fake `RoutingProvider`: intersection (both sets non-empty, same offer), closest-node selection, direction check pass/fail (including relaxed pairs), seats, time margin edge cases (±15 min boundaries), plan WALK vs DRIVE choice, detour limit, ranking by average distance, tie-breaks, progress filtering (rider already passed the pickup), widening levels, reason codes. Include the worked example from 7.13.
- State machines: legal and illegal transitions for request, proposal, offer, ride.
- Atomic claim: two concurrent accepts for the same request → exactly one succeeds (needs a test database).

**API tests (Fastify `inject` against a test PostGIS database):** OTP flow with rate limits and expiry; token refresh rotation and reuse detection; authorization (user vs admin vs other user's resources); full happy path **auth → verify → vehicle approved → offer active → request → proposal → accept → arrive → OTP start → complete → fare → rating**; cancellation paths; SOS creates an incident and emits to `admin:live`; admin decisions are audited.

**Realtime test:** socket clients for rider, passenger and admin; assert the event sequence for the happy path.

**Test-only location feed:** tests may feed points along a route returned by the real routing engine through the same socket events a phone uses. This helper lives under `test/` only and must never ship in the app.

CI-style scripts: `npm run lint && npm run typecheck && npm test` must pass.

---

## 16. Seeding (`prisma/seed.ts`; allowed data only)

- **Campus places:** loaded from `seed/places.json` (name, category, lat, lng). The file ships with placeholder entries and a README note on replacing them with the campus's real gates, hostels, library, departments, canteen and nearby metro/bus stops. Coordinates of a real college are not invented.
- **Test admin:** created from `ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD` (fail with a clear message if missing; never a default password in code).
- **Demo users:** a few users on the allowed college domain (flagged `is_demo`), including one with an **approved** vehicle (bike) and one with a **pending** vehicle, so the verification queue can be exercised. They sign in through the normal OTP flow (OTP printed to the server console).
- **Not allowed:** seeded offers, requests, proposals, rides, ratings, or location points.

---

## 17. Known Limitations (documented in the README)

- Phone OTP and email are development-grade (console and Ethereal); real SMS/email delivery is a future enhancement.
- ID card capture is UI-only; no scanning, storage, or licence verification yet.
- No live traffic; ETAs use road-network free-flow speeds.
- No real payments; fares are recorded only.
- Background location depends on Expo Go support; foreground + keep-awake is the fallback. Remote push on Android Expo Go may be unavailable (13.7).
- Public OSM tile and Nominatim services have usage policies; fine for a pilot, swap providers for heavier use.
- Seat capacity uses a simple counter, not interval-based reuse after drop-offs.
- Single-college, single-city configuration; no multi-region partitioning.