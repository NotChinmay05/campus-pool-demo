#!/usr/bin/env bash
set -euo pipefail
echo "==> Car: campus -> metro"
curl -fsS "http://localhost:5000/route/v1/driving/77.6101,12.9141;77.6245,12.9352?overview=false" | head -c 600
echo
echo "==> Foot: campus -> metro"
curl -fsS "http://localhost:5001/route/v1/foot/77.6101,12.9141;77.6245,12.9352?overview=false" | head -c 600
echo
echo "==> OK if both returned a JSON route"
