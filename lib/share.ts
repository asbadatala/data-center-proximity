import { formatAddress } from "./format";
import type { GeocodeResult } from "./geocode";
import { LOCATION_LABEL, locationResult } from "./locate";

export const ADDRESS_PARAM = "q";
const LAT_PARAM = "lat";
const LON_PARAM = "lon";
const MAX_ADDRESS_LENGTH = 200;
/** Six decimal places is about 0.1 m, close enough that the rounded point shows the same distance. */
const COORD_DIGITS = 6;

const LOCATION_LINK_MESSAGE = "This link doesn't include a location. Search an address, or use your location.";

/** A `q` value tidied up, or null when there is none worth searching. */
export function cleanAddress(raw: string | null | undefined): string | null {
  const address = (raw ?? "").replace(/\s+/g, " ").trim();
  return address && address.length <= MAX_ADDRESS_LENGTH ? address : null;
}

function paramsOf(search: string | URLSearchParams): URLSearchParams {
  if (typeof search !== "string") return search;
  const query = search.includes("?") ? search.slice(search.indexOf("?")) : search;
  return new URLSearchParams(query);
}

/** The searched address in a URL's query string. */
export function addressFromSearch(search: string | URLSearchParams): string | null {
  return cleanAddress(paramsOf(search).get(ADDRESS_PARAM));
}

function readCoord(raw: string | null, limit: number): number | null {
  if (raw === null || !/^-?\d{1,3}(\.\d+)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
}

/** The resolved point in a share link, or null when the link only has an address. */
function pointFromSearch(search: string | URLSearchParams): { address: string; lat: number; lon: number } | null {
  const params = paramsOf(search);
  const address = cleanAddress(params.get(ADDRESS_PARAM));
  const lat = readCoord(params.get(LAT_PARAM), 90);
  const lon = readCoord(params.get(LON_PARAM), 180);
  if (!address || lat === null || lon === null) return null;
  return { address, lat, lon };
}

function formatCoord(value: number): string {
  return value.toFixed(COORD_DIGITS).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** The URL that restores a result: the matched address and the point it resolved to, or the bare home page. */
export function shareHref(result: GeocodeResult | null): string {
  if (result?.status !== "ok" || !result.address) return "/";
  const params = new URLSearchParams({ [ADDRESS_PARAM]: formatAddress(result.address) });
  if (Number.isFinite(result.lat) && Number.isFinite(result.lon)) {
    params.set(LAT_PARAM, formatCoord(result.lat));
    params.set(LON_PARAM, formatCoord(result.lon));
  }
  return `/?${params}`;
}

export type RestoredShare =
  | { action: "clear" }
  | { action: "lookup"; address: string }
  | { action: "show"; address: string; result: GeocodeResult };

/**
 * What a share URL should show. A point is used as-is. An older link with only an address is looked
 * up again. "Your location" without a point is explained, instead of being sent to the geocoder.
 */
export function restoreShare(search: string | URLSearchParams): RestoredShare {
  const point = pointFromSearch(search);
  if (point) {
    const located = locationResult(point.lat, point.lon);
    if (located.status !== "ok") return { action: "show", address: point.address, result: located };
    return { action: "show", address: point.address, result: { ...located, address: point.address } };
  }
  const address = addressFromSearch(search);
  if (!address) return { action: "clear" };
  if (address === LOCATION_LABEL) return { action: "show", address, result: { status: "invalid", message: LOCATION_LINK_MESSAGE } };
  return { action: "lookup", address };
}
