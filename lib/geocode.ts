export type GeocodeResult =
  | {
      status: "ok";
      address: string;
      lat: number;
      lon: number;
      countyFips: string | null;
      countyName: string | null;
    }
  | { status: "no_match" }
  | { status: "invalid"; message: string }
  | { status: "unavailable"; message: string };

export const CENSUS_GEOCODER_URL = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";

/** Shown when a search has no suggestion to pick and the Census geocoder also misses. */
export const NO_MATCH_MESSAGE =
  "The Census geocoder couldn't find that address. Pick a suggestion from the list, or check the street number and spelling and add the city or ZIP code.";

export function normalizeAddress(raw: string): { ok: true; address: string } | { ok: false; message: string } {
  const address = raw.replace(/\s+/g, " ").trim();
  if (address.length < 5) return { ok: false, message: "Enter a street address with a city and state, for example 1 Main St, Leesburg, VA." };
  if (address.length > 200) return { ok: false, message: "That address is too long." };
  if (/[\u0000-\u001f<>]/.test(address)) return { ok: false, message: "That address has characters we can't use." };
  if (!/[a-z]/i.test(address)) return { ok: false, message: "Enter a street address with a street name." };
  return { ok: true, address };
}

export function censusUrl(address: string): string {
  const params = new URLSearchParams({
    address,
    benchmark: "Public_AR_Current",
    vintage: "Current_Current",
    layers: "Counties",
    format: "json",
  });
  return `${CENSUS_GEOCODER_URL}?${params}`;
}

type CensusMatch = {
  matchedAddress?: string;
  coordinates?: { x?: number; y?: number };
  geographies?: { Counties?: { GEOID?: string; NAME?: string }[] };
};

export function parseCensusResponse(json: unknown): GeocodeResult {
  const matches = (json as { result?: { addressMatches?: CensusMatch[] } })?.result?.addressMatches;
  if (!Array.isArray(matches)) return { status: "unavailable", message: "The geocoder sent an unexpected response." };
  const m = matches[0];
  if (!m) return { status: "no_match" };

  const lon = Number(m.coordinates?.x);
  const lat = Number(m.coordinates?.y);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { status: "no_match" };

  const county = m.geographies?.Counties?.[0];
  return {
    status: "ok",
    address: m.matchedAddress ?? "",
    lat,
    lon,
    countyFips: county?.GEOID ?? null,
    countyName: county?.NAME ?? null,
  };
}

/** Looks an address up through our own geocoding route. Never throws: a network failure is an "unavailable" result. */
export async function lookupAddress(address: string): Promise<GeocodeResult> {
  try {
    const res = await fetch(`/api/geocode?address=${encodeURIComponent(address)}`);
    return (await res.json()) as GeocodeResult;
  } catch {
    return { status: "unavailable", message: "Couldn't reach the search service. Check your connection and try again." };
  }
}
