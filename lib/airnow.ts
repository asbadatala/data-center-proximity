import { COVERAGE_BOUNDS } from "./domain";

/**
 * AirNow "current observations by latitude/longitude or ZIP code". It replaced /aq/observation/latLong/current/,
 * which was retired on October 1, 2026. It has no distance parameter: for each pollutant it returns the closest
 * monitor's reading within 50 miles. Needs an API key; the key never leaves the server.
 */
export const AIRNOW_URL = "https://www.airnowapi.org/aq/observation/current/ziplatlong/";

export const TIMEOUT_MS = 5000;
/** An observation older than this is not "current". AirNow posts hourly, usually within the hour. */
export const MAX_AGE_MS = 4 * 60 * 60 * 1000;
/** Coordinates are rounded to this grid, so nearby searches share one cache entry and one upstream call. */
const GRID_DEG = 0.01;

const HOUR_S = 3600;
export const CACHE_CONTROL = {
  ok: `public, max-age=0, s-maxage=${HOUR_S / 2}, stale-while-revalidate=${HOUR_S / 6}`,
  noStation: `public, max-age=0, s-maxage=${HOUR_S / 2}`,
  stale: "public, max-age=0, s-maxage=300",
  failed: "public, max-age=0, s-maxage=60",
  never: "no-store",
} as const;

export type AqiReading = {
  aqi: number;
  /** One of the six EPA AQI categories. */
  category: string;
  /** AirNow's parameter name for the pollutant with the highest AQI, such as "PM2.5" or "OZONE". */
  pollutant: string;
  /** The monitor the reading comes from, in title case ("Ashburn"). It can be up to 50 miles from the point. */
  siteName: string;
  reportingArea: string;
  /** ISO 8601 with the local offset, the start of the observed hour. */
  observedAt: string;
};

export type AqiUnavailableReason =
  | "no_key"
  | "upstream_error"
  | "timeout"
  | "no_station"
  | "stale"
  | "bad_response";

export type AqiResult =
  | ({ status: "ok" } & AqiReading)
  | { status: "unavailable"; reason: AqiUnavailableReason }
  | { status: "invalid"; message: string };

const COORD = /^-?\d{1,3}(\.\d+)?$/;

/** Reads `lat` and `lon` from a query string. Anything outside the Northern Virginia box is rejected. */
export function parseCoordinates(
  params: URLSearchParams,
): { ok: true; lat: number; lon: number } | { ok: false; message: string } {
  const rawLat = params.get("lat")?.trim() ?? "";
  const rawLon = params.get("lon")?.trim() ?? "";
  if (!COORD.test(rawLat) || !COORD.test(rawLon)) return { ok: false, message: "lat and lon must be numbers." };
  const lat = roundToGrid(Number(rawLat));
  const lon = roundToGrid(Number(rawLon));
  const [[west, south], [east, north]] = COVERAGE_BOUNDS;
  if (lat < south || lat > north || lon < west || lon > east) {
    return { ok: false, message: "Air quality is only available for Northern Virginia." };
  }
  return { ok: true, lat, lon };
}

export function roundToGrid(deg: number): number {
  return Math.round(deg / GRID_DEG) * GRID_DEG;
}

/** The one URL a point is served from. The route redirects anything else here, so cache keys can't multiply. */
export function aqiRequestUrl(lat: number, lon: number): string | null {
  const [[west, south], [east, north]] = COVERAGE_BOUNDS;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const rLat = roundToGrid(lat);
  const rLon = roundToGrid(lon);
  if (rLat < south || rLat > north || rLon < west || rLon > east) return null;
  return `/api/aqi?lat=${rLat.toFixed(2)}&lon=${rLon.toFixed(2)}`;
}

export function airNowUrl(lat: number, lon: number, apiKey: string): string {
  const params = new URLSearchParams({
    format: "application/json",
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    API_KEY: apiKey,
  });
  return `${AIRNOW_URL}?${params}`;
}

// EPA's AQI categories; the upper bound of each is inclusive.
const CATEGORIES: [number, string][] = [
  [50, "Good"],
  [100, "Moderate"],
  [150, "Unhealthy for Sensitive Groups"],
  [200, "Unhealthy"],
  [300, "Very Unhealthy"],
];

export function aqiCategory(aqi: number): string {
  return CATEGORIES.find(([max]) => aqi <= max)?.[1] ?? "Hazardous";
}

// AirNow reports local clock time and a zone abbreviation. Northern Virginia is always Eastern.
const OFFSETS: Record<string, string> = { EST: "-05:00", EDT: "-04:00" };

type Observation = {
  dateObserved?: unknown;
  hourObserved?: unknown;
  localTimeZone?: unknown;
  reportingAreaName?: unknown;
  siteName?: unknown;
  parameterName?: unknown;
  nowcastAQI?: unknown;
  aqiCategoryName?: unknown;
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function observedAt(o: Observation): string | null {
  const date = str(o.dateObserved, 10);
  const hour = /^([01]\d|2[0-3]):00$/.exec(str(o.hourObserved, 5))?.[0];
  const offset = OFFSETS[str(o.localTimeZone, 3).toUpperCase()];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !hour || !offset) return null;
  const iso = `${date}T${hour}:00${offset}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** "ASHBURN" becomes "Ashburn". */
export function titleCase(name: string): string {
  return name.toLowerCase().replace(/(^|[^a-z0-9'])([a-z])/g, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

/**
 * Turns AirNow's list of observations (one per pollutant) into one reading: the highest NowCast AQI, which is how
 * AirNow defines the headline AQI, and its pollutant is the main one. A missing or -1 AQI means no value.
 */
export function parseAirNowResponse(json: unknown, now: Date = new Date()): AqiResult {
  if (!Array.isArray(json)) return { status: "unavailable", reason: "bad_response" };
  if (json.length === 0) return { status: "unavailable", reason: "no_station" };

  let best: AqiReading | null = null;
  let noValue = false;
  for (const o of json as Observation[]) {
    if (typeof o !== "object" || o === null) continue;
    if (o.nowcastAQI === -1 || o.nowcastAQI === null) {
      noValue = true;
      continue;
    }
    const at = observedAt(o);
    const area = str(o.reportingAreaName, 80);
    const site = str(o.siteName, 60);
    const pollutant = str(o.parameterName, 20);
    const aqi = o.nowcastAQI;
    if (typeof aqi !== "number" || !Number.isInteger(aqi) || aqi < 0 || aqi > 1000) continue;
    if (!at || !area || !site || !pollutant) continue;
    if (!best || aqi > best.aqi) {
      best = {
        aqi,
        category: str(o.aqiCategoryName, 40) || aqiCategory(aqi),
        pollutant,
        siteName: titleCase(site),
        reportingArea: area,
        observedAt: at,
      };
    }
  }
  if (!best) return { status: "unavailable", reason: noValue ? "no_station" : "bad_response" };
  if (now.getTime() - Date.parse(best.observedAt) > MAX_AGE_MS) return { status: "unavailable", reason: "stale" };
  return { status: "ok", ...best };
}

/** Calls AirNow for a point already rounded to the grid. Never throws; every failure is an "unavailable". */
export async function fetchAqi(
  lat: number,
  lon: number,
  apiKey: string | undefined,
  now: Date = new Date(),
): Promise<AqiResult> {
  const key = apiKey?.trim();
  if (!key) return { status: "unavailable", reason: "no_key" };

  let res: Response;
  try {
    res = await fetch(airNowUrl(lat, lon, key), { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (err) {
    const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    return { status: "unavailable", reason: timedOut ? "timeout" : "upstream_error" };
  }
  if (!res.ok) return { status: "unavailable", reason: "upstream_error" };

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { status: "unavailable", reason: "bad_response" };
  }
  return parseAirNowResponse(json, now);
}

export function cacheControlFor(result: AqiResult): string {
  if (result.status === "ok") return CACHE_CONTROL.ok;
  if (result.status === "invalid") return CACHE_CONTROL.never;
  switch (result.reason) {
    case "no_key":
      return CACHE_CONTROL.never;
    case "no_station":
      return CACHE_CONTROL.noStation;
    case "stale":
      return CACHE_CONTROL.stale;
    default:
      return CACHE_CONTROL.failed;
  }
}

/** The client trusts only a well-formed "ok" reading; anything else falls back to the AQS monitor. */
export function readAqiResponse(json: unknown): AqiReading | null {
  const r = json as Partial<Record<keyof AqiReading | "status", unknown>> | null;
  if (!r || r.status !== "ok") return null;
  if (typeof r.aqi !== "number" || !Number.isFinite(r.aqi)) return null;
  if (typeof r.category !== "string" || typeof r.pollutant !== "string") return null;
  if (typeof r.reportingArea !== "string" || typeof r.siteName !== "string" || typeof r.observedAt !== "string") return null;
  if (Number.isNaN(Date.parse(r.observedAt))) return null;
  return {
    aqi: r.aqi,
    category: r.category,
    pollutant: r.pollutant,
    siteName: r.siteName,
    reportingArea: r.reportingArea,
    observedAt: r.observedAt,
  };
}

const POLLUTANT_NAMES: Record<string, string> = { OZONE: "ozone", O3: "ozone", "PM2.5": "PM2.5", PM10: "PM10", NO2: "NO2", CO: "CO", SO2: "SO2" };

export function pollutantLabel(parameterName: string): string {
  return POLLUTANT_NAMES[parameterName] ?? parameterName;
}

const NY = "America/New_York";
const sameDay = (a: Date, b: Date) =>
  a.toLocaleDateString("en-US", { timeZone: NY }) === b.toLocaleDateString("en-US", { timeZone: NY });

/** "2 PM EST", or "Nov 23, 11 PM EST" when the observation isn't from today (Eastern time). */
export function formatObserved(observedAtIso: string, now: Date = new Date()): string {
  const at = new Date(observedAtIso);
  const time = at.toLocaleTimeString("en-US", { timeZone: NY, hour: "numeric", timeZoneName: "short" });
  if (sameDay(at, now)) return time;
  const day = at.toLocaleDateString("en-US", { timeZone: NY, month: "short", day: "numeric" });
  return `${day}, ${time}`;
}
