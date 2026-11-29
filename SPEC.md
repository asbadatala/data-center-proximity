# How Close

How Close answers two questions for a US home. How far is it from a data center, and what do the public records around that distance say.

The live site is [howclose.vercel.app](https://howclose.vercel.app). Counts below are the committed registry in `data/manifest.json`, fetched 2026-11-25. A later data refresh replaces those counts.

## Audience

The audience is a person checking a US address. That includes a resident, a person considering a home, and a reader of a local proposal. The page is a screening tool. County records and a visit still come before a decision.

## Scope

The map covers the SueDataCenters.org US Data Center Registry. The committed copy has 2,535 sites in 55 states and territories. Every status is on by default, including 168 cancelled or withdrawn sites and 2 denied under appeal. A search ranks the sites that pass the current filters and shows the closest, then the next four. A cancelled site is left out of that ranking, and out of the within-1-mile and within-3-mile counts, when another status is in the list. A denied appeal stays in both.

Distance is a straight line (haversine, Earth radius 3,958.8 miles) from the searched point to each site's map point. A picked suggestion uses that suggestion's coordinates. A typed search or a shared link uses the US Census geocoder. "Use my location" measures from the device and never sends that point to the Census geocoder, never stores it, and never puts it in a URL. A shared address is `/?q=...`.

Air quality and impaired waters cover the country. Virginia DEQ air permits and the EPA ECHO records matched to them cover five Northern Virginia jurisdictions: Loudoun, Fairfax, Prince William, Manassas, and Manassas Park.

## Non-goals

- Driving distance, distance to a property line, or a score for whether a distance is good or bad.
- A database. The registry is static JSON on the CDN. See [DECISIONS.md](DECISIONS.md).
- Addresses outside the United States.
- A buyer and renter parcels layer. That layer was retired.
- Hiding cancelled sites, clustering pins, or a heatmap.
- Air permits outside those five jurisdictions.
- Lakes and reservoirs on the streams layer, or ozone on the air row.
- A free-text question box. A single "What does this mean for me?" button is aspirational. It is specified on unmerged PR #31 and is not in this tree.

## Screens

### Map

`/` is a full-viewport MapLibre map. The default basemap is OpenFreeMap. Satellite is Esri World Imagery. Every site is its own dot at every zoom. From about zoom 5 up, a hollow dot is a city, county, or multi-site point, and a solid dot is a street address or a point checked on the building. Farther out, every dot is filled, because a hollow ring would be smaller than the mark. Cancelled or withdrawn sites keep those shapes and draw gray (`#78716c`), lighter than a site still in play. The open site is drawn larger. Sites that share a coordinate open together.

Before a search, the map is the whole page. Settings, Filters, and the map credit sit over it. Layers sits at the lower right.

### Search

The search bar is a pill at the top. On a phone it spans the width. On a wider screen it is a 400px column at the left. Inside it, in order, are Settings, the address field, clear, Search, Use my location, and Filters.

Suggestions come from Photon as you type, biased to the map center, or to a coarse device position when location was already granted. The highlighted row is the keyboard selection. Choosing a row searches that point. Enter resolves the typed text. A suggestion is only the fallback when that resolution misses.

On a bare visit, when location is not already allowed, a dialog offers two choices. Find data centers near me asks for the device location. Let me explore first closes the dialog and does not ask. The choice is saved on the device. A visit that already allowed location locates quietly and skips the dialog. A shared link skips it too.

### Result card

After a located search, a card under the bar states Distance for the nearest site that passes the filters, that site's name and status, and how many sites sit within 1 mile and within 3 miles. One arrow opens the distance dialog. The X clears the result.

A city or county pin, a multi-site pin, or a ZIP-code search shows ≈ before the distance. A street-address pin and an exact pin show the number alone. A ZIP search rounds to a tenth of a mile under 10 miles and to a whole mile after that. A street point shows hundredths under 1 mile, tenths under 10, and whole miles after that.

### Pin popup

Hover, focus, or a tap on a dot opens a MapLibre popup. It lists each site at that point, the distance from the current search when there is one, operator, status, reception, capacity, a precision note, the Virginia air-permit line when that site is in the covered counties, and a Details button. Details opens the site dialog.

### Stream popup

Impaired waters are off until Layers turns them on. They draw at neighborhood zoom from EPA ATTAINS: streams and rivers as lines, lakes, bays and estuaries as shaded areas, and monitoring stations as dots, because some states (Florida, New Jersey, South Carolina) report no lines. A tap shows the name, the segment id, and, when the newer assessment loads, a one-line status, an "Awaiting EPA approval" chip when that applies, the distance from the search, and Read more. Read more opens the stream dialog. If the newer assessment is missing, the popup shows the map service's cause groups, category, cycle, and a link to the EPA waterbody report.

### Detail modals

Three dialogs share one frame. On a phone each is a bottom sheet. From the `md` breakpoint up, each is a centered modal. A backdrop click and the Close button dismiss it. The site sheet can also be dragged down. The distance dialog and the stream dialog keep Tab inside their controls.

- The distance dialog restates the precision note, the nearest site, the next four, the air-permit line, and the nearest air monitor.
- The site dialog loads that state's detail file and shows the record, the registry link, and the Virginia environmental context.
- The stream dialog sets the newest assessment beside the newest EPA-approved one, including uses, causes, sources, and any cleanup plan ATTAINS names.

### Layers and filters

Filters is a popover. It is a bottom sheet on a phone and a panel under the bar on a wider screen. It toggles the five statuses and "Only contested, opposed or in litigation". A count on the button is how many of those controls differ from the default. "Show all data centers" restores the default. The default is every status, with the reception filter off.

Layers chooses Default or Satellite, and toggles Data centers and Impaired waters. The choice is saved on the device. Impaired waters off is the default.

Settings, in the search bar and from the map credit, holds the theme control, a short explanation, the pin key, sources, and the link to methodology.

### Methodology

`/methodology` is the long account of the method, the citations, and the approximations. Unknown routes render a 404 with a link back to the map.

## UI kit

The kit is Tailwind tokens plus a few shared class strings in the components.

### Tokens

`app/globals.css` sets the palette on Tailwind's theme. Neutrals are paper and ink, from `#fff8f1` to `#100e0c`. The blue scale is a spruce accent. `--color-blue-600` is `#185743`. Site dots use `PIN_COLOR`, `#E4572E`, in `lib/domain.ts`. Cancelled dots use `CANCELLED_PIN`, `#78716c`, in `components/data-center-layers.ts`. Page chrome is `#FFF8F1` in light and `#1C1612` in dark (`lib/theme.ts`). Impaired waters are teal. Body type is Geist Sans, then `system-ui`.

### Popup frames

Three frames cover every overlay.

- A MapLibre popup (`.maplibregl-popup`, and `.dc-preview` for a pin) holds the pin card and the stream card. The pin popup turns the stock close control off and draws its own. The stream popup keeps MapLibre's close control.
- A native `<dialog class="detail-dialog">` holds the three detail modals. It slides up on a phone and fades in from `md` up. Reduced motion turns the animation off.
- `floatingPanel` in `components/FiltersMenu.tsx` is the popover for Filters and Settings. On a phone it is a bottom sheet. From `md` up it is a 400px panel under the search bar. Layers uses the same sheet on a phone and a smaller panel on a desktop.

### Close button

Dialogs use a 44px round button, an X icon, and `aria-label="Close"`. The phone Filters sheet uses "Done". Layers uses "Close layers". The result card uses "Clear result". The address field uses "Clear address". Hit targets on icon buttons stay 44px (`iconButton` in `components/SearchForm.tsx`).

### Tooltip

Tooltips are native. Settings and Use my location set `title`. The distance label is the word Distance.

### Active state

The address list marks the keyboard or hover row with `aria-selected` and `bg-neutral-100` (`dark:bg-neutral-800`). Theme and basemap radios use `has-checked` to fill the selected segment. Icon buttons and text buttons use `hover:` and a spruce `focus-visible` outline. A pin's focus ring is `#185743`, or `#3e9a7c` in dark. The open site's circle radius grows by 2px.

### Glossary

| Term | Meaning in the UI |
| --- | --- |
| Distance | Straight-line miles from the searched point to the site's map point. A label, not a rating. |
| ≈ | The distance can be off by miles. Used for a city or county pin, a multi-site pin, or a ZIP-code search. |
| Operating | The registry status `operational`. |
| Under construction | The registry status `under_construction`. |
| Permitted | The registry status `permitted`. |
| Proposed | The registry status `proposed`. |
| Denied (under appeal) | A local denial that is still in court. It counts in the nearest ranking. Two sites are corrected from the registry's `cancelled` in `data/status-overrides.json`. |
| Cancelled or withdrawn | The registry status `cancelled`. One status, not two. It stays out of the default nearest ranking. |
| Supported, Mixed reception, Contested, Opposed, In litigation | The registry's community reception, shown after the status. |
| Exact site location | The pin was checked on the building. |
| Placed from a street address | The pin comes from a published street address. Usually within a few hundred feet. Shown as a number, without ≈. |
| Listed at city or county level | The registry has no finer point. Distances can be off by miles. |
| This point stands for several data centers | One coordinate represents more than one site. |
| Your location | The label when the search used the device. |
| Possible match, not confirmed | A Virginia permit or ECHO facility matched by rule, but not by operator plus building code. |
| Awaiting EPA approval | A stream assessment newer than the one EPA has approved. |
| Impaired waters | Streams, rivers, lakes, bays, estuaries and monitoring points in EPA Integrated Report categories 4 and 5. |

## Data sources

| Source | What it feeds | Accuracy and checks |
| --- | --- | --- |
| SueDataCenters.org US Data Center Registry, CC BY 4.0, base data Compute Atlas, also CC BY 4.0 | Every pin and detail record | The committed file kept all 2,535 source rows (`rejectedRows` is 0). Refresh schema checks require an id, a known status, a known precision, a real coordinate, and a two-letter state. Pins, per-state files, and `data/data-centers.json` must list the same sites. A refresh fails if sites drop more than 10%, status churn exceeds 25%, or the registry falls under 2,000 sites or 50 states. |
| Exa, then the Census geocoder (`data/address-overrides.json`) | Street-address pins | Exa returns an address and a page URL, not coordinates. The point is kept only in the same state and county and within 25 km of the registry pin. Checked against sites whose location was already known, 97% of these points fell within 500 m. |
| Permit text and the Census geocoder (`data/location-overrides.json`) | Some exact pins | A plant location stated in a permit can replace an approximate pin and is labeled exact. |
| Checked buildings (`data/precision-overrides.json`) | Exact label | Applied when a pin was checked on the building and has not moved. An exact pin is left alone by a later address placement. |
| Virginia DEQ issued air permits, via Internet Archive copies | Permit line and generator counts on Northern Virginia sites | DEQ blocks automated downloads. The detail view links to DEQ's own PDF. A generator count is shown only when the equipment table's numbers agree. Scanned permits are read by OCR only when each row's count and kilowatts agree. |
| EPA ECHO | Compliance, inspections, actions, and penalties for a matched facility | Counts cover five years, and quarters in violation cover twelve quarters. Matched by operator, building code, name, and distance. Exact means the same operator and the same building code. A likely match is labeled. A wrong match is left out. The review list is `data/review/air-permit-matches.md`. |
| EPA Air Quality System annual summaries | Nearest monitor means after a search | Public download, not the keyed API. The row is the nearest monitor within 50 miles. If that monitor lacks PM2.5, the nearest one that has it is shown too. A single year is not a compliance finding. The air is the air at the monitor. |
| EPA AirNow | Current AQI, only for a searched address, and only when `AIRNOW_API_KEY` is set | Closest monitor within 50 miles. A reading older than four hours is dropped. If the API is down, the public hourly file is the fallback. Device location does not call AirNow. |
| EPA ATTAINS map service and web services | Impaired-stream tiles, the popup, and the stream dialog | Tiles are simplified to about 20 meters and cached for a day. The newest unapproved assessment is labeled. If the web services fail, the dialog keeps the approved assessment from the map service. |
| Photon (OpenStreetMap) | Address suggestions | Live. Not stored as the dataset. |
| US Census Bureau geocoder | Typed addresses, shared links, and address-level pins | Public domain coordinates. |
| OpenFreeMap, OpenMapTiles, OpenStreetMap | Default basemap | Tile credits stay on the map and in Settings. |
| Esri World Imagery | Satellite basemap | Attribution is on the map while satellite is selected. |

`npm run data:refresh` rebuilds the committed files from Sue, DEQ, ECHO, and the AQS annual file. Impaired waters stay live and are not part of that refresh. The monthly GitHub Action opens a pull request. It does not merge.

## Loading, empty, and error states

| Situation | What the UI does |
| --- | --- |
| Map code still loading | A neutral full-frame fill. The map is client-only. |
| Registry pins fail to load | An alert: "Couldn't load the data centers. Check your connection and reload the page." |
| Search in flight | The Search button reads "Searching…" and the icon pulses. |
| Address found, pins not ready | The card says "Finding the nearest data centers…" and is `aria-busy`. |
| Filters hide every site | "No data centers match your filters. Turn on more statuses to see distances." |
| Address not found | "We couldn't find that address. Pick a suggestion from the list, or check the street number and spelling and add the city or ZIP code." |
| Query outside the US, or an unknown ZIP | "HowClose searches the United States. Try a US city, street address, or ZIP code." or "We couldn't find that ZIP code. Check the five digits and try again." |
| Geocoder down or unexpected | "Couldn't reach the search service. Check your connection and try again." or a message that the response was unexpected. |
| Use my location | A pill says "Finding your location…". A coarse fix adds "Approximate location". Denial, timeout, and an unavailable position each have their own sentence. A point outside the US says "How Close covers the US only." |
| No result yet | The map alone. No card. |
| Site detail loading | "Loading…". One automatic retry, then "Couldn't load this site's details. Check your connection and try again." The pin popup still shows the facts it already has. |
| No air monitor within 50 miles | "No monitor within 50 miles". While the monitor file is loading, that block is absent. |
| No AirNow key, or no current reading | The annual mean alone. |
| Impaired waters service down | "Impaired waters unavailable right now. Move the map to try again." |
| Unknown URL | The 404 page. |

## Aspirational

PR #31, still open, would add one button, "What does this mean for me?", after a location is resolved. The server would assemble a fact sheet. A model would only phrase it. There is no text box on that branch. None of that UI or API is in the shipped app.

A research spike (PR #16) looked at air-permit feasibility for Georgia, Ohio, and Maricopa County. Those permits are not in the product.
