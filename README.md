# Campus Pool

A verified campus ride-pooling demo: Fastify + Postgres/PostGIS + OSRM server,
an Expo React Native app, and a React admin console. Everything is free and
local — no paid APIs, map keys, Redis or cloud services.

> This repository is a demonstration build. Placeholder campus values are marked
> `TODO(config)` and simulated integrations are marked `DEMO-STUB`. Do not use it
> with real identity documents or real money.

## Stack

| Area    | Technology                                                                 |
| ------- | -------------------------------------------------------------------------- |
| Server  | Fastify 5, Prisma 6, PostgreSQL 16 + PostGIS, Socket.IO, OSRM, node-cron     |
| Shared  | TypeScript, Zod schemas/types, fare math, state-machine helpers             |
| Mobile  | Expo SDK 58 / React Native, Expo Router, `react-native-maps` with OSM tiles |
| Admin   | Vite, React 19, Tailwind, Leaflet, TanStack Query, Socket.IO                |
| Tests   | Vitest (matching engine + concurrent accept race)                           |

## Quick start

Requirements: Node.js 20+, npm, Docker, and (optionally) Expo Go on a phone.

```bash
npm install
cp .env.example .env             # adjust secrets / campus if needed
docker compose up -d db          # Postgres + PostGIS on localhost:5432
npm run db:migrate               # apply migrations + generate Prisma client
npm run db:seed                  # admin, demo students, registry, config
npm run dev:server               # http://localhost:4000
```

In separate terminals:

```bash
npm run dev:admin                # http://localhost:5173
npm run dev:mobile               # Expo dev server; scan the QR with Expo Go
```

Health check: `curl http://localhost:4000/v1/health`.

### OSRM (recommended for demos)

The server falls back to deterministic straight-line geometry when OSRM is not
reachable. For road-following routes and realistic walk/detour estimates:

```bash
npm run osrm:prepare
docker compose --profile osrm up -d osrm-car osrm-foot
npm run osrm:check
```

See `infra/osrm/README.md` for details. Downloaded OSM data is git-ignored.

### Phones and networking

`apps/mobile/.env` defaults to `http://localhost:4000`, which works for the iOS
simulator and web. For a physical phone set `EXPO_PUBLIC_API_URL` to your
laptop's LAN IP, for example `http://192.168.1.10:4000`, and restart Expo. The
Android emulator can use `http://10.0.2.2:4000`.

## Demo accounts

The seeded admin password is `CampusPool@123`; override it with
`SEED_ADMIN_PASSWORD`. New students sign up with a college email OTP followed
by a phone OTP; returning students sign in with a phone OTP. With
`OTP_DEV_MODE=true` the code is displayed in the app and server logs.

| Role      | Email               | Phone          |
| --------- | ------------------- | -------------- |
| Rider     | meera@college.edu   | +919000000101  |
| Rider     | arjun@college.edu   | +919000000102  |
| Rider     | priya@college.edu   | +919000000103  |
| Passenger | kabir@college.edu   | +919000000104  |
| Passenger | sana@college.edu    | +919000000105  |
| Passenger | rohan@college.edu   | +919000000106  |

Admin console: `admin@college.edu` / `CampusPool@123`.

## Project layout

```
apps/
  server/    Fastify API, Prisma schema/migrations, matching engine, demo scripts
  mobile/    Expo Router app (passenger, rider, verification, wallet, safety)
  admin/     Vite admin console (verification, live map, incidents, config, audit)
packages/
  shared/    Zod contracts, constants, fare math, state machines
data/        campus places, college registry, demo GPS routes
infra/osrm/  OSRM prepare/check scripts and notes
docs/DEMO.md Step-by-step demo script and verification checklist
AGENTS.md    Engineering conventions
PROGRESS.md  What is done, what is stubbed, known issues
```

## Verification

```bash
npm run typecheck
npm test
npm run lint
```

The test suite covers node generation, matching conditions/ranking/reasons and
the concurrent atomic seat-claim race. See `docs/DEMO.md` for the full two-phone
plus admin walkthrough.
