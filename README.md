# Campus Pool

Campus Pool is a ride-pooling system for one engineering college: an Expo (React Native) app for
passengers and riders, a Node.js backend that runs the matching engine, and a small admin web
console. It is built to run on a laptop and be used from **real phones with real GPS on real road
maps**.

The matching engine follows Schreieck et al. (2016), *A Matching Algorithm for Dynamic Ridesharing*:
offers are densified into route nodes, stored in an inverted index, and requests are matched by node
intersection, closest nodes, direction, matching conditions and ranking. The full specification is
in [`APP.md`](./APP.md); progress is tracked in [`TASKS.md`](./TASKS.md).

## Current status: Phase 2 (places and route preview)

Phase 0 gave you the working skeleton; Phase 1 adds accounts; Phase 2 adds finding places and
previewing real road routes:

- npm-workspaces monorepo (`apps/api`, `apps/admin`, `apps/mobile`, `packages/shared`).
- Fastify API with pino logs and request ids; `GET /health` reports the real API, PostGIS and OSRM
  status.
- PostgreSQL 16 + PostGIS and OSRM in Docker.
- Expo app showing an OpenStreetMap map, your **real GPS position**, and a status chip fed by
  `GET /health`.
- **Sign in with a college email OTP, add a phone number with an OTP, stay signed in across
  restarts, and edit your profile.**
- **Admin console login with a read-only list of verified users.**
- **Search campus places and nearby landmarks, tap/long-press the map to snap a pin to the nearest
  road, save places, and preview a real OSRM road route with distance and ETA.**
- Shared Zod contracts for auth/profile/places/routes, pure geo helpers and route densification,
  with unit tests.

Later phases add vehicles, offers, the matching engine, rides, SOS, ratings, support and hardening.
No future screen or control is shown before it works.

## Signing in (Phase 1)

1. Enter a college email address (it must end with one of `ALLOWED_EMAIL_DOMAINS`).
2. The API creates a six-digit code, valid for 10 minutes with five attempts and a 30-second resend
   cooldown. In development the code is printed in the **API console** as
   `[auth] Email OTP for you@your-college.edu: 123456`. Set `DEV_OTP_ECHO=true` to also return the
   code in the JSON response (useful for automated tests only).
3. Verify the email code, then add a phone number. There is no SMS provider, so the phone code is
   also printed in the API console as `[auth] Phone OTP for +91…: 123456`. The phone screen shows a
   "development mode" notice.
4. After both verifications the app stores the session in `expo-secure-store`. Access tokens last
   15 minutes; the app silently refreshes them with a rotated refresh token, so closing and
   reopening the app keeps you signed in.
5. The profile screen can change your name, gender (optional) and department.

The admin console (`/admin`) uses the seeded administrator from `ADMIN_SEED_EMAIL` /
`ADMIN_SEED_PASSWORD`. Admin tokens carry a separate audience and last 8 hours; student tokens
cannot open admin routes. The users table is read-only and never returns passwords or refresh
tokens.

Seeded accounts: the test admin plus two demo students on the first allowed domain,
`demo.passenger@<domain>` and `demo.rider@<domain>`. Seeds contain no offers, requests, rides,
ratings or location points.

The original zero-dependency HTML prototype (`index.html`, `app.html`, `demo.html`, `css/`, `js/`)
is kept in the repository as the design reference for APP.md 13.1.

## Finding places and previewing a route (Phase 2)

On the Home screen, tap **Where to?** to search. The query waits for **600 ms** after typing and
needs at least **3 characters**. Seeded campus places are searched first; if none match, the API
asks Nominatim and shows nearby landmarks. Distances are measured from your live GPS position when
one is available.

- **Drop a pin:** tap or long-press the map. The API snaps the point to the nearest road with OSRM
  `nearest` and reverse-geocodes the snapped point for a readable label. If the public geocoder is
  unavailable, the snapped road name or coordinates are still shown.
- **Save places:** up to 10 saved places appear as chips. Use **+ Save “…”**, **Edit** to rename or
  delete, and tap a chip to use it as the destination. Saving rewrites the complete list through
  `PUT /v1/me/saved-places`; the server regenerates the ids.
- **Preview a route:** choose a destination and tap **Preview route**. A separate screen calls
  `POST /v1/routes/preview`, draws the OSRM polyline on the OSM map, and shows real road distance and
  a free-flow ETA. The start is your current GPS position, not a simulated point.

The backend exposes `GET /v1/places/search`, `POST /v1/places/snap`, `POST /v1/places/reverse`,
`GET /v1/places/pickup-suggestions`, `GET/PUT /v1/me/saved-places` and `POST /v1/routes/preview`.
All require a signed-in student.

**Nominatim and OSM usage policy.** The API sends one Nominatim request at a time (a 1 request/second
queue), with a descriptive `User-Agent` built from `PUBLIC_BASE_URL` and
`NOMINATIM_CONTACT_EMAIL`, and caches every result in PostGIS for 7 days before asking again. Do not
bulk-geocode or point a production pilot at the public instance. Attribution is visible on every
map and search result. Set `NOMINATIM_CONTACT_EMAIL` to a real address you monitor, and use your own
Nominatim instance if you need more traffic (an operational choice for a later phase).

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
| `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD` | The admin account created by `npm run db:seed` (`gen:secrets` makes a random password and prints it) |
| `JWT_ACCESS_SECRET` | Signing key for access tokens and key for OTP hashes; generate with `npm run gen:secrets` |
| `JWT_REFRESH_SECRET` | Separate key used to hash refresh tokens; generate with `npm run gen:secrets` |
| `DEV_OTP_ECHO` | Leave `false` in normal use; `true` returns OTP codes in API responses (tests only) |
| `CAMPUS_CENTER_LAT`, `CAMPUS_CENTER_LNG` | Your college's coordinates (used by the cell projection and the OSRM health check) |
| `OSM_EXTRACT_URL` | URL or absolute local path of an `.osm.pbf` or `.osm` extract covering your city |
| `SERVICE_BBOX` | Optional `minLng,minLat,maxLng,maxLat` box to cut the extract down |
| `EXPO_PUBLIC_API_URL` | `http://<laptop-LAN-IP>:3000` (not `localhost` — the phone must reach the laptop) |
| `NOMINATIM_URL`, `NOMINATIM_CONTACT_EMAIL` | Public or self-hosted Nominatim URL and a contact address for the required `User-Agent` |
| `PUBLIC_BASE_URL` | Public URL of this API, included in the Nominatim `User-Agent` |

Then:

```bash
npm run db:up            # PostGIS + OSRM containers
npm run db:migrate       # enables PostGIS
npm run routing:prepare  # downloads the extract and prepares OSRM (car, optional foot)
npm run db:seed          # seeds the admin, demo students and campus places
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

### Campus places

`npm run db:seed` loads `seed/places.json` into the `places` table (source `SEED`). The committed
file contains **placeholder** names and coordinates near the configured campus centre; they are not
surveyed college locations. Replace the entries with your campus's real gates, hostels, library,
departments, canteen and nearby metro/bus stops before a demo. The seed replaces only `SEED` rows,
so it is safe to run again. Places are searched before Nominatim.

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
| `npm test` | Vitest suites (shared geo/densification/contracts, API health/env/auth/places/routing) |

## Repository layout

```
apps/api        Fastify backend (TypeScript, ESM), Prisma, health checks, places/routing providers
apps/admin      Vite + React admin console, built to /admin
apps/mobile     Expo app (Expo Router, react-native-maps, expo-location)
packages/shared Pure Zod schemas, geo helpers and route densification used everywhere
scripts         gen-secrets, routing preparation
docker-compose  PostGIS 16 + OSRM (optional foot profile)
```

## Dependencies added beyond the core stack

| Dependency | Why |
|---|---|
| `@fastify/cors` | Origin allowlist for the admin and Expo web clients |
| `@fastify/static` | Serve the built admin console at `/admin` |
| `@fastify/jwt` | Sign and verify user and admin access tokens |
| `@fastify/rate-limit` | Throttle OTP and login endpoints per IP |
| `@fastify/type-provider-zod`, `@fastify/swagger`, `openapi-types` | Zod-typed routes and the OpenAPI surface |
| `@prisma/client`, `prisma` | Database access and migrations |
| `bcryptjs` | Hash the seeded admin password |
| `nodemailer` | Email OTP delivery (Ethereal in development, console preview) |
| `dotenv` | Load the repo-root `.env` in the API and scripts |
| `zod` | Shared request/response validation (geo, health, auth, profile) |
| `@tanstack/react-query` | Server state and polling for the health chip |
| `react-hook-form`, `@hookform/resolvers` | Zod-validated auth and profile forms |
| `zustand` | Small client-side auth state |
| `expo-secure-store` | Store access and refresh tokens on the device |
| `react-native-maps`, `expo-location` | Real OSM map and foreground GPS |
| `expo-file-system` | Cache background map tiles locally (temporary tile workaround, D1) |
| `expo-router` runtime packages (`expo-constants`, `expo-linking`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`) | Navigation runtime, pinned by `npx expo install` for Expo Go |
| `typescript-eslint`, `eslint-config-prettier` | One lint/format setup at the repo root |

Versions are pinned. Expo packages are aligned with Expo SDK 58 so the app stays in Expo Go.

## Honest limitations (Phase 2)

- Public OSM tiles are fetched through a 7-day app cache and are for development and small demos
  only (about 3-5 phones), not a real student pilot. Public OSM/Nominatim usage policies apply;
  replace the tile source before a pilot (D1 in `TASKS.md`). `EXPO_PUBLIC_TILE_URL` keeps the
  raster source switchable.
- Place search uses the **public Nominatim instance** by default. It is rate-limited to one request
  per second, cached for 7 days, and not suitable for a busy pilot; use a self-hosted instance
  before real traffic. Search results can lag behind OSM edits.
- Route preview and ETAs use free-flow OSRM road speeds; there is no live traffic.
- The seeded campus places are **placeholders**; replace them with surveyed campus locations
  before a demo.
- Phone and email OTP are **development-grade**: email uses Nodemailer/Ethereal and phone codes have
  no SMS provider, so both codes appear in the API console. No real message is sent. Set
  `DEV_OTP_ECHO=false` in normal use so codes are not returned by the API.
- Admin sessions last 8 hours and are stored in the browser's `localStorage`; there is no admin
  password reset or multi-factor step yet.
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
| Place search is empty or slow | The public Nominatim instance may be rate-limited or offline; check the API console. Only 3+ characters and 600 ms after typing trigger a search, and campus places are answered without an external call |
| Pin does not snap | The point may be outside the OSRM extract; re-run `npm run routing:prepare` with an extract covering your campus, and check `Routing: OK` in the status chip |
| Route preview says no route | Pick two points connected by roads in the OSRM extract; very short extracts can contain disconnected service roads |
| Location dot missing | Allow location in the app, enable phone GPS, step outdoors; the app shows accuracy and an actionable error |
| `Invalid environment` on API start | Follow the listed variable names; run `npm run gen:secrets` and edit the placeholders |
| PostGIS error on migrate | `npm run db:up` first and wait for the database health check |
| Email "not allowed" | The address must end with an entry in `ALLOWED_EMAIL_DOMAINS`; restart the API after editing `.env` |
| OTP never arrived | In development there is no SMS/email: read `[auth] Email OTP …` / `[auth] Phone OTP …` in the API console |
| Admin login fails | Run `npm run db:seed`; use the `ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD` from `.env` (changing the password requires re-seeding) |

The HTML prototype at the repository root is not needed to run Campus Pool.
