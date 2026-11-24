# Permit data gaps: diagnosis and result

Written before the fixes, then updated with what each fix recovered. Numbers are from the build of 2026-11-23
(before) and 2026-11-24 (after), both from the Internet Archive copy of DEQ's permit list dated 2026-11-15.

| | Before | After |
| --- | --- | --- |
| Registry sites in covered jurisdictions with any air match shown | 31 / 67 | 37 / 67 |
| Of those, with a DEQ permit | 30 / 67 | 37 / 67 |
| DEQ permit matches that are `exact` | 8 sites | 13 sites |
| Sites with generator counts from a matched permit | 17 | 26 |
| DEQ permit PDFs whose generators were read | 91 / 143 | 110 / 143 |
| Sites with no match shown | 36 | 30 |
| Matches held back for manual review (not shown in the app) | 0 | 4 sites |

## 1. Why 52 of 143 permit PDFs were not read

| Cause | PDFs | Fixable? |
| --- | ---: | --- |
| Scan; the PDF's own text layer is vendor OCR in column order, so a row's description and rating are not adjacent | 21 | Partly: 4 were readable by our own OCR (rows come out in reading order) |
| Digital text, table layout the parser rejected | 26 | Mostly: see below |
| Permit PDF is not in the Internet Archive (permits issued after the archive's last crawl) | 5 | No: nothing to read. Stays "PDF not archived" |

The digital failures were these layouts, each fixed in `scripts/lib/deq.ts`:

- Counts spelled out without parentheses ("Six Caterpillar engine generator sets") or in words above 20
  ("One hundred and thirty-one (131)").
- A row that names generators twice ("generator sets, each with ... SR4B generator").
- Fire pumps, cooling towers and unit references ("Generator 20 through 24") mistaken for generator rows or counts.
- The `Equipment List` heading also appearing in the permit's conditions, and tables that end in a footnote or in
  "Specifications included in tables above" rather than "... in the permit".

A second problem turned up while checking the 91 PDFs that *were* read: **11 of them were silently undercounted.**
The parser stopped at the first footnote, so a "Previously Permitted Equipment" table that came after it was
never counted (for example 74212-3 read as 2 emergency + 140 non-emergency units; the permit lists 13 + 260;
74240-3 read 27 emergency units, the permit lists 110). Tables are now read whole, equipment a permit replaces is
excluded (73355-21), and the parser gives up rather than guess when:

- a description sits apart from its rating (column-ordered scan text), which previously let the first rating be
  dropped (72296-5 read 15 of 20 generators) or a window of six rows count as one (73199-3, 73798-1);
- an OCR row holds two engines, or a rating sits outside every row.

Every newly read or changed count was checked by hand against the permit's table.

### Still unread (33)

| Why | Permits |
| --- | --- |
| Scan, text layer and OCR both unusable (skewed or low-quality pages, rows OCR cannot separate) | 71804-4, 72296-5, 72368-4, 73158-3, 73160-6, 73162-3, 73170-1, 73180-4, 73199-3, 73200-3, 73643-5, 73717-3, 73798-1, 73954-1, 73977-2, 73995-5, 74060-2 |
| Digital, the table's own numbers disagree (reference ranges vs counts) or rows run together | 73369-3, 73853-13, 74085-5, 74107-6, 74112-5, 74126-4, 74154-5, 74163-9, 74232-2, 74262-4 |
| No equipment table (a letter or a different permit form) | 73670-14 |
| PDF not archived | 74118-4, 74150-3, 74239-2, 74332-2, 74342-2 |

The exact reason for each is in the "DEQ permit PDFs whose generators could not be read" table of
`air-permit-matches.md`. Reading these safely needs either a person or a better OCR than tesseract gets from
these scans; guessing a count would be worse than showing none.

## 2. Why 36 of 67 sites had no match

| Cause | Sites | Outcome |
| --- | ---: | --- |
| Not built yet (proposed 5, cancelled 2, permitted 6, under construction 2): no permit is expected, or it is not filed yet | 15 | The details card now says so plainly |
| Permit filed under a shell-company name, so the building code is only on the permit's cover page ("Iskander (LC-1A) ... Lohrasp Ventures (LC3)", "Gazelle Ventures (ACC10)") | 3 | Fixed: CloudHQ LC1, LC3 (likely), Digital Realty ACC10 (exact) |
| Permit covers several buildings (cover page lists "VA3 ... VA7"); the permit name carries no code | 2 | Fixed: NTT VA5, VA7 (exact) |
| Permit's ECHO record has a shared placeholder coordinate, so distance could not be checked | 2 | Fixed from the geocoded permit address: CoreSite VA3, QTS Ashburn 1 (likely) |
| Same operator's permit is a few tenths of a mile away and nothing else ties them | 4 | Not matched; flagged for review (within 0.5 mi) |
| No permit from this operator appears near the site | 10 | Not matched |

Details of the 15 operating sites still unmatched (14 of the original 36, plus Boone Blvd below):

| Site | Why no match |
| --- | --- |
| Digital Realty IAD38 | Only Digital permit nearby is 73670-14 at 0.39 mi (review); the PDF has no equipment table. Nearest permit within 0.05 mi is QTS's |
| Digital Realty IAD41 | Digital Filigree 74308-1 at 0.33 mi (review) |
| Digital Realty ACC9, IAD42, IAD43, IAD44, IAD73 | No Digital Realty permit within 0.25 mi; nearest permits are Aligned, STACK, QTS, CyrusOne and Verizon, which are other operators |
| Digital Realty 8100 Boone Blvd (former DuPont Fabros VA3) | Was a "likely" match to 73162-3 (VA3) 5.9 mi away; the registry point is approximate and the code is the only evidence, so it is now held for review |
| Iron Mountain VA-6 | 74112-5 at 0.39 mi (review); the PDF is not readable |
| Equinix Ashburn Campus (DC1-DC15) | Approximate point for a whole campus; its permits are matched to the DC2 and DC3 building records instead |
| Google Arcola | No permit names Google; Wheeler Data Center (74152-5) is 0.40 mi away and could be a tenant, which nothing confirms |
| Lumen Ashburn, Lumen McLean 1 | Nearest permits belong to NTT and Zayo |
| NTT VA8 | 74120-7 lists VA3 to VA7, not VA8; nearest permit is Sabey's |
| PowerHouse ABX-1 | Nearest permit is Equinix's, 0.11 mi away |

An operating data center with no match may still hold a permit under another name, or be below DEQ's thresholds, so
the card says only that none was matched.

## 3. Matching changes

- Building codes now also come from each permit's cover page: the label beside each address ("LC2 - 44621 Waxpool
  Road"), "Building DC3", and a code beside the holder's name ("(ACC10)").
- Cover-page street addresses are placed on the map with the Census geocoder (143 of 262 addresses placed), so a
  permit has points of its own where ECHO's coordinate is a placeholder.
- Confidence levels: `exact` (operator and building code), `likely` (operator plus a name word, or operator or code
  plus a precise point within 0.25 mi, or the operator's only site and facility in a county), and a new `review`
  level (same operator 0.25 to 0.5 mi apart, or a building code more than 3 mi from every point). Review matches are
  written to the report and never to the app.
- A permit for one building does not match another building code of the same operator, however close. This fixed
  Equinix DC2, which had been matched to the permit for DC3 ("Building DC3").
- A permit joins an ECHO facility by street address only when exactly one unclaimed ECHO facility is there.
