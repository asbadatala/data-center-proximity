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
  airMonitors: JSON.parse(read(REFRESH_FILES.airMonitors)),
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

  it("fail on an empty monitor file", () => {
    const s = fresh();
    s.airMonitors.monitors = [];
    expect(schemaProblems(s).join("\n")).toMatch(/air-monitors\.json: empty source/);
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

  it("fail on a bad peak, or a trend that doesn't end on this year's average", () => {
    const s = fresh();
    const [a, b] = s.airMonitors.monitors.filter((m) => m.readings.pm25?.trend);
    a.readings.pm25!.peak = -1;
    b.readings.pm25!.trend = [1, 2, 3];
    const problems = schemaProblems(s).join("\n");
    expect(problems).toMatch(new RegExp(`${a.id}: bad pm25 peak`));
    expect(problems).toMatch(new RegExp(`${b.id}: bad pm25 trend`));
  });

  it("fail on a future or malformed date", () => {
    const s = fresh();
    s.manifest.dataCenters.fetchedAt = "2999-01-01";
    s.airMonitors.asOf = "yesterday";
    const problems = schemaProblems(s, TODAY).join("\n");
    expect(problems).toMatch(/is in the future/);
    expect(problems).toMatch(/not a date/);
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

  it("fail when monitors shrink a lot", () => {
    const prev = load();
    const next = fresh();
    next.airMonitors.monitors = drop(next.airMonitors.monitors, 0.5);
    expect(sanityProblems(prev, next).join("\n")).toMatch(/Air monitors fell/);
  });

  it("fail when peaks or trends vanish, as when EPA renames a column or an older year's file is missing", () => {
    const prev = load();
    const next = fresh();
    for (const m of next.airMonitors.monitors)
      for (const r of Object.values(m.readings)) {
        delete r!.peak;
        delete r!.trend;
      }
    const problems = sanityProblems(prev, next).join("\n");
    expect(problems).toMatch(/Air monitors with a short-term peak fell/);
    expect(problems).toMatch(/Air monitors with a trend fell/);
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

  it("warn, without failing, when the monitor year falls behind", () => {
    const next = fresh();
    next.airMonitors.year = 2023;
    expect(warnings(next, TODAY).join("\n")).toMatch(/air monitor file is for 2023, 3 years back/);
    next.airMonitors.year = 2025;
    expect(warnings(next, TODAY)).toEqual([]);
  });
});

describe("idempotence", () => {
  it("treats a rebuild that only moved the fetch dates as unchanged", () => {
    const prev = load();
    const next = fresh();
    next.manifest.dataCenters.fetchedAt = "2026-12-01";
    next.airMonitors.asOf = "2026-12-01";
    expect(sameExceptFetchDates(prev, next)).toBe(true);
  });

  it("treats an identical rebuild as unchanged", () => {
    expect(sameExceptFetchDates(load(), fresh())).toBe(true);
  });

  it.each([
    ["a new site", (s: Snapshot) => s.dataCenters.push({ ...s.dataCenters[0], id: "new-site" })],
    ["a status change", (s: Snapshot) => void (s.dataCenters[0].status = s.dataCenters[0].status === "proposed" ? "cancelled" : "proposed")],
    ["a changed monitor reading", (s: Snapshot) => void (s.airMonitors.monitors[0].readings.pm25 = { mean: 99, complete: true })],
    ["a changed peak", (s: Snapshot) => void (s.airMonitors.monitors.find((m) => m.readings.no2?.peak)!.readings.no2!.peak! += 1)],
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

  it("lists the as-of date of every source", () => {
    const next = fresh();
    const report = renderReport(load(), next, diffSnapshots(load(), next));
    for (const date of [next.manifest.dataCenters.fetchedAt, next.airMonitors.asOf])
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
    expect(minIntervalMs("overpass-api.de")).toBeGreaterThan(minIntervalMs("example.com"));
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
