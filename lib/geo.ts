import { DISTANCE_BAND_EDGES_MI, type DistanceBandIndex } from "./domain";

export const EARTH_RADIUS_MILES = 3958.8;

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
