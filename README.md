# Campus Pool

Campus Pool is a ride-pooling system for one engineering college: an Expo (React Native) app for
passengers and riders, a Node.js backend that runs the matching engine, and a small admin web
console. It is built to run on a laptop and be used from **real phones with real GPS on real road
maps**.

The matching engine follows Schreieck et al. (2016), *A Matching Algorithm for Dynamic Ridesharing*:
offers are densified into route nodes, stored in an inverted index, and requests are matched by node
intersection, closest nodes, direction, matching conditions and ranking. The full specification is
in [`APP.md`](./APP.md); progress is tracked in [`TASKS.md`](./TASKS.md).

## Current status: Phase 0 (walking skeleton)

This phase gives you a working skeleton:

- npm-workspaces monorepo (`apps/api`, `apps/admin`, `apps/mobile`, `packages/shared`).
- Fastify API with pino logs and request ids; `GET /health` reports the real API, PostGIS and OSRM
  status.
- PostgreSQL 16 + PostGIS and OSRM in Docker.
- Expo app showing an OpenStreetMap map, your **real GPS position**, and a status chip fed by
  `GET /health`.
- Admin console shell at `/admin` with the same live health checks.
- Shared pure helpers for haversine distance, local projection, cell keys and bounding-box → cell
  ranges, with unit tests.

Later phases add authentication, place search, vehicles, offers, the matching engine, rides, SOS,
ratings, support and hardening. No future screen or control is shown before it works.

The original zero-dependency HTML prototype (`index.html`, `app.html`, `demo.html`, `css/`, `js/`)
is kept in the repository as the design reference for APP.md 13.1.

## Requirements

- Node.js **20.19+** (Node 24 works) and npm.
- Docker with the Compose plugin.
- A phone with **Expo Go** (Android or iOS) on the same Wi-Fi as the laptop.
- Free local data only: no paid APIs, no cloud services.

## Setup from scratch

```bash
git clone <this repository>
cd pooling-demo
npm install
npm run gen:secrets   # writes a gitignored .env with random secrets
```

Edit `.env` before continuing:

| Variable | What to put |
|---|---|
| `ALLOWED_EMAIL_DOMAINS` | Your college email domain(s), comma-separated |
| `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD` | The admin account to create in Phase 1 (`gen:secrets` makes a random password and prints it) |
| `CAMPUS_CENTER_LAT`, `CAMPUS_CENTER_LNG` | Your college's coordinates (used by the cell projection and the OSRM health check) |
| `OSM_EXTRACT_URL` | URL or absolute local path of an `.osm.pbf` or `.osm` extract covering your city |
| `SERVICE_BBOX` | Optional `minLng,minLat,maxLng,maxLat` box to cut the extract down |
| `EXPO_PUBLIC_API_URL` | `http://<laptop-LAN-IP>:3000` (not `localhost` — the phone must reach the laptop) |

Then:

```bash
npm run db:up            # PostGIS + OSRM containers
npm run db:migrate       # enables PostGIS
npm run routing:prepare  # downloads the extract and prepares OSRM (car, optional foot)
npm run db:seed          # Phase 0: checks the database connection
```

Start the API and the admin console:

```bash
npm run dev:api          # http://localhost:3000
npm run build:admin      # builds apps/admin/dist, served at http://localhost:3000/admin/
npm run dev:admin        # optional Vite dev server at http://localhost:5173/admin/
```

Start the mobile app:

```bash
npm run dev:mobile       # scan the QR code with Expo Go
```

Open `http://localhost:3000/health` to see the real status:

```json
{
  "status": "ok",
  "checks": { "api": "ok", "database": "ok", "routing": "ok" },
  "timestamp": "2026-12-02T00:00:00.000Z"
}
```

`status` is `degraded` when either the database or routing engine cannot answer. The mobile chip and
the admin shell show exactly this result.

### Routing data

`npm run routing:prepare` accepts either an `.osm.pbf` file or an `.osm` XML file.
`OSM_EXTRACT_URL` may be an http(s) URL, a `file://` URL, or an absolute local path
(for example a small extract you exported from [overpass-turbo](https://overpass-turbo.eu/)
and saved as `map.osm`). Geofabrik publishes free regional `.osm.pbf` extracts. Example only —
replace it with the extract that contains your college:

```dotenv
# Remote PBF
OSM_EXTRACT_URL=https://download.geofabrik.de/asia/india/karnataka-latest.osm.pbf
# Or a local export (absolute path)
# OSM_EXTRACT_URL=/absolute/path/to/map.osm
SERVICE_BBOX=77.45,12.85,77.55,12.95
```

OSM extracts are large and must stay out of git; `.gitignore` already excludes `*.osm`,
`*.osm.pbf` and `*.osm.bz2`.

A full state extract is large (hundreds of MB) and slow to prepare. Cutting a small box around the
campus is strongly recommended: install [`osmium-tool`](https://osmcode.org/osmium-tool/) so the
script can apply `SERVICE_BBOX`; otherwise it uses the full extract and warns you.

Prepared data is written to `routing/` (gitignored) and served by the `osrm` container on port 5000.
If you also set `OSRM_FOOT_URL=http://localhost:5001`, the script prepares a foot profile too; start
it with:

```bash
docker compose --profile foot up -d osrm-foot
```

OSRM health is checked with a real nearest-road query at your configured campus centre. If OSRM is
running but does not cover that point, `/health` correctly reports routing as down.

## Running on real phones

1. Laptop and phone on the **same Wi-Fi**.
2. Put the laptop's LAN address in the repo-root `.env`:
   `EXPO_PUBLIC_API_URL=http://192.168.1.23:3000` (find it with `ip addr` / `ipconfig`).
   `npm run dev:mobile` loads this file for Expo; if you start `expo start` directly from
   `apps/mobile`, copy the `EXPO_PUBLIC_*` lines into `apps/mobile/.env` instead.
3. Allow inbound TCP **3000** (API) and **8081** (Expo) through the laptop firewall. With UFW:
   `sudo ufw allow from 192.168.0.0/24 to any port 3000 proto tcp` (repeat for 8081).
4. Restart Expo after changing `.env` (`npm run dev:mobile`).
5. Scan the QR code with Expo Go.
6. Allow foreground location when the app asks. The map animates to your live GPS position.

The app runs in **Expo Go**: no development build and no native module outside Expo Go is used.

## Commands

| Command | Purpose |
|---|---|
| `npm run db:up` | Start PostGIS and OSRM containers |
| `npm run routing:prepare` | Download and prepare the OSM extract for OSRM |
| `npm run db:migrate` | Apply Prisma migrations (including PostGIS SQL) |
| `npm run db:seed` | Seed data for the current phase |
| `npm run dev:api` | Backend with hot reload |
| `npm run dev:admin` | Admin console Vite dev server |
| `npm run build:admin` | Build the admin console served at `/admin` |
| `npm run dev:mobile` | Expo dev server (open in Expo Go) |
| `npm run gen:secrets` | Write a gitignored `.env` with random secrets |
| `npm run lint` | ESLint over the monorepo |
| `npm run typecheck` | TypeScript in every workspace |
| `npm test` | Vitest suites (shared geo helpers, API health/env) |

## Repository layout

```
apps/api        Fastify backend (TypeScript, ESM), Prisma, health checks
apps/admin      Vite + React admin console, built to /admin
apps/mobile     Expo app (Expo Router, react-native-maps, expo-location)
packages/shared Pure Zod schemas and geo helpers used everywhere
scripts         gen-secrets, routing preparation
docker-compose  PostGIS 16 + OSRM (optional foot profile)
```

## Dependencies added beyond the core stack

| Dependency | Why |
|---|---|
| `@fastify/cors` | Origin allowlist for the admin and Expo web clients |
| `@fastify/static` | Serve the built admin console at `/admin` |
| `@prisma/client`, `prisma` | Database access and migrations |
| `dotenv` | Load the repo-root `.env` in the API and scripts |
| `zod` | Shared request/response validation (geo/health now, auth later) |
| `@tanstack/react-query` | Server state and polling for the health chip |
| `react-native-maps`, `expo-location` | Real OSM map and foreground GPS |
| `expo-file-system` | Cache background map tiles locally (temporary tile workaround, D1) |
| `expo-router` runtime packages (`expo-constants`, `expo-linking`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`) | Navigation runtime, pinned by `npx expo install` for Expo Go |
| `typescript-eslint`, `eslint-config-prettier` | One lint/format setup at the repo root |

Versions are pinned. Expo packages are aligned with Expo SDK 58 so the app stays in Expo Go.

## Honest limitations (Phase 0)

- Public OSM tiles are fetched through a 7-day app cache and are for development and small demos
  only (about 3-5 phones), not a real student pilot. Public OSM/Nominatim usage policies apply;
  replace the tile source before a pilot (D1 in `TASKS.md`). `EXPO_PUBLIC_TILE_URL` keeps the
  raster source switchable.
- ETAs will use free-flow road speeds; there is no live traffic.
- Phone and email OTP (from Phase 1) are development-grade: codes appear in the server console /
  Ethereal, not by real SMS.
- No real payments are moved; fares are recorded only (from Phase 5/6).
- Background location and Android remote push are limited in Expo Go; foreground + keep-awake is
  the fallback. Push is never required for a flow.
- The HTML prototype files remain for design reference and are not part of the running system.

## Troubleshooting

| Symptom | Fix |
|---|---|
| App says `Server: not configured` | `EXPO_PUBLIC_API_URL` is missing in `.env`, or Expo was not restarted |
| App says `Server: unreachable` | Check `npm run dev:api`, the port, and that the phone is on the same Wi-Fi. Allow TCP 3000 (and 8081 for Expo) through the host firewall; with UFW: `sudo ufw allow from 192.168.0.0/24 to any port 3000 proto tcp` |
| Map is blank | Check the phone's internet access to `tile.openstreetmap.org`; `EXPO_PUBLIC_TILE_URL` must keep `{z}/{x}/{y}` |
| `Routing: down` | `docker compose ps`, then `docker compose logs osrm`; run `npm run routing:prepare` if `routing/data.osrm` is missing; check `CAMPUS_CENTER_*` is inside the extract |
| Location dot missing | Allow location in the app, enable phone GPS, step outdoors; the app shows accuracy and an actionable error |
| `Invalid environment` on API start | Follow the listed variable names; run `npm run gen:secrets` and edit the placeholders |
| PostGIS error on migrate | `npm run db:up` first and wait for the database health check |

The HTML prototype at the repository root is not needed to run Campus Pool.
