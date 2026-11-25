import { censusUrl, parseCensusResponse } from "./geocode";
import { parseStateCode } from "./map-query";
import type { AskOrigin } from "./apply-query";

const PHOTON_API = "https://photon.komoot.io/api";
const USER_AGENT = "HowClose/0.1 (place search; https://howclose.vercel.app)";
const GEOCODE_TIMEOUT_MS = 4_000;

type PhotonFeature = {
  properties?: { name?: string; city?: string; county?: string; state?: string; countrycode?: string };
  geometry?: { coordinates?: number[] };
};

function withTimeout(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(GEOCODE_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function looksLikeStreet(place: string): boolean {
  return /^\d+\s/.test(place.trim());
}

function originFromPhoton(place: string, json: unknown): AskOrigin | null {
  const features = (json as { features?: PhotonFeature[] } | null)?.features;
  if (!Array.isArray(features)) return null;
  for (const feature of features) {
    const country = (feature.properties?.countrycode ?? "us").toUpperCase();
    if (country !== "US") continue;
    const [lon, lat] = feature.geometry?.coordinates ?? [];
    if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const props = feature.properties ?? {};
    const code = props.state ? parseStateCode(props.state) : null;
    const name = (props.name || props.city || props.county || props.state || place).trim();
    const stateName = props.state?.trim().toLowerCase();
    const label = code && name.toLowerCase() !== stateName ? `${name}, ${code}` : name;
    return { lat, lon, label };
  }
  return null;
}

async function fromPhoton(place: string, signal: AbortSignal): Promise<AskOrigin | null> {
  const params = new URLSearchParams({ q: place, limit: "1", lang: "en", countrycode: "us" });
  for (const layer of ["city", "locality", "district", "county", "state"]) params.append("layer", layer);
  const res = await fetch(`${PHOTON_API}?${params}`, { signal, headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) return null;
  return originFromPhoton(place, await res.json());
}

async function fromCensus(place: string, signal: AbortSignal): Promise<AskOrigin | null> {
  const res = await fetch(censusUrl(place), { signal });
  if (!res.ok) return null;
  const parsed = parseCensusResponse(await res.json());
  if (parsed.status !== "ok") return null;
  return { lat: parsed.lat, lon: parsed.lon, label: parsed.address || place };
}

/** Geocodes a place with Photon for a city or county, and the Census geocoder for a street address. */
export async function geocodePlace(place: string, signal?: AbortSignal): Promise<AskOrigin | null> {
  const limited = withTimeout(signal);
  const street = looksLikeStreet(place);
  const attempts = street ? [fromCensus, fromPhoton] : [fromPhoton, fromCensus];
  for (const attempt of attempts) {
    try {
      const origin = await attempt(place, limited);
      if (origin) return origin;
    } catch {
      // The other geocoder may still know the place. An aborted signal fails both.
    }
  }
  return null;
}

export function placeNotFoundMessage(place: string): string {
  return `Couldn't find "${place}". Add a city and state, for example Columbus, Ohio.`;
}
