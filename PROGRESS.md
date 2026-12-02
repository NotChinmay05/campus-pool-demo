# Progress

Last updated: 2026-12-02

## Status

The ten slices in `TECH.md` §13 are implemented. The server, shared package,
admin console and Expo mobile app typecheck; the Vitest suite passes; the
admin console builds; and the Android JS bundle exports successfully.

```
npm run typecheck   # shared, server, admin, mobile
npm test            # 19 tests in 2 files
npm run lint        # 0 errors (warnings only)
```

## Done

### Infrastructure and shared contracts

- npm-workspaces monorepo with strict TypeScript, ESLint and Prettier.
- Docker Compose: Postgres 16 + PostGIS 3.4, optional OSRM car/foot services.
- Prisma schema and migrations, including PostGIS geography columns, sync
  triggers and GIST indexes. Money is stored in integer paise.
- Shared Zod schemas and types for auth, verification, places, offers,
  proposals, requests, rides, safety, wallet, admin, config and audit.
- Shared fare math and request/offer/ride state-machine helpers.

### Server

- Fastify app with `/v1` routes, health endpoints, request IDs, consistent
  error envelopes, auth/role guards, rate limiting and upload handling.
- Auth: signup via email OTP → phone OTP, returning-user sign-in via phone OTP,
  then access JWT + rotating opaque refresh tokens. OTP `dev_code` is returned
  only in development.
- Profile, emergency contacts, consents, saved places and vehicles.
- Verification: ID/licence/RC/insurance uploads, college registry cross-check,
  admin queue, decisions, audit trail and live status events.
- Places: campus search, Nominatim proxy, reverse geocode, pickup points,
  service-area validation and route preview.
- OSRM client with deterministic straight-line fallback when OSRM is offline.
- Offers: create, route preview, node generation, activate/deactivate, seat
  accounting, rider location updates and recommendation list.
- Matching engine from `APP.md` §9: route node generation, inverted node index,
  bbox + exact radius, closest pickup/drop nodes, direction check, detour and
  time-margin checks, ranking with human-readable reasons, and a debug explain
  endpoint.
- Dispatcher: proposal fan-out, timers, widening/adaptive radius, reverse
  matching, OSRM walk/detour refinement and cascade handling.
- Atomic seat claim in a transaction with an accept-race integration test.
- Rides: pickup pending, arrived, OTP start, live location, ETA/deviation,
  shared live link, in-ride chat, complete, end-early, cancel, receipt, rating.
- Wallet: double-entry ledger, simulated top-ups, ride settlement, refunds,
  holds and balance reconciliation.
- Safety: SOS, incidents, long-stop/deviation check-ins and admin notifications.
- Admin API: login (+ optional MFA challenge), verification queue/case/decision,
  live map, incidents, config, audit log, pickup points, reports/finance,
  debug state and index rebuild.
- Seed data: admin, six demo students (three riders with approved vehicles),
  campus places, pickup points, college registry, config and wallets.
- Demo scripts: `seed-demo.ts`, `simulate-rider.ts`, `simulate-passenger.ts`
  and a shared HTTP client, all exercising the real API.

### Mobile

- Expo Go app with Expo Router, secure token storage and refresh rotation.
- Auth flow with dev OTP display, role-mode persistence and deep-link scheme.
- Passenger: request with pickup/drop search, saved places, preferences, live
  searching/proposals, ride tracking, OTP display, chat, SOS and rating.
- Rider: verification, vehicle setup, offer creation, activation, live location
  streaming, ranked recommendations and seat acceptance.
- Shared ride screen with map, ETA, OTP entry, chat, SOS, share link, cancel,
  complete and receipt.
- Tabs for home, rides, wallet and profile; wallet top-ups and ledger history.
- OSM `UrlTile` map with attribution and explicit `DEMO-STUB` copy for simulated
  telephony, OCR/liveness and payments.

### Admin console

- Vite + React 19 + Tailwind console with JWT auth and Socket.IO live updates.
- Login, verification queue and case decisions, live map, incidents, config
  editor and audit log. Production build passes.

### Documentation and tooling

- `README.md` quick start, `docs/DEMO.md` walkthrough, `AGENTS.md` conventions
  and this progress file.
- OSRM prepare/check scripts and notes under `infra/osrm/`.

## Stubbed / simulated

Search for `DEMO-STUB` and `TODO(config)` in the repository. In short:

- Email and SMS delivery are not integrated; OTP codes appear in-app and in the
  server log when `OTP_DEV_MODE=true`.
- Document OCR, face match and liveness are simulated; documents are uploaded
  and shown to admin reviewers.
- Masked calling is a stub; in-ride text chat is real over Socket.IO.
- Push notifications are not configured; notifications are persisted and
  delivered over sockets in the foreground.
- Wallet top-ups, fare settlement and refunds are simulated double-entry ledger
  entries. No payment gateway, payout or real money.
- Recurring rides, multi-passenger insertion beyond the implemented seat flow,
  fraud detection, reputation scoring beyond a simple average, real retention
  jobs, multi-language and cash payments are out of scope.
- Nomintim usage must respect the public usage policy; a self-hosted instance
  can be configured with `NOMINATIM_URL`.
- Campus name, anchor `12.9141, 77.6101`, email domain and policy values are
  placeholders (`TODO(config)`).

## Known issues / notes

- OSRM requires a one-time data download/processing (`npm run osrm:prepare`);
  without it the server uses a deterministic straight-line fallback. The UI
  labels the fallback source.
- Physical phones must point `EXPO_PUBLIC_API_URL` at the laptop LAN IP and be
  on the same network. `localhost` only works for simulators.
- The in-memory matching index rebuilds on server restart and is rebuilt when
  offers change. `/v1/debug/state` exposes index contents for verification.
- Expo Go is required for the mobile demo because a development build was not
  produced. All native modules used are bundled in Expo Go SDK 58.
- Some source files still have unused imports reported as ESLint warnings; they
  do not affect typecheck, tests or the bundle.
- There is no git repository initialised in this workspace, so no commit history
  exists yet.
