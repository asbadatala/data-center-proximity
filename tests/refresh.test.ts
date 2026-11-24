import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { minIntervalMs, retryDelayMs } from "../scripts/lib/fetch-cache";
import {
  REFRESH_FILES,
  diffSnapshots,
  renderNoChange,
  renderReport,
  sameExceptFetchDates,
  sanityProblems,
  schemaProblems,
  warnings,
  type Snapshot,
} from "../scripts/lib/refresh";

const read = (file: string) => readFileSync(file, "utf8");
const load = (): Snapshot => ({
  dataCenters: JSON.parse(read(REFRESH_FILES.dataCenters)),
  sitePins: JSON.parse(read(REFRESH_FILES.sitePins)),
  siteDetails: Object.fromEntries(
    readdirSync(REFRESH_FILES.siteDetails).map((f) => [f.replace(/\.json$/, ""), JSON.parse(read(`${REFRESH_FILES.siteDetails}/${f}`))]),
  ),
  manifest: JSON.parse(read(REFRESH_FILES.manifest)),
  airPermits: JSON.parse(read(REFRESH_FILES.airPermits)),
  airMonitors: JSON.parse(read(REFRESH_FILES.airMonitors)),
  streamsSource: JSON.parse(read(REFRESH_FILES.streamsSource)),
  streams: JSON.parse(read(REFRESH_FILES.streams)),
  streamAssessments: JSON.parse(read(REFRESH_FILES.streamAssessments)),
  review: read(REFRESH_FILES.review),
});

/** Every test gets its own copy of the committed data to damage. */
const fresh = () => structuredClone(load());
const TODAY = "2026-12-01";

describe("the committed data passes its own checks", () => {
  it("has no schema problems", () => {
    expect(schemaProblems(load())).toEqual([]);
  });

  it("is within the sanity bounds of itself", () => {
    expect(sanityProblems(load(), load())).toEqual([]);
  });
});

describe("schema checks", () => {
  it("fail on an empty registry download", () => {
    const s = fresh();
    s.dataCenters = [];
    s.manifest.dataCenters.kept = 0;
    expect(schemaProblems(s).join("\n")).toMatch(/data-centers\.json: empty/);
  });

  it("fail on an empty ECHO or DEQ source", () => {
    const s = fresh();
    s.airPermits.echo.facilities = 0;
    s.airPermits.deq.permits = 0;
    const problems = schemaProblems(s).join("\n");
    expect(problems).toMatch(/ECHO returned no air facilities/);
    expect(problems).toMatch(/DEQ permit table had no permits/);
  });

  it("fail on a stream assessment that is neither approved nor awaiting", () => {
    const s = fresh();
    const [id, unit] = Object.entries(s.streamAssessments.units)[0];
    (unit.latest as { status: string }).status = "pending";
    expect(schemaProblems(s).join("\n")).toMatch(new RegExp(`stream-assessments\\.json ${id}: newest cycle is missing or malformed`));
  });

  it("fail on an approved newest cycle that also names an approved cycle", () => {
    const s = fresh();
    const unit = Object.values(s.streamAssessments.units).find((u) => u.latest.status === "awaiting")!;
    const approved = unit.approved!;
    (unit as { latest: unknown; approved: unknown }).latest = approved;
    expect(schemaProblems(s).join("\n")).toMatch(/an approved newest cycle has a separate approved cycle/);
  });

  it("fail on empty monitors and an empty streams file", () => {
    const s = fresh();
    s.airMonitors.monitors = [];
    s.streamsSource.segments = 0;
    s.streams.features = [];
    const problems = schemaProblems(s).join("\n");
    expect(problems).toMatch(/air-monitors\.json: empty source/);
    expect(problems).toMatch(/impaired-streams-source\.json: empty source/);
  });

  it("fail on duplicate ids, unknown statuses or precisions, impossible coordinates and bad state codes", () => {
    const s = fresh();
    s.dataCenters[1].id = s.dataCenters[0].id;
    s.dataCenters[2].status = "demolished" as never;
    s.dataCenters[3].lat = 120;
    s.dataCenters[4].precision = "unknown" as never;
    s.dataCenters[5].state = "Texas";
    s.manifest.dataCenters.kept = s.dataCenters.length;
    const problems = schemaProblems(s).join("\n");
    expect(problems).toMatch(/duplicate id/);
    expect(problems).toMatch(/unknown status "demolished"/);
    expect(problems).toMatch(/coordinates 120, .* are not a point/);
    expect(problems).toMatch(/unknown precision "unknown"/);
    expect(problems).toMatch(/state "Texas" is not a two-letter code/);
  });

  it("fail when the pins or detail files the app reads don't hold the registry's sites", () => {
    const s = fresh();
    s.sitePins.features.pop();
    const [state] = Object.keys(s.siteDetails);
    const [id] = Object.keys(s.siteDetails[state]);
    delete s.siteDetails[state][id];
    const problems = schemaProblems(s).join("\n");
    expect(problems).toMatch(/sites\.geojson: has \d+ pins that don't match/);
    expect(problems).toMatch(new RegExp(`sites/${state}\\.json ${id}: missing from its state's detail file`));
    expect(problems).toMatch(/detail files hold \d+ sites/);
  });

  it("fail on a malformed pin", () => {
    const s = fresh();
    (s.sitePins.features[0].properties as { precision: string }).precision = "zip";
    expect(schemaProblems(s).join("\n")).toMatch(/sites\.geojson: pins: feature 0 is malformed/);
  });

  it("fail when the manifest disagrees with the registry", () => {
    const s = fresh();
    s.dataCenters.pop();
    expect(schemaProblems(s).join("\n")).toMatch(/manifest\.json: says \d+ sites kept/);
  });

  it("fail on a malformed air record or a site the registry doesn't have", () => {
    const s = fresh();
    const [id] = Object.keys(s.airPermits.sites);
    s.airPermits.sites[id] = [{ confidence: "review" as never, reason: "", permit: null, echo: null }];
    s.airPermits.sites["no-such-site"] = [];
    const problems = schemaProblems(s).join("\n");
    expect(problems).toMatch(/is not shown in the app/);
    expect(problems).toMatch(/neither a permit nor an ECHO facility/);
    expect(problems).toMatch(/no-such-site: is not a site/);
  });

  it("fail on a future or malformed date", () => {
    const s = fresh();
    s.airPermits.echo.retrieved = "2999-01-01";
    s.airMonitors.asOf = "yesterday";
    const problems = schemaProblems(s, TODAY).join("\n");
    expect(problems).toMatch(/is in the future/);
    expect(problems).toMatch(/not a date/);
  });

  it("fail when the streams overlay and its source file disagree", () => {
    const s = fresh();
    s.streams.features.pop();
    expect(schemaProblems(s).join("\n")).toMatch(/features but the source file says/);
  });

  it("don't bury the first problems under a thousand copies", () => {
    const s = fresh();
    for (const d of s.dataCenters) d.status = "gone" as never;
    expect(schemaProblems(s).filter((p) => p.includes("unknown status")).length).toBeLessThanOrEqual(5);
  });
});

describe("sanity bounds", () => {
  const drop = <T,>(items: T[], fraction: number) => items.slice(0, Math.ceil(items.length * (1 - fraction)));

  it("fail when the site count drops more than 10%", () => {
    const prev = load();
    const next = fresh();
    next.dataCenters = drop(next.dataCenters, 0.11);
    expect(sanityProblems(prev, next).join("\n")).toMatch(new RegExp(`Sites in the registry fell from ${prev.dataCenters.length} to \\d+ `));
  });

  it("allow a drop just inside 10%", () => {
    const prev = load();
    const next = fresh();
    next.dataCenters = next.dataCenters.slice(0, Math.ceil(prev.dataCenters.length * 0.91));
    expect(sanityProblems(prev, next).filter((p) => p.startsWith("Sites in the registry"))).toEqual([]);
  });

  it("fail when matched permits drop sharply, as when the matching or the permit table breaks", () => {
    const prev = load();
    const next = fresh();
    for (const id of Object.keys(next.airPermits.sites)) next.airPermits.sites[id] = [];
    const problems = sanityProblems(prev, next).join("\n");
    expect(problems).toMatch(/Sites matched to a DEQ permit fell/);
  });

  it("fail when far fewer permit PDFs are read, as when the OCR tools are missing", () => {
    const prev = load();
    const next = fresh();
    next.airPermits.deq.pdfsRead = Math.floor(prev.airPermits.deq.pdfsRead * 0.7);
    expect(sanityProblems(prev, next).join("\n")).toMatch(/DEQ permit PDFs read fell/);
  });

  it("fail when ECHO, monitors or streams shrink a lot", () => {
    const prev = load();
    const next = fresh();
    next.airPermits.echo.facilities = Math.floor(prev.airPermits.echo.facilities * 0.5);
    next.airMonitors.monitors = drop(next.airMonitors.monitors, 0.5);
    next.streamsSource.segments = Math.floor(prev.streamsSource.segments * 0.5);
    const problems = sanityProblems(prev, next).join("\n");
    expect(problems).toMatch(/ECHO air facilities fell/);
    expect(problems).toMatch(/Air monitors fell/);
    expect(problems).toMatch(/Impaired stream segments fell/);
  });

  it("fail when most sites change status at once", () => {
    const prev = load();
    const next = fresh();
    for (const d of next.dataCenters.slice(0, Math.ceil(next.dataCenters.length * 0.3))) d.status = d.status === "proposed" ? "cancelled" : "proposed";
    expect(sanityProblems(prev, next).join("\n")).toMatch(/changed status/);
  });

  it("fail when the registry is no longer national, even from a build that was already small", () => {
    const novaOnly = fresh();
    novaOnly.dataCenters = novaOnly.dataCenters.filter((d) => d.state === "VA");
    const problems = sanityProblems(novaOnly, novaOnly).join("\n");
    expect(problems).toMatch(/under the national floor of 2000/);
    expect(problems).toMatch(/covers 1 states and territories, under the national floor of 50/);
  });

  it("don't object to growth", () => {
    const prev = load();
    const next = fresh();
    next.dataCenters.push({ ...next.dataCenters[0], id: "new-site" });
    expect(sanityProblems(prev, next)).toEqual([]);
  });

  it("warn, without failing, when the DEQ table is old", () => {
    const next = fresh();
    next.airPermits.deq.retrieved = "2026-01-01";
    expect(warnings(next, TODAY).join("\n")).toMatch(/DEQ permit table is \d+ days old/);
    next.airPermits.deq.retrieved = "2026-11-20";
    expect(warnings(next, TODAY)).toEqual([]);
  });
});

describe("idempotence", () => {
  it("treats a rebuild that only moved the fetch dates as unchanged", () => {
    const prev = load();
    const next = fresh();
    next.manifest.dataCenters.fetchedAt = "2026-12-01";
    next.airPermits.asOf = "2026-12-01";
    next.airPermits.deq.retrieved = "2026-12-01";
    next.airPermits.deq.via = "Internet Archive copy of 2026-12-01";
    next.airPermits.echo.retrieved = "2026-12-01";
    next.airMonitors.asOf = "2026-12-01";
    next.streamsSource.asOf = "2026-12-01";
    next.review = next.review.replace(/^Generated by .*$/m, "Generated by something else on 2026-12-01.");
    expect(sameExceptFetchDates(prev, next)).toBe(true);
  });

  it("treats an identical rebuild as unchanged", () => {
    expect(sameExceptFetchDates(load(), fresh())).toBe(true);
  });

  it.each([
    ["a new site", (s: Snapshot) => s.dataCenters.push({ ...s.dataCenters[0], id: "new-site" })],
    ["a status change", (s: Snapshot) => void (s.dataCenters[0].status = s.dataCenters[0].status === "proposed" ? "cancelled" : "proposed")],
    ["a new permit issue date", (s: Snapshot) => {
      const r = Object.values(s.airPermits.sites).flat().find((r) => r.permit)!;
      r.permit!.issued = "2030-01-01";
    }],
    ["a compliance change", (s: Snapshot) => {
      const r = Object.values(s.airPermits.sites).flat().find((r) => r.echo)!;
      r.echo!.formalActions += 1;
    }],
    ["a changed monitor reading", (s: Snapshot) => void (s.airMonitors.monitors[0].readings.pm25 = { mean: 99, complete: true })],
    ["a stream's cycle becoming EPA-approved", (s: Snapshot) => {
      const u = Object.values(s.streamAssessments.units).find((u) => u.latest.status === "awaiting")!;
      u.latest = { ...u.latest, status: "approved" };
    }],
    ["a changed review report", (s: Snapshot) => void (s.review += "\n| new row |\n")],
  ])("sees %s as a real change", (_, change) => {
    const next = fresh();
    change(next);
    expect(sameExceptFetchDates(load(), next)).toBe(false);
  });
});

describe("the change summary", () => {
  it("reports sites added, removed and with a new status", () => {
    const prev = load();
    const next = fresh();
    const [removed, changed] = next.dataCenters;
    next.dataCenters = next.dataCenters.slice(1);
    const wasStatus = next.dataCenters[0].status;
    next.dataCenters[0].status = wasStatus === "proposed" ? "cancelled" : "proposed";
    next.dataCenters.push({ ...removed, id: "brand-new", name: "Brand New Campus" });
    const diff = diffSnapshots(prev, next);
    expect(diff.added.map((s) => s.id)).toEqual(["brand-new"]);
    expect(diff.removed.map((s) => s.id)).toEqual([removed.id]);
    expect(diff.statusChanged).toMatchObject([{ site: { id: changed.id }, from: wasStatus }]);
    const report = renderReport(prev, next, diff);
    expect(report).toMatch(/Added: 1\*\*[\s\S]*Brand New Campus/);
    expect(report).toMatch(/Removed: 1\*\*/);
    expect(report).toMatch(/Status changes: 1\*\*/);
  });

  it("reports permits gained, lost and revised, and generator changes", () => {
    const prev = load();
    const next = fresh();
    const ids = Object.entries(next.airPermits.sites)
      .filter(([, rs]) => rs.some((r) => r.permit?.generators))
      .map(([id]) => id);
    const [lostId, revisedId, gainedId, genId] = ids;
    const lost = next.airPermits.sites[lostId].find((r) => r.permit)!.permit!.registration;
    next.airPermits.sites[lostId] = next.airPermits.sites[lostId].filter((r) => !r.permit);
    const revised = next.airPermits.sites[revisedId].find((r) => r.permit)!.permit!;
    const old = revised.registration;
    revised.registration = old.replace(/-\d+$/, "-99");
    const gained = structuredClone(prev.airPermits.sites[genId].find((r) => r.permit)!);
    gained.permit!.registration = "99999-1";
    next.airPermits.sites[gainedId].push(gained);
    next.airPermits.sites[genId].find((r) => r.permit?.generators)!.permit!.generators!.emergency.count += 7;

    const diff = diffSnapshots(prev, next);
    expect(diff.permits.find((c) => c.site.id === lostId)?.removed).toEqual([lost]);
    expect(diff.permits.find((c) => c.site.id === revisedId)?.revised).toEqual([`${old} → ${revised.registration}`]);
    expect(diff.permits.find((c) => c.site.id === gainedId)?.added).toEqual(["99999-1"]);
    expect(diff.generators.map((g) => g.site.id)).toContain(genId);
    const report = renderReport(prev, next, diff);
    expect(report).toMatch(/gained 99999-1/);
    expect(report).toMatch(/lost /);
    expect(report).toMatch(/revised /);
  });

  it("reports ECHO compliance changes with the before and after", () => {
    const prev = load();
    const next = fresh();
    const echo = Object.values(next.airPermits.sites).flat().find((r) => r.echo)!.echo!;
    const was = echo.complianceStatus;
    echo.complianceStatus = "Significant Violation";
    echo.penaltiesUsd += 12500;
    const diff = diffSnapshots(prev, next);
    expect(diff.compliance.length).toBeGreaterThan(0);
    const report = renderReport(prev, next, diff);
    expect(report).toContain(`compliance: ${was} → Significant Violation`);
    expect(report).toMatch(/penalties: \$[\d,]+ → \$[\d,]+/);
  });

  it("lists the as-of date of every source", () => {
    const next = fresh();
    const report = renderReport(load(), next, diffSnapshots(load(), next));
    for (const date of [next.manifest.dataCenters.fetchedAt, next.airPermits.deq.retrieved, next.airPermits.echo.retrieved, next.streamsSource.asOf])
      expect(report).toContain(date);
  });

  it("caps long lists", () => {
    const prev = load();
    const next = fresh();
    for (let i = 0; i < 60; i++) next.dataCenters.push({ ...next.dataCenters[0], id: `extra-${i}` });
    const report = renderReport(prev, next, diffSnapshots(prev, next));
    expect(report).toContain("…and 20 more");
  });

  it("has a no-change report that says nothing needs review", () => {
    expect(renderNoChange(load())).toMatch(/no changes/i);
  });
});

describe("rate limits", () => {
  it("waits longer between requests to the Internet Archive and EPA than to other hosts", () => {
    expect(minIntervalMs("web.archive.org")).toBeGreaterThan(minIntervalMs("example.com"));
    expect(minIntervalMs("echodata.epa.gov")).toBeGreaterThanOrEqual(1500);
  });

  it("backs off exponentially without a Retry-After", () => {
    expect([1, 2, 3].map((n) => retryDelayMs(n, null))).toEqual([2000, 4000, 8000]);
  });

  it("honors Retry-After in seconds or as a date, never less than the backoff and never over two minutes", () => {
    expect(retryDelayMs(1, "30")).toBe(30_000);
    expect(retryDelayMs(1, "1")).toBe(2000);
    expect(retryDelayMs(1, "9999")).toBe(120_000);
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(retryDelayMs(1, "Tue, 01 Dec 2026 00:00:20 GMT", now)).toBe(20_000);
    expect(retryDelayMs(2, "garbage", now)).toBe(4000);
  });
});
