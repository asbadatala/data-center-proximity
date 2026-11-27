import { formatAddress } from "./format";
import { censusUrl, classifyQuery, parseCensusResponse, parseZctaResponse, zctaUrl, type GeocodeResult } from "./geocode";
import { locationResult } from "./locate";
import { SITE_ORIGIN } from "./site";

export const SUGGEST_MIN_CHARS = 3;
export const SUGGEST_LIMIT = 5;
export const SUGGEST_DEBOUNCE_MS = 250;
/** minLon,minLat,maxLon,maxLat covering the states, D.C. and Puerto Rico. countrycode drops everything else inside it. */
export const US_BBOX = "-179.2,17.5,-65.0,71.5";

const PHOTON_API = "https://photon.komoot.io/api";
const PHOTON_USER_AGENT = `HowClose/0.1 (address suggestions; ${SITE_ORIGIN})`;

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

export type SubmitChoice = { source: "suggestion"; suggestion: Suggestion } | { source: "typed" };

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
  const lat = optionalCoord(params.get("lat"), 90);
  const lon = optionalCoord(params.get("lon"), 180);
  const bias = lat === null || lon === null ? null : { lat, lon };
  return { ok: true, query, bias };
}

/** A missing focus is not the Gulf of Guinea. Number(null) is 0, which Photon would treat as a real bias. */
function optionalCoord(raw: string | null, limit: number): number | null {
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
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
 * Enter resolves the text the user typed. A highlighted row is the one exception:
 * arrowing onto a suggestion and pressing Enter means that row.
 */
export function choiceForSubmit(input: {
  query: string;
  suggestionsFor: string | null;
  suggestions: readonly Suggestion[];
  activeIndex: number;
  dismissed: boolean;
}): SubmitChoice {
  const query = normalizeSuggestQuery(input.query);
  const fresh = !input.dismissed && input.suggestionsFor === query && input.suggestions.length > 0;
  const highlighted = fresh ? input.suggestions[input.activeIndex] : undefined;
  return highlighted ? { source: "suggestion", suggestion: highlighted } : { source: "typed" };
}

/**
 * Used only after the typed query fails to match. A ZIP never falls through to a street guess.
 * An empty, dismissed, or stale list is a miss, not a guess.
 */
export function suggestionAfterMiss(input: {
  query: string;
  suggestionsFor: string | null;
  suggestions: readonly Suggestion[];
  dismissed: boolean;
}): Suggestion | null {
  const query = normalizeSuggestQuery(input.query);
  if (classifyQuery(query).kind === "zip") return null;
  if (input.dismissed || input.suggestionsFor !== query || input.suggestions.length === 0) return null;
  return input.suggestions[0] ?? null;
}

function hasHouseNumber(suggestion: Suggestion): boolean {
  return /^\d/.test(suggestion.primary);
}

/** The Census match leads. Numbered Photon rows follow; bare street names do not crowd out a house number. */
export function mergeAddressSuggestions(census: Suggestion | null, photon: readonly Suggestion[]): Suggestion[] {
  const numbered = photon.filter(hasHouseNumber);
  const rest = census !== null || numbered.length > 0 ? numbered : photon;
  const seen = new Set<string>();
  const merged: Suggestion[] = [];
  for (const suggestion of census ? [census, ...rest] : rest) {
    const key = suggestion.primary.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(suggestion);
    if (merged.length === SUGGEST_LIMIT) break;
  }
  return merged;
}

function suggestionFromAddress(id: string, address: string, lat: number, lon: number, secondary?: string): Suggestion {
  const formatted = formatAddress(address);
  if (formatted.startsWith("ZIP code ")) {
    return { id, primary: formatted, secondary: secondary ?? "ZIP code area", address: formatted, lat, lon };
  }
  const [primary, ...rest] = formatted.split(", ");
  return { id, primary, secondary: rest.join(", "), address: formatted, lat, lon };
}

async function censusSuggestion(address: string, signal?: AbortSignal): Promise<Suggestion | null> {
  const res = await fetch(censusUrl(address), { headers: { Accept: "application/json" }, signal, cache: "no-store" });
  if (!res.ok) return null;
  const parsed = parseCensusResponse(await res.json());
  if (parsed.status !== "ok") return null;
  return suggestionFromAddress(`census:${parsed.address}`, parsed.address, parsed.lat, parsed.lon);
}

async function zipSuggestion(zip: string, signal?: AbortSignal): Promise<Suggestion | null> {
  const res = await fetch(zctaUrl(zip), { headers: { Accept: "application/json" }, signal, cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  const parsed = parseZctaResponse(await res.json(), zip);
  if (parsed.status !== "ok") return null;
  return suggestionFromAddress(`zip:${zip}`, parsed.address, parsed.lat, parsed.lon);
}

/**
 * Full street addresses ask Census first, then Photon, limited to the US.
 * A ZIP asks for that ZIP's area and does not ask Photon for a street.
 * A number that is not yet five digits waits, so a half-typed ZIP is not a road name.
 */
export async function suggestForQuery(query: string, bias: SuggestBias | null, signal?: AbortSignal): Promise<Suggestion[]> {
  const kind = classifyQuery(query);
  if (/^\d+$/.test(query) && kind.kind !== "zip") return [];
  if (kind.kind === "zip") {
    const suggestion = await zipSuggestion(kind.zip, signal);
    return suggestion ? [suggestion] : [];
  }
  if (kind.kind !== "street") return photonSuggest.suggest(query, bias, signal);

  const [censusResult, photonResult] = await Promise.allSettled([
    censusSuggestion(query, signal),
    photonSuggest.suggest(query, bias, signal),
  ]);
  if (censusResult.status === "rejected" && photonResult.status === "rejected") throw photonResult.reason;
  const census = censusResult.status === "fulfilled" ? censusResult.value : null;
  const photon = photonResult.status === "fulfilled" ? photonResult.value : [];
  return mergeAddressSuggestions(census, photon);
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
