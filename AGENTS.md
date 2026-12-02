# AGENTS.md

Conventions for anyone (human or AI) changing this repository.

## Project shape

- npm-workspaces monorepo: `apps/server`, `apps/mobile`, `apps/admin`, `packages/shared`.
- `packages/shared` owns Zod schemas, inferred types, constants, fare math and the
  request/offer/ride state-machine helpers. Import from `@campus-pool/shared`; never
  duplicate a contract in an app.
- `apps/server` is Fastify 5 + Prisma/PostGIS + Socket.IO. It speaks the JSON API
  under `/v1`. Matching lives in `src/matching`.
- `apps/mobile` is an Expo Router app that must run in Expo Go. It uses
  `react-native-maps` with the OpenStreetMap `UrlTile` overlay.
- `apps/admin` is a Vite + React console served on port `5173`.

## Rules

- **TypeScript strict mode everywhere.** Avoid `any`; if it is unavoidable, add a
  comment explaining why.
- **Pure algorithms.** Keep DB/network access out of `matching/*` except
  `dispatcher.ts` and the injected OSRM adapters. Pure functions must be unit
  testable.
- **Validate all external input with Zod.** Never trust client-sent fares,
  distances, seats, states or identities. Recompute on the server.
- **Server time is authoritative.** Timestamps are UTC ISO 8601. Distances are
  metres. Money is integer paise.
- **State machines.** Every request/offer/ride transition goes through the helpers
  in `@campus-pool/shared`; illegal transitions must throw.
- **Ledger only.** Every money movement goes through `apps/server/src/services/ledger.ts`.
- **Audit admin actions.** Every admin mutation writes an `AuditLog` row.
- **Free and local.** No paid services, API keys, Redis, Kafka, GraphQL,
  Kubernetes or hard-coded matches. OSM/OSRM/Nominatim must stay self-hosted or
  within their free usage policies.
- **Mark shortcuts.** Anything not really implemented gets a `// DEMO-STUB`
  comment (or `DEMO-STUB:` in UI copy) and an entry in `PROGRESS.md`.
- **Config placeholders.** Any value that needs a real campus decision is marked
  `TODO(config)`.
- **After each change run:** `npm run typecheck`, `npm test`, `npm run lint`.
  Fix failures before moving on.
- Prefer small, focused changes with conventional commit messages once the repo is
  under version control.

## Useful commands

```bash
npm install
docker compose up -d db          # Postgres + PostGIS
npm run db:migrate               # apply migrations + generate client
npm run db:seed                  # admin, demo people, registry, config
npm run dev:server               # http://localhost:4000
npm run dev:mobile               # Expo dev server
npm run dev:admin                # http://localhost:5173
npm test                         # matching + accept-race tests
npm run typecheck
npm run lint
```

OSRM is optional during development (a deterministic straight-line fallback is
used), but the full demo should run it:

```bash
npm run osrm:prepare
docker compose --profile osrm up -d osrm-car osrm-foot
npm run osrm:check
```

## Conventions by area

- Server modules: register routes in `src/modules/<name>/routes.ts`, keep
  serialization in `serializer.ts`/`service.ts`, and reuse `services/errors.ts`.
- Socket.IO rooms are named `user/{id}`, `ride/{id}`, `offer/{id}` and
  `admin:queue`. Event names are dot-separated (`ride.state_changed`).
- Mobile screens live under `apps/mobile/app`; shared UI primitives live in
  `components/ui.tsx`. Use `lib/endpoints.ts` for typed API calls.
- Admin pages live under `apps/admin/src/pages`; API access goes through
  `src/lib/api.ts`.

## Demo data

- Campus anchor: `12.9141, 77.6101` (placeholder near Bengaluru, `TODO(config)`).
- College email domain: `college.edu`. College name: Demo Institute of Technology.
- Admin: `admin@college.edu` / `CampusPool@123`.
- Demo students: `meera@`, `arjun@`, `priya@` (riders) and `kabir@`, `sana@`,
  `rohan@` (passengers), all `@college.edu`, phones `+919000000101`…`106`.
- Signup is email OTP → phone OTP; returning users sign in with phone OTP.
  With `OTP_DEV_MODE=true` the API returns `dev_code` and the server logs it.
