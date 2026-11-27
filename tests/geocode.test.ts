import { describe, expect, it } from "vitest";
import {
  NON_US_MESSAGE,
  UNKNOWN_ZIP_MESSAGE,
  clarifyMiss,
  classifyQuery,
  normalizeAddress,
  parseCensusResponse,
  parseZctaResponse,
} from "../lib/geocode";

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

describe("clarifyMiss", () => {
  it("names a non-US query and an unknown ZIP, and leaves a normal miss alone", () => {
    expect(clarifyMiss("Paris, France", { status: "no_match" })).toEqual({ status: "invalid", message: NON_US_MESSAGE });
    expect(NON_US_MESSAGE).toMatch(/United States/);
    expect(clarifyMiss("00000", { status: "no_match" })).toEqual({ status: "invalid", message: UNKNOWN_ZIP_MESSAGE });
    expect(UNKNOWN_ZIP_MESSAGE).toMatch(/ZIP code/i);
    expect(clarifyMiss("1 Main St, Austin, TX", { status: "no_match" })).toEqual({ status: "no_match" });
    expect(clarifyMiss("20147", { status: "ok", address: "ZIP code 20147", lat: 1, lon: 2, countyFips: null, countyName: null }).status).toBe("ok");
  });
});

describe("classifyQuery", () => {
  it("reads a 5-digit ZIP, a ZIP+4, and a ZIP we already labeled", () => {
    expect(classifyQuery("20147")).toEqual({ kind: "zip", zip: "20147" });
    expect(classifyQuery("  20147-2201 ")).toEqual({ kind: "zip", zip: "20147" });
    expect(classifyQuery("ZIP code 20147")).toEqual({ kind: "zip", zip: "20147" });
  });

  it("reads a full street address, and does not treat it as a ZIP", () => {
    expect(classifyQuery("1600 Pennsylvania Ave NW Washington DC")).toEqual({
      kind: "street",
      address: "1600 Pennsylvania Ave NW Washington DC",
    });
    expect(classifyQuery("1 Harrison St SE, Leesburg, VA")).toEqual({
      kind: "street",
      address: "1 Harrison St SE, Leesburg, VA",
    });
  });

  it("leaves a partial street, a short number, and a bare word alone", () => {
    expect(classifyQuery("24444 permian")).toEqual({ kind: "other" });
    expect(classifyQuery("2014")).toEqual({ kind: "other" });
    expect(classifyQuery("leesburg")).toEqual({ kind: "other" });
  });
});

describe("parseZctaResponse", () => {
  const area = {
    features: [{ attributes: { ZCTA5: "20147", INTPTLAT: "+39.0419474", INTPTLON: "-077.4781301" } }],
  };

  it("centers on the ZIP area and labels the result as a ZIP", () => {
    expect(parseZctaResponse(area, "20147")).toEqual({
      status: "ok",
      address: "ZIP code 20147",
      lat: 39.0419474,
      lon: -77.4781301,
      countyFips: null,
      countyName: null,
    });
  });

  it("is no match when that ZIP has no area", () => {
    expect(parseZctaResponse({ features: [] }, "00000")).toEqual({ status: "no_match" });
    expect(parseZctaResponse({ features: [{ attributes: { ZCTA5: "20148", INTPTLAT: "1", INTPTLON: "2" } }] }, "20147")).toEqual({
      status: "no_match",
    });
  });

  it("is unavailable when the response is not a feature list", () => {
    expect(parseZctaResponse({ error: { code: 400 } }, "20147").status).toBe("unavailable");
    expect(parseZctaResponse(null, "20147").status).toBe("unavailable");
  });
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
