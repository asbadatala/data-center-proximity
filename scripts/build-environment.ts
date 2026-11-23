/**
 * Builds the environmental context data the app ships with:
 *   data/air-permits.json                Virginia DEQ air permits and EPA ECHO compliance, matched to registry sites
 *   data/review/air-permit-matches.md    every match and non-match, for auditing the matching
 *   data/air-monitors.json               annual PM2.5 and NO2 means at EPA regulatory monitors in and around the area
 *   public/data/impaired-streams.geojson Virginia's impaired stream segments in the area, for the map overlay
 *   data/impaired-streams-source.json    where and when the overlay came from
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
  GeneratorSummary,
  ImpairedStreamsSource,
} from "../lib/environment";
import { joinFacilities, siteJurisdiction, matchSite, type AirFacility, type SiteMatch } from "./lib/air-match";
import { aqsAnnualUrl, parseAnnualMonitors, unzipFirst } from "./lib/aqs";
import { ATTAINS_LINES_URL, attainsQueryUrl, toImpairedStreams } from "./lib/attains";
import { archivedUrl, captureDate, capturesUnder, latestCapture } from "./lib/archive";
import { DEQ_PAGE_URL, latestPermits, parseDeqTable, parseGenerators, type DeqRow } from "./lib/deq";
import { echoCountyUrl, echoReportUrl, parseEchoFacilities, type EchoRow } from "./lib/echo";
import { cachedArcgis, cachedBytes, cachedGet } from "./lib/fetch-cache";
import { pdfText } from "./lib/pdf-text";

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

/** Reads generator counts from each permit's PDF. Null when the PDF is missing or unreadable. */
async function readPermitPdfs(permits: DeqRow[], archived: boolean) {
  const captures = archived
    ? await capturesUnder("https://www.deq.virginia.gov/home/showpublisheddocument/", "application/pdf")
    : null;
  const out = new Map<DeqRow, { generators: GeneratorSummary | null; note: string }>();
  for (const p of permits) {
    if (!p.pdfUrl) {
      out.set(p, { generators: null, note: "no PDF link" });
      continue;
    }
    // Only the exact document version the table links to; an older version may list other equipment.
    const capture = captures?.get(p.pdfUrl);
    if (captures && !capture) {
      out.set(p, { generators: null, note: "PDF not archived" });
      continue;
    }
    try {
      const { bytes } = await cachedBytes(capture ? archivedUrl(capture) : p.pdfUrl);
      const parsed = parseGenerators(await pdfText(bytes));
      out.set(p, "generators" in parsed ? { generators: parsed.generators, note: "read" } : { generators: null, note: parsed.unreadable });
    } catch (err) {
      out.set(p, { generators: null, note: String(err).slice(0, 80) });
    }
  }
  return out;
}

async function echoFacilities() {
  const rows: EchoRow[] = [];
  let retrieved = "";
  for (const j of JURISDICTIONS) {
    const res = await cachedGet(echoCountyUrl(j.fips), (b) => void parseEchoFacilities(b));
    rows.push(...parseEchoFacilities(res.body));
    retrieved = day(res.fetchedAt) > retrieved ? day(res.fetchedAt) : retrieved;
    // ECHO throttles bursts of requests.
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { rows, retrieved };
}

function toRecord(m: SiteMatch, pdfs: Map<DeqRow, { generators: GeneratorSummary | null }>): AirRecord {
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
  pdfNotes: Map<DeqRow, { note: string }>,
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
    "matches, never as certain. See the methodology page for the rules.",
    "",
    "## Matches",
    "",
    "| Site | Map point | Confidence | Why | Miles | Facility | Generators from PDF | Also matched to |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const s of sites) {
    for (const m of matches.get(s.id) ?? []) {
      const others = (sitesFor.get(m.facility) ?? []).filter((id) => id !== s.id);
      const pdf = m.facility.permit ? pdfNotes.get(m.facility.permit)?.note : "no DEQ permit";
      lines.push(
        `| ${cell(s.name)} (${s.id}) | ${s.precision} | ${m.confidence} | ${cell(m.reason)} | ${m.miles === null ? "" : m.miles.toFixed(2)} | ${cell(facilityLabel(m.facility))} | ${cell(pdf)} | ${cell(others.join(", "))} |`,
      );
    }
  }
  lines.push("", "## Sites with no match", "", "| Site | Operator | Map point | Nearest data center air facility |", "| --- | --- | --- | --- |");
  for (const s of sites) {
    if (matches.get(s.id)?.length) continue;
    const nearest = facilities
      .filter((f) => f.point)
      .map((f) => ({ f, miles: haversineMiles(s.lat, s.lon, f.point!.lat, f.point!.lon) }))
      .sort((a, b) => a.miles - b.miles)[0];
    lines.push(
      `| ${cell(s.name)} (${s.id}) | ${cell(s.operator)} | ${s.precision} | ${nearest ? `${cell(facilityLabel(nearest.f))}, about ${nearest.miles.toFixed(2)} mi` : ""} |`,
    );
  }
  lines.push("", "## DEQ permits matched to no site", "", "| Permit | Facility | Locality | Issued | ECHO join |", "| --- | --- | --- | --- | --- |");
  for (const f of facilities) {
    if (!f.permit || sitesFor.has(f)) continue;
    lines.push(`| ${f.permit.registration} | ${cell(f.permit.facility)} | ${f.permit.locality} | ${f.permit.issued ?? ""} | ${f.joinedBy ?? "none"} |`);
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

  const echo = await echoFacilities();
  const facilities = joinFacilities(permits, echo.rows);
  const joined = facilities.filter((f) => f.permit && f.echo).length;
  log.push(`ECHO: ${echo.rows.length} air facilities in the covered jurisdictions; ${joined} joined to DEQ permits`);

  const sites = (dataCenters as DataCenter[]).filter((d) => siteJurisdiction(d) !== null);
  const matches = new Map(sites.map((s) => [s.id, matchSite(s, facilities, sites)]));

  const asOf = [page.retrieved, echo.retrieved].sort().at(-1)!;
  const dataset: AirPermitsDataset = {
    asOf,
    deq: { url: DEQ_PAGE_URL, retrieved: page.retrieved, via: page.via, permits: permits.length, pdfsRead },
    echo: { url: "https://echo.epa.gov/tools/web-services/facility-search-air", retrieved: echo.retrieved, facilities: echo.rows.length },
    sites: Object.fromEntries(sites.map((s) => [s.id, matches.get(s.id)!.map((m) => toRecord(m, pdfs))])),
  };

  const count = (c: string, kind: "permit" | "echo") =>
    sites.filter((s) => matches.get(s.id)!.some((m) => m.confidence === c && m.facility[kind])).length;
  log.push(
    `Matched ${sites.length} registry sites: DEQ permit exact ${count("exact", "permit")}, likely ${count("likely", "permit")}; ` +
      `ECHO exact ${count("exact", "echo")}, likely ${count("likely", "echo")}; ` +
      `no match ${sites.filter((s) => !matches.get(s.id)!.length).length}`,
  );

  await mkdir(path.join(root, "data", "review"), { recursive: true });
  await writeFile(path.join(root, "data", "air-permits.json"), JSON.stringify(dataset, null, 1) + "\n");
  await writeFile(
    path.join(root, "data", "review", "air-permit-matches.md"),
    reviewReport(sites, matches, facilities, pdfs, asOf),
  );
  log.push(`Wrote data/air-permits.json and data/review/air-permit-matches.md`);
}

// About 20 miles past the covered area, so homes near its edges still find their nearest monitor.
const MONITOR_MARGIN_DEG = 0.3;

async function writeAirMonitors() {
  const [[west, south], [east, north]] = COVERAGE_BOUNDS;
  const bounds: [[number, number], [number, number]] = [
    [west - MONITOR_MARGIN_DEG, south - MONITOR_MARGIN_DEG],
    [east + MONITOR_MARGIN_DEG, north + MONITOR_MARGIN_DEG],
  ];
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
    const monitors = parseAnnualMonitors(unzipFirst(zip.bytes), bounds);
    const dataset: AirMonitorsDataset = { asOf: day(zip.fetchedAt), year, url: aqsAnnualUrl(year), monitors };
    await writeFile(path.join(root, "data", "air-monitors.json"), JSON.stringify(dataset, null, 1) + "\n");
    const has = (p: "pm25" | "no2") => monitors.filter((m) => m.readings[p]).length;
    log.push(`AQS ${year}: ${monitors.length} monitors, ${has("pm25")} with PM2.5, ${has("no2")} with NO2. Wrote data/air-monitors.json`);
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
}

async function main() {
  await writeAirPermits();
  await writeAirMonitors();
  await writeImpairedStreams();
  console.log(log.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
