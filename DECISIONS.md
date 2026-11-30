# Decisions

Choices already visible in git history. The date is the day of the commit or pull request that made the choice.

## 2026-11-30. Three context layers, off by default

Hazard risk, water stress and high-voltage transmission lines are the overlays other data center maps already show. They are here to give context, so they are quiet, off by default, labeled in their sources' own words, and carry no score. A per-address readout is Phase 3 and needs Ankit's OK first.

- **Why these sources.** Each is public and openly licensed, and national. FEMA's National Risk Index v1.20 is the federal composite of 18 natural hazards (public domain). WRI Aqueduct 4.0 is the standard basin-level water stress dataset (CC BY 4.0). HIFLD is the federal transmission line inventory (public domain).
- **PMTiles, not GeoJSON.** Simplified GeoJSON came to 6.4 MB (counties), 6.5 MB (basins) and 7.3 MB (lines), all past the 2 MB point where plain GeoJSON is simpler. All three are PMTiles built by tippecanoe, read by the `pmtiles` MapLibre protocol, and served from `public/`. They are 2.3, 3.3 and 2.2 MB, well inside Vercel's static file limits, and the browser fetches only the tiles in view by range request, so Blob storage isn't needed. tippecanoe writes its file name and command into the archive, so the build runs it in a fixed folder with fixed names and the output is byte-identical between runs.
- **County-level NRI for now.** Census tracts (about 85,000) are too heavy for a map layer, and tract detail belongs with a per-address readout in Phase 3.
- **The HIFLD snapshot is February 2025.** HIFLD Open was retired. The copy used is the one archived on ICPSR DataLumos, published February 2025; its newest SOURCEDATE is 2024-09-26. DataLumos sits behind a browser check, so the zip is downloaded by hand and pinned by SHA-256. The FEMA data download page now redirects, so NRI comes from FEMA's own ArcGIS Online county layer (owner FEMA_NationalRiskIndex, "December 2025 (1.20.0)").
- **One polygon layer at a time.** Two shaded layers at once can't both be read. The lines always sit over either, whichever was turned on first.
- **Nothing in the first load.** The context layers' on/off state is saved under its own key and read only by the lazy chunks: the map, the Layers rows (loaded when Layers opens), and the layer credit (drawn by the map). The first page load is 42 B smaller gzipped than before this change, not larger.
- **FEMA is a live service.** It has no file to checksum, so the build pins FEMA's county count (3,232) and a SHA-256 of the county FIPS list, and pages by what each page returns, so a change in FEMA's page size can't silently drop counties.
- **Not used.** datacentermap.com, dcmap.us, aidatacentermap.org, Civitar and Cleanview, or any layer, styling or derived data from them.

## 2026-11-30. Merge open sources; the dataset is ODbL

Sue stays the base. Data Centers Near Me (ODbL 1.0), Epoch AI (CC BY 4.0) and OpenStreetMap (ODbL) are merged in that order by `scripts/lib/merge.ts`. The build is deterministic: the same downloads give byte-identical files.

- **Why ODbL.** Data Centers Near Me and OpenStreetMap are ODbL, which is share-alike on the database. Publishing a database built from them means publishing it under ODbL too. The code stays MIT. CC BY sources (Sue, Compute Atlas, Epoch AI, AI GridWatch) are compatible with that, provided their credits are kept (`NOTICE`, `/methodology`).
- **Same site.** Same state and county, and within 500 m, or within 3 km with a fuzzy name or operator match. Names are compared on their distinctive words, after dropping place, operator, street, state and generic words. An approximate pin isn't on its site, so it needs a name even within 500 m. It also matches the one same-named site in its county at any distance, because many approximate pins sit at a county center. Two different named operators within 500 m are neighbors.
- **Not merged automatically.** Anything else within 3 km, a name match past 3 km to a precise pin, several far name matches, or the same operator as an approximate pin in the county. These are written to `data/merge-review.json` for a person to decide.
- **Location.** The most precise point wins: parcel or exact, then a building outline, then a street address, then a county center. The app keeps its four `precision` values, so pins, hollow dots and ≈ don't change; the finer basis is on the detail record (`pointFrom`). Hand-checked pins (the three override files) never move, and status overrides still run last.
- **Withheld coordinates.** Data Centers Near Me withholds Cleanview's coordinates but still ships them under `location.point`. Neither is read. The filter fails closed: any withheld flag on the record or its location, or Cleanview named as the coordinate source or basis, means no point. The guard that writes `data/withheld-guard.json` is written separately and looks wider: any coordinate block that mentions Cleanview or a withheld flag, under any key name, is hashed, and the build stops if records cite Cleanview but none is caught. A unit test fails if a merged pin lands on a hashed point, and tests rename and move the flag to prove both still catch it.
- **Duplicates within one source.** New records are compared with each other too, but strictly, because one source lists campuses building by building: only the same distinctive name on precise points within 500 m folds. Other new neighbors within 500 m go to review.
- **OpenStreetMap never drops out quietly.** When Overpass fails the build uses the last cached answer (the monthly job keeps `.cache`) and logs its date; with nothing cached it fails.
- **Not used.** datacentermap.com, dcmap.us, aidatacentermap.org, Civitar and Cleanview: their terms forbid copying or redistribution.
- **Epoch and OSM add no sites.** Epoch's timeline doesn't give a registry status, and OSM features don't have one. Both only sharpen pins, add capacity, and add a source line.

## 2026-11-21. Static JSON registry

`0199f45` fetches the Sue CSV, validates it, and commits the JSON the site serves. The rows change about once a month, so the files in git are the dataset and a pull request is the history (`7593e23`).

## 2026-11-23. Modals over a sidebar

PR #5 removes the left sidebar and the phone list sheet. The map is full-bleed. Search, the answer card, the pin preview, and the detail dialog sit on top of it.

## 2026-11-24. National scope

PR #17 maps the Sue US registry instead of Northern Virginia alone. Search takes a US address. Virginia air permits still attach only where a Northern Virginia site matches.

## 2026-11-24. Uniform pins

PR #7 draws every data center as one disc and keeps status in text. PR #17, the same day, sets that shared color to `#E4572E`.

## 2026-11-25. The name is How Close

PR #29 changes the user-facing name to How Close. The repository and the npm package stay `data-center-proximity`.

## 2026-11-25. Light is the default theme

PR #29 leaves a first visit light, including when the operating system prefers dark, so the first paint does not flash dark. System, Light, and Dark stay in Settings, and a saved choice wins.

## 2026-11-25. "What does this mean" is one button

Unmerged PR #31 adds a single button, "What does this mean for me?", after a location is resolved. There is no text box. That branch removes the free-text Ask mode. The button is not in the shipped app.

## 2026-11-29. Approximate means what the registry says

PR #55 stops calling an approximate pin "listed at city or county level". The registry's `coordinate_precision` only says `approximate`, and many of those points are a guess at the site, not a city center. The detail modal says "Map point is approximate" under Location, the popup has no note, and the distance keeps its ≈. Boroughs, census areas, municipalities and parishes no longer get "County" added; the registry stores "North Slope Borough", not "North Slope Borough County".

## 2026-11-29. The search answer is the list

PR #55 replaces the one-site card and its distance dialog with the five nearest sites, closest first. Each row is a name and a distance and opens that site. Air quality folds under the list. The box clears once a search lands, and typing a new address hides the last result so only one list is on screen.

## 2026-11-29. Layers holds the map controls

PR #55 removes the Settings and Filters buttons from the search bar. The status filters sit, collapsed, under Data centers in Layers, with each status's map dot. The theme control and an About link sit at the bottom of Layers. Sources and credits move to the methodology page, and the map credit links there. Explanations go behind info icons rather than paragraphs. Close buttons have no tooltip.

## 2026-11-28. Playwright stays out of CI

CI runs typecheck, lint, unit tests and the build. The Playwright suite drives real WebGL maps, is slow, and gives false failures when many run at once, so it runs locally: the one spec for the area touched on a small change, the full suite for larger ones (PR #54, AGENTS.md).

## 2026-11-28. The map stops at the registry

PR #52 sets `maxBounds` from Guam and the Northern Marianas east across the antimeridian to St. Croix, and from 8°N to 74°N, so the map can't zoom out to the whole world. A unit test fails if a site falls outside it.

## 2026-11-28. A welcome choice before asking for location

A bare page whose location permission is still a prompt, or unknown, shows a short choice. One button asks the browser for the device location. The other, the close button, and Escape close the dialog and do not ask. The choice is saved on the device, so the next visit does not ask again. A permission that is already granted still locates quietly, as PR #48 does. A permission that is denied skips the choice and keeps the default map. Use my location still explains that access is off. A shared link still opens that place and does not ask.

## 2026-11-28. Denied (under appeal) counts in nearest

A local denial that is still in court is not a withdrawn project. Cancelled sites stay out of the default nearest ranking and the within-1-mile and within-3-mile counts. Denied (under appeal) is its own status, with its own label and marker, and it counts. Two registry rows that Sue still marks cancelled are corrected in `data/status-overrides.json`, with the source and the date. The monthly refresh reapplies that file and flags a row when the registry status is no longer the one the correction replaced. The other cancelled sites are unchanged.

## 2026-11-27. Cancelled sites are gray

PR #47 keeps the same dot and paints cancelled or withdrawn sites `#78716c`, lighter than a site still in play. Those pins were reading as operating sites. Nearest-site ranking was left unchanged.
