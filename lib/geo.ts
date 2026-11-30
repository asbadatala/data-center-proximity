import { DISTANCE_BAND_EDGES_MI, type DistanceBandIndex } from "./domain";

export const EARTH_RADIUS_MILES = 3958.8;

/**
 * [west, south, east, north] around the 50 states, D.C., Puerto Rico, and the territories the
 * registry includes. A rectangle still holds some ocean and a strip of Canada or Mexico. It
 * rejects the other continents and the open Atlantic.
 */
const COVERAGE_BOXES: readonly (readonly [number, number, number, number])[] = [
  [-125.1, 24.4, -66.8, 49.5], // contiguous states and D.C.
  [-180, 51, -129.9, 71.6], // Alaska
  [172, 51, 180, 53.5], // Aleutian Islands west of the antimeridian
  [-160.7, 18.8, -154.7, 22.3], // Hawaii
  [-67.95, 17.8, -65.2, 18.6], // Puerto Rico
  [-65.2, 17.6, -64.5, 18.5], // U.S. Virgin Islands
  [144.5, 13.2, 146.2, 20.6], // Guam and the Northern Mariana Islands
];

/** True when a point is inside the area How Close measures. A non-number is not. */
export function inCoverage(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return COVERAGE_BOXES.some(([west, south, east, north]) => lon >= west && lon <= east && lat >= south && lat <= north);
}

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in miles between two points given in degrees. */
export function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function distanceBand(miles: number): DistanceBandIndex {
  const i = DISTANCE_BAND_EDGES_MI.findIndex((edge) => miles <= edge);
  return (i === -1 ? DISTANCE_BAND_EDGES_MI.length : i) as DistanceBandIndex;
}

type Located = { lat: number; lon: number };

export function dropCancelledUnlessOnly<T extends { status: string }>(sites: readonly T[]): T[] {
  const active = sites.filter((site) => site.status !== "cancelled");
  return active.length > 0 ? active : [...sites];
}

/** Distances to cancelled sites the default ranking left out. Empty when nothing was dropped. */
export function excludedCancelledMiles<T extends Located & { status: string }>(lat: number, lon: number, sites: readonly T[]): number[] {
  if (dropCancelledUnlessOnly(sites).length === sites.length) return [];
  const miles: number[] = [];
  for (const site of sites) {
    if (site.status === "cancelled") miles.push(haversineMiles(lat, lon, site.lat, site.lon));
  }
  return miles;
}

export function nearest<T extends Located>(
  lat: number,
  lon: number,
  sites: readonly T[],
  count: number,
): { site: T; miles: number }[] {
  return sites
    .map((site) => ({ site, miles: haversineMiles(lat, lon, site.lat, site.lon) }))
    .sort((a, b) => a.miles - b.miles)
    .slice(0, count);
}

export function nearestMiles(lat: number, lon: number, sites: readonly Located[]): number {
  let best = Infinity;
  for (const s of sites) {
    const d = haversineMiles(lat, lon, s.lat, s.lon);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Shortest distance in miles from a point to lines of [lon, lat] coordinates, projecting onto
 * each segment in a local flat plane (accurate over the few miles that matter here).
 */
export function milesToLines(lat: number, lon: number, lines: readonly (readonly number[])[][]): number {
  const k = Math.cos(toRad(lat));
  let best = Infinity;
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const [ax, ay] = line[i];
      const [bx, by] = line[Math.min(i + 1, line.length - 1)];
      const dx = (bx - ax) * k;
      const dy = by - ay;
      const len = dx * dx + dy * dy;
      const t = len === 0 ? 0 : Math.max(0, Math.min(1, (((lon - ax) * k) * dx + (lat - ay) * dy) / len));
      best = Math.min(best, haversineMiles(lat, lon, ay + t * dy, ax + (t * dx) / k));
    }
  }
  return best;
}

/** True when [lon, lat] is inside a polygon's outer ring and outside its holes (even-odd rule over every ring). */
function insidePolygon(lon: number, lat: number, rings: readonly (readonly number[])[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

type WaterGeometry =
  | { type: "MultiLineString"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] }
  | { type: "MultiPoint"; coordinates: number[][] };

/**
 * Shortest distance in miles from a point to an impaired water: a stream line, the shore of a lake or bay (zero
 * from inside it), or the nearest monitoring station.
 */
/**
 * True when the point is inside a lake, bay or assessed area. Some states draw a whole drainage area, dry land
 * included, so being inside one doesn't mean standing in water: say so rather than "0 miles away".
 */
export function insideWater(lat: number, lon: number, geometry: WaterGeometry): boolean {
  return geometry.type === "MultiPolygon" && geometry.coordinates.some((rings) => insidePolygon(lon, lat, rings));
}

export function milesToWater(lat: number, lon: number, geometry: WaterGeometry): number {
  if (geometry.type === "MultiLineString") return milesToLines(lat, lon, geometry.coordinates);
  if (geometry.type === "MultiPoint") return nearestMiles(lat, lon, geometry.coordinates.map(([x, y]) => ({ lat: y, lon: x })));
  if (geometry.coordinates.some((rings) => insidePolygon(lon, lat, rings))) return 0;
  return milesToLines(lat, lon, geometry.coordinates.flat());
}
