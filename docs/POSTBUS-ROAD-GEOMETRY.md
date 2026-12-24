# PostBus road geometry

The PA view now animates the nationwide timetable along inferred OpenStreetMap roads. The Swiss GTFS feed does not include shapes; [the platform's GTFS cookbook](https://opentransportdata.swiss/en/cookbook/timetable-cookbook/gtfs/#shapestxt) recommends [pfaedle](https://github.com/ad-freiburg/pfaedle) for generating them. Matching runs offline. The application never calls a routing service.

## Result and limits

For Swiss GTFS 20260902, service day 2026-09-08:

| Measure | Result |
| --- | ---: |
| Source routes / daily trips retained | 821 / 32,390 |
| Distinct ordered route/platform patterns | 5,208 |
| Patterns with every segment matched | 5,044 |
| Routes with every movement matched | 762 |
| Scheduled segment occurrences with road geometry | 485,872 / 486,882 (99.79%) |
| Shared paths / vertices at 5 m simplification | 24,472 / 285,938 |
| Topology edges with a representative road path | 23,430 / 24,789 |
| Road-enriched topology, gzip | 2,190,122 bytes (2.09 MiB) |
| Largest movement chunk, gzip | 758,453 bytes (741 KiB) |
| National matching time, this Mac | 23 seconds, after preparing the extract |

Coverage is weighted by actual scheduled stop-to-stop movements, not the percentage of source routes or the percentage of all topology edges. The importer includes some platform/edge records absent from the active day's trips; these have no inferred path assigned through the active patterns. A topology edge uses its most frequent accepted path, while moving buses and selected journeys retain their exact pattern's geometry.

All routes and trips remain present. Rejected and unknown segments retain the existing stop-based/lake-avoidance fallback. Their roads are not counted as matched. Paths are plausible OSM inferences, not operator-verified routes. The timetable cannot distinguish two journeys that have the same route identity and ordered platforms but secretly take different roads between those stops. Timings remain scheduled interpolation, including coarse minute resolution; this is not GPS tracking or a realistic acceleration model.

The cache's `report.issues` contains every rejected pattern segment, its route and stop identifiers, reason, and number of daily occurrences. Original rejected occurrences:

| Reason | Occurrences |
| --- | ---: |
| Road match more than 120 m from a platform | 560 |
| Missing or zero-length shape-distance interval | 339 |
| Excessive detour for automatic acceptance | 91 |
| Explicit pfaedle routing failure | 20 |

The detour guard deliberately leaves some possible Alpine routes unresolved: Cavaione–Brusio is one example. The explicit routing failures are on Flims–Conn and Ferden mountain services. Tightening OSM bus-access data or reviewing specific routes is preferable to globally loosening the guards. A valid shape does not itself prove that every bus restriction or temporary diversion is represented correctly.

## Pilot and verification

The deterministic 30-route sample includes Kiental, the busiest service, Italian termini and geographically distributed routes. It covers 246 patterns and 1,188 daily trips. The Swiss extract alone yielded 97.95% accepted movement coverage. Adding cross-border roads raised this to 99.68%; it also corrected some near-border snapping choices inside Switzerland. All 30 route shapes were visually inspected before the national result was accepted.

Kiental's full 19-stop Reichenbach–Griesalp run has no rejected segments. Compared with the existing OSRM terrain trace, 95% of its new vertices are within 6.4 m of that reference and the maximum deviation is 20.1 m. The polyline length is about 14.04 km versus the existing 13.87 km routing distance, including platform connectors and different simplification. This is a useful independent pipeline check, not an operator survey: both paths ultimately derive from OSM.

Eight focused unit/integration tests cover route-number collisions, moved platforms, timetable reuse, reverse sequences, loops, hairpin preservation, bad snapping/detours, explicit matcher failures, fallback handling, and exact chunk hashes. Desktop Chromium and iPhone-profile WebKit checks cover loading, road attribution, searching, day jumps, overnight emptiness and missing/corrupt data. The complete 104-test suite, application build, data validation and initial transfer budget pass.

On the Apple M4 Max at 1280×720 with ANGLE Metal, the paired PostBus measurements were 56.3 FPS before and 55.9 FPS after, with 16.8 ms p95 frame intervals. Approximate JS heap grew from 91 MB to 115 MB and the local transition from 212 ms to 269 ms. iPhone-profile WebKit on the same Mac measured about 60 FPS and a 0.8 s transition. These are local measurements, not physical-device or cellular tests.

**Software rendering is a real limitation:** an isolated SwiftShader run measured 4.9 FPS for the road-enriched PostBus view versus 13.7 FPS for the rail opening. The many static road vertices are materially heavier for a software renderer. Hardware-backed rendering needed no fleet reduction or renderer replacement. Future work for machines without usable WebGL acceleration should investigate geometry detail levels; cold network transfer and lower-end physical devices also remain to be measured.

## Automatic timetable refresh

The scheduled Pages job and the national fixture workflow run:

```sh
npm run data:postbus:national -- --archive /path/swiss-gtfs.zip --date YYYY-MM-DD
node scripts/refresh-postbus-roads.mjs --work-directory /tmp/postbus-build \
  --reusable-cache /tmp/postbus-road-cache/cache.json
```

The refresh first tries the last automatically verified cache, then the committed `data/postbus-road-cache.json`. Cache keys still hash the source route ID, complete ordered platform IDs and coordinates. Changed times can reuse geometry; moved platforms, different directions, stop sequences or route identities cannot. There is no line-number or global stop-pair shortcut.

If neither cache reaches the unchanged 95% floor, the same job automatically builds the pinned pfaedle revision, prepares all patterns for the exact service day and matches current OSM extracts. It resolves dated snapshots from each provider replication-state timestamp and downloads Geofabrik Switzerland, Alps, Baden-Wuerttemberg, Alsace, Franche-Comte and Rhone-Alpes extracts sequentially, filters each to the timetable and merges by OSM identity/version. This covers the Swiss network and neighbouring road corridors without depending on large recurring Overpass queries. Raw downloads are capped at 3 GiB each, retried at most twice, filtered, then removed before the next download. The native pipeline is limited to 30 minutes, and the national job to 50 minutes.

Every result, including a CI cache hit, is applied to a staging copy and audited before replacing any candidate timetable files. The audit checks exact chunk hashes, complete day/boundary trips, route/operator scope, path references and platform endpoints, coverage counts, ODbL provenance, the 95% floor, 500,000 maximum vertices, topology under 3 MiB gzip and each movement chunk under 1 MiB gzip. A failed rebuild or audit leaves the inputs and last reusable geometry untouched. The main publishing workflow then attempts complete verified published-timetable recovery, preserving original dates; the calendar cannot publish stale recovery as today.

Successful geometry is included in the immutable timetable release and reused through a bounded daily Actions cache. No generated cache commit, review PR, manual matcher invocation or manual fixture refresh is required for ordinary upstream timetable changes. Cache eviction only causes another automatic rebuild. Each requested date is checked independently, including weekends and seasonal variants. Source URLs, resolved snapshot URLs, byte counts and raw SHA-256 hashes are retained alongside binary, configuration, merged OSM, matcher-output and ordered-pattern hashes in the geometry provenance. Raw extracts and native build tools are temporary and never enter app assets.

An upstream outage or a result that still fails the quality gates cannot be made safe merely by retrying. Those runs retain the verified publication, fail visibly and are attempted again at the next scheduled refresh. The public freshness check remains independent and continues to flag stale published dates.

The manual commands below remain available for investigating matcher/source changes.

## September 12 cache refresh

The first Saturday publication with GTFS release `20260909` exposed the limits of the original Tuesday-only cache: 548 unknown patterns affected 1,766 trips, leaving **92.80%** of Saturday's movements shaped. Sunday's old-cache coverage was **91.12%**. The 95% gate correctly stopped publication before writing enriched artifacts.

The cache now matches the union of **12–18 September 2026** from the current official feed: **5,936 patterns across 851 route identities**. The existing pinned OSM extract, matcher binary, configuration, snap/detour limits and explicit fallback rejection are unchanged. The importer verifies all matcher-output hashes. It never treats a straight-line routing fallback as a successful road match.

| Service day | Previous cache | Refreshed cache |
| --- | ---: | ---: |
| Saturday 12 | 92.80% | 99.79% |
| Sunday 13 | 91.12% | 99.79% |
| Monday 14 | 98.11% | 99.79% |
| Tuesday 15 | 98.27% | 99.79% |
| Wednesday 16 | 98.04% | 99.80% |
| Thursday 17 | 98.12% | 99.79% |
| Friday 18 | 97.75% | 99.79% |

All seven freshly generated days passed `audit-postbus.mjs`, including platform endpoints, boundary-trip preservation, chunk hashes, the 95% coverage threshold and existing transfer/vertex limits. No current-week trip lacks a cached pattern; individually rejected segments still use the existing fallback. Maximum topology gzip size is 2,285,219 bytes, maximum chunk gzip size is 757,827 bytes and maximum vertex count is 292,632. The recorded September 8 study artifacts remain unchanged; applying the new cache to that older feed still clears the gate at 98.48%.

The [refresh receipt](../data/postbus-road-refresh-20260912.json) records source/cache hashes, matcher provenance and per-day measurements. The full unit suite (1,396 tests), typecheck, lint and edition-boundary checks pass. The cache still needs rebuilding when future releases introduce enough new or moved platform patterns; this weekly sample does not claim coverage of every seasonal service.

`prepare-postbus-road-feed.mjs` now accepts repeated `--snapshot` arguments. Generate each day's manifest into a separate directory from the same archive, then prepare one matcher input, for example:

```sh
node scripts/prepare-postbus-road-feed.mjs --output /tmp/postbus-week-feed \
  --snapshot /tmp/postbus-week/2026-09-12/postbus-national-day-manifest.json \
  --snapshot /tmp/postbus-week/2026-09-13/postbus-national-day-manifest.json \
  --snapshot /tmp/postbus-week/2026-09-14/postbus-national-day-manifest.json \
  --snapshot /tmp/postbus-week/2026-09-15/postbus-national-day-manifest.json \
  --snapshot /tmp/postbus-week/2026-09-16/postbus-national-day-manifest.json \
  --snapshot /tmp/postbus-week/2026-09-17/postbus-national-day-manifest.json \
  --snapshot /tmp/postbus-week/2026-09-18/postbus-national-day-manifest.json
```

Continue with the matching/import commands below and audit every input day after applying the result. The union retains full ordered platform patterns and remaps day-local stop indexes. Conflicting coordinates for one platform or mixed timetable releases fail preparation; no line-number or global stop-pair shortcut is introduced.

## Rebuild the road cache

CI does this itself when a day's exact patterns fall below the 95% floor. A
shared `road-maps` job first fetches the extracts in
`scripts/postbus-road-regions.txt` for both days, on a second runner if the server
refuses the first. It keeps them for a month in `ROAD_SOURCE_CACHE`, including a
partial set, and uses a kept extract if the source is unavailable. CI also keeps
the last four rebuilt caches, because weekdays, Saturdays, Sundays and holidays
use different patterns. The steps below are for a reviewed, committed cache.

Keep raw extracts and build tools outside the checkout. The recorded matcher is pfaedle commit `99f2cd466696ecc6bdb73b2b3bb9008557fcb84a` with its unmodified `pfaedle.cfg` bus profile. It uses bus route relations, bus/PSV access and direction tags, and supported turn restrictions. Build it with CMake and a C++ compiler, or use an equivalently pinned container. `pyosmium` is needed only for merging extracts, not application or timetable builds.

```sh
git clone --recurse-submodules https://github.com/ad-freiburg/pfaedle.git /tmp/postbus-pfaedle
git -C /tmp/postbus-pfaedle checkout 99f2cd466696ecc6bdb73b2b3bb9008557fcb84a
git -C /tmp/postbus-pfaedle submodule update --init --recursive
cmake -S /tmp/postbus-pfaedle -B /tmp/postbus-pfaedle/build \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_POLICY_VERSION_MINIMUM=3.5
cmake --build /tmp/postbus-pfaedle/build --target pfaedle -j 8

# Select --pilot 30 for the first sample; omit it for the complete day.
npm run data:postbus:roads:prepare -- --output /tmp/postbus-feed
curl -fL https://download.geofabrik.de/europe/switzerland-260902.osm.pbf \
  -o /tmp/switzerland.osm.pbf
/tmp/postbus-pfaedle/build/pfaedle -m bus \
  -c /tmp/postbus-pfaedle/pfaedle.cfg -i /tmp/postbus-feed \
  -x /tmp/switzerland.osm.pbf -X /tmp/swiss-bus-roads.osm

# Border supplement: store its actual OSM timestamp alongside the downloaded file.
curl -fL --data-urlencode data@scripts/postbus-border-roads.overpass \
  https://overpass-api.de/api/interpreter -o /tmp/postbus-border.osm
python3 scripts/merge-postbus-osm.py --switzerland /tmp/swiss-bus-roads.osm \
  --border /tmp/postbus-border.osm --output /tmp/postbus-roads.osm.pbf

npm run data:postbus:roads:match -- \
  --pfaedle /tmp/postbus-pfaedle/build/pfaedle \
  --config /tmp/postbus-pfaedle/pfaedle.cfg \
  --osm /tmp/postbus-roads.osm.pbf --feed /tmp/postbus-feed \
  --output /tmp/postbus-matched
node scripts/enrich-postbus-roads.mjs --import /tmp/postbus-matched \
  --source 'Geofabrik Switzerland 2026-09-02 plus OSM border extract YYYY-MM-DD; pfaedle 99f2cd466696ecc6bdb73b2b3bb9008557fcb84a'
npm run data:postbus:roads
node scripts/audit-postbus.mjs
```

The Swiss PBF is about 545 MB; the border XML can be several hundred MB because complete route relations are retained. The combined filtered PBF used for the recorded result is about 76 MiB. These are offline preparation costs and none of these raw extracts ships to the browser. The border query covers the current day's Italian, Austrian, German and French gaps; newly introduced cross-border branches should trigger a fresh boundary review. The original run used Geofabrik's 2026-09-02 Swiss extract and an Overpass extract downloaded 2026-09-08. A later Overpass response may produce different results; output provenance records content hashes rather than pretending that the live query is immutable.

`match-postbus-roads.mjs` always enables `--no-trie -W`. This makes pfaedle report fallback hops for every individual pattern instead of only one representative of a group. The importer requires a completed run record and verifies hashes of the pattern index, logs, trips, stop times and shapes. It rejects explicit fallback hops even when pfaedle writes a straight-line shape for them. Loop slicing uses monotone `shape_dist_traveled`, never an ambiguous nearest-point search. Endpoints connect to the exact timetable platforms, and simplification preserves segment endpoints at 5 m tolerance.

The shared cache, including rejected-segment audit and input hashes, is committed for reproducible timetable application. The generated geometry is an OpenStreetMap-derived database under **ODbL 1.0**. Its attribution appears in the PA footer and metadata; the public manifest contains the delivered path database. Raw source files and the matcher binary remain local build inputs.
