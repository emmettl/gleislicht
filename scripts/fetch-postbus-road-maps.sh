#!/usr/bin/env bash
# Keep every map extract the national PostBus rebuild needs in CACHE_DIRECTORY.
# One unreachable region does not stop the others, so each run makes progress.
# Usage: fetch-postbus-road-maps.sh CACHE_DIRECTORY
set -uo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
missing=()
while read -r region; do
  echo "Fetching $region"
  python3 "$root/scripts/download-postbus-road-source.py" --cache "$1" --attempts 4 \
    "https://download.geofabrik.de/europe/$region-latest.osm.pbf" || missing+=("$region")
done < "$root/scripts/postbus-road-regions.txt"
if [ ${#missing[@]} -gt 0 ]; then
  echo "::warning::Map extracts not fetched: ${missing[*]}"
  exit 1
fi
