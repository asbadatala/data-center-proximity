# How Close

Portfolio project: an interactive map that answers how far a U.S. address is from the nearest data center sites in public registries.

Live: <https://howclose.vercel.app>

<!-- TODO(screenshot): Ankit will add a hero image of the map with search results here. -->

Search an address, or use your device location, and the map shows the straight-line distance to the nearest sites in the [SueDataCenters.org registry](https://suedatacenters.org/data-centers/data), merged with Data Centers Near Me, Epoch AI and OpenStreetMap. The committed dataset has 3,415 sites in 55 states and territories. 1,316 have an approximate location, so those distances are marked ≈. 1,192 are placed from a street address and are usually within a few hundred feet. 900 are exact: a parcel, a surveyed point, or a building outline. Air quality (nearby EPA monitors and current AQI, on every site and every search) and impaired waters (streams, lakes, bays and monitoring points) cover the country.

A searched address can be shared as `/?q=...`. Opening that URL shows the same result. A device location is never put in a URL.

`/methodology` is the long version of the method, the citations, and the approximations.

[SPEC.md](SPEC.md) is the product. [DECISIONS.md](DECISIONS.md) is why it is built this way. [FEEDBACK.md](FEEDBACK.md) is the queue of small requests.

## Stack

Next.js 16, MapLibre, [OpenFreeMap](https://openfreemap.org), Vitest, Playwright. Deployed on Vercel.

## Architecture

The registry is static JSON on the CDN. There is no database.

There are about 3,400 rows, and they change on the order of a month, not a request. A database would mostly be a process that can fail. The files in git are the dataset: a pull request diff is the version history, and production is whatever was merged.

```mermaid
flowchart LR
  sources["Sue CSV, EPA AQS"] --> refresh["monthly refresh"]
  refresh --> pr["pull request, not auto-merged"]
  pr --> json["static JSON in git"]
  json --> cdn["CDN"]
  cdn --> map["map and search"]
  map --> live["Photon, Census, ATTAINS, AirNow"]
```

The browser loads these from the CDN:

- `public/data/sites.geojson` — every pin (id, name, status, precision, state, coordinates).
- `public/data/sites/XX.json` — that state's full records, fetched when a site there is opened.
- `public/data/air-monitors.json` — EPA monitor readings (annual mean, worst days or hours, five-year trend), fetched when air quality is opened.

Static registry and monitor URLs carry a `?v=` query from `data/manifest.json` / the monitor file's `asOf` date. `/data/*` responses use `Cache-Control: public, max-age=0, must-revalidate` (ETag 304s on repeat loads). Unversioned files such as PMTiles layers are not pinned for a year in the browser.

`data/data-centers.json` is the pipeline's copy of the registry. The browser does not fetch it.

`data/precision-overrides.json` labels a pin exact when that pin was checked on the building and has not moved. `data/address-overrides.json` places other sites from a published street address: Exa supplies the address and a link to the page, and the U.S. Census geocoder places the point. `data/location-overrides.json` places a site at a plant location stated in a permit and labels that point exact. `npm run data` applies precision first, then address placements, then permit locations. An exact pin is left alone by an address placement, including one that a precision override just labeled exact. A permit location is applied after that, so it can replace an approximate pin. `npm run data:locations` applies the same placements to the committed registry without refetching. `data/status-overrides.json` relabels a registry status when a later public source shows a local denial that is still in court. It applies only while the registry still has the status the correction replaced. Cancelled pins stay on the map; they are left out of the default nearest ranking unless cancelled is the only status showing.

These stay live, because they depend on the address or the current map view:

- `/api/suggest` — Photon, as you type.
- `/api/geocode` — U.S. Census geocoder, when a search has no suggestion or a shared link is opened.
- `/api/streams` and `/api/waterbody` — EPA ATTAINS tiles and assessments.
- `/api/aqi` — EPA AirNow, only when `AIRNOW_API_KEY` is set, and only for a searched address. A device location is not sent.

## Data

The MIT license covers the code. It does not cover the datasets. The published site database is [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Credits are also in `NOTICE` and on `/methodology`. Do not drop them.

- **SueDataCenters.org, US Data Center Registry**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), the base. The committed citation, including the Compute Atlas base data (also CC BY 4.0), is on `/methodology`.
- **Data Centers Near Me** bulk download, ODbL 1.0. It contains DataCentersExposed (ODbL), OpenStreetMap (ODbL) and AI GridWatch (CC BY 4.0) data. It adds sites and sharper pins. Its withheld (Cleanview) coordinates are never used.
- **Epoch AI**, AI data centers, CC BY 4.0. Addresses geocoded by the Census geocoder, for pins and capacity on sites already listed.
- **© OpenStreetMap contributors**, ODbL. Named `telecom=data_center` and `building=data_center` features from Overpass, for building outlines on sites already listed.
- **Optional map layers**, off by default, built by `npm run data:layers`: **FEMA National Risk Index** v1.20 county rating (public domain), **WRI Aqueduct 4.0** baseline water stress (CC BY 4.0, cite WRI), and **HIFLD** transmission lines of 345 kV and up (public domain, February 2025 snapshot via ICPSR DataLumos; download it by hand into `~/.cache/howclose-layers/`, the build checks its SHA-256). Versions, dates and sizes are in `data/layers-manifest.json`.
- Not used, because their terms forbid copying or redistribution: datacentermap.com, dcmap.us, aidatacentermap.org, Civitar, Cleanview.

`scripts/lib/merge.ts` merges them in that order onto the Sue base. Every site lists its sources. Likely matches the rules don't accept are written to `data/merge-review.json` and left unmerged. `data/withheld-guard.json` holds hashes of the withheld coordinates, so a unit test fails if one is published.
- **EPA AQS** annual summaries, **EPA AirNow**, and **EPA ATTAINS**. U.S. government work, public domain.
- **Photon** (OpenStreetMap) for address suggestions. **U.S. Census Bureau** geocoder when a suggestion is not picked.
- **OpenFreeMap** tiles, © OpenMapTiles, data © OpenStreetMap contributors.
- **Esri World Imagery** for the satellite basemap: Esri, Maxar, Earthstar Geographics, and the GIS User Community.

## Monthly refresh

`.github/workflows/monthly-data-refresh.yml` runs on the 1st of each month (05:17 UTC), or by hand from the Actions tab. It runs `npm run data:refresh`, the unit tests, and the type check, then opens a pull request. It does not push to the base branch and it does not merge. Merging is what deploys.

`npm run data:refresh` refetches the Sue CSV and the last five AQS annual files, then rebuilds the registry and the monitors. Impaired waters are loaded live and are not part of the refresh.

The job opens no pull request when a regenerated file fails the schema checks, a source comes back empty, or a count drops past the bounds in `scripts/lib/refresh.ts`: sites −10%, monitors −25%, monitors with a short-term peak or a trend −25%, more than a quarter of existing sites changing status, or the registry falling under 2,000 sites or 50 states and territories. The `skip_sanity_gates` input skips those bounds, not the schema checks. If the only difference is the day the sources were fetched, the committed files are restored and no pull request is opened.

OpenStreetMap building outlines come from Overpass via POST with a client timeout longer than the query's server timeout; if Overpass is down the build falls back to the cached answer and logs loudly, and fails when there is no cache.

The workflow has no repository secrets. In Settings → Actions → General, "Allow GitHub Actions to create and approve pull requests" has to be on.

## Known limitations

- Of 3,415 sites, 1,316 are `approximate`, 1,192 are placed from a street address, and 7 are one point standing for several sites. 900 are `exact`, which includes a parcel or an OpenStreetMap building outline. Some approximate points are a guess at the site, some a city or county center. A distance to an approximate point, or to a point that stands for several sites, is marked ≈. A street-address distance is shown as a number. It is a straight line to that point, not to the property line, and not a driving distance.
- A monitor reading is the air at the monitor, from every source nearby. One more than 30 miles away is labeled regional, and a pollutant with no monitor within 50 miles says so. NO2 monitors are sparse: many sites have none in range.
- Nothing describes a data center's own emissions. Virginia air permits were shown for 67 Northern Virginia sites until November 2026, and were removed because the matches were too sparse and too uncertain. A stream line is a simplified EPA segment, and it can sit slightly off the mapped stream.

## Run, test, refresh

**Prerequisites**

- **Node.js 26.x** (matches Vercel and `.nvmrc`; use `nvm use` if you use nvm).
- **npm** (ships with Node).
- **Data pipeline only** (not needed for `npm run dev`): [GDAL](https://gdal.org) and [Tippecanoe](https://github.com/felt/tippecanoe) on your PATH for `npm run data:layers`. On macOS: `brew install gdal tippecanoe`. On Linux use your distro packages or build from source.

```bash
npm ci
npm run dev            # http://localhost:3000
npm test               # Vitest
npm run typecheck
npm run lint
npm run test:e2e       # Playwright; builds and serves on port 3100
npm run build && npm start
```

Playwright needs Chromium once: `npx playwright install chromium`.

No API keys are required. Two are optional and stay on the server (`.env.local` for `npm run dev`):

- `AIRNOW_API_KEY` — current AQI. Without it, a result shows the annual monitor mean.
- `DATA_GOV_API_KEY` — the newest ATTAINS assessment. Without it, the stream popup uses the approved cycle from the map service.

Rebuild the committed files locally:

```bash
npm run data               # Sue CSV → registry, pins, per-state files, manifest
npm run data:environment   # AQS monitors: five years of annual files
npm run data:refresh       # both, then sanity checks; report: .cache/refresh/report.md
npm run data:locations     # apply location overrides without refetching sources
npm run data:layers        # optional PMTiles context layers (needs gdal + tippecanoe)
```

Downloads are cached in `.cache/` (gitignored). Pass `--refresh` to `npm run data` to refetch all sources, or `--refresh-sources` to refetch live sources only (what the monthly job uses).