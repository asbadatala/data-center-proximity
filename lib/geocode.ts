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

/** Shown when a search has no suggestion to pick and the address lookup also misses. */
export const NO_MATCH_MESSAGE =
  "We couldn't find that address. Pick a suggestion from the list, or check the street number and spelling and add the city or ZIP code.";

/** A query that names a place outside the United States. */
export const NON_US_MESSAGE = "How Close searches the United States. Try a US city, street address, or ZIP code.";

/** A 5-digit code that is not a US ZIP code area. */
export const UNKNOWN_ZIP_MESSAGE = "We couldn't find that ZIP code. Check the five digits and try again.";

const OUTSIDE_US =
  /(?:,|\s)\s*(?:canada|mexico|united kingdom|england|scotland|wales|ireland|france|germany|spain|italy|australia|japan|china|india|brazil|ontario|british columbia|u\.?\s?k\.?)\s*$/i;

/** A miss that should say why: the query is outside the US, or the ZIP code doesn't exist. */
export function clarifyMiss(query: string, result: GeocodeResult): GeocodeResult {
  if (result.status !== "no_match") return result;
  if (OUTSIDE_US.test(query.trim())) return { status: "invalid", message: NON_US_MESSAGE };
  if (classifyQuery(query).kind === "zip") return { status: "invalid", message: UNKNOWN_ZIP_MESSAGE };
  return result;
}

const STATE =
  /\b(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|PR|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/;

export type ClassifiedQuery = { kind: "zip"; zip: string } | { kind: "street"; address: string } | { kind: "other" };

/**
 * A 5-digit ZIP (or the label we store for one) is a ZIP-area search.
 * A house number plus a street, with a city, a state, or enough words to be a full address, is a street.
 * Anything shorter stays unclassified so a partial can still be a suggestion.
 */
export function classifyQuery(raw: string): ClassifiedQuery {
  const address = raw.replace(/\s+/g, " ").trim();
  const zip = /^(?:zip code\s+)?(\d{5})(?:-\d{4})?$/i.exec(address);
  if (zip) return { kind: "zip", zip: zip[1] };
  const hasStreet = /^\d{1,6}\s+\S*[A-Za-z]/.test(address);
  const full = hasStreet && (address.includes(",") || STATE.test(address) || address.split(" ").length >= 4);
  return full ? { kind: "street", address } : { kind: "other" };
}

export function normalizeAddress(raw: string): { ok: true; address: string } | { ok: false; message: string } {
  const address = raw.replace(/\s+/g, " ").trim();
  if (address.length < 5) return { ok: false, message: "Enter a street address with a city, state and ZIP code, for example 1 Harrison St SE, Leesburg, VA 20175." };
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
  if (!Array.isArray(matches)) return { status: "unavailable", message: "The address search sent an unexpected response." };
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

/** Census ZIP Code Tabulation Areas, current vintage. The internal point sits inside the ZIP area. */
export const ZCTA_LAYER_URL =
  "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer/2/query";

export function zipLabel(zip: string): string {
  return `ZIP code ${zip}`;
}

export function zctaUrl(zip: string): string {
  const params = new URLSearchParams({
    where: `ZCTA5='${zip}'`,
    outFields: "ZCTA5,INTPTLAT,INTPTLON",
    returnGeometry: "false",
    f: "json",
  });
  return `${ZCTA_LAYER_URL}?${params}`;
}

type ZctaFeature = { attributes?: { ZCTA5?: string; INTPTLAT?: string; INTPTLON?: string } };

/** The Census area for a ZIP, or no match when that code has no tabulation area. */
export function parseZctaResponse(json: unknown, zip: string): GeocodeResult {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) {
    return { status: "unavailable", message: "The ZIP code lookup sent an unexpected response." };
  }
  const attrs = (features[0] as ZctaFeature | undefined)?.attributes;
  if (!attrs || attrs.ZCTA5 !== zip) return { status: "no_match" };
  const lat = Number(attrs.INTPTLAT);
  const lon = Number(attrs.INTPTLON);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { status: "no_match" };
  return { status: "ok", address: zipLabel(zip), lat, lon, countyFips: null, countyName: null };
}

/** Looks an address up through our own geocoding route. Never throws: a network failure is an "unavailable" result. */
export async function lookupAddress(address: string): Promise<GeocodeResult> {
  try {
    const res = await fetch(`/api/geocode?address=${encodeURIComponent(address)}`);
    return clarifyMiss(address, (await res.json()) as GeocodeResult);
  } catch {
    return { status: "unavailable", message: "Couldn't reach the search service. Check your connection and try again." };
  }
}
