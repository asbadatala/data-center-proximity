# data-center-proximity

How far is a U.S. home from the nearest data center? This app answers that with a straight-line (haversine) distance from an address to each data center's map point, for all 2,500-odd sites in the SueDataCenters.org registry across the 50 states, D.C. and the territories.

Most registry sites (84%) are placed only at the center of their city or county, so a distance to one of them is shown with "≈" and the reason. Northern Virginia (Loudoun County, Fairfax County including Tysons, Prince William County, the City of Manassas and the City of Manassas Park) has deeper data: sampled homes colored by distance band, air permits, EPA compliance and impaired streams. Sites with that detail carry a "Deep data" badge.

Search an address to see the nearest data center and the four after it, and browse sites by status on the map. `/methodology` explains the method, sources, CC BY 4.0 attribution and known approximations.

## Running

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
```

No API keys are required: addresses go through `/api/geocode` to the free U.S. Census geocoder, and the base map uses OpenFreeMap tiles. One optional key, `AIRNOW_API_KEY`, turns on live air quality (see below); without it the app works as before. The `predev`/`prebuild` scripts copy MapLibre's worker into `public/maplibre/` (gitignored).

Checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Sharing a result

Each searched address has its own URL, `/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147`. Opening it (or reloading, or pressing Back) geocodes the address again and shows the same result; each result is a history entry and an address that isn't found leaves the URL at `/`. A device location is never put in a URL.

Link previews use `next/og`: `/og/site` is the site's image, rendered once at build time, and `/og/result?q=` draws a result's address, nearest data center and distance. The result route geocodes `q` itself (4 second timeout, falling back to the site image) rather than trusting numbers in the URL, and the CDN keeps each image for a day. `metadataBase` comes from `VERCEL_PROJECT_PRODUCTION_URL` in production and `VERCEL_URL` on previews (`lib/site.ts`); result pages are `noindex`.

## Data

`npm run data` rebuilds the static dataset from public sources:

- `data/data-centers.json`: every site in the SueDataCenters.org US Data Center Registry (CC BY 4.0), validated. The pipeline reads it; the browser doesn't.
- `public/data/sites.geojson`: the slim national pins file the map loads first (id, name, status, location precision, state and community reception), about 100 KB compressed.
- `public/data/sites/XX.json`: each state's full records keyed by site id, fetched when a site in that state is opened.
- `public/data/parcels.json`: a sample of a few thousand residential parcel centroids from each jurisdiction's public GIS service, split into owner-occupied types and multifamily rentals by county land-use codes.
- `data/manifest.json`: sources, row counts, rejected rows and sampling stats.

`npm run data:environment` builds the environmental context shown in each site's detail view. It reads `data/data-centers.json`, so run it after `npm run data`:

- `data/air-permits.json`: Virginia DEQ air permits for data centers in the five covered jurisdictions, generator counts read from each permit PDF where the equipment table is unambiguous, and EPA ECHO air compliance, matched to registry sites with an `exact` or `likely` confidence.
- `data/review/air-permit-matches.md`: every match and non-match with its reason, matches flagged for manual review (not shown in the app), and why each permit PDF could not be read, for checking the matching by hand.
- `public/data/air-monitors.json`: annual PM2.5 and NO2 means at every U.S. EPA regulatory monitor (about 1,200 sites, about 150 KB, coordinates and means rounded), from EPA's public annual summary file for the latest full year (the AQS API needs a key; the file doesn't). The app fetches it when a result is shown.
- `public/data/impaired-streams.geojson` and `data/impaired-streams-source.json`: Virginia's Category 4 and 5 (impaired) stream segments in the area from EPA ATTAINS, via its public map service (the ATTAINS API needs a key), simplified and capped at 300 KB. The app fetches this file only when the "Impaired streams" layer is turned on.
- `public/data/stream-assessments.json`: for those same streams, Virginia's newest assessment cycle and the newest EPA-approved cycle from the ATTAINS REST API (`api.epa.gov/attains`), which carries a cycle before EPA approves it. It is keyed by assessment unit id and shows in the stream popup and its "Read more" dialog; a stream missing from it keeps the map service popup. It needs a free [api.data.gov key](https://api.data.gov/signup/) in `DATA_GOV_API_KEY`, sent as a header and never logged or cached. Without the key (or if the API can't be read) the build leaves the committed file as it is. Requests are batched (25 streams, about 1.2 s apart). Capped at 600 KB. The committed file currently covers only two streams, recorded with the demo key; the monthly refresh fills in the rest once the secret exists.

Scanned permit PDFs whose text layer is unusable are read by OCR when `pdftoppm` (poppler-utils) and `tesseract` (tesseract-ocr) are installed; without them the build logs that OCR was skipped and those permits stay unread. Each permit's cover-page addresses are geocoded with the free Census geocoder, one request at a time, and cached with the other downloads.

DEQ's website refuses automated downloads, so when the live page fails the build reads the Internet Archive's copy of the permit table and of each permit PDF, and records which one it used.

Raw downloads are cached in `.cache/raw/` (gitignored), so reruns don't refetch. OCR text is kept in `data/ocr/`, named by the PDF's hash: tesseract versions read a scan differently, so a scan is OCR'd once and every later build, on any machine, reuses the text. Pass `--refresh` to refetch: `npm run data -- --refresh`. With the same raw downloads the output is identical. The browser never calls these sources; the app only reads the generated files.

## Live air quality (optional)

The "Air quality nearby" row on a search result shows EPA AirNow's current AQI when the server has a key, and falls back to AirNow's keyless hourly file when the API is rate limited or down, and then to the nearest AQS monitor's annual mean, labeled as an annual average, when that fails too (or when there is no station nearby, or the newest reading is over 4 hours old).

- Get a free key at <https://docs.airnowapi.org/> and set `AIRNOW_API_KEY` on the server (`.env.local` for `npm run dev`; Vercel Production and Preview in production). It is read only in `app/api/aqi/route.ts`, never sent to the browser, never in code.
- `GET /api/aqi?lat=&lon=` accepts points in the U.S. boxes in `lib/airnow.ts` (50 states, Puerto Rico, the U.S. Virgin Islands, Guam, the Northern Marianas, American Samoa), rounds them to 0.05 degree (AirNow returns the nearest monitor within 50 miles, so a cell loses no accuracy) and redirects any other URL form to the rounded one, so a cell has one cache key. It calls AirNow's current observations by latitude/longitude or ZIP code (`/aq/observation/current/ziplatlong/`, which replaced the retired `/aq/observation/latLong/current/`; it has no distance parameter and returns the closest monitor's reading per pollutant within 50 miles; 5 second timeout). The headline AQI is the highest NowCast AQI and its pollutant. When that call fails (429, 5xx, timeout, or a rejected key), `lib/airnow-files.ts` reads AirNow's hourly observation file (`HourlyAQObs` on `files.airnowtech.org`, about 1 MB, no key, UTC times; the current hour, or one of the two before it), keeps it parsed for 10 minutes, and picks per pollutant the closest U.S. site within 50 miles, as the API does. The route answers `{ status: "ok", aqi, category, pollutant, siteName, reportingArea, observedAt }` or `{ status: "unavailable", reason }`.
- Caching is the CDN's: readings and "no station" for 30 minutes (plus 10 minutes stale-while-revalidate), failures for 1 minute, a stale observation for 5 minutes, a missing key never. AirNow's default limit is 500 requests per hour per key; at most one upstream call per cell per 30 minutes per CDN region keeps real use far below it, and a 429 is served from the hourly file.
- The lookup is skipped for "Use my location" results: the app promises a device position never leaves the browser, and this route is a server call. Only searched addresses (already sent to the Census geocoder) get live AQI.
- Tests use fixtures in `tests/fixtures/airnow/` (a real recorded response, error bodies and a trimmed hourly file; see the README there); none need a key or the network.

## Monthly refresh

`.github/workflows/monthly-data-refresh.yml` keeps the data from going stale. On the 1st of each month (or by hand, from the Actions tab: "Run workflow") it runs `npm run data:refresh`, then the unit tests and the type check, and opens a PR with the regenerated files. It never pushes to the base branch and never merges; merging deploys to production, so a person approves each refresh.

The workflow reads the repository secret `DATA_GOV_API_KEY` for `public/data/stream-assessments.json`. Without it, that file is kept as committed and the rest of the refresh still runs.

`npm run data:refresh` (`scripts/refresh-data.ts`):

- refetches the live sources (Sue registry CSV, DEQ permit table, ECHO, AQS annual file, ATTAINS) and rebuilds the registry, air permits and compliance, monitors and impaired streams. Permit PDFs, OCR text and geocodes are reused from `.cache/` when their URL was already downloaded, so a run only fetches new or revised permits. The parcel sample is not touched.
- fails, with the reason in the job summary and no PR, when a regenerated file breaks the schema checks, a source came back empty, or a size drops past its bound (sites -10%, DEQ permits -10%, permit PDFs read -10%, sites matched to a permit -15%, ECHO -10%, monitors and stream segments -25%, or over a quarter of sites changing status), or the registry stops being national (under 2,000 sites or 50 states and territories). The bounds are in `scripts/lib/refresh.ts`. The `skip_sanity_gates` input skips the bounds, never the schema checks.
- restores the committed files when the only difference is the date the sources were fetched, so unchanged sources give no diff and no PR. Otherwise every "as of" date in the app comes from the actual fetch dates of that run.
- writes `.cache/refresh/report.md`, the PR description: as-of dates, before and after counts, sites added, removed and with a new status, permit matches gained, lost and revised, and ECHO compliance changes.

The workflow needs no secrets. In Settings > Actions > General, "Allow GitHub Actions to create and approve pull requests" must be on. Each source is fetched with a minimum gap between requests (`minIntervalMs` in `scripts/lib/fetch-cache.ts`) and honors `Retry-After`. DEQ's site refuses automated downloads, so the DEQ table and PDFs come from the Internet Archive, and their as-of date is the capture date; the PR warns when the newest capture is over 60 days old.

## Tests

`npm test` runs the Vitest suite. The original `tests/test_distance.py` tested a haversine function defined inside the test file itself, not app code. Its three cases now live in `tests/geo.test.ts` and run against the real `lib/geo.ts`, so the Python test was removed.
