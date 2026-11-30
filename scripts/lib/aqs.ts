import { inflateRawSync } from "node:zlib";
import type { AirMonitor, MonitorReading, Pollutant } from "../../lib/environment";

// EPA's pre-generated annual summaries. The AQS API needs a key; these files don't.
export const aqsAnnualUrl = (year: number) => `https://aqs.epa.gov/aqsweb/airdata/annual_conc_by_monitor_${year}.zip`;

/** The first file in a zip archive, as text. EPA's files hold a single deflated CSV. */
export function unzipFirst(zip: Uint8Array): string {
  const b = Buffer.from(zip);
  if (b.readUInt32LE(0) !== 0x04034b50) throw new Error("not a zip file");
  const flags = b.readUInt16LE(6);
  const method = b.readUInt16LE(8);
  if (flags & 0x08 || method !== 8) throw new Error(`unsupported zip entry (flags ${flags}, method ${method})`);
  const start = 30 + b.readUInt16LE(26) + b.readUInt16LE(28);
  return inflateRawSync(b.subarray(start, start + b.readUInt32LE(18))).toString("utf8");
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cell);
      cell = "";
    } else cell += c;
  }
  out.push(cell);
  return out;
}

// Each pollutant's rows as EPA reports them against a national standard: the annual mean, and the short-term
// standard whose 98th percentile is the design value (the highest day or hour once the worst few are set aside).
const STANDARD_ROWS: Record<string, { pollutant: Pollutant; kind: "mean" | "peak" }> = {
  "PM25 Annual 2024": { pollutant: "pm25", kind: "mean" },
  "PM25 24-hour 2024": { pollutant: "pm25", kind: "peak" },
  "NO2 Annual 1971": { pollutant: "no2", kind: "mean" },
  "NO2 1-hour 2010": { pollutant: "no2", kind: "peak" },
};
// What the monitor measured, including wildfire smoke and other exceptional events.
const MEASURED = new Set(["No Events", "Events Included"]);

const tidyName = (name: string) => {
  const n = name
    .replace(/\s+/g, " ")
    // EPA network tags (NCore, PAMS) say what the station measures, not where it is.
    .replace(/[\s-]*\b(NCore|PAMS)\b( site)?/gi, "")
    .replace(/_/g, " ")
    .trim();
  return /[a-z]/.test(n) ? n : n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
};

/**
 * A readable name for a monitor. EPA leaves Local Site Name blank for some sites (600 Liberty St, Springfield,
 * MA is listed only as 25-013-0018), so the city, then "<county> County", stands in before the bare id.
 */
export function monitorName(site: string, city: string, county: string): string {
  const named = tidyName(site);
  if (named && !/^\d{2}-\d{3}-\d{4}$/.test(named)) return named;
  if (city.trim() && city.trim() !== "Not in a city") return tidyName(city);
  if (county.trim()) return `${tidyName(county)} County`;
  return "";
}

// AQS also lists sites in Canada ("CC") and Mexico ("80"). The rest are states, D.C. and territories.
const isUsState = (code: string) => /^\d{2}$/.test(code) && code !== "80";
// The file ships to the browser, so coordinates (about 10 m) are rounded, and values to the one decimal the app shows.
const round = (n: number, places: number) => Number(n.toFixed(places));

type Kept = { value: number; complete: boolean; count: number };

/** One year's values per site: `${site} ${pollutant} ${kind}` to the best monitor's value. */
type YearValues = { sites: Map<string, { name: string; lat: number; lon: number }>; values: Map<string, Kept> };

/**
 * Every U.S. site's annual mean and short-term 98th percentile for PM2.5 and NO2, from one annual file.
 * Where a site runs several monitors (POCs) for a pollutant, takes the complete one with the most samples.
 */
function readYear(csv: string): YearValues {
  const [header, ...lines] = csv.split(/\r?\n/);
  const cols = parseCsvLine(header);
  const col = (name: string) => {
    const i = cols.indexOf(name);
    if (i < 0) throw new Error(`AQS file: no "${name}" column`);
    return i;
  };
  const [state, county, site, lat, lon, standard, event, complete, count, mean, p98, siteName, cityName, countyName] = [
    "State Code", "County Code", "Site Num", "Latitude", "Longitude", "Pollutant Standard", "Event Type",
    "Completeness Indicator", "Observation Count", "Arithmetic Mean", "98th Percentile", "Local Site Name",
    "City Name", "County Name",
  ].map(col);

  const sites: YearValues["sites"] = new Map();
  const values: YearValues["values"] = new Map();
  for (const line of lines) {
    if (!line) continue;
    const r = parseCsvLine(line);
    const row = STANDARD_ROWS[r[standard]];
    if (!row || !MEASURED.has(r[event])) continue;
    const y = round(Number(r[lat]), 4);
    const x = round(Number(r[lon]), 4);
    if (!isUsState(r[state]) || !Number.isFinite(x) || !Number.isFinite(y)) continue;

    // A value below zero is instrument noise around a clean-air baseline (a NO2 monitor at Lompoc, CA), not a concentration.
    const value = round(Number(r[row.kind === "mean" ? mean : p98]), 1);
    if (!(value >= 0)) continue;

    const id = `${r[state]}-${r[county]}-${r[site]}`;
    if (!sites.has(id)) sites.set(id, { name: monitorName(r[siteName], r[cityName], r[countyName]) || id, lat: y, lon: x });
    const key = `${id} ${row.pollutant} ${row.kind}`;
    const next: Kept = { value, complete: r[complete] === "Y", count: Number(r[count]) };
    const prev = values.get(key);
    if (!prev || (next.complete && !prev.complete) || (next.complete === prev.complete && next.count > prev.count)) values.set(key, next);
  }
  return { sites, values };
}

const POLLUTANT_KEYS: Pollutant[] = ["pm25", "no2"];

/**
 * Every U.S. monitor site with a PM2.5 or NO2 reading in the newest file (`csvs[0]`), with its annual mean, its
 * short-term peak, and the annual means of the older files given (`csvs[1..]`, newest first) as a trend.
 * A trend is kept only when at least two years have a value; a year the site didn't report is null.
 */
export function parseAnnualMonitors(...csvs: string[]): AirMonitor[] {
  const [current, ...older] = csvs.map(readYear);
  const out: AirMonitor[] = [];
  for (const [id, place] of current.sites) {
    const readings: AirMonitor["readings"] = {};
    for (const p of POLLUTANT_KEYS) {
      const m = current.values.get(`${id} ${p} mean`);
      const peak = current.values.get(`${id} ${p} peak`);
      if (!m) continue;
      const reading: MonitorReading = { mean: m.value, complete: m.complete };
      if (peak) reading.peak = peak.value;
      if (older.length) {
        const trend = [...older].reverse().map((y) => y.values.get(`${id} ${p} mean`)?.value ?? null);
        trend.push(m.value);
        if (trend.filter((v) => v !== null).length >= 2) reading.trend = trend;
      }
      readings[p] = reading;
    }
    if (Object.keys(readings).length) out.push({ id, ...place, readings });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
