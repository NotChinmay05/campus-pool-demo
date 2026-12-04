# TASKS: Campus Pool Build Checklist

This file is the **single source of progress** for the build. Any coding agent (any tool, any model) must read it at the start of every session and update it as work is finished. Instructions for agents are in `AGENTS.md`; what to build is in `APP.md` (section numbers below refer to `APP.md`).

## How this checklist works

- `[ ]` = not done, `[x]` = done. Change a box **only** when its condition is true (see below).
- Each phase is a **vertical slice**: database + backend + mobile + admin for one complete, usable feature.
- Items inside a phase are ticked by the agent when the item is **implemented and its tests pass**.
- Each phase ends with a **gate** of four boxes:
  1. **Built:** every item above it is ticked.
  2. **Checks pass:** `lint`, `typecheck` and `test` all pass on the final state of the phase.
  3. **Owner verified:** the owner has run the "Owner verification steps" on real device(s) and **said so in the chat**. **An agent must never tick this box on its own.** Record the owner's confirmation message (short quote and date) next to it.
  4. **Committed and tagged:** merged to `main` and tagged `phase-N`.
- The **master checklist** line for a phase is crossed only when all four gate boxes are ticked.
- If the owner reports a failure during verification, leave the box unticked, fix the problem, re-run the checks, and ask for verification again.

## Master checklist

- [ ] **Phase 0:** Walking skeleton (live GPS dot on a real OSM map + server health)
- [ ] **Phase 1:** Sign in with a verified college identity
- [ ] **Phase 2:** Find places and preview a road route
- [ ] **Phase 3:** Become a verified rider
- [ ] **Phase 4:** Go online as a rider (offer + inverted index + live GPS)
- [ ] **Phase 5:** Request a ride and get matched (real matching engine)
- [ ] **Phase 6:** Complete a ride (OTP, live tracking, fare)
- [ ] **Phase 7:** Safety: SOS and live monitoring
- [ ] **Phase 8:** Ratings, wallet and history
- [ ] **Phase 9:** Detours and shared cars
- [ ] **Phase 10:** Support and user control
- [ ] **Phase 11:** Hardening and real-device acceptance

**Order:** Phases 0 to 6 are the critical path ("two phones complete a real ride") and are done in order. Phases 7, 8, 9 and 10 are independent of each other once their dependencies are met and may be reordered **only with the owner's approval**.

---

## Session handoff (update at the end of every session)

> Agents switch between tools and models. This section is how the next agent knows where things stand. Keep it short, factual and current. Overwrite it each session; keep the log below for history.

- **Current phase:** Phase 2 — Find places and preview a road route. Reached the phase gate; **waiting for owner verification**.
- **Current item:** All Phase 2 items are implemented and ticked; **Built** and **Checks pass** are ticked. **Owner verified** is not ticked until the owner runs the four verification steps on a real phone.
- **Last commit:** `931a3ff` (Phase 2 code: `d2f73f3` endpoints, `8d45c2f` densification, `49decf0` mobile, `931a3ff` README). The handoff update is the next commit.
- **Branch:** `mobile-app-prototype` (owner instructed all work to stay on this branch; `main` untouched; merge and all phase tags happen after the last phase)
- **State of the repo:** builds. Phase 2 migrations `20261204000000_phase_2_places` applied to the real PostGIS DB; `npm run db:seed` loaded the 8 placeholder campus places. `npm run lint`, `npm run typecheck` and `npm test` pass: **17 shared + 54 API = 71 tests**. `npx expo export --platform android` bundles the app. Manual API checks against the real DB, OSRM and public Nominatim passed: campus search (no external call), landmark search + 7-day cache row, snap with label, reverse, pickup suggestions, saved places GET/PUT, and a real route preview. Could not run the app on a physical phone from this environment.
- **Waiting on owner:** the four Phase 2 verification steps in `TASKS.md` (search a campus place and a landmark; drop a snapping pin with a label; save a place and restart the app; preview a route with a plausible polyline and ETA). Test accounts: `demo.passenger@bmsce.ac.in` / `demo.rider@bmsce.ac.in` (email OTP in the API console; add a phone with the console OTP). The public Nominatim instance was reachable during manual checks; if it is down, campus search and snapping still work and landmark search shows an error.
- **Known issues / blockers:**
  - **D1:** public OSM tiles are only a development/small-demo workaround; replace the source before a real student pilot (Phase 11 item, owner approval required).
  - **Placeholders:** `seed/places.json` uses placeholder campus names/coordinates near the configured centre. Replace them with surveyed campus places before a demo.
  - Public Nominatim is rate-limited to 1 request/second with a 7-day cache; it is not suitable for a busy pilot. Use a self-hosted instance before real traffic (later phase, owner decision).
  - Owner must verify real-device map taps, keyboard/debounce behaviour and Expo Go rendering; only the Android JS bundle and API contracts were verified here.
  - `npm audit` still reports dev-dependency advisories; scheduled for Phase 11 hardening.
- **How to run right now:**
  ```bash
  npm install
  npm run gen:secrets          # then edit .env (domains, admin email/password, campus centre, OSM URL, LAN IP, Nominatim contact)
  npm run db:up
  npm run db:migrate
  npm run routing:prepare      # needs OSM_EXTRACT_URL
  npm run db:seed              # admin + demo students + campus places
  npm run build:admin          # rebuild after admin changes; served at /admin
  npm run dev:api              # http://localhost:3000/health, /admin/
  npm run dev:mobile           # loads the repo-root .env; scan the QR in Expo Go
  ```

### Session log (newest first)

| Date | Tool / model | What was done | Result |
|---|---|---|---|
| 2026-12-04 | opencode / DeepSeek V4.1 Flash Free | Built Phase 2: `places`/`saved_places` migrations, placeholder campus seed, OSRM routing adapter, Nominatim geocoder with 1 req/s queue + 7-day cache, campus-first search, place/snap/reverse/pickup/saved/route-preview endpoints, 50 m route densification with cell keys, mobile search/pin-snap/saved chips/route preview, tests and README. Verified API endpoints against the real DB, OSRM and Nominatim and exported the Android JS bundle. | All Phase 2 items plus Built and Checks pass ticked; lint/typecheck/test green (17 shared + 54 API); awaiting owner device verification; no merge/tag |
| 2026-12-04 | opencode / DeepSeek V4.1 Flash Free | Owner verified Phase 1 on a real phone (sign-up, email OTP, phone OTP, session persistence, admin console). Recorded the confirmation, the 8-hour admin-token decision and the deferred merge/tag plan; ended the session. | **Owner verified** ticked; session ended; merge to `main`/tags deferred until all phases are complete |
| 2026-12-03 | opencode / DeepSeek V4.1 Flash Free | Built Phase 1: auth schema/migration, shared Zod contracts, AuthService + Prisma adapter, email/phone OTP, refresh rotation with family revocation, rate limits, `/me`, admin login/users, mobile auth screens + SecureStore + auth gate + profile, admin login/users table, seed, tests, README. Reached the phase gate. | All Phase 1 items plus Built and Checks pass ticked; lint/typecheck/test green (22 API tests); awaiting owner device verification; no merge/tag |
| 2026-12-03 | opencode / DeepSeek V4.1 Flash Free | Owner allowed TCP 3000 through UFW; `/health` and the status chip work on the phone. Recorded Phase 0 owner verification and the deferred merge/tag. | **Owner verified** ticked; merge to `main` and `phase-0` tag deferred at the owner's request; no code changes |
| 2026-12-03 | opencode / DeepSeek V4.1 Flash Free | Investigated owner-reported Phase 0 issues: added a temporary 7-day OSM tile cache (D1), made `npm run dev:mobile` load the repo-root `.env`, documented the deferred tile-source change and the root-`.env` rule. | lint/typecheck green; Expo bundle verified to contain `EXPO_PUBLIC_API_URL`; awaiting owner re-verification, no gate boxes ticked |
| 2026-12-02 | opencode / DeepSeek V4.1 Flash Free | Built Phase 0: npm workspaces, root lint/typecheck/test, PostGIS + OSRM compose, env validation and secret generation, routing prep script, Fastify `/health`, Prisma/PostGIS migration, shared geo helpers with tests, Expo map + live GPS + status chip, admin shell at `/admin`, README. | All Phase 0 items ticked, Built and Checks pass ticked; lint/typecheck/test green; awaiting owner device verification |

### Decisions log (deviations from APP.md or choices it leaves open)

Record every decision the owner approved, with the date. Agents must not deviate from `APP.md` without an entry here.

| Date | Decision | Reason | Approved by |
|---|---|---|---|
| 2026-12-02 | Work on `mobile-app-prototype` instead of per-phase branches; do not touch `main` or push | Owner's explicit chat instruction | Owner (chat instruction, 2026-12-02) |
| 2026-12-03 | Ship the temporary 7-day OSM tile cache on public raster tiles for now; replace the tile source before a real student pilot per D1 (hosted free-tier or self-hosted from the OSRM extract, owner approval required, switchable through `EXPO_PUBLIC_TILE_URL`) | `UrlTile`'s default User-Agent is blocked by `tile.openstreetmap.org`; avoids a tile-provider change or dev build during Phase 0 verification | Owner (chat instruction, 2026-12-03) |
| 2026-12-03 | Do not merge `mobile-app-prototype` into `main` or tag `phase-0` yet, even though Phase 0 is owner-verified | Owner's explicit chat instruction | Owner (chat instruction, 2026-12-03) |
| 2026-12-03 | Admin access tokens last 8 hours and carry `aud: 'campus-pool-admin'`; student tokens last 15 minutes and cannot open admin routes | `APP.md` requires a separate admin audience but leaves the lifetime open; 8 hours avoids constant re-login during a demo while staying bounded | Owner confirmed 8 hours on 2026-12-04 |
| 2026-12-04 | Keep `mobile-app-prototype` as the working branch and merge it into `main` only once **all** phases are complete; no phase tags until then | Owner's explicit chat instruction | Owner (chat instruction, 2026-12-04) |
| 2026-12-04 | Phase 2 details left open by APP.md: campus-place matches short-circuit Nominatim; external results live in `places` (`GEOCODE_CACHE`, `query_key`, 7-day TTL); `PUT /me/saved-places` replaces the whole list (max 10, server-regenerated ids); `seed/places.json` ships placeholders | Follows APP.md 3.3, 5 and 10; no change to matching or fares. Placeholder seed is required by APP.md 16 because real campus coordinates must not be invented | Agent decision within APP.md (recorded for transparency) |

### Questions for the owner

- ~~**Campus configuration for Phase 0 routing:** which city/extract covers your college?~~ Answered 2026-12-02: campus centre `12.941083, 77.566749`, local `map.osm` extract; routing prepared and `/health` reports `ok`.
- ~~**Real-device re-check:** restart Expo with `npm run dev:mobile`, then confirm that tiles load without "Access blocked" and the chip shows connected with routing OK.~~ Answered 2026-12-03: owner allowed TCP 3000 in UFW; `/health` works and the chip shows connected.
- ~~**Merge/tag timing:** when should `mobile-app-prototype` be merged into `main` and tagged?~~ Answered 2026-12-04: merge into `main` after all phases are complete; no tags until then.
- ~~**Admin token lifetime:** keep 8 hours or change it?~~ Answered 2026-12-04: keep 8 hours.
- **D1 (later, before a real student pilot):** choose a hosted free-tier raster provider or self-hosted raster tiles from the OSRM extract. Both need owner approval; no change is being made now.

---

## Deferred changes (revisit later)

- **D1: OSM tile access blocked / public tile server.** After Phase 0, `react-native-maps`' `UrlTile`
  sent a default User-Agent that `tile.openstreetmap.org` blocks, so every tile showed
  "Access blocked". OSM's tile policy also allows blocking heavy or live-tracking use without
  notice, has no SLA, and forbids prefetch/offline use. **Temporary fix (2026-12-03):** cache tiles
  for 7 days in the app cache directory (`expo-file-system`) with `tileCachePath` /
  `tileCacheMaxAge`; attribution stays visible and there is no prefetch. This is only a mitigation
  for development and small demos with about 3-5 phones. **Later change (before a real student
  pilot):** replace the tile source with either a hosted free-tier raster provider or self-hosted
  raster tiles generated from the OSRM extract. The owner must approve the extra service; stay on
  raster tiles and keep the source switchable through `EXPO_PUBLIC_TILE_URL`. Tracked as a Phase 11
  item.

---

## Phase 0: Walking skeleton
**Feature:** Open the app on a phone and see an OSM map with my live location dot and a status chip "Server: connected, Routing: OK".
**Depends on:** nothing. **Spec:** Sections 2, 3, 4, 13.4, 13.5.

- [x] Monorepo with workspaces and the layout of Section 2 (`apps/api`, `apps/admin`, `apps/mobile`, `packages/shared`)
- [x] Root ESLint + Prettier config; root scripts `lint`, `typecheck`, `test`, `db:up`, `routing:prepare`, `db:migrate`, `db:seed`, `dev:api`, `dev:admin`, `dev:mobile`
- [x] `docker-compose.yml` with PostGIS 16 and OSRM (optional foot instance); no other services
- [x] `.env.example` (placeholders only), `.gitignore` covering `.env`, `uploads/`, routing data; `npm run gen:secrets`
- [x] Environment validation: server refuses to start without required variables
- [x] `scripts/prepare-routing` and README steps for downloading and preparing the OSM extract of the college's city
- [x] Fastify app (TypeScript, ESM) with pino logging and request ids; `GET /health` reporting API, database and routing-engine status
- [x] Prisma set up; first migration enables PostGIS
- [x] `packages/shared`: haversine, local projection, cell key, bounding-box → cell range (with unit tests)
- [x] Expo app (latest stable SDK, TypeScript, Expo Router) with `theme.ts`
- [x] Map screen: `react-native-maps` + OSM `UrlTile` + "© OpenStreetMap contributors"; Android `mapType="none"` and iOS `shouldReplaceMapContent` confirmed working in Expo Go
- [x] Foreground location permission flow and live location dot (`expo-location`)
- [x] API client using `EXPO_PUBLIC_API_URL`; status chip showing the real `/health` result
- [x] Admin console shell built with Vite and served at `/admin`
- [x] Tests: health endpoint, env validation, geo helpers
- [x] README: setup from scratch, running on real phones, troubleshooting

**Owner verification steps (real phone, Expo Go, same Wi-Fi):**
1. Run the documented setup commands on a clean checkout; containers start.
2. Open the app on the phone: map tiles load and the attribution is visible.
3. Walk around: the location dot follows you.
4. The status chip shows the real server and routing status; stop the routing container and see it change.

**Gate**
- [x] Built
- [x] Checks pass
- [x] Owner verified: "now /health works and the chip sayes server connected. with this phase 0 is verfied" — owner, 2026-12-03
- [ ] Committed and tagged `phase-0` — deferred: owner will merge `mobile-app-prototype` into `main` after all phases are complete (2026-12-04)

---

## Phase 1: Sign in with a verified college identity
**Feature:** Sign up/in with college email OTP, add a phone with OTP, stay signed in, edit profile.
**Depends on:** Phase 0. **Spec:** Sections 5 (users, otp_challenges, sessions), 6.1, 6.2, 6.3 (point 1), 10 (Auth, Me).

- [x] Migrations: `users`, `otp_challenges`, `sessions`, `push_tokens`
- [x] Shared Zod schemas for auth and profile
- [x] Email OTP: allowed-domain check, hashed code, 10 min expiry, 5 attempts, 30 s resend cooldown; Nodemailer/Ethereal plus OTP and preview URL logged to console
- [x] Phone OTP: generated, hashed, logged to console (optional `DEV_OTP_ECHO`); "development mode" notice in the UI
- [x] JWT access token (15 min) + hashed refresh token rotated on every use, reuse revokes the session family
- [x] Rate limiting on OTP/auth endpoints (per IP and per target)
- [x] `GET /me`, `PATCH /me` (name, gender optional, department), `POST /auth/logout`, `POST /auth/refresh`
- [x] Admin login (seeded admin from env, bcrypt hash, admin-audience JWT) and read-only `GET /admin/users`
- [x] Mobile: auth screens (email, email OTP, phone, phone OTP) with react-hook-form + Zod
- [x] Mobile: tokens in `expo-secure-store`, transparent refresh with one retry, auth gate in root layout
- [x] Mobile: profile screen (name, gender optional, department)
- [x] Admin: working login and read-only users table
- [x] Seed: test admin from env (fails clearly if missing); demo users on the college domain
- [x] Tests: OTP expiry/attempts/cooldown, rate limits, refresh rotation and reuse revocation, domain rejection, authorization
- [x] README updated

**Owner verification steps:**
1. Sign up on a real phone with a college email; read the OTP from the server console.
2. Add a phone number; read that OTP from the console; arrive at the home screen.
3. Fully close and reopen the app: still signed in.
4. Try a non-college email: it is rejected with a clear message.
5. Log in to the admin console and see the new user.

**Gate**
- [x] Built
- [x] Checks pass
- [x] Owner verified: "i verified phase 1 and the sign up works, email and phone otp works, session works, admin console works" — owner, 2026-12-04
- [ ] Committed and tagged `phase-1` — deferred: owner will merge `mobile-app-prototype` into `main` after all phases are complete (2026-12-04)

---

## Phase 2: Find places and preview a road route
**Feature:** Search places by name, drop a pin that snaps to the nearest road, save places, and see a real road route between two points.
**Depends on:** Phase 1. **Spec:** Sections 3.3, 5 (places, saved_places), 7.1 (steps 1-4), 10 (Places, Routes), 13.3 (Home).

- [x] Migrations: `places`, `saved_places`
- [x] Seed: campus places from `seed/places.json` (placeholder entries + README note on replacing them)
- [x] `RoutingProvider` interface + OSRM implementation (route with geometry and distance/duration annotations, nearest, optional foot walking distance); errors handled (OSRM down, no route)
- [x] `GeocodingProvider` interface + Nominatim implementation: cache table, 1 req/s queue, valid User-Agent, campus places searched first
- [x] Endpoints: `GET /places/search`, `POST /places/snap`, `POST /places/reverse`, `GET /places/pickup-suggestions`, `POST /routes/preview`, `GET/PUT /me/saved-places`
- [x] Route **densification** into nodes (50 m spacing, first/last node always included, cumulative distance and time) and cell-key generation as pure functions in `packages/shared`
- [x] Mobile: Home screen with map, "Where to?" bar, place search (debounced, minimum 3 characters)
- [x] Mobile: tap/long-press pin that snaps to the road with a reverse-geocoded label
- [x] Mobile: saved-places chips (add/edit/delete)
- [x] Mobile: reusable route-preview map component (polyline, distance, duration)
- [x] Tests: densification, cell keys and bbox ranges, geocoder cache and queue, snap/route error handling
- [x] README updated (Nominatim/OSM usage notes)

**Owner verification steps:**
1. Search for a campus place and a nearby landmark by name.
2. Drop a pin on a side street: it jumps to the road and shows a label.
3. Save a place and see it as a chip after restarting the app.
4. Preview a route between two real points: the polyline follows real roads and the ETA is plausible.

**Gate**
- [x] Built
- [x] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-2`

---

## Phase 3: Become a verified rider
**Feature:** A user submits a vehicle, an admin approves or rejects it, and the user gets the Rider role.
**Depends on:** Phase 1. **Spec:** Sections 5 (vehicles, audit_log), 6.3, 10 (Vehicles, Admin verification), 11, 13.3 (items 2-3), 13.7, 14 (item 1).

- [ ] Migrations: `vehicles` (normalized unique plate, status), `audit_log`
- [ ] Shared Zod schemas for vehicle submission and review
- [ ] Endpoints: `POST/GET/PATCH /vehicles`, optional `POST /vehicles/:id/photo` (multipart, size/type limits, stored under gitignored `uploads/`)
- [ ] Plate normalization and format validation; duplicate-plate detection
- [ ] Admin endpoints: verification queue, decision (approve/reject with required reason), duplicate-check info; every decision audited
- [ ] Socket.IO base (if not yet present): authenticated handshake, `user:{id}` room, event `vehicle.reviewed`
- [ ] Push helper `sendPush()` and `POST /push/register`, feature-detected and non-blocking (see 13.7)
- [ ] Mobile: college-verification status screen
- [ ] Mobile: ID card capture screen with `expo-camera`/`expo-image-picker`; **local preview only, nothing uploaded or stored**, labelled "coming soon"
- [ ] Mobile: Become-a-rider form (react-hook-form + Zod: type, registration number, make/model, colour, seats, optional photo, declaration)
- [ ] Mobile: pending/approved/rejected status with admin reason and resubmit
- [ ] Mobile: **role switch** on Home; Rider locked with a "Verify your vehicle" prompt until a vehicle is approved
- [ ] Admin: **Verification queue** page with detail drawer, approve/reject with required reason
- [ ] Seed: demo user with an approved bike and one with a pending vehicle
- [ ] Tests: plate rules, state transitions, authorization (only admins decide), audit entries, realtime delivery
- [ ] README updated

**Owner verification steps:**
1. On the phone, switch to Rider: you are asked to verify a vehicle.
2. Submit a vehicle (and try the ID-card capture screen: nothing is uploaded).
3. In the admin console, open the queue and approve it.
4. The phone switches to Rider mode live, without restarting the app. Repeat with a rejection and a resubmit.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-3`

---

## Phase 4: Go online as a rider
**Feature:** A verified rider creates an offer along a real route, turns Accepting rides ON, and appears as an active, GPS-tracked rider that the admin can see.
**Depends on:** Phases 2 and 3. **Spec:** Sections 5 (ride_offers, route_nodes), 7.1, 7.2, 8.3, 10 (Offers), 11, 12, 13.3 (Rider), 13.5, 14 (item 3).

- [ ] Migrations: `ride_offers`, **`route_nodes`** (inverted index DDL from 7.2 incl. indexes), partial unique index for one active offer per rider
- [ ] Shared Zod schemas for offers
- [ ] Offer creation: snap → route → **densify → insert nodes in one transaction** (7.1)
- [ ] `IndexStore` interface with Postgres and in-memory implementations (parity tested)
- [ ] Endpoints: `POST /offers`, `GET /offers/active`, `PATCH /offers/:id` (basic fields), `POST /offers/:id/activate`, `POST /offers/:id/deactivate`, `POST /offers/:id/end`
- [ ] Progress tracking: `progress_seq` from location updates (windowed nearest-node search)
- [ ] Socket.IO: `offer:{id}` room, `location.update` handling with validation (accuracy, plausible speed), `admin:live` room
- [ ] Job: auto-deactivate offers with no location updates for N minutes
- [ ] `GET /admin/live` snapshot and `admin:live` events for active offers
- [ ] Mobile: rider **offer creation screen** (start default current GPS, end by search/pin, route preview, seats, depart now or within 2 hours)
- [ ] Mobile: **Accepting rides toggle** (starts foreground location reporting and keep-awake; stops on OFF); "keep the app open" notice
- [ ] Mobile: socket manager and the rider's empty "Listening for requests along your route…" screen
- [ ] Admin: **Live map** page (Leaflet + OSM) with active riders and age of last update
- [ ] Tests: index insert/remove incl. ON/OFF/end, progress window logic, one active offer per rider, socket auth and room authorization
- [ ] README updated

**Owner verification steps:**
1. As an approved rider on a real phone, create an offer along a real road and see the route preview.
2. Turn Accepting rides ON and move (walk/drive): the admin live map shows the rider following your real GPS.
3. Turn it OFF: the rider disappears from the admin map.
4. Check the database: the offer's `route_nodes` are about 50 m apart along the route.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-4`

---

## Phase 5: Request a ride and get matched
**Feature:** A passenger requests a ride, the real matching engine recommends it to suitable riders, a rider accepts, and the passenger sees the match.
**Depends on:** Phase 4. **Spec:** Sections 5 (ride_requests, proposals, rides), 7.3 to 7.13 (plan WALK only), 9 (single-passenger estimate), 10 (Requests, Proposals), 11, 12, 13.3 (Passenger, Rider).

- [ ] Migrations: `ride_requests`, `proposals`, `rides`; partial unique index for one active request/ride per passenger
- [ ] Shared Zod schemas for requests, proposals, preferences
- [ ] Fare estimate endpoint `POST /requests/estimate` (fuel cost ÷ 2, bike/car/any range) with the pure fare function in `packages/shared`
- [ ] Engine stage C: search areas (bounding box → cells → exact refinement)
- [ ] Engine stage D: pre-filters (state, seats, users, vehicle type, gender/rating/department filters, departure margin)
- [ ] Engine stage E: intersection (`S_S`, `S_D` for the same offer)
- [ ] Engine stage F: closest nodes, direction check, relaxed pairs option, minimum shared distance, progress filtering
- [ ] Engine stage G (plan WALK): seats, walking limits, time margin; reason codes for every rejection
- [ ] Engine stage H: ranking by average distance with tie-breaks; reason trace stored on the proposal and logged
- [ ] Dispatch: top K proposals, decision deadlines, cascade, widening schedule (radius and margin), request window
- [ ] Reverse matching when an offer becomes active, when seats free up, and on a periodic tick
- [ ] **Atomic claim** transaction (7.11) on accept; withdraw other proposals; create the ride
- [ ] Endpoints: `POST /requests`, `GET /requests/active`, `POST /requests/:id/cancel`, `POST /requests/:id/widen`, `GET /offers/:id/proposals`, `GET /proposals/:id`, `POST /proposals/:id/accept`, `POST /proposals/:id/reject`
- [ ] Jobs: proposal timeout, request expiry/widening, reverse-match tick
- [ ] Socket events: `proposal.created|withdrawn|expired`, `request.status|accepted|expired`
- [ ] Mobile (passenger): Request screen (pins with snap, search, Bike/Car/Any, female-rider-only per policy, same department, max walk, min rider rating), fare estimate, submit
- [ ] Mobile (passenger): Searching screen with server-authoritative countdown and live status text, cancel
- [ ] Mobile (passenger): Match found screen (rider, rating, vehicle, plate, ETA, pickup point incl. walking line, fare estimate)
- [ ] Mobile (rider): live ranked **Recommendations list** with decision countdown, **"Why this match?"** panel, Accept/Reject
- [ ] Admin: live map shows open requests; read-only rides list
- [ ] Tests: full engine suite (worked example 7.13, wrong direction, no overlap, seats, time boundaries, progress filter, tie-breaks, widening), atomic-claim concurrency, state machines, realtime sequence
- [ ] README updated (engine overview)

**Owner verification steps (two real phones):**
1. Rider phone: Accepting rides ON on a real route.
2. Passenger phone: request a ride with pickup/drop near that route; the countdown runs.
3. The rider phone shows a recommendation; open **Why this match?** and compare the numbers with the server log trace.
4. Request in the opposite direction, request far off the route, and request with no seats free: none of them is recommended and the trace shows the right reason codes.
5. Accept: the passenger phone shows the match with plate and ETA. Also test reject, timeout, and passenger cancel.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-5`

---

## Phase 6: Complete a ride
**Feature:** From acceptance to drop-off: navigate to pickup, start with OTP, live tracking for both, completion, final fare.
**Depends on:** Phase 5. **Spec:** Sections 5 (ride_stops, location_points), 8.1 to 8.3, 9 (single passenger), 10 (Rides), 11, 12, 13.3, 14.

- [ ] Migrations: `ride_stops`, `location_points`
- [ ] Ride state machine (`ACCEPTED → ARRIVED → IN_PROGRESS → COMPLETED`; cancellations with who/why), illegal moves rejected with 409
- [ ] OTP: generated at acceptance, visible only to the passenger, 5 attempts then lockout
- [ ] Endpoints: `GET /rides/active`, `GET /rides/:id`, `POST /rides/:id/arrived`, `POST /rides/:id/start`, `POST /rides/:id/complete`, `POST /rides/:id/cancel`
- [ ] Tracking pipeline: validation, storage, ETA from stored route, broadcast to `ride:{id}` and `admin:live`; privacy rules from 8.3
- [ ] Final fare at completion (pure function, single passenger: fuel cost ÷ 2, rounded up)
- [ ] Job: delete location points older than 7 days
- [ ] Mobile (rider): navigate-to-pickup map with ETA and **"Open in Google Maps"** link, "I've arrived", OTP entry, in-ride screen, Complete
- [ ] Mobile (passenger): live tracking map with the rider moving, ETA, OTP display, cancel before pickup, ride-complete screen with fare breakdown and "Pay your rider directly"
- [ ] Mobile: resume the active request/offer/ride after the app restarts
- [ ] Admin: live map shows rides in progress; ride timeline view
- [ ] Tests: transitions, OTP attempts/lockout, fare cases, tracking validation, realtime event order, cancellation paths
- [ ] README updated

**Owner verification steps (two real phones):**
1. Complete the Phase 5 match, then drive/walk the rider to the pickup; the passenger sees the rider approach on a real map.
2. Rider taps "I've arrived", enters the passenger's OTP: ride starts. A wrong OTP is refused.
3. Ride to the drop point; rider completes; both see the fare (= fuel cost ÷ 2).
4. Kill and reopen both apps mid-ride: state resumes.
5. Admin timeline reproduces the ride.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-6`

---

## Phase 7: Safety: SOS and live monitoring
**Feature:** Either user can raise an SOS during a ride; admins see it instantly and handle it.
**Depends on:** Phase 6. **Spec:** Sections 5 (incidents), 8.4, 10 (Safety), 11, 14 (items 3-4).

- [ ] Migration: `incidents`
- [ ] `POST /sos` (and socket path) with last location and ride context; `GET /sos/:id`; idempotent on double press
- [ ] Notify the other party and emit `sos.created|updated` to `admin:live`
- [ ] Admin endpoints: list, acknowledge, resolve with notes
- [ ] Mobile: SOS button on passenger and rider ride screens (confirm step), confirmation screen with status, "Call emergency" dialer button (`EMERGENCY_NUMBER`)
- [ ] Mobile: other party sees the SOS notice
- [ ] Admin: Incidents page and a flashing SOS marker on the live map with ride link
- [ ] Tests: creation and authorization, delivery to `admin:live`, state transitions, double press
- [ ] README updated

**Owner verification steps:**
1. During a real ride, press SOS on the passenger phone and confirm.
2. The admin console shows the incident and a flashing marker within seconds, at the correct location.
3. Acknowledge and resolve it with notes; the phone reflects the status.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-7`

---

## Phase 8: Ratings, wallet and history
**Feature:** After a ride both people rate each other; users see Total Spent, past rides and receipts.
**Depends on:** Phase 6. **Spec:** Sections 5 (ratings), 8.5, 9, 10 (Wallet/history), 13.3 (item 6).

- [ ] Migration: `ratings`
- [ ] `POST /rides/:id/rating` (one rating per party; stars, optional tags/comment); smoothed `rating_avg`
- [ ] Ratings feed ranking tie-breaks and the minimum-rating filter in the engine
- [ ] `GET /wallet` (Total Spent as passenger; cost recovered as rider), `GET /history?role=`, `GET /rides/:id/receipt`
- [ ] Mobile: rating screens (passenger and rider)
- [ ] Mobile: Wallet & history tab (Total Spent, ride list, receipt with the fuel-cost split and "payments happen outside the app" note)
- [ ] Admin: user profile shows ratings and ride history
- [ ] Tests: rating math, one-rating rule, totals, receipt consistency with the fare function, pagination
- [ ] README updated

**Owner verification steps:**
1. After a real ride, both phones submit ratings.
2. Wallet tab shows Total Spent equal to the sum of receipts; open a receipt.
3. A controlled engine test shows a higher rating winning a tie.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-8`

---

## Phase 9: Detours and shared cars
**Feature:** Riders set a max detour; the rider can drive to the passenger's point; cars carry several passengers with a fair multi-leg fuel split.
**Depends on:** Phases 5 and 6. **Spec:** Sections 7.7 (plan DRIVE), 7.12, 9 (multi-leg), 10 (Offers PATCH), 13.3 (Rider).

- [ ] Engine plan DRIVE: lower-bound pre-check, one routing call per survivor, caching, detour formula, plan choice by `walk + detourWeight × detour`
- [ ] Reason codes `DETOUR_TOO_LARGE` and `WALK_TOO_FAR`
- [ ] `ride_stops` ordered by route `seq`; **route re-planning and re-indexing** after a DRIVE acceptance (no stale nodes, progress preserved)
- [ ] Cumulative detour cap for multi-passenger offers
- [ ] Multi-leg fare `fuel_cost(leg) / (on-board + 1)` at estimate and completion
- [ ] `PATCH /offers/:id` for seats and detour
- [ ] Mobile (rider): **max-detour slider** (0-3 km, default 1 km) and car seat selection on the offer screen; ordered stop list and next stop in the in-ride screen; cards show detour and plan
- [ ] Mobile (passenger): match screen explains the plan ("Rider will pick you up at your pin" vs "Walk 120 m to the pickup point"); updated fare when another passenger joins
- [ ] Admin: ride timeline shows stops and legs
- [ ] Tests: detour formula (fake and real routing fixtures), plan choice, cumulative cap, stop ordering, re-index correctness, fare cases (two overlapping, two sequential, partial overlap, early drop)
- [ ] README updated

**Owner verification steps:**
1. Car offer with 2+ seats and a 1 km detour limit; two passengers request from real points.
2. The second passenger's DRIVE-plan match changes the rider's route; both fares equal the correct per-leg shares.
3. A request needing more than the detour limit is not recommended (`DETOUR_TOO_LARGE` in the trace).

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-9`

---

## Phase 10: Support and user control
**Feature:** Users can contact support about a ride; admins can manage accounts.
**Depends on:** Phases 1 and 3. **Spec:** Sections 5 (tickets, audit_log, config), 10 (Support, Admin), 14 (items 2, 5, 6).

- [ ] Migrations: `tickets`, `ticket_messages`, `config` (with defaults from 7.10 and Section 9)
- [ ] Ticket endpoints (user and admin), live updates over sockets
- [ ] Admin user actions: suspend, restore, ban (confirmation), force re-verify, each with required reason and audit entry
- [ ] Suspension takes effect immediately: active offers withdrawn, API returns 403, `account.updated` emitted
- [ ] Config endpoints with validation and versioning; audit-log search
- [ ] Mobile: Help screen (create ticket from a ride or profile, thread view, live replies)
- [ ] Mobile: blocking screens for suspended/banned/needs-reverify states with reason and re-verify flow
- [ ] Admin: Support inbox, ride timeline link from tickets, user control actions, Config editor, Audit log viewer
- [ ] Tests: authorization and audit, suspension side effects, force-reverify flow, config validation
- [ ] README updated

**Owner verification steps:**
1. File a ticket from the phone about a past ride; reply from the admin console; the phone updates live.
2. Suspend a rider who has an active offer: the offer disappears from matching and the app blocks immediately.
3. Restore the user and force re-verification; confirm the flow.
4. Change a config value and see it take effect; check the audit log.

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-10`

---

## Phase 11: Hardening and real-device acceptance
**Feature:** Everything works together reliably and can be set up from scratch.
**Depends on:** all previous phases. **Spec:** Sections 7.14, 13.9, 15, 17.

- [ ] Error, empty and offline states on every screen; connection banner
- [ ] Reconnect handling: rehydrate from REST and rejoin rooms; resume of active ride/offer/request after restart
- [ ] Accessibility pass (touch targets, labels)
- [ ] Security review: rate limits, authorization on every route, no secrets in repo, dependency audit
- [ ] Test-only engine benchmark (7.14) with results recorded in the README
- [ ] README complete: setup from scratch, routing data for the college's city, running on phones, test commands, algorithm overview, configuration reference, limitations (Section 17)
- [ ] Replace the temporary OSM tile workaround (D1)
- [ ] Final `lint`, `typecheck` and full test run green on a clean checkout

**Real-device acceptance checklist.** Two real phones in Expo Go plus the admin console on the laptop. The **owner ticks each line** after seeing it work:

- [ ] 1. Both users sign up with college emails (OTP from console) and add phones (OTP from console)
- [ ] 2. Rider submits a vehicle; admin approves; the rider's phone updates live
- [ ] 3. Rider creates an offer along a real road route, sees the route preview, sets seats and max detour, turns Accepting rides ON
- [ ] 4. Passenger drops pins (snap to roads) or searches a place name, sees the fuel-cost estimate, sends the request; countdown runs
- [ ] 5. Rider's phone shows the engine-produced recommendation with a correct "Why this match?" panel; numbers agree with the server log trace
- [ ] 6. Rider accepts; passenger sees rider, plate, ETA, OTP; the rider's marker moves from real GPS
- [ ] 7. Rider enters the OTP and completes; fare = fuel cost ÷ (people on board + rider); both rate; history and Total Spent update
- [ ] 8. Opposite-direction, over-detour and no-seat requests are not recommended and the trace shows the correct reason codes
- [ ] 9. SOS from the passenger appears immediately on the admin live map and incident list
- [ ] 10. Killing and reopening the app resumes the active ride/offer/request
- [ ] 11. Admin suspends the rider; their offer is deactivated and further actions are refused
- [ ] 12. A person following the README on a clean machine reaches a working system

**Gate**
- [ ] Built
- [ ] Checks pass
- [ ] Owner verified: _(confirmation + date)_
- [ ] Committed and tagged `phase-11`