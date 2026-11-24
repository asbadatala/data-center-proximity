import { cachedGet } from "./fetch-cache";

const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";

export const censusUrl = (address: string) =>
  `${CENSUS}?${new URLSearchParams({ address, benchmark: "Public_AR_Current", format: "json" })}`;

type CensusResponse = { result?: { addressMatches?: { coordinates: { x: number; y: number }; matchedAddress: string }[] } };

/** The first address match in a Census geocoder response, or null when it found none. */
export function parseCensus(body: string): { lat: number; lon: number; matched: string } | null {
  const data = JSON.parse(body) as CensusResponse;
  if (!data.result) throw new Error("Census geocoder: unexpected response");
  const hit = data.result.addressMatches?.[0];
  return hit ? { lat: hit.coordinates.y, lon: hit.coordinates.x, matched: hit.matchedAddress } : null;
}

/** Street-address coordinates from the free U.S. Census geocoder (the same one the app uses for home searches). */
export async function geocodeAddress(address: string) {
  const { body } = await cachedGet(censusUrl(address), (b) => void parseCensus(b), { immutable: true });
  return parseCensus(body);
}
