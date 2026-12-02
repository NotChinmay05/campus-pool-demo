#!/usr/bin/env bash
set -euo pipefail

# Campus Pool - prepare OSRM car and foot datasets.
# Requires Docker. Downloads the Karnataka extract and clips it to Bengaluru.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OSRM_DIR="$ROOT/infra/osrm"
BBOX="${BBOX:-77.43,12.78,77.78,13.14}"
PBF_URL="${PBF_URL:-https://download.geofabrik.de/asia/india/karnataka-latest.osm.pbf}"
OSRM_IMAGE="${OSRM_IMAGE:-ghcr.io/project-osrm/osrm-backend:latest}"
OSMIUM_IMAGE="${OSMIUM_IMAGE:-ghcr.io/osmcode/osmium-tool:latest}"

mkdir -p "$OSRM_DIR/downloads" "$OSRM_DIR/car" "$OSRM_DIR/foot"

RAW="$OSRM_DIR/downloads/karnataka-latest.osm.pbf"
CLIPPED="$OSRM_DIR/downloads/bengaluru-latest.osm.pbf"

if [[ ! -f "$RAW" ]]; then
  echo "==> Downloading Karnataka extract (~360 MB)"
  curl -L --fail --progress-bar "$PBF_URL" -o "$RAW"
else
  echo "==> Using cached $RAW"
fi

if [[ ! -f "$CLIPPED" ]]; then
  echo "==> Clipping to bbox $BBOX"
  docker run --rm -v "$OSRM_DIR/downloads:/data" "$OSMIUM_IMAGE" \
    osmium extract -b "$BBOX" --overwrite /data/karnataka-latest.osm.pbf -o /data/bengaluru-latest.osm.pbf
else
  echo "==> Using cached $CLIPPED"
fi

for PROFILE in car foot; do
  DATA_DIR="$OSRM_DIR/$PROFILE"
  cp -f "$CLIPPED" "$DATA_DIR/bengaluru-latest.osm.pbf"
  if [[ -f "$DATA_DIR/bengaluru-latest.osrm" ]]; then
    echo "==> $PROFILE dataset already processed"
    continue
  fi
  echo "==> Processing $PROFILE profile (this can take a few minutes)"
  docker run --rm -v "$DATA_DIR:/data" "$OSRM_IMAGE" \
    osrm-extract -p "/opt/$PROFILE.lua" /data/bengaluru-latest.osm.pbf
  docker run --rm -v "$DATA_DIR:/data" "$OSRM_IMAGE" \
    osrm-partition /data/bengaluru-latest.osrm
  docker run --rm -v "$DATA_DIR:/data" "$OSRM_IMAGE" \
    osrm-customize /data/bengaluru-latest.osrm
done

echo "==> Done. Start with: docker compose --profile osrm up -d osrm-car osrm-foot"
