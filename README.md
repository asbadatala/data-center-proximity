# data-center-proximity

How far is a Northern Virginia home from the nearest data center? This app answers that with a straight-line (haversine) distance from a home to each data center's center point.

Coverage: Loudoun County, Fairfax County (including Tysons), Prince William County, the City of Manassas and the City of Manassas Park.

Search an address to see the nearest data centers, browse sites by status, and see a sample of homes colored by distance band, split into homes to buy and apartments to rent. `/methodology` explains the method, sources, CC BY 4.0 attribution and known approximations.

## Running

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
```

No API keys or paid services: addresses go through `/api/geocode` to the free U.S. Census geocoder, and the base map uses OpenFreeMap tiles. The `predev`/`prebuild` scripts copy MapLibre's worker into `public/maplibre/` (gitignored).

Checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Data

`npm run data` rebuilds the static dataset from public sources:

- `data/data-centers.json`: data centers from the SueDataCenters.org US Data Center Registry (CC BY 4.0), limited to sites in or within about 10 miles of the covered area.
- `public/data/parcels.json`: a sample of a few thousand residential parcel centroids from each jurisdiction's public GIS service, split into owner-occupied types and multifamily rentals by county land-use codes.
- `data/manifest.json`: sources, row counts, rejected rows and sampling stats.

`npm run data:environment` builds the environmental context shown in each site's detail view. It reads `data/data-centers.json`, so run it after `npm run data`:

- `data/air-permits.json`: Virginia DEQ air permits for data centers in the five covered jurisdictions, generator counts read from each permit PDF where the equipment table is unambiguous, and EPA ECHO air compliance, matched to registry sites with an `exact` or `likely` confidence.
- `data/review/air-permit-matches.md`: every match and non-match with its reason, matches flagged for manual review (not shown in the app), and why each permit PDF could not be read, for checking the matching by hand.
- `data/air-monitors.json`: annual PM2.5 and NO2 means at EPA regulatory monitors in and around the area, from EPA's public annual summary file for the latest full year (the AQS API needs a key; the file doesn't).
- `public/data/impaired-streams.geojson` and `data/impaired-streams-source.json`: Virginia's Category 4 and 5 (impaired) stream segments in the area from EPA ATTAINS, via its public map service (the ATTAINS API needs a key), simplified and capped at 300 KB. The app fetches this file only when the "Impaired streams" layer is turned on.

Scanned permit PDFs whose text layer is unusable are read by OCR when `pdftoppm` (poppler-utils) and `tesseract` (tesseract-ocr) are installed; without them the build logs that OCR was skipped and those permits stay unread. Each permit's cover-page addresses are geocoded with the free Census geocoder, one request at a time, and cached with the other downloads.

DEQ's website refuses automated downloads, so when the live page fails the build reads the Internet Archive's copy of the permit table and of each permit PDF, and records which one it used.

Raw downloads are cached in `.cache/raw/` (gitignored), so reruns don't refetch. OCR text is kept in `data/ocr/`, named by the PDF's hash: tesseract versions read a scan differently, so a scan is OCR'd once and every later build, on any machine, reuses the text. Pass `--refresh` to refetch: `npm run data -- --refresh`. With the same raw downloads the output is identical. The browser never calls these sources; the app only reads the generated files.

## Monthly refresh

`.github/workflows/monthly-data-refresh.yml` keeps the data from going stale. On the 1st of each month (or by hand, from the Actions tab: "Run workflow") it runs `npm run data:refresh`, then the unit tests and the type check, and opens a PR with the regenerated files. It never pushes to the base branch and never merges; merging deploys to production, so a person approves each refresh.

`npm run data:refresh` (`scripts/refresh-data.ts`):

- refetches the live sources (Sue registry CSV, DEQ permit table, ECHO, AQS annual file, ATTAINS) and rebuilds the registry, air permits and compliance, monitors and impaired streams. Permit PDFs, OCR text and geocodes are reused from `.cache/` when their URL was already downloaded, so a run only fetches new or revised permits. The parcel sample is not touched.
- fails, with the reason in the job summary and no PR, when a regenerated file breaks the schema checks, a source came back empty, or a size drops past its bound (sites -10%, DEQ permits -10%, permit PDFs read -10%, sites matched to a permit -15%, ECHO -10%, monitors and stream segments -25%, or over a quarter of sites changing status). The bounds are in `scripts/lib/refresh.ts`. The `skip_sanity_gates` input skips the bounds, never the schema checks.
- restores the committed files when the only difference is the date the sources were fetched, so unchanged sources give no diff and no PR. Otherwise every "as of" date in the app comes from the actual fetch dates of that run.
- writes `.cache/refresh/report.md`, the PR description: as-of dates, before and after counts, sites added, removed and with a new status, permit matches gained, lost and revised, and ECHO compliance changes.

The workflow needs no secrets. In Settings > Actions > General, "Allow GitHub Actions to create and approve pull requests" must be on. Each source is fetched with a minimum gap between requests (`minIntervalMs` in `scripts/lib/fetch-cache.ts`) and honors `Retry-After`. DEQ's site refuses automated downloads, so the DEQ table and PDFs come from the Internet Archive, and their as-of date is the capture date; the PR warns when the newest capture is over 60 days old.

## Tests

`npm test` runs the Vitest suite. The original `tests/test_distance.py` tested a haversine function defined inside the test file itself, not app code. Its three cases now live in `tests/geo.test.ts` and run against the real `lib/geo.ts`, so the Python test was removed.
