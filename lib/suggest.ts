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
const PHOTON_LAYERS = ["house", "street", "locality", "district", "city", "county", "state"] as const;
const STREET_WORD =
  /\b(st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|cir|circle|blvd|boulevard|ter|terrace|way|pl|place|pkwy|parkway|hwy|highway)\b/i;
const PLACE_SCORE: Record<string, number> = { city: 300, locality: 280, state: 260, district: 200, county: 180 };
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

const STATE_BY_NAME: Record<string, string> = {};
for (const [name, abbr] of Object.entries(STATE_ABBR)) {
  STATE_BY_NAME[name.toLowerCase()] = abbr;
  STATE_BY_NAME[abbr.toLowerCase()] = abbr;
}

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
  for (const layer of PHOTON_LAYERS) params.append("layer", layer);
  if (bias) {
    params.set("lat", bias.lat.toFixed(2));
    params.set("lon", bias.lon.toFixed(2));
    // A street should prefer the nearby one. A place name should still reach the well-known city.
    params.set("location_bias_scale", /^\d/.test(query.trim()) || STREET_WORD.test(query) ? "0.2" : "0.8");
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
    /** Photon layer: house, street, city, locality, state, and the rest. */
    type?: string;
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
  const kind = (props.type ?? "").toLowerCase();
  const namedPlace = kind === "city" || kind === "locality" || kind === "state" || kind === "county" || kind === "district";
  const city = namedPlace ? props.city || props.locality || "" : props.city || props.district || props.locality || props.county || "";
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

/** US suggestions from a Photon GeoJSON body, best match first. Anything else is an empty list. */
export function parsePhotonResponse(json: unknown, query = ""): Suggestion[] {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const ranked: { suggestion: Suggestion; index: number; score: number }[] = [];
  features.forEach((feature, index) => {
    const suggestion = toSuggestion(feature as PhotonFeature, index);
    if (!suggestion) return;
    const type = ((feature as PhotonFeature).properties?.type ?? "").toLowerCase();
    ranked.push({ suggestion, index, score: scoreSuggestion(query, type, suggestion) });
  });
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);

  const seen = new Set<string>();
  const suggestions: Suggestion[] = [];
  for (const row of ranked) {
    const key = `${row.suggestion.primary.toLowerCase()}|${row.suggestion.secondary.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push(row.suggestion);
    if (suggestions.length === SUGGEST_LIMIT) break;
  }
  return suggestions;
}

function scoreSuggestion(query: string, type: string, suggestion: Suggestion): number {
  if (!query) return 0;
  const place = placeParts(query);
  let score = fallbackMatches(query, suggestion) ? 100 : 0;
  if (suggestion.primary.toLowerCase() !== place.name.toLowerCase()) return score;
  const placeScore = PLACE_SCORE[type];
  if (!placeScore) return score;
  score += placeScore;
  if (place.state) score += mentionsState(suggestion, place.state) ? 40 : -80;
  return score;
}

async function suggestWithPhoton(query: string, bias: SuggestBias | null, signal?: AbortSignal): Promise<Suggestion[]> {
  const res = await fetch(photonSearchUrl(query, bias), {
    headers: { Accept: "application/json", "User-Agent": PHOTON_USER_AGENT },
    signal,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(String(res.status));
  return parsePhotonResponse(await res.json(), query);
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
 * A fallback has to be the same place or the same street. A different street is not a guess.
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
  return input.suggestions.find((suggestion) => fallbackMatches(query, suggestion)) ?? null;
}

const STREET_SUFFIX = new Set([
  "st", "street", "ave", "avenue", "rd", "road", "dr", "drive", "ln", "lane", "ct", "court", "cir", "circle",
  "blvd", "boulevard", "ter", "terrace", "way", "pl", "place", "pkwy", "parkway", "hwy", "highway",
]);

const DIRECTION: Record<string, string> = {
  n: "n", s: "s", e: "e", w: "w", ne: "ne", nw: "nw", se: "se", sw: "sw",
  north: "n", south: "s", east: "e", west: "w",
  northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw",
};

function placeParts(query: string): { name: string; state: string | null } {
  const cleaned = query.replace(/\./g, "").replace(/\s+/g, " ").trim();
  const bits = cleaned.split(",").map((part) => part.trim()).filter(Boolean);
  if (bits.length >= 2) {
    const state = STATE_BY_NAME[bits[bits.length - 1].toLowerCase()] ?? null;
    if (state) return { name: bits.slice(0, -1).join(", "), state };
  }
  const words = cleaned.split(" ");
  if (words.length >= 2) {
    const last = words[words.length - 1].toLowerCase();
    const lastTwo = words.slice(-2).join(" ").toLowerCase();
    if (STATE_BY_NAME[lastTwo] && words.length > 2) return { name: words.slice(0, -2).join(" "), state: STATE_BY_NAME[lastTwo] };
    if (last.length === 2 && STATE_BY_NAME[last]) return { name: words.slice(0, -1).join(" "), state: STATE_BY_NAME[last] };
    if (STATE_BY_NAME[last]) {
      const rest = words.slice(0, -1).join(" ");
      if (!STATE_BY_NAME[rest.toLowerCase()]) return { name: rest, state: STATE_BY_NAME[last] };
    }
  }
  const whole = STATE_BY_NAME[cleaned.toLowerCase()];
  return whole ? { name: cleaned, state: whole } : { name: cleaned, state: null };
}

function mentionsState(suggestion: Suggestion, abbr: string): boolean {
  const name = Object.keys(STATE_ABBR).find((state) => STATE_ABBR[state] === abbr) ?? "";
  const hay = `${suggestion.secondary} ${suggestion.address}`;
  if (new RegExp(`\\b${abbr}\\b`, "i").test(hay)) return true;
  return name !== "" && hay.toLowerCase().includes(name.toLowerCase());
}

function streetCore(text: string): { house: string | null; core: string; dir: string | null } {
  const words = text.toLowerCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean);
  const house = words[0] && /^\d{1,6}$/.test(words[0]) ? (words.shift() ?? null) : null;
  let dir: string | null = null;
  const core: string[] = [];
  for (const word of words) {
    if (DIRECTION[word]) dir = DIRECTION[word];
    else if (!STREET_SUFFIX.has(word)) core.push(word);
  }
  return { house, core: core.join(" "), dir };
}

/** A house number query matches the same street. A place name matches that place, and the state when one was typed. */
function fallbackMatches(query: string, suggestion: Suggestion): boolean {
  if (/^\d/.test(query.trim())) {
    const wanted = streetCore(query);
    const got = streetCore(suggestion.primary);
    if (!wanted.house || !wanted.core || wanted.core !== got.core) return false;
    if (got.house && got.house !== wanted.house) return false;
    if (wanted.dir && got.dir && wanted.dir !== got.dir) return false;
    return cityAgrees(query, suggestion);
  }
  const place = placeParts(query);
  if (suggestion.primary.toLowerCase() !== place.name.toLowerCase()) return false;
  return !place.state || mentionsState(suggestion, place.state);
}

function cityAgrees(query: string, suggestion: Suggestion): boolean {
  const bits = query.split(",").map((part) => part.trim()).filter(Boolean);
  if (bits.length < 2) return true;
  const last = bits[bits.length - 1];
  if (STATE_BY_NAME[last.toLowerCase()] || /^\d{5}(?:-\d{4})?$/.test(last)) bits.pop();
  if (bits.length < 2) return true;
  const city = bits[bits.length - 1].toLowerCase();
  return `${suggestion.secondary} ${suggestion.address}`.toLowerCase().includes(city);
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
