import { COVERAGE_BOUNDS, type ParcelPoint } from "./domain";
import { haversineMiles } from "./geo";
import type { GeocodeResult } from "./geocode";

export const LOCATION_LABEL = "Your location";

export const GEOLOCATION_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 };

// Looking up the county would send the coordinates to a server, so coverage is judged by distance to the
// sampled homes instead. 2 miles spans the sparsest covered areas but stays short of DC, Bethesda and Arlington.
export const COVERAGE_RADIUS_MI = 2;

function inBounds(lat: number, lon: number): boolean {
  const [[west, south], [east, north]] = COVERAGE_BOUNDS;
  return lon >= west && lon <= east && lat >= south && lat <= north;
}

/** Turns device coordinates into the same shape an address search returns. `homes` is null until they load. */
export function locationResult(lat: number, lon: number, homes: readonly ParcelPoint[] | null): GeocodeResult {
  const inCoverage = homes
    ? homes.some(([hLon, hLat]) => haversineMiles(lat, lon, hLat, hLon) <= COVERAGE_RADIUS_MI)
    : inBounds(lat, lon);
  return { status: "ok", address: LOCATION_LABEL, lat, lon, countyFips: null, countyName: null, inCoverage };
}

/** Why location can't be requested at all, or null when it can. */
export function locationBlocker(env: { isSecureContext: boolean; hasGeolocation: boolean }): string | null {
  if (!env.isSecureContext) {
    return "Your browser only shares your location with sites opened over https. Open this page over https, or search an address instead.";
  }
  if (!env.hasGeolocation) return "This browser can't share your location. Search an address instead.";
  return null;
}

/** Plain-language message for a GeolocationPositionError code. */
export function locationErrorMessage(code: number): string {
  if (code === 1) {
    return "Location access is turned off for this site. To turn it on, open your browser's site settings (the icon next to the web address), allow Location, then try again. Or search an address instead.";
  }
  if (code === 3) return "Finding your location took too long. Try again, or search an address instead.";
  return "Your device couldn't find your location. Check that location services are on, or search an address instead.";
}
