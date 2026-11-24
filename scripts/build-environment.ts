/**
 * Builds the environmental context data the app ships with:
 *   data/air-permits.json                Virginia DEQ air permits and EPA ECHO compliance, matched to registry sites
 *   data/review/air-permit-matches.md    every match and non-match, for auditing the matching
 *   public/data/air-monitors.json        annual PM2.5 and NO2 means at every U.S. EPA regulatory monitor, loaded on demand
 *   public/data/impaired-streams.geojson Virginia's impaired stream segments in the area, for the map overlay
 *   data/impaired-streams-source.json    where and when the overlay came from
 *   public/data/stream-assessments.json  the same streams' newest assessment cycle (needs DATA_GOV_API_KEY; skipped without it)
 *
 * Reads data/data-centers.json, so rerun this after `npm run data` changes the registry.
 * Raw downloads are cached in .cache/raw (gitignored). Pass --refresh to refetch.
 * Run with: npm run data:environment
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import dataCenters from "../data/data-centers.json";
import { COVERAGE_BOUNDS, JURISDICTIONS, type DataCenter } from "../lib/domain";
import { haversineMiles } from "../lib/geo";
import type {
  AirMonitorsDataset,
  AirPermitsDataset,
  AirRecord,
  Confidence,
  GeneratorSummary,
  ImpairedStreamsSource,
} from "../lib/environment";
import {
  joinFacilities,
  siteJurisdiction,
  matchSite,
  facilityPoints,
  type AirFacility,
  type PermitPlace,
  type SiteMatch,
} from "./lib/air-match";
import { aqsAnnualUrl, parseAnnualMonitors, unzipFirst } from "./lib/aqs";
import { ATTAINS_LINES_URL, attainsQueryUrl, toImpairedStreams } from "./lib/attains";
import { createAttainsApi, fetchStreamAssessments } from "./lib/attains-rest";
import { archivedUrl, captureDate, capturesUnder, latestCapture } from "./lib/archive";
import {
  DEQ_PAGE_URL,
  latestPermits,
  parseDeqTable,
  parseGeneratorRows,
  parseGenerators,
  type DeqRow,
  type GeneratorParse,
} from "./lib/deq";
import { echoCountyUrl, echoReportUrl, parseEchoFacilities, type EchoRow } from "./lib/echo";
import { cachedArcgis, cachedBytes, cachedGet } from "./lib/fetch-cache";
import { geocodeAddress } from "./lib/geocode";
import { ocrAvailable, ocrPdf } from "./lib/ocr";
import { pdfText } from "./lib/pdf-text";
import { permitIdentity, type PermitIdentity } from "./lib/permit-identity";

const root = process.cwd();
const log: string[] = [];
const day = (iso: string) => iso.slice(0, 10);

/** Rejects a page whose table didn't parse, so a changed layout or an error page isn't cached. */
function checkDeqPage(html: string) {
  const rows = parseDeqTable(html).length;
  if (rows < 50) throw new Error(`DEQ page: only ${rows} permit rows parsed`);
}

async function deqPage() {
  try {
    const live = await cachedGet(DEQ_PAGE_URL, checkDeqPage);
    return { html: live.body, retrieved: day(live.fetchedAt), via: "deq.virginia.gov", archived: false };
  } catch (err) {
    // DEQ's CDN refuses some automated clients, so fall back to the Internet Archive's copy.
    log.push(`DEQ page not reachable (${String(err).slice(0, 80)}), using the Internet Archive`);
    const capture = await latestCapture(DEQ_PAGE_URL);
    if (!capture) throw new Error("DEQ page: no archived copy either");
    const { body } = await cachedGet(archivedUrl(capture), checkDeqPage);
    const date = captureDate(capture);
    return { html: body, retrieved: date, via: `Internet Archive copy of ${date}`, archived: true };
  }
}

type PdfRead = { generators: GeneratorSummary | null; note: string; identity: PermitIdentity | null };

/**
 * Reads generator counts and the cover page's addresses from each permit's PDF. Scans whose text layer
 * can't be read are OCR'd when tesseract is installed. Generators are null when the PDF is missing or unreadable.
 */
async function readPermitPdfs(permits: DeqRow[], archived: boolean) {
  const captures = archived
    ? await capturesUnder("https://www.deq.virginia.gov/home/showpublisheddocument/", "application/pdf")
    : null;
  const ocr = await ocrAvailable();
  if (!ocr) log.push("OCR skipped: pdftoppm and tesseract are not both installed");
  const out = new Map<DeqRow, PdfRead>();
  for (const p of permits) {
    if (!p.pdfUrl) {
      out.set(p, { generators: null, note: "no PDF link", identity: null });
      continue;
    }
    // Only the exact document version the table links to; an older version may list other equipment.
    const capture = captures?.get(p.pdfUrl);
    if (captures && !capture) {
      out.set(p, { generators: null, note: "PDF not archived", identity: null });
      continue;
    }
    try {
      // A permit PDF's URL carries its document version, so a cached copy is the same document. Key it by that URL
      // rather than the archive capture's, so a newer capture of an unchanged permit isn't fetched again.
      const { bytes } = await cachedBytes(capture ? archivedUrl(capture) : p.pdfUrl, { immutable: true, cacheKey: p.pdfUrl });
      let text: string | null = null;
      let parsed: GeneratorParse;
      try {
        text = await pdfText(bytes);
        parsed = parseGenerators(text);
      } catch (err) {
        parsed = { unreadable: String(err).replace(/^Error: /, "").slice(0, 80) };
      }
      let identity = text ? permitIdentity(text) : null;
      let note = "generators" in parsed ? "read" : parsed.unreadable;
      if (!("generators" in parsed) && ocr) {
        const scanned = await ocrPdf(bytes);
        const rows = parseGeneratorRows(scanned);
        if ("generators" in rows) {
          parsed = rows;
          note = "read by OCR";
        } else {
          note = `${note}; OCR: ${rows.unreadable}`;
        }
        if (!identity?.addresses.length) identity = permitIdentity(scanned);
      }
      out.set(p, { generators: "generators" in parsed ? parsed.generators : null, note, identity });
    } catch (err) {
      out.set(p, { generators: null, note: String(err).slice(0, 80), identity: null });
    }
  }
  return out;
}

/** Census-geocodes each permit's street addresses, one at a time (the geocoder drops concurrent requests). */
async function permitPlaces(permits: DeqRow[], pdfs: Map<DeqRow, PdfRead>) {
  const places = new Map<DeqRow, PermitPlace>();
  let addresses = 0;
  let placed = 0;
  for (const p of permits) {
    const identity = pdfs.get(p)?.identity;
    if (!identity || (!identity.addresses.length && !identity.codes.size)) continue;
    const points: PermitPlace["points"] = [];
    for (const a of identity.addresses.slice(0, 10)) {
      addresses++;
      try {
        const hit = await geocodeAddress(`${a.street}, ${identity.city ?? ""} VA`.replace(/\s+/g, " "));
        // A different house number means the geocoder found another street, not this one.
        if (hit && hit.matched.startsWith(a.street.split(" ")[0])) {
          points.push({ lat: hit.lat, lon: hit.lon, street: a.street });
          placed++;
        }
      } catch {
        // An address the geocoder can't answer is simply not placed.
      }
    }
    places.set(p, { ...identity, points });
  }
  log.push(`Permit addresses: ${placed} of ${addresses} placed on the map by the Census geocoder`);
  return places;
}

async function echoFacilities() {
  const rows: EchoRow[] = [];
  let retrieved = "";
  for (const j of JURISDICTIONS) {
    const res = await cachedGet(echoCountyUrl(j.fips), (b) => void parseEchoFacilities(b));
    rows.push(...parseEchoFacilities(res.body));
    retrieved = day(res.fetchedAt) > retrieved ? day(res.fetchedAt) : retrieved;
  }
  return { rows, retrieved };
}

/** Review matches go in the review report only. */
const shown = (m: SiteMatch): m is SiteMatch & { confidence: Confidence } => m.confidence !== "review";

function toRecord(m: SiteMatch & { confidence: Confidence }, pdfs: Map<DeqRow, PdfRead>): AirRecord {
  const { permit, echo } = m.facility;
  return {
    confidence: m.confidence,
    reason: m.reason,
    permit: permit && {
      facility: permit.facility,
      registration: permit.registration,
      issued: permit.issued,
      program: permit.program,
      pdfUrl: permit.pdfUrl,
      generators: pdfs.get(permit)?.generators ?? null,
    },
    echo: echo && {
      name: echo.name,
      reportUrl: echoReportUrl(echo.registryId),
      status: echo.status,
      classification: echo.classification,
      complianceStatus: echo.complianceStatus,
      quartersInViolation: echo.quartersInViolation,
      inspections: echo.inspections,
      lastInspection: echo.lastInspection,
      formalActions: echo.formalActions,
      penaltiesUsd: echo.penaltiesUsd,
    },
  };
}

const cell = (s: string | number | null | undefined) => String(s ?? "").replace(/\|/g, "\\|");
const facilityLabel = (f: AirFacility) =>
  [f.permit && `DEQ ${f.permit.registration} ${f.permit.facility}`, f.echo && `ECHO ${f.echo.registryId} ${f.echo.name}`]
    .filter(Boolean)
    .join(" / ");

function reviewReport(
  sites: DataCenter[],
  matches: Map<string, SiteMatch[]>,
  facilities: AirFacility[],
  pdfNotes: Map<DeqRow, { note: string; generators: GeneratorSummary | null }>,
  asOf: string,
): string {
  const sitesFor = new Map<AirFacility, string[]>();
  for (const [id, ms] of matches) for (const m of ms) sitesFor.set(m.facility, [...(sitesFor.get(m.facility) ?? []), id]);
  const lines = [
    "# Air permit match review",
    "",
    `Generated by \`npm run data:environment\` from sources retrieved up to ${asOf}. Each registry site in the covered`,
    "jurisdictions is matched to Virginia DEQ air permits and EPA ECHO air facilities by operator, building code,",
    "name and, where both locations are precise, distance. **Likely** matches are shown in the app as possible",
    "matches, never as certain. **Review** matches are plausible but not safe to show; they are not in the app",
    "until a person confirms them. See the methodology page for the rules.",
    "",
    "## Matches",
    "",
    "| Site | Map point | Confidence | Why | Miles | Facility | Generators from PDF | Also matched to |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  const matchRow = (s: DataCenter, m: SiteMatch) => {
    const others = (sitesFor.get(m.facility) ?? []).filter((id) => id !== s.id);
    const pdf = m.facility.permit ? pdfNotes.get(m.facility.permit)?.note : "no DEQ permit";
    return `| ${cell(s.name)} (${s.id}) | ${s.precision} | ${m.confidence} | ${cell(m.reason)} | ${m.miles === null ? "" : m.miles.toFixed(2)} | ${cell(facilityLabel(m.facility))} | ${cell(pdf)} | ${cell(others.join(", "))} |`;
  };
  for (const s of sites) for (const m of (matches.get(s.id) ?? []).filter(shown)) lines.push(matchRow(s, m));

  lines.push(
    "",
    "## Matches flagged for manual review",
    "",
    "Not in the app. Confirm one by adding the operator or building code that ties it to the site, or leave it out.",
    "",
    "| Site | Map point | Confidence | Why | Miles | Facility | Generators from PDF | Also matched to |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const s of sites) for (const m of (matches.get(s.id) ?? []).filter((m) => !shown(m))) lines.push(matchRow(s, m));

  lines.push(
    "",
    "## Sites with no match",
    "",
    "| Site | Operator | Status | Map point | Nearest data center air facility |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const s of sites) {
    if ((matches.get(s.id) ?? []).some(shown)) continue;
    const nearest = facilities
      .flatMap((f) => facilityPoints(f).map((p) => ({ f, miles: haversineMiles(s.lat, s.lon, p.lat, p.lon) })))
      .sort((a, b) => a.miles - b.miles)[0];
    lines.push(
      `| ${cell(s.name)} (${s.id}) | ${cell(s.operator)} | ${s.status} | ${s.precision} | ${nearest ? `${cell(facilityLabel(nearest.f))}, about ${nearest.miles.toFixed(2)} mi` : ""} |`,
    );
  }
  lines.push("", "## DEQ permits matched to no site", "", "| Permit | Facility | Locality | Issued | ECHO join |", "| --- | --- | --- | --- | --- |");
  for (const f of facilities) {
    if (!f.permit || sitesFor.has(f)) continue;
    lines.push(`| ${f.permit.registration} | ${cell(f.permit.facility)} | ${f.permit.locality} | ${f.permit.issued ?? ""} | ${f.joinedBy ?? "none"} |`);
  }
  lines.push("", "## DEQ permit PDFs whose generators could not be read", "", "| Permit | Facility | Why |", "| --- | --- | --- |");
  for (const [p, r] of pdfNotes) {
    if (!r.generators) lines.push(`| ${p.registration} | ${cell(p.facility)} | ${cell(r.note)} |`);
  }
  lines.push("", "## DEQ permit PDFs read by OCR", "", "Scans whose text layer was unreadable. Check these against the PDF.", "", "| Permit | Facility |", "| --- | --- |");
  for (const [p, r] of pdfNotes) {
    if (r.note === "read by OCR") lines.push(`| ${p.registration} | ${cell(p.facility)} |`);
  }
  return lines.join("\n") + "\n";
}

async function writeAirPermits() {
  const page = await deqPage();
  const allRows = parseDeqTable(page.html);
  const permits = latestPermits(allRows.filter((r) => r.jurisdiction));
  log.push(`DEQ: ${allRows.length} permit rows statewide (${page.via}), ${permits.length} registrations in the covered jurisdictions`);

  const pdfs = await readPermitPdfs(permits, page.archived);
  const pdfsRead = [...pdfs.values()].filter((p) => p.generators).length;
  log.push(`DEQ PDFs: generators read from ${pdfsRead} of ${permits.length}`);

  const places = await permitPlaces(permits, pdfs);
  const echo = await echoFacilities();
  const facilities = joinFacilities(permits, echo.rows, places);
  const joined = facilities.filter((f) => f.permit && f.echo).length;
  log.push(`ECHO: ${echo.rows.length} air facilities in the covered jurisdictions; ${joined} joined to DEQ permits`);

  const sites = (dataCenters as DataCenter[]).filter((d) => siteJurisdiction(d) !== null);
  const matches = new Map(sites.map((s) => [s.id, matchSite(s, facilities, sites)]));

  const asOf = [page.retrieved, echo.retrieved].sort().at(-1)!;
  const dataset: AirPermitsDataset = {
    asOf,
    deq: { url: DEQ_PAGE_URL, retrieved: page.retrieved, via: page.via, permits: permits.length, pdfsRead },
    echo: { url: "https://echo.epa.gov/tools/web-services/facility-search-air", retrieved: echo.retrieved, facilities: echo.rows.length },
    sites: Object.fromEntries(sites.map((s) => [s.id, matches.get(s.id)!.filter(shown).map((m) => toRecord(m, pdfs))])),
  };

  const count = (c: string, kind: "permit" | "echo") =>
    sites.filter((s) => matches.get(s.id)!.some((m) => m.confidence === c && m.facility[kind])).length;
  log.push(
    `Matched ${sites.length} registry sites: DEQ permit exact ${count("exact", "permit")}, likely ${count("likely", "permit")}, review ${count("review", "permit")}; ` +
      `ECHO exact ${count("exact", "echo")}, likely ${count("likely", "echo")}; ` +
      `no match shown ${sites.filter((s) => !matches.get(s.id)!.some(shown)).length}`,
  );
  log.push(
    `Sites with any DEQ permit shown: ${sites.filter((s) => matches.get(s.id)!.some((m) => shown(m) && m.facility.permit)).length} of ${sites.length}`,
  );

  await mkdir(path.join(root, "data", "review"), { recursive: true });
  await writeFile(path.join(root, "data", "air-permits.json"), JSON.stringify(dataset, null, 1) + "\n");
  await writeFile(
    path.join(root, "data", "review", "air-permit-matches.md"),
    reviewReport(sites, matches, facilities, pdfs, asOf),
  );
  log.push(`Wrote data/air-permits.json and data/review/air-permit-matches.md`);
}

// The file is fetched by the browser when a result is shown.
const MONITORS_MAX_BYTES = 200_000;

async function writeAirMonitors() {
  // The most recent full year EPA has published; the current year's file is partial.
  const thisYear = new Date().getUTCFullYear();
  for (const year of [thisYear - 1, thisYear - 2]) {
    let zip;
    try {
      zip = await cachedBytes(aqsAnnualUrl(year));
    } catch {
      log.push(`AQS: no ${year} annual file yet`);
      continue;
    }
    const monitors = parseAnnualMonitors(unzipFirst(zip.bytes));
    const dataset: AirMonitorsDataset = { asOf: day(zip.fetchedAt), year, url: aqsAnnualUrl(year), monitors };
    const json = JSON.stringify(dataset);
    if (json.length > MONITORS_MAX_BYTES) throw new Error(`air monitors: ${json.length} bytes, over ${MONITORS_MAX_BYTES}`);
    await mkdir(path.join(root, "public", "data"), { recursive: true });
    await writeFile(path.join(root, "public", "data", "air-monitors.json"), json + "\n");
    const has = (p: "pm25" | "no2") => monitors.filter((m) => m.readings[p]).length;
    log.push(
      `AQS ${year}: ${monitors.length} monitors, ${has("pm25")} with PM2.5, ${has("no2")} with NO2, ${(json.length / 1024).toFixed(0)} KB. Wrote public/data/air-monitors.json`,
    );
    return;
  }
  throw new Error("AQS: no annual file found");
}

// The overlay ships to every browser that turns it on.
const STREAMS_MAX_BYTES = 300_000;

async function writeImpairedStreams() {
  const { data, fetchedAt } = await cachedArcgis<Parameters<typeof toImpairedStreams>[0]>(attainsQueryUrl(COVERAGE_BOUNDS));
  const streams = toImpairedStreams(data);
  const json = JSON.stringify(streams);
  if (json.length > STREAMS_MAX_BYTES) throw new Error(`impaired streams: ${json.length} bytes, over ${STREAMS_MAX_BYTES}`);
  await mkdir(path.join(root, "public", "data"), { recursive: true });
  await writeFile(path.join(root, "public", "data", "impaired-streams.geojson"), json + "\n");
  const source: ImpairedStreamsSource = {
    asOf: day(fetchedAt),
    url: ATTAINS_LINES_URL,
    cycles: [...new Set(streams.features.map((f) => f.properties.cycle))].sort(),
    segments: streams.features.length,
  };
  await writeFile(path.join(root, "data", "impaired-streams-source.json"), JSON.stringify(source, null, 1) + "\n");
  log.push(
    `ATTAINS: ${data.features.length} line features, ${streams.features.length} impaired assessment units, ` +
      `${(json.length / 1024).toFixed(0)} KB. Wrote public/data/impaired-streams.geojson`,
  );
  return streams.features.map((f) => f.properties.id);
}

// Each overlay stream's newest and newest EPA-approved cycle, from the ATTAINS REST API.
const ASSESSMENTS_MAX_BYTES = 600_000;
const ASSESSMENTS_ORG = "21VASWCB";

/**
 * Without DATA_GOV_API_KEY, or when the API can't be read, the committed sidecar stays as it is and the app
 * shows the map service's data for any stream it doesn't cover.
 */
async function writeStreamAssessments(ids: string[]) {
  const key = process.env.DATA_GOV_API_KEY?.trim();
  if (!key) {
    log.push("ATTAINS REST: DATA_GOV_API_KEY is not set, so public/data/stream-assessments.json was left as committed.");
    return;
  }
  let units: Awaited<ReturnType<typeof fetchStreamAssessments>>;
  try {
    units = await fetchStreamAssessments(ASSESSMENTS_ORG, ids, createAttainsApi(key));
    if (!Object.keys(units).length) throw new Error("the API returned no assessments for any overlay stream");
  } catch (err) {
    const message = `ATTAINS REST: ${String((err as Error)?.message ?? err)}. public/data/stream-assessments.json was left as committed.`;
    console.warn(`::warning::${message}`);
    log.push(message);
    return;
  }
  const sorted = Object.fromEntries(Object.entries(units).sort(([a], [b]) => a.localeCompare(b)));
  const json = JSON.stringify({ asOf: day(new Date().toISOString()), org: ASSESSMENTS_ORG, units: sorted });
  if (json.length > ASSESSMENTS_MAX_BYTES) throw new Error(`stream assessments: ${json.length} bytes, over ${ASSESSMENTS_MAX_BYTES}`);
  await writeFile(path.join(root, "public", "data", "stream-assessments.json"), json + "\n");
  const awaiting = Object.values(units).filter((u) => u.latest.status === "awaiting").length;
  log.push(
    `ATTAINS REST: ${Object.keys(units).length} of ${ids.length} streams, ${awaiting} with a newest cycle awaiting EPA approval, ` +
      `${(json.length / 1024).toFixed(0)} KB. Wrote public/data/stream-assessments.json`,
  );
}

async function main() {
  await writeAirPermits();
  await writeAirMonitors();
  await writeStreamAssessments(await writeImpairedStreams());
  console.log(log.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
