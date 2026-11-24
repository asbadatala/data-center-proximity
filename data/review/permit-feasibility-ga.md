# Georgia air permits: feasibility

Spike only. Nothing here is wired into the app. Every count below was requested live on 2026-11-24 unless a line says otherwise.

**Verdict: go.** Georgia EPD already publishes a searchable permit index for the data-center SIC codes, and both the permit and the review narrative are text PDFs. A prototype (`scripts/spikes/ga-permits.ts`) fetches them and parses generator counts. It is good enough to build on, and not good enough to load into the app without a review pass.

## 1. What is there, and how

Source: [Georgia EPD Air Permit Search](https://air.gaepd.org/Permits). There is no `robots.txt` (the URL returns 404). The search is a GET:

`https://air.gaepd.org/Permits/Search?Permit=7374&Sort=Name&p=2`

`Permit` accepts a permit number or an SIC prefix. `Name` is a partial facility-name match. Results are 25 per page. Each row has a facility (AIRS) id, name, permit number, issuance date, permit type (SIP or Title V), a link to the permit PDF (`/Permits/View/OP-#####`) and, for anything recent, a narrative PDF (`/Permits/View/ON-#####`). Both links return `application/pdf` with a real text layer.

| Query | Rows | What it is |
| --- | --- | --- |
| SIC `7374` (computer processing and data preparation) | 48 | The set the question names. 26 facilities, several with a chain of amendments. |
| SIC `7375` (information retrieval) | 6 | Two Switch campuses, "The Keep" and "The Keep 2". |
| SIC `7376` (computer facilities management) | 43 | Microsoft's three Atlanta facilities, an older Equinix, and the QTS sites filed as Quality Investment Properties. |
| SIC `7379` | 1 | An NCR retail-products permit from 2003. Not a data center. |
| Name `data center` | 18 | Adds AT&T (SIC 4813) and Travelers (SIC 4911). Drops anything whose name omits those words. |
| Name `Google` | 10 | One facility, Douglas County, filed under SIC **7389**, so the 7374 search never sees it. |

Union of SIC 7374, 7375 and 7376 is **97 permit rows and 37 facilities**. Adding the name queries for "data center" and "Google" brings it to **40 facilities and 113 rows**, which is what the prototype fetches. Microsoft, QTS and Google are the reason a 7374-only pull is the wrong list.

The permit number encodes the SIC, the county, the facility and the class: `7374-097-0098-S-01-0` is SIC 7374, county 097, facility 0098, class `S` (synthetic minor; `V` is Title V), series 01, amendment 0. Issuance date and permit type are columns, so status and date do not require opening the PDF.

## 2. Can the equipment be parsed? Sample of 10

All 74 current permit and narrative PDFs for the 37 SIC facilities downloaded and extracted with `pdftotext`. **73 have a text layer. One does not:** Travelers Data Center, permit `4911-135-0223-S-01-1` (2004), a 4-page scan. OCR of its first page is a cover letter, not an equipment table.

A new permit's cover states the project in one or two sentences ("construction and operation of a data center including the installation of 49 diesel fired emergency generators"). The narrative restates it and usually has an equipment list. Ratings are written as `3,000 kW` or `2.75 MW`. Fuel is diesel in every facility that states one. Amendments are the weak case: the cover restates the *original* permit and then describes only the change ("bringing the total to 54 generators", or a redesignation that mentions no number).

The prototype keeps every count it finds (cover, amendment total, narrative, equipment-list prose, source-id ranges) and flags disagreement. Across all 40 facilities it got a count for 34, two signals agreeing for 15, a complete count-times-kW for 14, and a Census geocode for 27.

The committed sample is every fourth facility by name (`data/review/ga-permits-sample.json`). Each of these ten was checked against the PDF text:

| Facility | Script | What the PDF says | Verdict |
| --- | --- | --- | --- |
| ADP Data Center (DC1) | 5 × 2,000 kW, diesel | Four existing plus one new, each 2,000 kW diesel. | Count and kW right. The other signals still say 4, so it is flagged. |
| Amazon ATL089 | 321, diesel, no kW | "321 diesel-fired emergency generators (316 critical and 5 ancillary)". | Count right. The id range stops at the 316, so the signals disagree and there is no kW total. |
| Core Scientific, Dalton 01 | 8, 21,600 kW, diesel | Seven 3,000 kW plus one 600 kW, "total maximum output of 21.6 MW". | Right, and the signals agree. |
| DB Data Center Boulder Park (DataBank) | 74, diesel, no kW | Narrative: "74 diesel-fired emergency generators". No rating anywhere in the permit or the narrative. | Count right. kW is not in the document. |
| Edged Energy Atlanta | no count | The latest document is an amendment. The restated original scope says 75 diesel engine sets ("PowerBlocks"); the amendment itself only redesignates them as emergency. | Miss. The number is in the PDF, one paragraph above the sentence the parser reads. |
| Flexential, Douglasville | 54, diesel, no kW | "bringing the total to 54 generators". The restated original permit says 21. | Count right. kW is in a table (2.5 MW and 2.74 MW) that the prose parser does not rebuild. |
| Microsoft FTY01 | 63, diesel, no kW | Three buildings, source ids GN1–GN21, GN22–GN42 and GN43–GN63, 21 engines each. | 63 matches the printed ranges. The narrative lists GN43 at the end of one range and the start of the next, so a person should confirm that id once. |
| QTS Atlanta (Quality Investment Properties Metro) | 231, diesel, no kW | Narrative: "a data center with 231 diesel-fired emergency generators". Source ids give 232. | Count right. No single kW total; the Title V equipment table has ratings per group. |
| SI ATL01A (T5 / STACK) | 6, 12,750 kW | Five 2,500 kW plus one 250 kW life-safety generator. | Right. |
| Travelers Data Center | nothing | Scanned PDF, no narrative. | Correctly reported as unreadable. |

So **8 of the 10 counts match the PDF**, one count is absent because the PDF is a scan, and one count is missed on an amendment whose number is in a different sentence. Fuel was diesel wherever the document stated it. kW was recovered only when every group in the chosen sentence had a rating (3 of these 10). Issuance date and SIP-versus-Title-V come from the search row and matched the PDF cover on the ones checked.

## 3. Match to the Sue registry

The registry CSV (`https://suedatacenters.org/data-centers.csv`, fetched 2026-11-24) has **97 Georgia sites**: 29 operational, 13 under construction, 21 permitted, 23 proposed, 11 cancelled. 86 of the 97 are `approximate` coordinates.

The prototype's join is a first pass, not the Virginia matcher. It geocodes the permit's facility address with the Census geocoder and then looks for the same operator in that county. Result on the 40 facilities: **22 marked likely, 3 possible, 15 unmatched.** Nine of the 22 likely matches have no geocode, so "likely" there means only "the only site of that operator in the county". Where both points exist, the close ones are convincing (QTS Atlanta 0.16 mi, Flexential Douglasville 0.19 mi, T5 Alpharetta 0.12 mi, Aligned's geocoded address is 5.4 mi from the registry's approximate point).

The other direction, registry sites with no permit, is the larger set. Proposed and cancelled sites usually have nothing filed yet. Operators Sue lists that this pull did not find a permit for include Digital Realty, CoreSite, CleanSpark's mining sites, and most of the speculative campuses. Google's Douglas County permit was found; its LaGrange permit was not, under either the SIC search or the name search.

A production match should reuse `scripts/lib/air-match.ts` (operator aliases, building codes such as ATL06, street address, distance) and emit the same review report Virginia has. Expect something like half of the operational and under-construction registry sites to match, and most proposed sites to stay unmatched. That ratio was not measured with the Virginia matcher; the 22/40 figure is the spike's own join.

## 4. Terms, limits, blockers

- No `robots.txt`. No terms page turned up on the permit site, and no `Retry-After` or rate-limit header was returned. About 120 requests (searches plus 74 PDFs plus geocodes) completed without a block. That is not a published permission to crawl.
- PDFs are permanent per URL (`OP-29094` is one document), so they cache like Virginia's.
- The blocker is coverage, not access. SIC 7374 misses Microsoft (7376) and Google (7389). A name search for "Compass" returns a chemical plant. The reliable net is the three SIC prefixes plus a short list of operator names, then a person dropping the non-data-centers (AT&T, Travelers, the old HP site).

## 5. Effort

Go. The collector and a first parser already run. What remains is the same shape as the Virginia pipeline, on a smaller set:

- Fold the search and the PDF fetch into the environment build, reusing `cachedGet`, `cachedBytes`, `pdfText` and the Census geocoder.
- Teach the parser the two sentences it misses: an amendment that restates the original scope, and an equipment table whose rows are not prose. That is what turns 15 agreeing facilities into most of the 40.
- Reuse the Virginia matcher and write a review markdown. Budget a manual look at the facilities whose signals disagree (25 of 40 today) and at the 6 with no count.
- Google is a standing exception: one facility, SIC 7389, and its current document is an amendment that does not restate the generators. Its count has to come from an older permit in the same series.

No new services, no OCR except the single 2004 Travelers scan, and no change to the app until a review report exists.
