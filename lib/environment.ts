import { haversineMiles } from "./geo";

export const ENVIRONMENT_NOTE =
  "Being near a data center doesn't mean it caused any of these readings. Many sources affect air and water. Not legal advice.";

export type Pollutant = "pm25" | "no2";
export type MonitorReading = {
  /** The year's average, against the annual standard. */
  mean: number;
  /** EPA's completeness indicator: enough samples in every quarter. */
  complete: boolean;
  /**
   * The year's 98th-percentile day (PM2.5) or daily peak hour (NO2): the value EPA compares to the short-term
   * standard. It catches bursts, such as generators run for testing or an outage, that a yearly average smooths away.
   */
  peak?: number;
  /** Annual means, oldest first, ending with this year's `mean`. Null for a year the site didn't report. */
  trend?: (number | null)[];
};
export type AirMonitor = {
  /** AQS site id, e.g. "51-107-1005". */
  id: string;
  name: string;
  lat: number;
  lon: number;
  readings: Partial<Record<Pollutant, MonitorReading>>;
};
export type AirMonitorsDataset = {
  asOf: string;
  year: number;
  url: string;
  /** The first year of every `trend`; absent when the file has no trends. */
  trendFrom?: number;
  monitors: AirMonitor[];
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks a fetched air-monitors.json, dropping any monitor that isn't well formed. Null when it isn't the dataset. */
export function readMonitorsDataset(json: unknown): AirMonitorsDataset | null {
  if (!isObject(json) || !Array.isArray(json.monitors)) return null;
  if (typeof json.year !== "number" || typeof json.asOf !== "string" || typeof json.url !== "string") return null;
  const monitors: AirMonitor[] = [];
  for (const m of json.monitors) {
    if (!isObject(m) || !isObject(m.readings)) continue;
    if (typeof m.id !== "string" || typeof m.name !== "string") continue;
    if (typeof m.lat !== "number" || typeof m.lon !== "number" || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
    const readings: AirMonitor["readings"] = {};
    for (const p of ["pm25", "no2"] as const) {
      const r = m.readings[p];
      if (isObject(r) && typeof r.mean === "number" && Number.isFinite(r.mean) && typeof r.complete === "boolean") {
        const reading: MonitorReading = { mean: r.mean, complete: r.complete };
        if (typeof r.peak === "number" && Number.isFinite(r.peak)) reading.peak = r.peak;
        if (Array.isArray(r.trend) && r.trend.every((v) => v === null || (typeof v === "number" && Number.isFinite(v)))) {
          reading.trend = r.trend as (number | null)[];
        }
        readings[p] = reading;
      }
    }
    monitors.push({ id: m.id, name: m.name, lat: m.lat, lon: m.lon, readings });
  }
  if (!monitors.length) return null;
  const trendFrom = typeof json.trendFrom === "number" ? { trendFrom: json.trendFrom } : {};
  return { asOf: json.asOf, year: json.year, url: json.url, ...trendFrom, monitors };
}

/**
 * EPA's national standards. `standard` is the annual one; `peakStandard` the short-term one, which `peakLabel`
 * names: PM2.5's 24-hour standard and NO2's 1-hour standard, both judged on the year's 98th percentile.
 */
export const POLLUTANTS: Record<Pollutant, { label: string; unit: string; standard: number; peakStandard: number; peakLabel: string }> = {
  pm25: { label: "PM2.5", unit: "µg/m³", standard: 9, peakStandard: 35, peakLabel: "worst days" },
  no2: { label: "NO2", unit: "ppb", standard: 53, peakStandard: 100, peakLabel: "worst hours" },
};

/** Past this, a monitor describes the region's air more than the air at the point. */
export const MONITOR_REGIONAL_MILES = 30;

/** A change smaller than this share of the first year's value is year-to-year noise, not a trend. */
const TREND_FLAT_SHARE = 0.1;

/**
 * "2021–2025: down from 7.4 to 6.8" for a run of annual means, oldest first, starting at `from`. Compares the first
 * and last years with a value, so a missing year in between doesn't hide the change. Null with fewer than two.
 */
export function trendSummary(trend: readonly (number | null)[], from: number): string | null {
  const known = trend.flatMap((v, i) => (v === null ? [] : [{ v, year: from + i }]));
  if (known.length < 2) return null;
  const first = known[0];
  const last = known.at(-1)!;
  const span = `${first.year}–${last.year}`;
  const change = last.v - first.v;
  if (Math.abs(change) <= Math.max(first.v * TREND_FLAT_SHARE, 0.1)) return `${span}: about the same (${first.v.toFixed(1)} to ${last.v.toFixed(1)})`;
  return `${span}: ${change > 0 ? "up" : "down"} from ${first.v.toFixed(1)} to ${last.v.toFixed(1)}`;
}

const POLLUTANT_KEYS = Object.keys(POLLUTANTS) as Pollutant[];

/** An annual monitor farther than this is not "nearby" for a searched address. */
export const MONITOR_NEARBY_MILES = 50;

/**
 * The nearest monitor with any reading, with all its readings, then the nearest monitor for
 * each pollutant that one doesn't measure. Monitors beyond {@link MONITOR_NEARBY_MILES} are left out.
 */
export function nearestMonitors(lat: number, lon: number, monitors: AirMonitor[]) {
  const ranked = monitors
    .map((monitor) => ({ monitor, miles: haversineMiles(lat, lon, monitor.lat, monitor.lon) }))
    .filter((r) => r.miles <= MONITOR_NEARBY_MILES)
    .sort((a, b) => a.miles - b.miles);
  const first = ranked.find((r) => POLLUTANT_KEYS.some((p) => r.monitor.readings[p]));
  if (!first) return [];
  const out = [{ ...first, pollutants: POLLUTANT_KEYS.filter((p) => first.monitor.readings[p]) }];
  for (const p of POLLUTANT_KEYS) {
    if (out[0].pollutants.includes(p)) continue;
    const hit = ranked.find((r) => r.monitor.readings[p]);
    if (!hit) continue;
    const existing = out.find((o) => o.monitor === hit.monitor);
    if (existing) existing.pollutants.push(p);
    else out.push({ ...hit, pollutants: [p] });
  }
  return out;
}

export type StreamProperties = {
  /** EPA assessment unit id. */
  id: string;
  name: string;
  /** ATTAINS organization id of the state or tribe that reported it, used in report links. */
  org: string;
  /** EPA Integrated Report category, e.g. "5" or "4A". */
  category: string;
  /** EPA cause groups, comma-separated. */
  causes: string;
  cycle: number;
};

/** What each EPA Integrated Report category means, in plain words. */
export const IMPAIRED_CATEGORIES: Record<string, string> = {
  "4A": "impaired, cleanup plan (TMDL) approved",
  "4B": "impaired, other controls expected to fix it",
  "4C": "impaired by something other than a pollutant, such as flow or habitat",
  "5": "impaired, cleanup plan (TMDL) needed",
  "5A": "impaired, cleanup plan (TMDL) needed",
  "5R": "impaired, restoration plan under way",
  "5ALT": "impaired, alternative restoration plan under way",
};
