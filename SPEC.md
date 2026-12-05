# How Close

How Close answers two questions for a US home. How far is it from a data center, and what do the public records around that distance say.

The live site is [howclose.vercel.app](https://howclose.vercel.app). Counts below are the committed registry in `data/manifest.json`, fetched 2026-11-30. A later data refresh replaces those counts.

## Audience

The audience is a person checking a US address. That includes a resident, a person considering a home, and a reader of a local proposal. The page is a screening tool. County records and a visit still come before a decision.

## Scope

The map covers the SueDataCenters.org US Data Center Registry, merged with Data Centers Near Me, Epoch AI and OpenStreetMap. The committed copy has 3,415 sites in 55 states and territories. Every status is on by default, including 224 cancelled or withdrawn sites and 2 denied under appeal. A search ranks the sites that pass the current filters and lists the five closest. A cancelled site is left out of that ranking when another status is in the list. A denied appeal stays in it.

Distance is a straight line (haversine, Earth radius 3,958.8 miles) from the searched point to each site's map point. A picked suggestion uses that suggestion's coordinates. A typed search or a shared link uses the US Census geocoder. "Use my location" measures from the device and never sends that point to the Census geocoder, never stores it, and never puts it in a URL. A shared address is `/?q=...`.

Air quality and impaired waters cover the country. Air quality appears on every site's detail view and after every search.

## Non-goals

- Driving distance, distance to a property line, or a score for whether a distance is good or bad.
- A database. The registry is static JSON on the CDN. See [DECISIONS.md](DECISIONS.md).
- Addresses outside the United States.
- A buyer and renter parcels layer. That layer was retired.
- Hiding cancelled sites, clustering pins, or a heatmap.
- Air permits or facility emissions. Virginia permits were removed in November 2026: they covered 67 sites, with 13 confirmed matches.
- Lakes and reservoirs on the streams layer, or ozone on the air row.
- A free-text question box. A single "What does this mean for me?" button is aspirational. It is specified on unmerged PR #31 and is not in this tree.

## Screens

### Map

`/` is a full-viewport MapLibre map. The default basemap is OpenFreeMap. Satellite is Esri World Imagery. Every site is its own dot at every zoom. From about zoom 5 up, a hollow dot is a point the registry marks approximate, or one point for several sites, and a solid dot is a street address or a point checked on the building. Farther out, every dot is filled, because a hollow ring would be smaller than the mark. Cancelled or withdrawn sites keep those shapes and draw gray (`#78716c`), lighter than a site still in play. The open site is drawn larger. Sites that share a coordinate open together.

Before a search, the map is the whole page. The search bar sits over it at the top, Layers and the zoom control at the lower right, and the map credit at the lower left. The credit links to Sources and credits on the methodology page. The camera can't leave the registry's area: from Guam and the Northern Marianas east across the antimeridian to St. Croix, and from 8°N to 74°N.

### Search

The search bar is a pill at the top. On a phone it spans the width. On a wider screen it is a 400px column at the left. Inside it, in order, are the address field ("Search address here"), clear, Search, and Use my location.

Suggestions come from Photon as you type, biased to the map center, or to a coarse device position when location was already granted. The highlighted row is the keyboard selection. Choosing a row searches that point. Enter resolves the typed text. A suggestion is only the fallback when that resolution misses. Once a search finds a place, the box clears back to its placeholder; a miss keeps the text so it can be fixed. While a new address is being typed, the last result is hidden so the suggestions are the only list. Escape closes the suggestions, and a second Escape drops the text and brings the result back.

On a bare visit, when location is not already allowed, a dialog offers two choices. Find data centers near me asks for the device location. Let me explore first closes the dialog and does not ask. The choice is saved on the device. A visit that already allowed location locates quietly and skips the dialog. A shared link skips it too.

### Result card

After a located search, a card under the bar names the place and lists the five nearest sites that pass the filters, closest first. Each row is the site's name, its distance, and a chevron; the row opens that site's dialog. "Air quality nearby" folds under the list, with an info icon for its sources. The X clears the result.

A pin the registry marks approximate, a multi-site pin, or a ZIP-code search shows ≈ before the distance. A street-address pin and an exact pin show the number alone. A ZIP search rounds to a tenth of a mile under 10 miles and to a whole mile after that. A street point shows hundredths under 1 mile, tenths under 10, and whole miles after that.

### Pin popup

Hover, focus, or a tap on a dot opens a MapLibre popup. It lists each site at that point: "N miles away" from the current search when there is one, the name, operator, status, reception and capacity on one line, and Details. Details opens the site dialog. The hollow dot and the ≈ say a point is approximate, so the popup has no note for it.

### Stream popup

Impaired waters are off until Layers turns them on. They draw at neighborhood zoom from EPA ATTAINS: streams and rivers as lines, lakes, bays and estuaries as shaded areas, and monitoring stations as dots, because some states (Florida, New Jersey, South Carolina) report no lines. Hover or a tap opens a popup like a pin's: "N miles away" when there is a search, the name, the segment id, and, once the newer assessment loads, one line per impaired use with a red ✕, an "Awaiting EPA approval" chip when that applies, and Details. With a mouse, a hover or click preview closes when the pointer leaves the line and the popup; after Details closes it is a preview again. Details opens the stream dialog. If the newer assessment is missing, the popup shows the map service's cause groups, category, cycle, and a link to the EPA waterbody report.

### Detail modals

Two dialogs share one frame. On a phone each is a bottom sheet. From the `md` breakpoint up, each is a centered modal. A backdrop click and the Close button dismiss it. The site sheet can also be dragged down. The stream dialog keeps Tab inside its controls.

- The site dialog loads that state's detail file and shows the distance from the search as a number, then operator, capacity, Location with a note on what the map point is and a line naming its precision and source, the list of sources with links, and air quality around the site's pin.
- The stream dialog sets the newest assessment beside the newest EPA-approved one in a uses table, then What is causing it, Likely sources, Cleanup plan (TMDL, with its definition behind an info icon), and EPA reports.

### Layers and filters

Layers is a bottom sheet on a phone and a panel above its button on a wider screen. It holds every map control:

- Default or Satellite.
- Data centers, with the number of sites the filters keep. A chevron opens the statuses, collapsed by default, each with its count and the dot it draws, and a line saying a hollow dot is an approximate location. The default is every status.
- Impaired waters, with EPA's nationwide count of impaired segments and an info icon for what the layer is. Zoomed out too far, it says "Zoom in closer to see them".
- Hazard risk (FEMA), Water stress (WRI), and Transmission lines (345 kV+). Each has an info icon for its definition and source, and, while on, a compact legend of its class colors and labels. Hazard risk and water stress are both shaded areas: turning one on turns the other off. The lines can sit over either.
- System, Light, or Dark.
- About this map, which opens the methodology page.

The layer and basemap choices are saved on the device. Impaired waters and the three context layers are off by default. There is no Settings or Filters button. The panel never grows past its cap (70dvh on a phone); it scrolls inside.

### Context layers

Three optional layers give context around a place. They are not a score, and there is no per-address readout of them.

| Layer | Source | Classes, the source's own words | File |
| --- | --- | --- | --- |
| Hazard risk (FEMA) | FEMA National Risk Index v1.20 (December 2025), RISK_RATNG, 3232 counties | Very High, Relatively High, Relatively Moderate, Relatively Low, Very Low, Insufficient Data, Not Applicable | `hazard-risk.pmtiles`, 2.3 MB |
| Water stress (WRI) | WRI Aqueduct 4.0 baseline annual, bws_cat and bws_label, 3433 basins in the 50 states and D.C. | Extremely High (>80%), High (40-80%), Medium - High (20-40%), Low - Medium (10-20%), Low (<10%), Arid and Low Water Use, No Data | `water-stress.pmtiles`, 3.3 MB |
| Transmission lines (345 kV+) | HIFLD Electric Power Transmission Lines, February 2025 snapshot via ICPSR DataLumos, 3,467 lines | 345 kV, 500 kV, 735 kV and above, DC | `transmission.pmtiles`, 2.2 MB |

- Both area layers share one sequential blue at 50% opacity, darkest for the highest class on a light map and lightest on a dark one. The two classes outside the scale are gray. Lines are thin and neutral, heavier for a higher class.
- Every layer draws under impaired waters, the search line and the data center pins. A shaded area also draws under the transmission lines, in whichever order the two were turned on.
- A tap shows a tiny popup: the class label and the county (hazard), "Basin in" the state (water), or the voltage and owner (lines). No number beyond a line's voltage, and no sentence. A tap on a pin or a stream opens that instead.
- While a layer is on, its source is credited on a short line of its own just above the map credit, linking to the methodology. It stops short of the zoom buttons and wraps at phone width, so the base credit never grows.
- A layer left on comes back on the next visit, with its legend ready when Layers opens. The choice is saved under its own key (`context-layers`), apart from the other map layers, so the first page load never reads it.
- Each file is fetched by HTTP range request from `public/data/layers/` the first time its layer turns on, and the pmtiles reader loads with it. Nothing is added to the first load.

### Methodology

`/methodology` is the long account of the method, the citations, and the approximations. Unknown routes render a 404 with a link back to the map.

## UI kit

The kit is Tailwind tokens plus a few shared class strings in the components.

### Tokens

`app/globals.css` sets the palette on Tailwind's theme. Neutrals are paper and ink, from `#fff8f1` to `#100e0c`. The blue scale is a spruce accent. `--color-blue-600` is `#185743`. Site dots use `PIN_COLOR`, `#E4572E`, in `lib/domain.ts`. Cancelled dots use `CANCELLED_PIN`, `#78716c`, in `components/data-center-layers.ts`. Page chrome is `#FFF8F1` in light and `#1C1612` in dark (`lib/theme.ts`). Impaired waters are teal. Body type is Geist Sans, then `system-ui`.

### Popup frames

Three frames cover every overlay.

- A MapLibre popup (`.maplibregl-popup.dc-preview`) holds the pin card and the stream card. Both turn the stock close control off and use `PopupFrame` in `components/MapPopup.tsx`.
- A native `<dialog class="detail-dialog">` holds the two detail modals. It slides up on a phone and fades in from `md` up. Reduced motion turns the animation off.
- The Layers popover (`components/LayersMenu.tsx`) is a bottom sheet on a phone and a panel above its button from `md` up. The search result is a card under the search bar, not a popover.

### Close button

Dialogs and popups use a 44px round button, an X icon, and `aria-label="Close"`. The phone Layers sheet uses "Close layers". The result card uses "Clear result". The address field uses "Clear address". Hit targets on icon buttons stay 44px (`iconButton` in `components/SearchForm.tsx`). No X button has a tooltip; the label is for screen readers.

### Tooltip

`components/Tooltip.tsx` labels the icon-only buttons that aren't an X: Search, Use my location, and Map layers. It opens on hover and keyboard focus, not on a tap. `components/InfoTip.tsx` is the info icon for an explanation (impaired waters, air quality, TMDL): it opens on hover, focus or a tap, can hold a link, and Escape closes it before the dialog.

### Active state

The address list marks the keyboard or hover row with `aria-selected` and `bg-neutral-100` (`dark:bg-neutral-800`). Theme and basemap radios use `has-checked` to fill the selected segment. Icon buttons and text buttons use `hover:` and a spruce `focus-visible` outline. A pin's focus ring is `#185743`, or `#3e9a7c` in dark. The open site's circle radius grows by 2px.

### Glossary

| Term | Meaning in the UI |
| --- | --- |
| Distance | Straight-line miles from the searched point to the site's map point. A label, not a rating. |
| ≈ | The distance is to an approximate point. Used for a pin the registry marks approximate, a multi-site pin, or a ZIP-code search. |
| N miles away | The popup headline for a distance; lists and dialogs use "N mi". |
| Operating | The registry status `operational`. |
| Under construction | The registry status `under_construction`. |
| Permitted | The registry status `permitted`. |
| Proposed | The registry status `proposed`. |
| Denied (under appeal) | A local denial that is still in court. It counts in the nearest ranking. Two sites are corrected from the registry's `cancelled` in `data/status-overrides.json`. |
| Cancelled or withdrawn | The registry status `cancelled`. One status, not two. It stays out of the default nearest ranking. |
| Supported, Mixed reception, Contested, Opposed, In litigation | The registry's community reception, shown after the status. |
| Map point is the exact site | The pin was checked on the building. |
| Map point is from a street address | The pin comes from a published street address. Usually within a few hundred feet. Shown as a number, without ≈. |
| Map point is approximate | The registry's `coordinate_precision` is `approximate`. It doesn't say how approximate, so the UI doesn't either. |
| Map point is shared by several sites | One coordinate represents more than one site. |
| Parcel, Exact point, Building outline, Street address, County center, Approximate, Shared point | The line under the map-point note: how precise the point is, then which source placed it (for example "Parcel · Data Centers Near Me"). |
| Sources | Every dataset that lists the site, each linked to its record. |
| Healthy limit | EPA's national standard for that measure. A reading under it meets the standard. |
| Your location | The label when the search used the device. |
| Worst days, worst hours | The year's 98th-percentile day (PM2.5) or daily peak hour (NO2), against EPA's 24-hour or 1-hour standard. |
| Regional reading, not local | The monitor is more than 30 miles from the point. |
| Awaiting EPA approval | A stream assessment newer than the one EPA has approved. |
| Impaired waters | Streams, rivers, lakes, bays, estuaries and monitoring points in EPA Integrated Report categories 4 and 5. |

## Data sources

| Source | What it feeds | Accuracy and checks |
| --- | --- | --- |
| SueDataCenters.org US Data Center Registry, CC BY 4.0, base data Compute Atlas, also CC BY 4.0 | The base: 2,535 sites | The committed file kept all 2,535 source rows (`rejectedRows` is 0). Refresh schema checks require an id, a known status, a known precision, a real coordinate, and a two-letter state. Pins, per-state files, and `data/data-centers.json` must list the same sites. A refresh fails if sites drop more than 10%, status churn exceeds 25%, or the registry falls under 2,000 sites or 50 states. |
| Data Centers Near Me bulk download, ODbL 1.0 (with DataCentersExposed, OpenStreetMap, AI GridWatch) | 880 added sites, 346 sharper pins, capacity | Merged by `scripts/lib/merge.ts`. Same site: same state and county, and within 500 m, or within 3 km with a name or operator match. An approximate Sue pin also matches the one same-named site in its county at any distance. Two named operators within 500 m are neighbors, not one site. The most precise point wins (parcel or exact, then building outline, then street, then county center); a tie keeps the existing point. Pins placed by an override file never move. A merge never changes a status. Status words: operating → operational; permitted and proposed stay; withdrawn and rejected → cancelled. 362 records with `coordinateWithheld` (Cleanview) are never placed; 93 only add themselves to a matching site's source list. Two new records from the same source fold into one only when every distinctive word of one name is in the other, on precise points within 500 m ("Amazon IAD-500" into "IAD-500/501"); other new neighbors within 500 m go to review. Likely matches that fail the rules go to `data/merge-review.json`, unmerged. |
| Epoch AI, AI data centers, CC BY 4.0 | Capacity, and street pins on listed sites | Addresses through the Census geocoder (cached). Never adds a site. |
| OpenStreetMap via Overpass, ODbL | Building outlines on listed sites | Named `telecom=data_center` or `building=data_center`. Never adds a site. When Overpass is down the build uses the last cached answer and logs its date; with nothing cached it fails, so the OSM pin upgrades never drop out quietly. |
| Exa, then the Census geocoder (`data/address-overrides.json`) | Street-address pins | Exa returns an address and a page URL, not coordinates. The point is kept only in the same state and county and within 25 km of the registry pin. Checked against sites whose location was already known, 97% of these points fell within 500 m. |
| Permit text and the Census geocoder (`data/location-overrides.json`) | Some exact pins | A plant location stated in a permit can replace an approximate pin and is labeled exact. |
| Checked buildings (`data/precision-overrides.json`) | Exact label | Applied when a pin was checked on the building and has not moved. An exact pin is left alone by a later address placement. |
| EPA Air Quality System annual summaries, five years | PM2.5 and NO2 for a search and for every site's detail view | Public download, not the keyed API. Each pollutant comes from its nearest monitor within 50 miles; with none, the row says so. Each shows the annual mean against the annual standard, the 98th-percentile day or hour against the short-term standard, and the annual means over five years. Over 30 miles is labeled regional. A single year is not a compliance finding. The air is the air at the monitor. |
| EPA AirNow | Current AQI for a searched address or a site's pin, only when `AIRNOW_API_KEY` is set | Closest monitor within 50 miles. A reading older than four hours is dropped. If the API is down, the public hourly file is the fallback. Device location does not call AirNow. |
| EPA ATTAINS map service and web services | Impaired-stream tiles, the popup, and the stream dialog | Tiles are simplified to about 20 meters and cached for a day. The newest unapproved assessment is labeled. If the web services fail, the dialog keeps the approved assessment from the map service. |
| Photon (OpenStreetMap) | Address suggestions | Live. Not stored as the dataset. |
| US Census Bureau geocoder | Typed addresses, shared links, and address-level pins | Public domain coordinates. |
| FEMA National Risk Index v1.20, public domain | Hazard risk layer | FEMA's own county feature layer (the data download page now redirects), generalized to about 500 m by FEMA's server. A live service has no file checksum, so the build pins what it can: FEMA's own count must be 3,232, paging moves by what each page returned and stops only on an empty page, every county must arrive exactly once, and the SHA-256 of the sorted county FIPS list must match v1.20's. It also fails on a missing field, a class label not in the list above, zero features, or a file over its budget (4.5 MB). |
| WRI Aqueduct 4.0, CC BY 4.0 | Water stress layer | The pinned `aqueduct-4-0-water-risk-data.zip`, checked by SHA-256. US basins only, simplified to about 500 m. Same checks; budget 6 MB. |
| HIFLD transmission lines, public domain, February 2025 snapshot via ICPSR DataLumos | Transmission layer | DataLumos needs a browser, so the zip is downloaded by hand and checked by SHA-256. VOLTAGE 345 and up; -999 and unknown dropped. Same checks; budget 2.6 MB. |
| OpenFreeMap, OpenMapTiles, OpenStreetMap | Default basemap | Tile credits stay on the map and on the methodology page. |
| Esri World Imagery | Satellite basemap | Attribution is on the map while satellite is selected. |

`npm run data:refresh` rebuilds the committed files from Sue and five years of AQS annual files. Impaired waters stay live and are not part of that refresh. The monthly GitHub Action opens a pull request. It does not merge.

## Loading, empty, and error states

| Situation | What the UI does |
| --- | --- |
| Map code still loading | A neutral full-frame fill. The map is client-only. |
| Registry pins fail to load | An alert: "Couldn't load the data centers. Check your connection and reload the page." |
| Search in flight | The Search button reads "Searching…" and the icon pulses. |
| Address found, pins not ready | The card says "Finding the nearest data centers…" and is `aria-busy`. |
| The status filters hide every site | "No data centers match your filters. Turn on more statuses to see distances." |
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
