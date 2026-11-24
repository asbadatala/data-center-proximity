import { aqiCategory, MAX_AGE_MS, titleCase, type AqiReading, type AqiResult } from "./airnow";
import { haversineMiles } from "./geo";

/**
 * AirNow's hourly observation file: every reporting site in one CSV (about 1 MB, a few thousand sites), no key.
 * It is the fallback when the keyed API is rate limited or down. Times in it are UTC.
 */
export const HOURLY_FILES_URL = "https://files.airnowtech.org/airnow";
export const hourlyFileUrl = (hour: Date) => {
  const p = hour.toISOString(); // 2026-11-24T16:00:00.000Z
  const day = p.slice(0, 10).replaceAll("-", "");
  return `${HOURLY_FILES_URL}/${p.slice(0, 4)}/${day}/HourlyAQObs_${day}${p.slice(11, 13)}.dat`;
};

/** One budget for the whole lookup, including trying earlier hours. */
const TIMEOUT_MS = 8000;
/** The newest file can be missing for the first minutes of an hour, so earlier hours are tried too. */
const HOURS_BACK = 2;
/** The parsed file is kept this long. The file is rewritten as data arrives, but an hour-old reading is current. */
export const CACHE_MS = 10 * 60 * 1000;
/** The same reach as the keyed API, which returns the closest monitor within 50 miles. */
export const MAX_MILES = 50;

const POLLUTANT_COLUMNS = [
  ["OZONE_AQI", "OZONE"],
  ["PM10_AQI", "PM10"],
  ["PM25_AQI", "PM2.5"],
  ["NO2_AQI", "NO2"],
] as const;
const COLUMNS = ["AQSID", "SiteName", "Latitude", "Longitude", "CountryCode", "StateName", "ValidDate", "ValidTime", "ReportingArea_PipeDelimited"];

export type Site = {
  name: string;
  area: string;
  lat: number;
  lon: number;
  observedAt: string;
  aqi: Partial<Record<string, number>>;
};

/** Splits one CSV line. Every field in the file is quoted and site names can hold commas. */
function splitCsv(line: string): string[] {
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

/**
 * U.S. sites with a current AQI for at least one pollutant. Throws when the text isn't the hourly file, so an
 * error page is never mistaken for "no stations". Rows that don't validate are skipped.
 */
export function parseHourlyFile(text: string, now: Date = new Date()): Site[] {
  const [header, ...lines] = text.split(/\r?\n/);
  const cols = splitCsv(header ?? "");
  const at = (name: string) => cols.indexOf(name);
  if ([...COLUMNS, ...POLLUTANT_COLUMNS.map(([c]) => c)].some((c) => at(c) < 0)) throw new Error("not the AirNow hourly file");

  const sites: Site[] = [];
  for (const line of lines) {
    if (!line) continue;
    const r = splitCsv(line);
    const get = (name: string) => r[at(name)]?.trim() ?? "";
    if (get("CountryCode") !== "US") continue;

    const lat = Number(get("Latitude"));
    const lon = Number(get("Longitude"));
    const [, month, day, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(get("ValidDate")) ?? [];
    const hour = /^([01]\d|2[0-3]):00$/.exec(get("ValidTime"))?.[1];
    if (!get("Latitude") || !get("Longitude") || !Number.isFinite(lat) || !Number.isFinite(lon) || !year || !hour) continue;
    const observedAt = `${year}-${month}-${day}T${hour}:00:00Z`;
    const observed = Date.parse(observedAt);
    if (Number.isNaN(observed) || now.getTime() - observed > MAX_AGE_MS) continue;

    const aqi: Site["aqi"] = {};
    for (const [column, pollutant] of POLLUTANT_COLUMNS) {
      const raw = get(column);
      const value = raw === "" ? NaN : Number(raw);
      if (Number.isInteger(value) && value >= 0 && value <= 1000) aqi[pollutant] = value;
    }
    const name = get("SiteName").slice(0, 60);
    if (!name || !Object.keys(aqi).length) continue;
    const area = get("ReportingArea_PipeDelimited").split("|")[0].slice(0, 80);
    sites.push({ name, area: area || get("StateName").slice(0, 2), lat, lon, observedAt, aqi });
  }
  return sites;
}

/**
 * The reading AirNow's API would give: for each pollutant the closest site within 50 miles that has a value,
 * then the highest of those as the headline. Null when no site is in reach.
 */
export function readingFromSites(lat: number, lon: number, sites: Site[]): AqiReading | null {
  const closest = new Map<string, { site: Site; miles: number; aqi: number }>();
  for (const site of sites) {
    const miles = haversineMiles(lat, lon, site.lat, site.lon);
    if (miles > MAX_MILES) continue;
    for (const [pollutant, aqi] of Object.entries(site.aqi)) {
      const best = closest.get(pollutant);
      if (!best || miles < best.miles) closest.set(pollutant, { site, miles, aqi: aqi! });
    }
  }
  let top: { pollutant: string; site: Site; aqi: number } | null = null;
  for (const [pollutant, { site, aqi }] of closest) if (!top || aqi > top.aqi) top = { pollutant, site, aqi };
  if (!top) return null;
  return {
    aqi: top.aqi,
    category: aqiCategory(top.aqi),
    pollutant: top.pollutant,
    siteName: titleCase(top.site.name),
    reportingArea: top.site.area,
    observedAt: top.site.observedAt,
  };
}

let cached: { sites: Site[]; at: number } | null = null;
let inFlight: Promise<Site[]> | null = null;

async function download(now: Date): Promise<Site[]> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let failure: unknown = new Error("no hourly file");
  for (let back = 0; back <= HOURS_BACK; back++) {
    const url = hourlyFileUrl(new Date(now.getTime() - back * 3600_000));
    try {
      const res = await fetch(url, { signal, cache: "no-store" });
      if (!res.ok) throw new Error(`hourly file: HTTP ${res.status}`);
      return parseHourlyFile(await res.text(), now);
    } catch (err) {
      failure = err;
    }
  }
  throw failure;
}

/** The parsed hourly file, shared by concurrent requests and kept for ten minutes. */
async function loadSites(now: Date): Promise<Site[]> {
  const age = cached ? now.getTime() - cached.at : -1;
  if (cached && age >= 0 && age < CACHE_MS) return cached.sites;
  inFlight ??= download(now)
    .then((sites) => {
      cached = { sites, at: now.getTime() };
      return sites;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export function clearHourlyCache() {
  cached = null;
  inFlight = null;
}

/** AirNow's hourly file read for a point already rounded to the grid. Never throws. */
export async function fetchHourlyAqi(lat: number, lon: number, now: Date = new Date()): Promise<AqiResult> {
  let sites: Site[];
  try {
    sites = await loadSites(now);
  } catch (err) {
    const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    return { status: "unavailable", reason: timedOut ? "timeout" : "upstream_error" };
  }
  const reading = readingFromSites(lat, lon, sites);
  return reading ? { status: "ok", ...reading } : { status: "unavailable", reason: "no_station" };
}
