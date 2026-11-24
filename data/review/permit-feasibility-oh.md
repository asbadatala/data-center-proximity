# Ohio air permits: feasibility

Spike only. Nothing here is wired into the app. Requests were made live on 2026-11-24. Where a number comes from a search that was too noisy to be a census, it says so.

**Verdict: go, and budget the discovery rather than the parsing.** Ohio does not publish a data-center permit list. Two public systems cover the equipment, both reachable without an account, and the issued permits are text PDFs with a consistent equipment section. The work is finding the right facility names. A full-text search for "data center" does not do that.

## 1. What is there, and how

Ohio EPA retired its old issued-permit search. The replacement, stated on the old page, is the eDocument system: <https://edocpub.epa.ohio.gov/publicportal/>. It is an ASP.NET WebForms page. A request with no `Accept` header is rejected by the firewall ("Request Rejected"); the same request with `Accept: text/html` returns the form. Searching is two POSTs: one to select document type Permit, one to submit the keyword fields and full text. There is no SIC field. Program can be set to `AIR PERMIT`. Results include a document id, and the PDF is `ViewDocument.aspx?docid=`. A page of 600 rows took about 20 to 35 seconds.

A full-text search for `data center`, restricted to air permits, returned **217 documents and 58 entity names**. Reading the names, almost all are steel mills, refineries and factories whose permits happen to contain those words. The data-center names in that pile were Aligned, Citi Midwest, CyrusOne Lebanon, EdgeConneX New Albany and Vantage.

Searching the operator's own name works when the name is distinctive:

| Full text | Documents | Entities that are actually that operator |
| --- | --- | --- |
| CyrusOne | 11 | 2 facilities: New Albany (Licking, facility `0145000619`, permit P0138459) and Lebanon (Warren, `1483000509`, P0136107). |
| Vantage | 21 | 2: Vantage Data Centers (Licking, `0145000610`) and Vantage Data Centers OH2 (Fairfield, correspondence only in this result). The other three entities are unrelated. |
| Cologix | 22 | 3: Columbus (`0125043211`), COL 5 (Delaware, `0121000483`), Johnstown (Licking, `0145000630`). |
| QTS | 7 | 2 facility ids, both New Albany (Licking): `0145000602` and `0145000603`. |
| EdgeConneX | 7 | 2: New Albany Energy Center (`0145000616`) and New Albany North (`0145000626`). |
| Aligned Data | 203 | 3 Aligned entities (CMH01, Conesville, NEO01 Sandusky) buried in 57 names. "Data" matches too much. |
| Google | 5 | None of the four entity names on the page contained Google. |
| Equinix | 0 | |
| Databank | 0 | |
| Microsoft | 248 | None named Microsoft. The transmittal letter on a final permit tells the holder to open the file in "Microsoft Word", so the word is in nearly every permit. |
| Meta | 26 | Metal-processing companies. The word matches inside "metal". |

A separate search for `Meta Platforms` (218 documents) did surface the **CMH campus series**, which is how the large central-Ohio campuses are named in the permit system: CMH050, 051, 052, 070, 071, 072, 082, 086, 091, 098, 116, 170, 205, 220. PDFs were opened for CMH072, CMH098 and CMH170; they are emergency-generator permits for data centers. The other campus names are search hits whose PDFs were not opened.

So the issued-permit side is a real set of at least the facilities named above (on the order of 25 facilities once the CMH campuses are counted, not a verified statewide total). There is no query that returns "all of them".

The second source is the permit-by-rule dashboard, for engines that never go through a PTI. It is a Tableau workbook embedded from `analytics.das.ohio.gov`, site `EPAPUB`, workbook `PermitByRulePermits`. The homepage is a menu of 15 permit-by-rule types. The emergency-generator sheet is published as a view whose CSV is anonymous:

`https://analytics.das.ohio.gov/t/EPAPUB/views/PermitByRulePermits/PBR3Dashboard.csv`

Fetched 2026-11-24: **11,803 rows, 7,926 facilities**, one row per emission unit, with county, facility name and id, street address, a free-text description, an effective date and the regulating office. A name screen (operator names plus "data center") kept **25 facilities**. That screen is a heuristic, not a classification Ohio publishes. It includes enterprise and telecom sites (Citi, Cleveland Clinic, Nationwide, Verizon) and it misses anything whose name does not say what it is.

The two systems split the population. A campus that accepts a 500-hour, per-engine permit-by-rule stays in the CSV (Cologix Columbus has 8 engines there, CyrusOne Lebanon 11, EdgeConneX New Albany 6). A campus that needs a facility-wide limit graduates to a PTI, PTIO or Title V permit and disappears from the useful part of the CSV. Sue's biggest Ohio operators (AWS, Google, Microsoft, QTS, Vantage, Aligned) are in the second group.

Draft permits also appear on the public-comment site, <https://ohioepa.commentinput.com>. One was opened: CMH232 in Shelby County, draft PTI P0141118 (comment period into December 2026), linked as a PDF on S3. Its notice states the equipment in one sentence. Drafts were not searched systematically. The comment site's `robots.txt` allows general crawling and asks named search engines for a crawl delay of 100.

## 2. Can the equipment be parsed? Sample of 10

Twelve final or draft PDFs were downloaded from eDocument and one draft from the comment site. All twelve eDocument files are text PDFs (22 to 93 pages, several megabytes). None is a scan. The first pages are a transmittal letter. The parseable part is the table of contents, which lists each emissions-unit group with its source ids, plus an authorization block with facility id, permit number, permit type, issue date, effective date and expiration date.

Ten of them:

| Document | What the text gives | Parse |
| --- | --- | --- |
| Aligned CMH01, final PTI P0140511, issued 2026-08-31, initial installation | Groups of 3,000 kWe gensets, ids P001–P063 listed one by one, then a second group with SCR. | Count by listing ids. The text layer misread one id as "POSO", so a counted list can be off by one. Rating and the word generator are in the heading. |
| Vantage, final P0140550, effective 2026-06-01 | Administrative modification whose description is a fuel change (hydrogenated vegetable oil). Group heading: "Emergency Generators: P001 through P0132". An equipment line says 2,750 kWe (4,043 bhp) CAT 3516E. | The range parses. "P0132" is the kind of text-layer glitch to check. The modification description itself has no count, because the count did not change. |
| Cologix Columbus, final P0141555, effective 2026-10-26 | Group of emergency engines B009–B018. Body text gives 2,500 kW on those units. | Count from the id list. Rating is in the body, not the heading. |
| CyrusOne New Albany, final P0138459, effective 2025-11-18 | Authorization text: "Initial install FEPTIO for 145 emergency generators at a data center". Group: "P001 through P145", heading includes "2.25MW Diesel-Fired". | The best of the set. Count, rating, fuel and the words "data center" are all in labeled or headed text. |
| CyrusOne Lebanon, final P0136107, effective 2024-08-12 | Five groups (P001–P008, P010, P011, then P012–P032, P033), ratings in the body such as 2,180 kWm. | Countable, but only by combining the groups. No single sentence states the total. |
| QTS New Albany, final P0138241, effective 2025-06-30 | Administrative modification "to revise model of 2 emergency generator units to CAT Model C32". The only group in the contents is two 1,250 kWe units. | A latest-document parser under-counts. The facility total lives in an earlier permit. Same trap as a Georgia amendment. |
| EdgeConneX New Albany Energy Center, final P0137967, effective 2025-08-19 | 47 natural-gas Jenbacher engines (P001–P047) and 16 linear generators (P048–P063). | Parses cleanly, and it is not a diesel backup plant. Fuel has to be read from the heading or the generator count will be filed under the wrong kind. |
| CMH072, final Title V P0138861, effective 2026-11-23 | "2,500 kW … P001 through P026; 2,800 kW … P027 through P052; 2,750 kW … P053 through P148", plus a 1,500 kWe group. | Count, three ratings and diesel are in one contents entry. This is the shape to aim the parser at. |
| CMH170, final P0140211, effective 2026-06-02 | Four groups, "P001 through P054", then single units. Diesel emergency generators. | Ranges parse. Ratings were not in the contents line. |
| CMH098, final PTI, effective 2026-03-05 | "Group 1 Diesel-Fired Emergency Generators: P001 through P384", plus two more units. | Range and fuel parse. 384 is a range, so no list to mis-OCR. |

The CMH232 draft (P0141118, comment-site PDF, also text) is the easiest of all: the notice sentence is "184 generators at 2.75 MW, four at 1.60 MW, one at 400 kW and one at 250 kW, fueled by ULSD or HVO".

Date and status do not depend on the equipment parse. The eDocument result row carries the document date and a subtype (approval, draft for public comment, correspondence). The authorization block repeats issue date, effective date, expiration date and permit type in labeled fields. Both were present on every final permit opened.

On the permit-by-rule CSV, the count is the number of distinct emission-unit ids at a facility, and the effective date is a column. Of the 11,803 rows, 7,874 mention a kW, MW or horsepower figure and 4,238 mention a fuel. Of the 25 name-screened data-center facilities, 16 have a size on at least half their units. CyrusOne Lebanon's rows are specific ("Kohler Model 2000REOZMD; Max. Power Output 2,180 kWm / 2,923 BHP"); CMH01 Holdings' rows say "Phase 1 Generator 1" with no size. The same unit can appear twice, once per effective date, so a count has to dedupe on emission-unit id. Nothing in the CSV says "data center" as a type.

## 3. Match to the Sue registry

The registry CSV fetched 2026-11-24 has **137 Ohio sites**: 63 operational, 28 under construction, 6 permitted, 35 proposed, 5 cancelled. The operators with the most sites are Amazon Web Services (19), Cologix (6), Google (6), CyrusOne (5), Microsoft (5) and QTS (5).

No full join was run. Two partial checks were:

- Against the 25 permit-by-rule facilities, a crude test (operator's first word, plus the county or the city appearing in the address) hits **12 of the 137** registry sites. That is Cologix, CyrusOne's smaller sites, EdgeConneX, H5, Ark, Encore, DataBank. It misses the hyperscale campuses, because those are not in the permit-by-rule set.
- The PTI names line up with the registry by eye for CyrusOne New Albany and Lebanon, Vantage, QTS New Albany, EdgeConneX New Albany, Aligned CMH01, and the CMH campus numbers, which are the ids Sue uses for AWS around Columbus, New Albany and Licking County. Google, Equinix and Databank returned no air-permit entity under those names. Microsoft could not be tested by full text, for the reason above. Those absences were not confirmed by an entity-name search under a subsidiary, so they are "not found", not "no permit exists".

Sue's Ohio coordinates are mostly approximate, and one operator holds several campuses in Licking and Franklin counties. A distance-only join will collide. The Virginia matcher (operator alias, building code, street, then distance) is the right tool once each permit's street address is geocoded. Expect the operational AWS, CyrusOne, QTS, Vantage, Aligned, Cologix and EdgeConneX sites to match, and the proposed sites to have no permit yet. That expectation was not measured.

## 4. Terms, limits, blockers

- eDocument is a public records search; the help page describes it as a library of documents the agency issued or received. No numeric rate limit was published and none was hit. The practical limit is speed: a search is two round trips and often 20 seconds, and the firewall drops a request that does not look like a browser accept header.
- The permit-by-rule CSV is one anonymous GET. No login was required. The workbook was read through Tableau's session bootstrap to learn the view name; the CSV URL then worked without a session.
- The comment site allows crawling in `robots.txt`, with a crawl delay of 100 for the major search-engine agents.
- The blocker is discovery. There is no industry code. Full text on ordinary words ("data", "meta", "microsoft", "platforms") returns the wrong hundreds of documents. A collector has to search a maintained list of operator and campus names, then keep the rows whose entity name matches.

## 5. Effort

Go. Two collectors, then the same PDF and matching work as Georgia.

- Permit-by-rule: one HTTP GET and a CSV parse. Dedupe emission-unit ids, pull kW or horsepower and fuel out of the description, and keep a row only when the description actually has them. Small.
- Issued permits: a postback client for eDocument, a name list seeded from the Sue operators plus the campus codes (CMH, and whatever the next search turns up), and a PDF parser aimed at the emissions-unit-group headings and the authorization block. Cache each PDF by document id.
- Plan on reading the previous permit when the latest document is an administrative modification. QTS New Albany is the example.
- Then the Virginia matcher and a review markdown. The review is the large part, because the name search will keep dragging in strangers and because several campuses share a county.

Parsing a permit, once you have it, is in the same shape as Georgia and a bit cleaner, because the group heading already says "P001 through P145" and often the kW. Finding the permit is the part Georgia's SIC index does for free.
