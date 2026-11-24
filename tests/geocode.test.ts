import { describe, expect, it } from "vitest";
import { normalizeAddress, parseCensusResponse } from "../lib/geocode";

describe("normalizeAddress", () => {
  it("trims, collapses whitespace and keeps an explicit state", () => {
    expect(normalizeAddress("  1 Harrison St SE,   Leesburg, VA ")).toEqual({
      ok: true,
      address: "1 Harrison St SE, Leesburg, VA",
    });
  });

  it("no longer assumes Virginia: an address without a state is sent as typed", () => {
    expect(normalizeAddress("1 Harrison St SE, Leesburg")).toEqual({ ok: true, address: "1 Harrison St SE, Leesburg" });
    expect(normalizeAddress("555 Walnut St, Abilene, TX 79601")).toEqual({ ok: true, address: "555 Walnut St, Abilene, TX 79601" });
  });

  it("leaves addresses with a ZIP or another state alone", () => {
    expect(normalizeAddress("1 Harrison St SE 20175")).toMatchObject({ address: "1 Harrison St SE 20175" });
    expect(normalizeAddress("1600 Pennsylvania Ave NW, Washington, DC")).toMatchObject({
      address: "1600 Pennsylvania Ave NW, Washington, DC",
    });
  });

  it("rejects input that can't be an address", () => {
    expect(normalizeAddress("abc").ok).toBe(false);
    expect(normalizeAddress("12345 67890").ok).toBe(false);
    expect(normalizeAddress("x".repeat(201)).ok).toBe(false);
    expect(normalizeAddress("1 Main St <script>").ok).toBe(false);
  });
});

const match = (geoid: string, name: string) => ({
  result: {
    addressMatches: [
      {
        matchedAddress: "12000 GOVERNMENT CENTER PKWY, FAIRFAX, VA, 22035",
        coordinates: { x: -77.357578, y: 38.852119 },
        geographies: { Counties: [{ GEOID: geoid, NAME: name }] },
      },
    ],
  },
});

describe("parseCensusResponse", () => {
  it("returns coordinates and the county", () => {
    expect(parseCensusResponse(match("51059", "Fairfax County"))).toEqual({
      status: "ok",
      address: "12000 GOVERNMENT CENTER PKWY, FAIRFAX, VA, 22035",
      lat: 38.852119,
      lon: -77.357578,
      countyFips: "51059",
      countyName: "Fairfax County",
    });
  });

  it("accepts a match in any county: there is no coverage area any more", () => {
    expect(parseCensusResponse(match("48441", "Taylor County"))).toMatchObject({ status: "ok", countyName: "Taylor County" });
  });

  it("reports no match when the geocoder finds nothing", () => {
    expect(parseCensusResponse({ result: { addressMatches: [] } })).toEqual({ status: "no_match" });
  });

  it("treats malformed responses as the service being unavailable", () => {
    expect(parseCensusResponse({ errors: ["bad"] }).status).toBe("unavailable");
    expect(parseCensusResponse(null).status).toBe("unavailable");
  });

  it("treats a match without coordinates as no match", () => {
    expect(parseCensusResponse({ result: { addressMatches: [{ matchedAddress: "X" }] } })).toEqual({ status: "no_match" });
  });
});
