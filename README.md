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

Raw downloads are cached in `.cache/raw/` (gitignored), so reruns don't refetch. Pass `--refresh` to refetch: `npm run data -- --refresh`. With the same raw downloads the output is identical.

## Tests

`npm test` runs the Vitest suite. The original `tests/test_distance.py` tested a haversine function defined inside the test file itself, not app code. Its three cases now live in `tests/geo.test.ts` and run against the real `lib/geo.ts`, so the Python test was removed.
