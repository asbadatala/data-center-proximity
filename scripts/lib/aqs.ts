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

// Each pollutant's annual mean as EPA reports it against the national standard.
const STANDARD_ROWS: Record<string, Pollutant> = { "PM25 Annual 2024": "pm25", "NO2 Annual 1971": "no2" };
// What the monitor measured, including wildfire smoke and other exceptional events.
const MEASURED = new Set(["No Events", "Events Included"]);

const tidyName = (name: string) => {
  const n = name.replace(/\s+/g, " ").trim();
  return /[a-z]/.test(n) ? n : n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
};

/**
 * Monitors in `bounds` ([[west, south], [east, north]]) with an annual PM2.5 or NO2 mean.
 * Where a site runs several monitors (POCs) for a pollutant, takes the complete one with the most samples.
 */
export function parseAnnualMonitors(csv: string, bounds: [[number, number], [number, number]]): AirMonitor[] {
  const [header, ...lines] = csv.split(/\r?\n/);
  const cols = parseCsvLine(header);
  const col = (name: string) => {
    const i = cols.indexOf(name);
    if (i < 0) throw new Error(`AQS file: no "${name}" column`);
    return i;
  };
  const [state, county, site, lat, lon, standard, event, complete, count, mean, siteName] = [
    "State Code", "County Code", "Site Num", "Latitude", "Longitude", "Pollutant Standard", "Event Type",
    "Completeness Indicator", "Observation Count", "Arithmetic Mean", "Local Site Name",
  ].map(col);
  const [[west, south], [east, north]] = bounds;

  const sites = new Map<string, AirMonitor>();
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (!line) continue;
    const r = parseCsvLine(line);
    const pollutant = STANDARD_ROWS[r[standard]];
    if (!pollutant || !MEASURED.has(r[event])) continue;
    const y = Number(r[lat]);
    const x = Number(r[lon]);
    if (!(x >= west && x <= east && y >= south && y <= north)) continue;

    const id = `${r[state]}-${r[county]}-${r[site]}`;
    const entry = sites.get(id) ?? { id, name: tidyName(r[siteName]) || id, lat: y, lon: x, readings: {} };
    sites.set(id, entry);
    const reading: MonitorReading = { mean: Number(r[mean]), complete: r[complete] === "Y" };
    const key = `${id} ${pollutant}`;
    const prev = entry.readings[pollutant];
    const better =
      !prev ||
      (reading.complete && !prev.complete) ||
      (reading.complete === prev.complete && Number(r[count]) > counts.get(key)!);
    if (better) {
      entry.readings[pollutant] = reading;
      counts.set(key, Number(r[count]));
    }
  }
  return [...sites.values()].sort((a, b) => a.id.localeCompare(b.id));
}
