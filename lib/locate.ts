import { formatMiles } from "./format";
import type { GeocodeResult } from "./geocode";
import { inCoverage } from "./geo";

const OUTSIDE_US_MESSAGE = "How Close covers the US only.";

export type GeolocationPermissionState = "granted" | "denied" | "prompt" | "unknown";

export const WELCOME_DISMISSED_KEY = "howclose:welcome";
export const WELCOME_DISMISSED_VALUE = "1";

export function isWelcomeDismissed(stored: string | null): boolean {
  return stored === WELCOME_DISMISSED_VALUE;
}

export type OpeningAction = "locate" | "welcome" | "quiet";

export function openingAction(input: {
  hasSharedPlace: boolean;
  permission: GeolocationPermissionState;
  dismissed: boolean;
  attempted: boolean;
}): OpeningAction {
  if (input.hasSharedPlace || input.attempted) return "quiet";
  if (input.permission === "granted") return "locate";
  if (input.permission === "denied" || input.dismissed) return "quiet";
  return "welcome";
}

type PermissionsLike = { query?: (desc: { name: "geolocation" }) => Promise<{ state: string }> };

/** The Permissions API state, or "unknown" when the browser can't answer. */
export async function readGeolocationPermission(permissions: PermissionsLike | null | undefined): Promise<GeolocationPermissionState> {
  try {
    const status = await permissions?.query?.({ name: "geolocation" });
    if (status?.state === "granted" || status?.state === "denied" || status?.state === "prompt") return status.state;
    return "unknown";
  } catch {
    return "unknown";
  }
}

export const LOCATION_LABEL = "Your location";

// Desktops without GPS often fail or stall when asked for high accuracy, so a failed precise attempt
// is retried once with Wi-Fi/IP positioning and more time.
export const PRECISE_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 300_000 };
export const FALLBACK_OPTIONS: PositionOptions = { enableHighAccuracy: false, timeout: 20_000, maximumAge: 300_000 };

const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;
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

/** Turns device coordinates into the same shape an address search returns. The county isn't looked up: that would send them to a server. */
export function locationResult(lat: number, lon: number): GeocodeResult {
  if (!inCoverage(lat, lon)) return { status: "invalid", message: OUTSIDE_US_MESSAGE };
  return { status: "ok", address: LOCATION_LABEL, lat, lon, countyFips: null, countyName: null };
}

/** Why location can't be requested at all, or null when it can. */
export function locationBlocker(env: { isSecureContext: boolean; hasGeolocation: boolean }): string | null {
  if (!env.isSecureContext) {
    return "Your browser only shares your location with sites opened over https. Open this page over https, or search an address instead.";
  }
  if (!env.hasGeolocation) return "This browser can't share your location. Search an address instead.";
  return null;
}

/** A short inline message for the GeolocationPositionError code left after both attempts. */
export function locationErrorMessage(code: number, mac: boolean): string {
  if (code === PERMISSION_DENIED) return "Location access is turned off for this site.";
  if (code === TIMEOUT) return "Finding your location timed out. Try again.";
  if (code === POSITION_UNAVAILABLE && mac) return "Your Mac couldn't find your location.";
  return "Your location is unavailable right now.";
}
