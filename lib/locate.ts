import { COVERAGE_BOUNDS, type ParcelPoint } from "./domain";
import { formatMiles } from "./format";
import { PARCELS_ENABLED } from "./features";
import { haversineMiles } from "./geo";
import type { GeocodeResult } from "./geocode";

export const LOCATION_LABEL = "Your location";

// Desktops without GPS often fail or stall when asked for high accuracy, so a failed precise attempt
// is retried once with Wi-Fi/IP positioning and more time.
export const PRECISE_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 300_000 };
export const FALLBACK_OPTIONS: PositionOptions = { enableHighAccuracy: false, timeout: 20_000, maximumAge: 300_000 };

const PERMISSION_DENIED = 1;
const APPROXIMATE_OVER_M = 1000;
const METERS_PER_MILE = 1609.344;

function attempt(geo: Pick<Geolocation, "getCurrentPosition">, options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => geo.getCurrentPosition(resolve, reject, options));
}

/** Resolves with the device position, or rejects with the GeolocationPositionError of the last attempt. */
export async function locateDevice(geo: Pick<Geolocation, "getCurrentPosition">): Promise<GeolocationPosition> {
  try {
    return await attempt(geo, PRECISE_OPTIONS);
  } catch (err) {
    if ((err as GeolocationPositionError).code === PERMISSION_DENIED) throw err;
    return attempt(geo, FALLBACK_OPTIONS);
  }
}

/** Best effort: iPads also report a Mac platform but have touch points. */
export function isMac(nav: { platform?: string; userAgent: string; maxTouchPoints?: number }): boolean {
  return /Mac/i.test(nav.platform || nav.userAgent) && !((nav.maxTouchPoints ?? 0) > 1);
}

/** A quiet note when the fix is too coarse to trust at street level, or null. */
export function approximateNote(accuracyMeters: number): string | null {
  if (!(accuracyMeters > APPROXIMATE_OVER_M)) return null;
  return `Approximate location (±${formatMiles(accuracyMeters / METERS_PER_MILE)})`;
}

// Looking up the county would send the coordinates to a server, so coverage is judged by distance to the
// sampled homes instead. 2 miles spans the sparsest covered areas but stays short of DC, Bethesda and Arlington.
export const COVERAGE_RADIUS_MI = 2;

function inBounds(lat: number, lon: number): boolean {
  const [[west, south], [east, north]] = COVERAGE_BOUNDS;
  return lon >= west && lon <= east && lat >= south && lat <= north;
}

/**
 * Turns device coordinates into the same shape an address search returns. With the parcels layer on, `homes`
 * (null until they load) decide coverage; with it off, every location is covered.
 */
export function locationResult(lat: number, lon: number, homes: readonly ParcelPoint[] | null): GeocodeResult {
  const inCoverage =
    !PARCELS_ENABLED ||
    (homes ? homes.some(([hLon, hLat]) => haversineMiles(lat, lon, hLat, hLon) <= COVERAGE_RADIUS_MI) : inBounds(lat, lon));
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

/** Plain-language message for the GeolocationPositionError code left after both attempts. */
export function locationErrorMessage(code: number, mac: boolean): string {
  if (code === PERMISSION_DENIED) {
    return "Location access is turned off for this site. To turn it on, open your browser's site settings (the icon next to the web address), allow Location, then try again. Or search an address instead.";
  }
  if (mac) {
    return "Your Mac couldn't find your location. In System Settings > Privacy & Security > Location Services, turn it on for your browser, then try again. Or search an address instead.";
  }
  return "Your device couldn't find your location. Check that location services are on for your browser in your device settings, then try again. Or search an address instead.";
}
