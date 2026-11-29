# How Close

How far is a U.S. address from the nearest data center?

Live: <https://howclose.vercel.app>

Search an address, or use your device location, and the map shows the straight-line distance to the nearest sites in the [SueDataCenters.org registry](https://suedatacenters.org/data-centers/data). The committed dataset has 2,535 sites in 55 states and territories. Most pins are not the building: 1,565 are placed at a city or county center, so those distances are marked ≈. 456 are placed from a published street address and are usually within a few hundred feet. 506 are labeled exact. Virginia DEQ air permits and EPA compliance are attached for Northern Virginia sites that match. Air quality and impaired waters (streams, lakes, bays and monitoring points) cover the country.

A searched address can be shared as `/?q=...`. Opening that URL shows the same result. A device location is never put in a URL.

`/methodology` is the long version of the method, the citations, and the approximations.

[SPEC.md](SPEC.md) is the product. [DECISIONS.md](DECISIONS.md) is why it is built this way. [FEEDBACK.md](FEEDBACK.md) is the queue of small requests.

## Stack

Next.js 16, MapLibre, [OpenFreeMap](https://openfreemap.org), Vitest, Playwright.

## Architecture

The registry is static JSON on the CDN. There is no database.

There are 2,535 rows, and they change on the order of a month, not a request. A database would mostly be a process that can fail. The files in git are the dataset: a pull request diff is the version history, and production is whatever was merged.

```mermaid
flowchart LR
  sources["Sue CSV, VA DEQ, EPA ECHO, EPA AQS"] --> refresh["monthly refresh"]
  refresh --> pr["pull request, not auto-merged"]
  pr --> json["static JSON in git"]
  json --> cdn["CDN"]
  cdn --> map["map and search"]
  map --> live["Photon, Census, ATTAINS, AirNow"]
```

The browser loads these from the CDN:

- `public/data/sites.geojson` — every pin (id, name, status, precision, state, coordinates).
- `public/data/sites/XX.json` — that state's full records, fetched when a site there is opened.
- `public/data/air-monitors.json` — EPA annual monitor means, fetched when a search result is shown.

`data/data-centers.json` is the pipeline's copy of the registry. `data/air-permits.json` is read on the server for the detail view. The browser does not fetch either file.

`data/precision-overrides.json` labels a pin exact when that pin was checked on the building and has not moved. `data/address-overrides.json` places other sites from a published street address: Exa supplies the address and a link to the page, and the U.S. Census geocoder places the point. `data/location-overrides.json` places a site at a plant location stated in a permit and labels that point exact. `npm run data` applies precision first, then address placements, then permit locations. An exact pin is left alone by an address placement, including one that a precision override just labeled exact. A permit location is applied after that, so it can replace an approximate pin. `npm run data:locations` applies the same placements to the committed registry without refetching. `data/status-overrides.json` relabels a registry status when a later public source shows a local denial that is still in court. It applies only while the registry still has the status the correction replaced. Cancelled pins stay on the map; they are left out of the default nearest ranking and the within-1-mile and within-3-mile counts unless cancelled is the only status showing.

These stay live, because they depend on the address or the current map view:

- `/api/suggest` — Photon, as you type.
- `/api/geocode` — U.S. Census geocoder, when a search has no suggestion or a shared link is opened.
- `/api/streams` and `/api/waterbody` — EPA ATTAINS tiles and assessments.
- `/api/aqi` — EPA AirNow, only when `AIRNOW_API_KEY` is set, and only for a searched address. A device location is not sent.

## Data

The MIT license covers the code. It does not cover the datasets. Credits are also in `NOTICE` and on `/methodology`. Do not drop them.

- **SueDataCenters.org, US Data Center Registry**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The committed citation, including the Compute Atlas base data (also CC BY 4.0), is on `/methodology`.
- **Virginia DEQ** issued air permits for data centers (Virginia public records). The build reads Internet Archive copies, because DEQ blocks automated downloads. The app links to DEQ's own PDFs.
- **EPA ECHO** air compliance, **EPA AQS** annual summaries, **EPA AirNow**, and **EPA ATTAINS**. U.S. government work, public domain.
- **Photon** (OpenStreetMap) for address suggestions. **U.S. Census Bureau** geocoder when a suggestion is not picked.
- **OpenFreeMap** tiles, © OpenMapTiles, data © OpenStreetMap contributors.
- **Esri World Imagery** for the satellite basemap: Esri, Maxar, Earthstar Geographics, and the GIS User Community.

## Monthly refresh

`.github/workflows/monthly-data-refresh.yml` runs on the 1st of each month (05:17 UTC), or by hand from the Actions tab. It runs `npm run data:refresh`, the unit tests, and the type check, then opens a pull request. It does not push to the base branch and it does not merge. Merging is what deploys.

`npm run data:refresh` refetches the Sue CSV, the DEQ permit table, ECHO, and the AQS annual file, then rebuilds the registry, permits, and monitors. Permit PDFs, OCR text, and geocodes are reused from `.cache/` when that URL was already downloaded. Impaired waters are loaded live and are not part of the refresh.

The job opens no pull request when a regenerated file fails the schema checks, a source comes back empty, or a count drops past the bounds in `scripts/lib/refresh.ts`: sites −10%, DEQ permits −10%, permit PDFs read −10%, sites matched to a permit −15%, ECHO −10%, monitors −25%, more than a quarter of existing sites changing status, or the registry falling under 2,000 sites or 50 states and territories. The `skip_sanity_gates` input skips those bounds, not the schema checks. If the only difference is the day the sources were fetched, the committed files are restored and no pull request is opened.

The workflow has no repository secrets. In Settings → Actions → General, "Allow GitHub Actions to create and approve pull requests" has to be on.

## Known limitations

- Of 2,535 sites, 1,565 are `approximate` (a city or county center), 456 are placed from a street address, and 8 are one point standing for several sites. 506 are `exact`. A distance to a city or county center, or to a point that stands for several sites, is marked ≈ and can be off by miles. A street-address distance is shown as a number. It is a straight line to that point, not to the property line, and not a driving distance.
- Air permits, EPA compliance matches, and the Deep data badge cover five Northern Virginia jurisdictions (Loudoun, Fairfax, Prince William, Manassas, Manassas Park). A match can be wrong; uncertain ones are labeled, and some plausible matches are left out. The list is `data/review/air-permit-matches.md`.
- A monitor reading is the air at the monitor. A stream line is a simplified EPA segment, and it can sit slightly off the mapped stream.

## Run, test, refresh

```bash
npm install
npm run dev            # http://localhost:3000
npm test               # Vitest
npm run typecheck
npm run lint
npm run test:e2e       # Playwright. Builds the app and serves it on port 3100.
npm run build && npm start
```

Playwright needs Chromium: `npx playwright install chromium`.

No API keys are required. Two are optional and stay on the server (`.env.local` for `npm run dev`):

- `AIRNOW_API_KEY` — current AQI. Without it, a result shows the annual monitor mean.
- `DATA_GOV_API_KEY` — the newest ATTAINS assessment. Without it, the stream popup uses the approved cycle from the map service.

Rebuild the committed files locally:

```bash
npm run data               # Sue CSV → registry, pins, per-state files, manifest
npm run data:environment   # DEQ permits, ECHO, AQS monitors. Run this after npm run data.
npm run data:refresh       # both, then the sanity checks. Report: .cache/refresh/report.md
```

Scanned permits are OCR'd when `pdftoppm` (poppler) and `tesseract` are installed. Without them those PDFs stay unread. Downloads are cached in `.cache/` (gitignored). Pass `--refresh` to `npm run data` to refetch.
