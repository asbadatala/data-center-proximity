/**
 * The logic behind the monthly data refresh: what changed between two builds of the dataset, whether the new
 * build is fit to ship, and a human-readable summary. Pure functions over parsed files, so it is testable
 * without running the pipeline. scripts/refresh-data.ts does the file and process work.
 */
import {
  COORDINATE_PRECISIONS,
  DATA_CENTER_STATUSES,
  RECEPTIONS,
  type DataCenter,
  type DataCenterStatus,
} from "../../lib/domain";
import type { AirMonitorsDataset } from "../../lib/environment";
import { parsePins, STATE_CODE, type PinsGeoJson } from "../../lib/sites";

export const PINS_FILE = "public/data/sites.geojson";
/** A directory: one file per state, so a refresh replaces it whole. */
export const DETAIL_DIR = "public/data/sites";

/** Every file the refresh regenerates, relative to the repo root. */
export const REFRESH_FILES = {
  dataCenters: "data/data-centers.json",
  sitePins: PINS_FILE,
  siteDetails: DETAIL_DIR,
  manifest: "data/manifest.json",
  airMonitors: "public/data/air-monitors.json",
} as const;

export type Manifest = {
  dataCenters: {
    fetchedAt: string;
    sourceRows: number;
    rejectedRows: number;
    kept: number;
    byStatus: Record<string, number>;
  };
};

export type Snapshot = {
  dataCenters: DataCenter[];
  sitePins: PinsGeoJson;
  /** Each detail file by state code. */
  siteDetails: Record<string, Record<string, DataCenter>>;
  manifest: Manifest;
  airMonitors: AirMonitorsDataset;
};

// ---------------------------------------------------------------------------------------------------------
// Dates

const DATE_KEYS = new Set(["asOf", "retrieved", "fetchedAt"]);

/** The data with fetch dates removed, so two builds compare equal when only the day they were fetched differs. */
function withoutDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutDates);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !DATE_KEYS.has(k))
        .map(([k, v]) => [k, withoutDates(v)]),
    );
  }
  return value;
}

/**
 * True when the two builds differ only in the dates the sources were fetched. The refresh then keeps the
 * committed files, so an unchanged source never produces a diff or a PR.
 */
export function sameExceptFetchDates(a: Snapshot, b: Snapshot): boolean {
  const norm = (s: Snapshot) => JSON.stringify(withoutDates(s));
  return norm(a) === norm(b);
}

// ---------------------------------------------------------------------------------------------------------
// Schema checks. Failures here mean the build is malformed or a source came back empty. Never skippable.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const FACILITY_TYPES = ["data_center", "crypto_mining"];

/** Stops a list of the same problem from burying the first ones. */
class Problems {
  readonly list: string[] = [];
  private perKind = new Map<string, number>();
  add(prefix: string, message: string) {
    const kind = `${prefix.split(" ")[0]} ${message.replace(/"[^"]*"|-?[\d.]+/g, "#")}`;
    const n = (this.perKind.get(kind) ?? 0) + 1;
    this.perKind.set(kind, n);
    if (n <= 5) this.list.push(`${prefix}: ${message}`);
    else if (n === 6) this.list.push(`${prefix.split(" ")[0]}: more problems like the last one not shown`);
  }
}

export function schemaProblems(s: Snapshot, today = new Date().toISOString().slice(0, 10)): string[] {
  const p = new Problems();
  const notFuture = (label: string, d: unknown) => {
    if (!isDate(d)) p.add(label, `not a date: ${JSON.stringify(d)}`);
    else if (d > today) p.add(label, `${d} is in the future`);
  };

  // Registry
  const sites = s.dataCenters;
  if (!Array.isArray(sites) || sites.length === 0) {
    p.add("data-centers.json", "empty: the registry download produced no sites");
  } else {
    const seen = new Set<string>();
    for (const d of sites) {
      const where = `data-centers.json ${d?.id ?? "(no id)"}`;
      if (!isObject(d) || typeof d.id !== "string" || !d.id) {
        p.add("data-centers.json", "a site has no id");
        continue;
      }
      if (seen.has(d.id)) p.add(where, "duplicate id");
      seen.add(d.id);
      if (typeof d.name !== "string" || !d.name) p.add(where, "missing name");
      if (!DATA_CENTER_STATUSES.includes(d.status)) p.add(where, `unknown status ${JSON.stringify(d.status)}`);
      if (d.reception !== null && !RECEPTIONS.includes(d.reception as never)) p.add(where, `unknown reception ${JSON.stringify(d.reception)}`);
      if (!FACILITY_TYPES.includes(d.facilityType)) p.add(where, `unknown facility type ${JSON.stringify(d.facilityType)}`);
      if (!COORDINATE_PRECISIONS.includes(d.precision)) p.add(where, `unknown precision ${JSON.stringify(d.precision)}`);
      if (!isNum(d.lat) || !isNum(d.lon) || Math.abs(d.lat) > 90 || Math.abs(d.lon) > 180) p.add(where, `coordinates ${d.lat}, ${d.lon} are not a point`);
      if (typeof d.state !== "string" || !STATE_CODE.test(d.state)) p.add(where, `state ${JSON.stringify(d.state)} is not a two-letter code`);
      if (d.capacityMw !== null && !(isNum(d.capacityMw) && d.capacityMw >= 0)) p.add(where, `bad capacity ${d.capacityMw}`);
      for (const k of ["operator", "city", "county", "profileUrl"] as const)
        if (typeof d[k] !== "string") p.add(where, `${k} is not text`);
    }

    // The app reads the pins and detail files, not data-centers.json, so they must hold exactly the same sites.
    try {
      const pins = parsePins(s.sitePins);
      const pinIds = pins.map((x) => x.id).join();
      if (pinIds !== sites.map((d) => d.id).join()) p.add("sites.geojson", `has ${pins.length} pins that don't match the ${sites.length} sites in data-centers.json`);
    } catch (err) {
      p.add("sites.geojson", String((err as Error).message));
    }
    const details = isObject(s.siteDetails) ? s.siteDetails : {};
    for (const d of sites) {
      if (details[d.state]?.[d.id]?.name !== d.name) p.add(`sites/${d.state}.json ${d.id}`, "missing from its state's detail file");
    }
    const detailCount = Object.values(details).reduce((n, file) => n + Object.keys(file).length, 0);
    if (detailCount !== sites.length) p.add("sites/", `detail files hold ${detailCount} sites, not ${sites.length}`);
  }

  // Manifest
  const m = s.manifest?.dataCenters;
  if (!m) p.add("manifest.json", "no dataCenters section");
  else {
    notFuture("manifest.json dataCenters.fetchedAt", m.fetchedAt);
    if (!(m.sourceRows > 0)) p.add("manifest.json", "the registry CSV had no rows");
    if (m.kept !== sites?.length) p.add("manifest.json", `says ${m.kept} sites kept but data-centers.json has ${sites?.length}`);
    const total = Object.values(m.byStatus ?? {}).reduce((a, b) => a + b, 0);
    if (total !== m.kept) p.add("manifest.json", `byStatus adds up to ${total}, not ${m.kept}`);
  }

  // Air monitors
  const mon = s.airMonitors;
  if (!Array.isArray(mon?.monitors) || mon.monitors.length === 0) p.add("air-monitors.json", "empty source: no monitors");
  else {
    notFuture("air-monitors.json asOf", mon.asOf);
    if (!isCount(mon.year) || mon.year < 2000) p.add("air-monitors.json", `bad year ${mon.year}`);
    for (const x of mon.monitors) {
      const where = `air-monitors.json ${x?.id}`;
      if (typeof x.id !== "string" || !isNum(x.lat) || !isNum(x.lon)) p.add(where, "monitor without an id or coordinates");
      for (const [k, r] of Object.entries(x.readings ?? {})) {
        if (!isNum(r?.mean) || r.mean < 0) p.add(where, `bad ${k} mean`);
        if (r?.peak !== undefined && (!isNum(r.peak) || r.peak < 0)) p.add(where, `bad ${k} peak`);
        if (r?.trend !== undefined && (!Array.isArray(r.trend) || r.trend.at(-1) !== r.mean || r.trend.some((v) => v !== null && !isNum(v))))
          p.add(where, `bad ${k} trend`);
      }
    }
  }

  return p.list;
}

// ---------------------------------------------------------------------------------------------------------
// Sanity bounds against the committed build. Failures here mean the new build is probably wrong, not that
// the world changed, so a person should look before it ships. They can be skipped on purpose.

/** The largest fall, as a fraction of the committed value, that is still believable in one month. */
export const MAX_DROP = {
  sites: 0.1,
  monitors: 0.25,
  /** Monitors with a short-term peak or a trend: a drop means a column was renamed or an older file went missing. */
  monitorPeaks: 0.25,
  monitorTrends: 0.25,
} as const;

/** Share of existing sites whose status changed, above which the registry is more likely re-keyed than updated. */
export const MAX_STATUS_CHURN = 0.25;

/**
 * The national registry had 2,535 sites in 55 states and territories in November 2026. Fewer than this means a
 * truncated download or a filter left on, even when the drop from the committed build is within MAX_DROP.
 */
export const NATIONAL_FLOOR = { sites: 2000, states: 50 } as const;

const monitorsWith = (d: AirMonitorsDataset, key: "peak" | "trend") =>
  d.monitors.filter((m) => Object.values(m.readings).some((r) => r?.[key] !== undefined)).length;

export function sanityProblems(prev: Snapshot, next: Snapshot): string[] {
  const out: string[] = [];
  const drop = (label: string, before: number, after: number, max: number) => {
    if (before > 0 && after < before * (1 - max)) {
      const pct = ((1 - after / before) * 100).toFixed(1);
      out.push(`${label} fell from ${before} to ${after} (-${pct}%, the limit is -${max * 100}%)`);
    }
  };
  drop("Sites in the registry", prev.dataCenters.length, next.dataCenters.length, MAX_DROP.sites);
  const states = new Set(next.dataCenters.map((d) => d.state)).size;
  if (next.dataCenters.length < NATIONAL_FLOOR.sites)
    out.push(`The registry has ${next.dataCenters.length} sites, under the national floor of ${NATIONAL_FLOOR.sites}`);
  if (states < NATIONAL_FLOOR.states) out.push(`The registry covers ${states} states and territories, under the national floor of ${NATIONAL_FLOOR.states}`);
  drop("Air monitors", prev.airMonitors.monitors.length, next.airMonitors.monitors.length, MAX_DROP.monitors);
  drop("Air monitors with a short-term peak", monitorsWith(prev.airMonitors, "peak"), monitorsWith(next.airMonitors, "peak"), MAX_DROP.monitorPeaks);
  drop("Air monitors with a trend", monitorsWith(prev.airMonitors, "trend"), monitorsWith(next.airMonitors, "trend"), MAX_DROP.monitorTrends);

  const before = new Map(prev.dataCenters.map((d) => [d.id, d.status]));
  const changed = next.dataCenters.filter((d) => before.has(d.id) && before.get(d.id) !== d.status).length;
  if (before.size > 0 && changed / before.size > MAX_STATUS_CHURN)
    out.push(`${changed} of ${before.size} existing sites changed status (${((changed / before.size) * 100).toFixed(0)}%, the limit is ${MAX_STATUS_CHURN * 100}%)`);
  return out;
}

/** Things worth a person's attention that don't block the refresh. */
export function warnings(next: Snapshot, today = new Date().toISOString().slice(0, 10)): string[] {
  const out: string[] = [];
  // EPA posts a full year's file the following spring, so a monitor year two behind means the new one wasn't found.
  const behind = Number(today.slice(0, 4)) - next.airMonitors.year;
  if (behind > 2) out.push(`The air monitor file is for ${next.airMonitors.year}, ${behind} years back. EPA may not have posted a newer annual file.`);
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// What changed

type SiteRef = { id: string; name: string; status: DataCenterStatus; county: string; state: string };
const ref = (d: DataCenter): SiteRef => ({ id: d.id, name: d.name, status: d.status, county: d.county, state: d.state });


export type Diff = {
  added: SiteRef[];
  removed: SiteRef[];
  statusChanged: { site: SiteRef; from: DataCenterStatus }[];
};


export function diffSnapshots(prev: Snapshot, next: Snapshot): Diff {
  const prevSites = new Map(prev.dataCenters.map((d) => [d.id, d]));
  const nextSites = new Map(next.dataCenters.map((d) => [d.id, d]));
  const diff: Diff = {
    added: next.dataCenters.filter((d) => !prevSites.has(d.id)).map(ref),
    removed: prev.dataCenters.filter((d) => !nextSites.has(d.id)).map(ref),
    statusChanged: next.dataCenters
      .filter((d) => prevSites.has(d.id) && prevSites.get(d.id)!.status !== d.status)
      .map((d) => ({ site: ref(d), from: prevSites.get(d.id)!.status })),
  };
  return diff;
}

export const hasChanges = (d: Diff) =>
  Object.values(d).some((v) => v.length > 0);

// ---------------------------------------------------------------------------------------------------------
// The report

const LIST_CAP = 40;
const esc = (s: string) => s.replace(/\|/g, "\\|");
const siteLabel = (s: SiteRef) => `${esc(s.name)} (\`${s.id}\`)`;

function list<T>(title: string, items: T[], line: (t: T) => string): string[] {
  if (!items.length) return [`**${title}:** none`, ""];
  const out = [`**${title}: ${items.length}**`, "", ...items.slice(0, LIST_CAP).map((t) => `- ${line(t)}`)];
  if (items.length > LIST_CAP) out.push(`- …and ${items.length - LIST_CAP} more`);
  return [...out, ""];
}

type Delta = [label: string, before: string | number, after: string | number];

function deltas(prev: Snapshot, next: Snapshot): Delta[] {
  const byStatus = (s: Snapshot) =>
    DATA_CENTER_STATUSES.map((st) => `${s.dataCenters.filter((d) => d.status === st).length} ${st.replace("_", " ")}`).join(", ");
  return [
    ["Registry sites", prev.dataCenters.length, next.dataCenters.length],
    ["States and territories with a site", new Set(prev.dataCenters.map((d) => d.state)).size, new Set(next.dataCenters.map((d) => d.state)).size],
    ["Registry sites by status", byStatus(prev), byStatus(next)],
    ["Registry CSV rows", prev.manifest.dataCenters.sourceRows, next.manifest.dataCenters.sourceRows],
    ["Air monitors", prev.airMonitors.monitors.length, next.airMonitors.monitors.length],
    ["Air monitors with a short-term peak", monitorsWith(prev.airMonitors, "peak"), monitorsWith(next.airMonitors, "peak")],
    ["Air monitors with a trend", monitorsWith(prev.airMonitors, "trend"), monitorsWith(next.airMonitors, "trend")],
    ["Air monitor year", prev.airMonitors.year, next.airMonitors.year],
  ];
}

export function renderReport(prev: Snapshot, next: Snapshot, diff: Diff, notes: string[] = []): string {
  const lines: string[] = [];
  lines.push(
    "## What this refresh does",
    "",
    "Regenerated by the monthly data refresh workflow from the live sources. Nothing here is hand-edited. " +
      "Merging deploys to production, so read the changes below first.",
    "",
  );
  if (notes.length) lines.push("### Warnings", "", ...notes.map((n) => `- ${n}`), "");

  lines.push(
    "## Sources and as-of dates",
    "",
    "| Source | As of | Via |",
    "| --- | --- | --- |",
    `| Sue Data Centers registry | ${next.manifest.dataCenters.fetchedAt} | suedatacenters.org CSV |`,
    `| EPA air monitors (AQS, ${next.airMonitors.year}) | ${next.airMonitors.asOf} | aqs.epa.gov annual file |`,
    "",
    "## Totals",
    "",
    "| | Before | After |",
    "| --- | --- | --- |",
    ...deltas(prev, next).map(([l, b, n]) => `| ${esc(l)} | ${esc(String(b))} | ${esc(String(n))} |`),
    "",
    "## Sites",
    "",
    ...list("Added", diff.added, (s) => `${siteLabel(s)}, ${s.status.replace("_", " ")}, ${s.county}, ${s.state}`),
    ...list("Removed", diff.removed, (s) => `${siteLabel(s)}, was ${s.status.replace("_", " ")}, ${s.county}, ${s.state}`),
    ...list("Status changes", diff.statusChanged, (c) => `${siteLabel(c.site)}: ${c.from.replace("_", " ")} → ${c.site.status.replace("_", " ")}`),
  );
  return lines.join("\n");
}

/** What a run that is not opening a PR says: nothing changed, or why it stopped. */
export function renderNoChange(next: Snapshot): string {
  return [
    "## Data refresh: no changes",
    "",
    "The sources were fetched and match the committed data, apart from the dates they were fetched. " +
      "The committed files and their as-of dates are left as they are, so there is nothing to review.",
    "",
    `Registry sites: ${next.dataCenters.length}. Air monitors: ${next.airMonitors.monitors.length} (${next.airMonitors.year}).`,
    "",
  ].join("\n");
}

export function renderFailure(title: string, problems: string[]): string {
  return [
    `## Data refresh failed: ${title}`,
    "",
    "No PR was opened and nothing was committed.",
    "",
    ...problems.map((p) => `- ${p}`),
    "",
  ].join("\n");
}
