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
