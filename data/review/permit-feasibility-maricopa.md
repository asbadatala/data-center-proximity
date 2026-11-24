# Maricopa County air permits: feasibility

Spike only. Nothing here is wired into the app. Requests were made live on 2026-11-24.

**Verdict: go.** The county already types data centers in the facility layer, with coordinates, permit number and status, and the technical support document states the generator count, the model, the rating and the fuel in a standard paragraph. The facility list is one query. The generator counts are a second pass over those PDFs, and a third of the typed data centers had no public documents yet.

## 1. What is there, and how

The county's records page (<https://www.maricopa.gov/5847/Air-Quality-Records-And-Data-Portals>, reviewed by the county on 4 September 2026) points at a map viewer, <https://gis.maricopa.gov/aqd/recordsviewer/>. The viewer's own help says the attribute table lists every air-quality facility and can be exported to CSV, and that a search can be filtered by facility type. The Export-to-CSV button was not clicked. The map reads a public ArcGIS layer, and that layer was queried directly:

`https://gis.maricopa.gov/arcgis/rest/services/AQD/ImpactFacility/MapServer/0`

The layer is "the location of all Maricopa County Air Quality Department regulated facilities, including those that are shut down or not yet installed". Fields include facility id and name, street, city, parcel, facility type, permit number, permit class, operating status, latitude and longitude, and a link into the document system.

Facility type is a controlled vocabulary. Two values mention data centers:

| Facility type | Count |
| --- | --- |
| `Data Centers (>100 MW)` | 31 |
| `Data/Switch /Fulfillment Centers, Warehouses` | 77 |

The 31 are the list worth taking. Each row has a facility id (`F041223`), a name, a street, a city, a permit class (Minor, Synthetic Minor or Title V), an operating status (`Operating` or `Not Yet Installed`), a permit status code, coordinates, a one-line description, and an OnBase link. **26 of the 31 have a permit number. Five do not** (HEGIC North, MD-PHX1, Project Eagle, and two others with status `PI` or `N`). Names include Aligned, Compass (two), CyrusOne (Chandler and Mesa), Microsoft (Broadway, Citrus, Olive), QTS (two), Vantage (two), STACK (`SI PHX02A`, `PHX069`), EdgeConneX's `PHX11`, and several campuses filed under a project name (`PHX065`, `IB10 Hermosa Ranch`, `Platypus Development`).

The 77 are a mixture. The names include Digital Realty (three), Edged Phoenix, H5 Chandler, Expedient, a Nestle data center, GoDaddy, and also Target, Marshalls, Macy's, Ross and several Amazon fulfillment buildings. It is not safe to take the type as "data center". A name filter would recover some real sites and would need a person to drop the warehouses. That filter was not built.

`Generator, Stationary (ATO)` is a third type, 745 facilities, and it is generators of every kind, not data centers.

Documents sit in OnBase. The facility's `OnBaseWebLink` is `https://edms.maricopa.gov/aq/index.html?OBKey__3635_1=<facility id>`. That page is a public custom query (query id 391). Its API accepts a JSON POST with no login:

`POST https://edms.maricopa.gov/aq/api/CustomQuery/KeywordSearch`
`{"QueryID":"391","Keywords":[{"value":"F041223","id":3635}],"QueryLimit":200}`

The response lists documents by name, date and type (TSD, signed final permit, application, inspection report, modeling files). The PDF is a GET of `/aq/api/Document/<id>/`. All 31 facilities were queried. **13 returned documents. 18 returned none**, and those 18 are mostly `Not Yet Installed`. CyrusOne Chandler hit the query limit of 200, so that facility has at least 200 public documents and the list is truncated. Across the 13, the names include 85 documents tagged TSD.

The county also runs a separate Air Quality Data Viewer at `aqdata.maricopa.gov` for records newer than September 2019. That site is a JavaServer Faces application behind a disclaimer, and it was not searched. The OnBase results already include 2022 and 2023 TSDs, so the split is not a hard wall, but a document that exists only in the newer system would have been missed. That gap was not measured.

## 2. Can the equipment be parsed? Sample of 10

The latest TSD was downloaded for every facility that had one (13 PDFs). All 13 are text PDFs, 7 to 18 pages. None is a scan. Each opens with a header (facility number, business name, permit number, facility type `Data Center`, date prepared) and a **PROCESS DESCRIPTION** that states the engines. The signed permit is a separate document and was not opened. Status and dates come from the facility layer and from the TSD header, not from an equipment table.

Ten of the thirteen:

| TSD | Process description | Parse |
| --- | --- | --- |
| Vantage AZ1, F041223, prepared 2023-04-05 | 22 engines already permitted (6 and 16 Caterpillar 3516E at 4,043 bhp) and 99 more of the same model requested. Diesel. | The numbers, the model and the rating are one paragraph. The paragraph does not print the sum. A parser that keeps the first "total of N" records 22 and drops the 99. |
| Microsoft Broadway, F006261, 2022-10-11 | 41 engines on site before this modification: 40 Cummins QSK95-G9 at 5,051 bhp and one QSK23-G7 at 1,220 bhp, then the engines being added. Diesel. | Same shape as Vantage. Prior total and addition are both stated, with ratings. |
| Microsoft Citrus, F006434, 2023-02-06 | Same 40-plus-1 split at the same ratings. | Same. |
| Microsoft Olive, F006370, 2023-01-20 | Same 40-plus-1 split. | Same. Three Microsoft TSDs, one template. |
| QTS, F006699, 2022-11-08 | 34 engines before the modification, 148 requested, "bringing the total number of stationary diesel backup generators to 182", models MTU 16V4000G84S at 3,350 bhp and CAT 3516C at 3,633 bhp. The mix between the two models is explicitly undecided. | The total is printed. Per-model counts are not, and the text says so. |
| Iron Mountain, F002655 (filed as Phoenix Data Center), 2021-08-11 | "The facility has 65 compression-ignition emergency engines", then bullets: 1 Cummins at 352 hp, 8 Caterpillar 3516B at 3,285 hp, and so on. | Count plus a full breakdown. Bullets parse less neatly than a sentence, and the first bullet was enough to see the pattern. |
| Compass PHX I, F006341, 2019-03-26 | "Upon completion the datacenter will operate 256 diesel emergency generators", each a Cummins derated from 2 MW to 1.825 MW. | One sentence has the count, the fuel and the rating. |
| Phoenix 1, F006627, 2023-06-12 | "operates 37 emergency engines", with a 19.96 ton NOx cap. | Count is there. The rating is not in that sentence. |
| Aligned (PHX01–PHX05), F004209, 2023-04-26 | Originally 88 Cummins, revised to 58, with a table by building (22, 8, 8, 20) and the two models. Diesel. | The current count is the revised one. A parser has to notice "revised" or it will keep 88. |
| Platypus, F003392, 2021-12-07 | "Currently equipped with 49", "permitted to operate a total of 81", "reduced to 69", then a table of seven groups with model and rated bhp, plus a fire pump. | Three different totals in one paragraph, and a table that adds up. This one needs a person or a rule about which number wins. |

The other three downloaded TSDs (CyrusOne Chandler 2018, MECP1 Mesa 2022, PH Data Center 2021) are the same kind of document. The 2018 CyrusOne text describes the facility and a history of modifications without a single standing total in the opening paragraph; the count there is in the history and the equipment list. MECP1 states the facility and "add 14 new" engines in the history line. PH Data Center states 76 engines as 72 plus 3 plus 1 with models and bhp.

Ratings are in brake horsepower, sometimes also MW. Nothing in these ten used kW as the primary figure. Fuel was diesel in every one of the ten. Permit class, operating status and permit number are columns on the facility, so they do not depend on the PDF. The TSD adds the date it was prepared and the revision it belongs to.

## 3. Match to the Sue registry

The registry CSV fetched 2026-11-24 has **49 Maricopa County sites** (the county is stored as both `Maricopa` and `Maricopa County`). 12 of the 49 have exact coordinates; the rest are approximate.

The facility layer has coordinates for all 31, so a join is possible. A first pass, using an operator word within 8 miles or any registry site within 0.25 miles, found a candidate for **17 of the 31**. Several are solid: CyrusOne Chandler at 0.06 mi, Vantage AZ1 at 0.12 mi, Compass Goodyear at 0.28 mi, Iron Mountain at 0.04 mi, the Aligned Union Hills campus at 0.03 mi, STACK PHX02 at 0.24 mi. Several are weak or wrong: Microsoft Broadway joined a different Microsoft site 2.2 miles away, and "Project Eagle" joined an unrelated registry row because both names contain "project". Coded names with no nearby registry point (Aligned PHX06, PHX065, QTS Glendale, Compass PHX II) matched nothing.

From the registry side, **25 of the 49** sites sit within a mile of one of the 31 facility points, and **17 sit more than 3 miles from all of them**. The mile figure is overlap, not identity: approximate registry points in Goodyear and Mesa land near several campuses. The 17 that are far are mostly proposed or smaller sites, which would have to be looked for in the mixed warehouse type or which have no permit yet.

A production join should use the Virginia matcher rather than nearest-neighbor. The ingredients are better here than in Georgia or Ohio, because the county already stores a coordinate and a street for every facility. Expect the named, operating campuses to match, and expect the proposed registry sites and the `Not Yet Installed` facilities with no documents to stay unmatched. That split was not measured beyond the 17-of-31 first pass.

## 4. Terms, limits, blockers

- The county's records page says the viewers are provided for the public, no account is required, and the records are available online without a public-records request. The data viewer's disclaimer is an accuracy disclaimer ("as is", no warranty). It does not state a rate limit or a ban on scripted reading. No `robots.txt` was found at `gis.maricopa.gov` (404).
- The ArcGIS query and the OnBase JSON search both answered without a key. Thirty-one facility queries and thirteen PDF downloads completed in one pass. The one limit that actually bound was `QueryLimit: 200` on the document search, which truncated CyrusOne Chandler.
- The practical blockers are the document gap and the type gap. Eighteen of the 31 typed data centers returned no public documents, so they have a location and a status and no generator count. The mixed facility type holds more data centers and also warehouses, and the newer data viewer was not searched.

## 5. Effort

Go. This is the smallest of the three to reach a facility list, and the generator step is a prose parser rather than a new kind of document.

- Facility list: one paged ArcGIS query, filtered to `Data Centers (>100 MW)`, cached. Coordinates, class, status and permit number are columns. A day of wiring, not a new pipeline.
- Counts: for each facility, the keyword search, the newest TSD, and a parser for the process-description paragraph (count, added units, model, bhp, fuel). The ten sampled paragraphs are regular enough to parse, with an explicit rule for "N already plus M added" and for a paragraph that states three different totals. Write the disagreement out, as the Georgia prototype does.
- Signed permits were not sampled. If the TSD and the permit ever disagree, the permit wins, and checking that is a second PDF per facility for the 13 that have documents.
- Matching reuses the Virginia matcher against 49 registry sites and 31 facilities. The review set is small enough to read in full.
- Anything under 100 MW, and any site filed only as a warehouse or a fulfillment center, is out of the typed list. Pulling those means a name filter on the 77 and a person confirming them. Leave that until the 31 are in.

The county has done the classification Georgia and Ohio leave to us. That is the reason to do Maricopa first.
