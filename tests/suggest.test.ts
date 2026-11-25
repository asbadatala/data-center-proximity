import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_MATCH_MESSAGE } from "../lib/geocode";
import {
  choiceForSubmit,
  fetchSuggestions,
  parsePhotonResponse,
  resultFromSuggestion,
  type Suggestion,
} from "../lib/suggest";

const house = {
  type: "Feature",
  properties: {
    osm_type: "W",
    osm_id: 956631941,
    housenumber: "24444",
    street: "Permian Circle",
    city: "Stone Ridge",
    state: "Virginia",
    postcode: "20105",
    countrycode: "US",
  },
  geometry: { type: "Point", coordinates: [-77.5667615, 38.9415703] },
};

function suggestion(id: string): Suggestion {
  return { id, primary: id, secondary: "Stone Ridge, VA 20105", address: `${id}, Stone Ridge, VA 20105`, lat: 38.94, lon: -77.57 };
}

const ready = (suggestions: Suggestion[], activeIndex = -1, extra: { dismissed?: boolean; query?: string; suggestionsFor?: string } = {}) => ({
  query: extra.query ?? "24444 permian",
  suggestionsFor: extra.suggestionsFor ?? "24444 permian",
  suggestions,
  activeIndex,
  dismissed: extra.dismissed ?? false,
});

describe("parsePhotonResponse", () => {
  it("turns a US house into a street line and a city, state ZIP line", () => {
    expect(parsePhotonResponse({ features: [house] })).toEqual([
      {
        id: "W:956631941",
        primary: "24444 Permian Circle",
        secondary: "Stone Ridge, VA 20105",
        address: "24444 Permian Circle, Stone Ridge, VA 20105",
        lat: 38.9415703,
        lon: -77.5667615,
      },
    ]);
  });

  it("drops places outside the US and features without coordinates", () => {
    const abroad = { ...house, properties: { ...house.properties, countrycode: "DE", osm_id: 2 } };
    const unlocated = { ...house, geometry: { type: "Point", coordinates: [] } };
    expect(parsePhotonResponse({ features: [abroad, unlocated, house] })).toHaveLength(1);
    expect(parsePhotonResponse({ features: "nope" })).toEqual([]);
    expect(parsePhotonResponse(null)).toEqual([]);
  });

  it("keeps at most five", () => {
    const features = Array.from({ length: 8 }, (_, i) => ({
      ...house,
      properties: { ...house.properties, osm_id: i, housenumber: String(i) },
    }));
    expect(parsePhotonResponse({ features })).toHaveLength(5);
  });
});

describe("choiceForSubmit", () => {
  const first = suggestion("24444 Permian Circle");
  const second = suggestion("24440 Permian Circle");

  it("picks the highlighted suggestion", () => {
    expect(choiceForSubmit(ready([first, second], 1))).toEqual({ source: "suggestion", suggestion: second });
  });

  it("picks the top suggestion when nothing is highlighted", () => {
    expect(choiceForSubmit(ready([first, second]))).toEqual({ source: "suggestion", suggestion: first });
  });

  it("falls back to the Census geocoder when the list is empty, dismissed, or stale", () => {
    expect(choiceForSubmit(ready([]))).toEqual({ source: "census" });
    expect(choiceForSubmit(ready([first], 0, { dismissed: true }))).toEqual({ source: "census" });
    expect(choiceForSubmit(ready([first], 0, { query: "24444 permian circle", suggestionsFor: "24444 permian" }))).toEqual({
      source: "census",
    });
  });
});

describe("resultFromSuggestion", () => {
  it("uses the suggestion coordinates and address for the distance search", () => {
    const picked = suggestion("24444 Permian Circle");
    expect(resultFromSuggestion(picked)).toEqual({
      status: "ok",
      address: picked.address,
      lat: picked.lat,
      lon: picked.lon,
      countyFips: null,
      countyName: null,
    });
  });
});

describe("fetchSuggestions", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows nothing when the route is rate limited, so the search can still use the Census geocoder", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));
    await expect(fetchSuggestions("24444 permian", null)).resolves.toEqual([]);
  });
});

describe("NO_MATCH_MESSAGE", () => {
  it("still says the Census geocoder missed, and points at the suggestion list", () => {
    expect(NO_MATCH_MESSAGE).toMatch(/Census geocoder couldn't find that address/);
    expect(NO_MATCH_MESSAGE).toMatch(/suggestion/i);
  });
});
