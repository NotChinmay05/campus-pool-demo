# OSRM data preparation

The demo uses two self-hosted OSRM instances:

- `osrm-car` on port `5000` (driving routes, snapping)
- `osrm-foot` on port `5001` (walking distances for top candidates)

OSRM is optional at development time: the server has a deterministic geometry
fallback when OSRM is unreachable, but a real demo **should** use OSRM so that
routes follow roads.

## 1. Download and clip

```bash
npm run osrm:prepare
```

This downloads the Karnataka extract from Geofabrik and clips it to the
Bengaluru bounding box (`77.43,12.78,77.78,13.14`) to keep processing fast. If
your campus is outside Bengaluru, edit `BBOX` in `prepare.sh`.

## 2. Start OSRM

```bash
docker compose --profile osrm up -d osrm-car osrm-foot
```

## 3. Verify

```bash
npm run osrm:check
```

The check calls `/route/v1/driving/...` and `/route/v1/foot/...` and prints the
distance and duration.

## Notes

- Processing needs roughly 2-4 GB of RAM and a few minutes on a laptop.
- Downloaded and processed files live under `infra/osrm/` and are git-ignored.
- If you already have a processed OSRM dataset for your city, place it at
  `infra/osrm/car/bengaluru-latest.osrm*` and
  `infra/osrm/foot/bengaluru-latest.osrm*` and skip step 1.
- OSRM profiles: the official image ships `/opt/car.lua` and `/opt/foot.lua`.
