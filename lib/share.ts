import { formatAddress } from "./format";
import type { GeocodeResult } from "./geocode";

export const ADDRESS_PARAM = "q";
const MAX_ADDRESS_LENGTH = 200;

/** A `q` value tidied up, or null when there is none worth searching. */
export function cleanAddress(raw: string | null | undefined): string | null {
  const address = (raw ?? "").replace(/\s+/g, " ").trim();
  return address && address.length <= MAX_ADDRESS_LENGTH ? address : null;
}

/** The searched address in a URL's query string. */
export function addressFromSearch(search: string | URLSearchParams): string | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  return cleanAddress(params.get(ADDRESS_PARAM));
}

/** The URL that restores a result: the matched address for one that was found, the bare home page otherwise. */
export function shareHref(result: GeocodeResult | null): string {
  if (result?.status !== "ok" || !result.address) return "/";
  return `/?${new URLSearchParams({ [ADDRESS_PARAM]: formatAddress(result.address) })}`;
}
