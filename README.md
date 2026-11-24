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

Raw downloads are cached in `.cache/raw/` and OCR text in `.cache/ocr/` (gitignored), so reruns don't refetch. Pass `--refresh` to refetch: `npm run data -- --refresh`. With the same raw downloads the output is identical. The browser never calls these sources; the app only reads the generated files.

## Tests

`npm test` runs the Vitest suite. The original `tests/test_distance.py` tested a haversine function defined inside the test file itself, not app code. Its three cases now live in `tests/geo.test.ts` and run against the real `lib/geo.ts`, so the Python test was removed.
