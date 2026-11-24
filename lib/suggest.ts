import { locationResult } from "./locate";
import type { GeocodeResult } from "./geocode";

export const SUGGEST_MIN_CHARS = 3;
export const SUGGEST_LIMIT = 5;
export const SUGGEST_DEBOUNCE_MS = 250;
/** minLon,minLat,maxLon,maxLat covering the states, D.C. and Puerto Rico. countrycode drops everything else inside it. */
export const US_BBOX = "-179.2,17.5,-65.0,71.5";

const PHOTON_API = "https://photon.komoot.io/api";
const PHOTON_USER_AGENT = "DataCenterProximity/0.1 (address suggestions; https://github.com/asbadatala/data-center-proximity)";

export type SuggestBias = { lat: number; lon: number };

export type Suggestion = {
  id: string;
  /** Street address, the first line of a suggestion. */
  primary: string;
  /** City, state and ZIP, the second line. */
  secondary: string;
  /** The full address stored on the result and in the share URL. */
  address: string;
  lat: number;
  lon: number;
};

/** A source of address suggestions. Photon is the one we ship; another geocoder can take its place. */
export type SuggestProvider = {
  suggest(query: string, bias: SuggestBias | null, signal?: AbortSignal): Promise<Suggestion[]>;
};

export type SubmitChoice = { source: "suggestion"; suggestion: Suggestion } | { source: "census" };

const STATE_ABBR: Record<string, string> = {
  Alabama: "AL",
  Alaska: "AK",
  Arizona: "AZ",
  Arkansas: "AR",
  California: "CA",
  Colorado: "CO",
  Connecticut: "CT",
  Delaware: "DE",
  "District of Columbia": "DC",
  Florida: "FL",
  Georgia: "GA",
  Hawaii: "HI",
  Idaho: "ID",
  Illinois: "IL",
  Indiana: "IN",
  Iowa: "IA",
  Kansas: "KS",
  Kentucky: "KY",
  Louisiana: "LA",
  Maine: "ME",
  Maryland: "MD",
  Massachusetts: "MA",
  Michigan: "MI",
  Minnesota: "MN",
  Mississippi: "MS",
  Missouri: "MO",
  Montana: "MT",
  Nebraska: "NE",
  Nevada: "NV",
  "New Hampshire": "NH",
  "New Jersey": "NJ",
  "New Mexico": "NM",
  "New York": "NY",
  "North Carolina": "NC",
  "North Dakota": "ND",
  Ohio: "OH",
  Oklahoma: "OK",
  Oregon: "OR",
  Pennsylvania: "PA",
  "Puerto Rico": "PR",
  "Rhode Island": "RI",
  "South Carolina": "SC",
  "South Dakota": "SD",
  Tennessee: "TN",
  Texas: "TX",
  Utah: "UT",
  Vermont: "VT",
  Virginia: "VA",
  Washington: "WA",
  "West Virginia": "WV",
  Wisconsin: "WI",
  Wyoming: "WY",
};

export function normalizeSuggestQuery(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/** Query text plus an optional focus point. A bad focus is ignored; a bad query is refused. */
export function parseSuggestInput(params: URLSearchParams): { ok: true; query: string; bias: SuggestBias | null } | { ok: false } {
  const query = normalizeSuggestQuery(params.get("q") ?? "");
  if (query.length < SUGGEST_MIN_CHARS || query.length > 200) return { ok: false };
  if (/[\u0000-\u001f<>]/.test(query)) return { ok: false };
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  const bias =
    Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  return { ok: true, query, bias };
}

export function photonSearchUrl(query: string, bias: SuggestBias | null): string {
  const params = new URLSearchParams({
    q: query,
    limit: String(SUGGEST_LIMIT),
    lang: "en",
    countrycode: "us",
    bbox: US_BBOX,
  });
  params.append("layer", "house");
  params.append("layer", "street");
  if (bias) {
    params.set("lat", bias.lat.toFixed(2));
    params.set("lon", bias.lon.toFixed(2));
    params.set("location_bias_scale", "0.2");
  }
  return `${PHOTON_API}?${params}`;
}

type PhotonFeature = {
  properties?: {
    osm_type?: string;
    osm_id?: number;
    housenumber?: string;
    street?: string;
    name?: string;
    city?: string;
    district?: string;
    locality?: string;
    county?: string;
    state?: string;
    postcode?: string;
    countrycode?: string;
  };
  geometry?: { coordinates?: number[] };
};

function stateAbbr(state: string | undefined): string {
  if (!state) return "";
  const trimmed = state.trim();
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase();
  return STATE_ABBR[trimmed] ?? trimmed;
}

function toSuggestion(feature: PhotonFeature, index: number): Suggestion | null {
  const props = feature.properties ?? {};
  if ((props.countrycode ?? "").toUpperCase() !== "US") return null;
  const [lon, lat] = feature.geometry?.coordinates ?? [];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const primary = [props.housenumber, props.street].filter(Boolean).join(" ").trim() || (props.name ?? "").trim();
  if (!primary) return null;
  const city = props.city || props.district || props.locality || props.county || "";
  const region = [stateAbbr(props.state), props.postcode].filter(Boolean).join(" ");
  const secondary = [city, region].filter(Boolean).join(", ");
  return {
    id: props.osm_type && props.osm_id != null ? `${props.osm_type}:${props.osm_id}` : `${index}:${primary}`,
    primary,
    secondary,
    address: [primary, secondary].filter(Boolean).join(", "),
    lat,
    lon,
  };
}

/** US street suggestions from a Photon GeoJSON body. Anything else is an empty list. */
export function parsePhotonResponse(json: unknown): Suggestion[] {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const seen = new Set<string>();
  const suggestions: Suggestion[] = [];
  for (const feature of features) {
    const suggestion = toSuggestion(feature as PhotonFeature, suggestions.length);
    if (!suggestion || seen.has(suggestion.id)) continue;
    seen.add(suggestion.id);
    suggestions.push(suggestion);
    if (suggestions.length === SUGGEST_LIMIT) break;
  }
  return suggestions;
}

async function suggestWithPhoton(query: string, bias: SuggestBias | null, signal?: AbortSignal): Promise<Suggestion[]> {
  const res = await fetch(photonSearchUrl(query, bias), {
    headers: { Accept: "application/json", "User-Agent": PHOTON_USER_AGENT },
    signal,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(String(res.status));
  return parsePhotonResponse(await res.json());
}

export const photonSuggest: SuggestProvider = { suggest: suggestWithPhoton };

/**
 * Enter (or Search) uses the highlighted row, or the first one when nothing is highlighted.
 * An empty, dismissed or stale list falls through to the Census geocoder.
 */
export function choiceForSubmit(input: {
  query: string;
  suggestionsFor: string | null;
  suggestions: readonly Suggestion[];
  activeIndex: number;
  dismissed: boolean;
}): SubmitChoice {
  const query = normalizeSuggestQuery(input.query);
  if (input.dismissed || input.suggestionsFor !== query || input.suggestions.length === 0) return { source: "census" };
  return { source: "suggestion", suggestion: input.suggestions[input.activeIndex] ?? input.suggestions[0] };
}

/** The same result shape a geocoder match has, taken from the suggestion instead of Census. */
export function resultFromSuggestion(suggestion: Suggestion): GeocodeResult {
  const located = locationResult(suggestion.lat, suggestion.lon);
  if (located.status !== "ok") return located;
  return { ...located, address: suggestion.address };
}

/** Suggestions for the search box. A failure, including abort, is an empty list. */
export async function fetchSuggestions(query: string, bias: SuggestBias | null, signal?: AbortSignal): Promise<Suggestion[]> {
  try {
    const params = new URLSearchParams({ q: query });
    if (bias) {
      params.set("lat", bias.lat.toFixed(2));
      params.set("lon", bias.lon.toFixed(2));
    }
    const res = await fetch(`/api/suggest?${params}`, { signal });
    if (!res.ok) return [];
    const json = (await res.json()) as { suggestions?: unknown };
    return Array.isArray(json.suggestions) ? (json.suggestions as Suggestion[]).slice(0, SUGGEST_LIMIT) : [];
  } catch {
    return [];
  }
}
