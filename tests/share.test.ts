import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import { formatMiles, withinSummary } from "../lib/format";
import type { GeocodeResult } from "../lib/geocode";
import { nearest } from "../lib/geo";
import { LOCATION_LABEL, locationResult } from "../lib/locate";
import { addressFromSearch, restoreShare, shareHref } from "../lib/share";

const found = (address: string): Extract<GeocodeResult, { status: "ok" }> => ({
  status: "ok",
  address,
  lat: 39.04,
  lon: -77.48,
  countyFips: "51107",
  countyName: "Loudoun County",
});

describe("shareHref", () => {
  it("puts the matched address and the resolved point in the query", () => {
    expect(shareHref(found("20686 TALLY HO CT, ASHBURN, VA, 20147"))).toBe(
      "/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147&lat=39.04&lon=-77.48",
    );
  });

  it("encodes a device location, so the link is not an address the geocoder has to guess", () => {
    expect(shareHref(locationResult(39.1135, -77.564))).toBe("/?q=Your+location&lat=39.1135&lon=-77.564");
    expect(shareHref(locationResult(51.5072, -0.1276))).toBe("/");
  });

  it("is the bare home page when there is nothing to restore", () => {
    expect(shareHref(null)).toBe("/");
    expect(shareHref({ status: "no_match" })).toBe("/");
    expect(shareHref({ status: "unavailable", message: "down" })).toBe("/");
    expect(shareHref({ status: "invalid", message: "short" })).toBe("/");
    expect(shareHref(found(""))).toBe("/");
  });

  it("links an address anywhere in the country", () => {
    expect(shareHref(found("1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500"))).toContain("q=1600+Pennsylvania+Ave+NW");
  });
});

describe("addressFromSearch", () => {
  it("round-trips the address and the point, including punctuation", () => {
    for (const address of ["20686 TALLY HO CT, ASHBURN, VA, 20147", "5 O'NEILL RD #4, FAIRFAX, VA, 22030", "12 A&B ST, MANASSAS, VA, 20110"]) {
      const href = shareHref(found(address));
      const restored = restoreShare(href.slice(href.indexOf("?")));
      expect(restored.action).toBe("show");
      if (restored.action !== "show" || restored.result.status !== "ok") throw new Error("expected a restored point");
      expect(restored.result.address).toBe(addressFromSearch(href));
      expect(shareHref(restored.result)).toBe(href);
    }
  });

  it("keeps the distance and the nearby count when the point is not on a round decimal", () => {
    const sent = found("20686 TALLY HO CT, ASHBURN, VA, 20147");
    sent.lat = 39.043612349;
    sent.lon = -77.482098765;
    const href = shareHref(sent);
    const restored = restoreShare(href);
    if (restored.action !== "show" || restored.result.status !== "ok") throw new Error("expected a restored point");
    const before = nearest(sent.lat, sent.lon, dataCenters, dataCenters.length).map((r) => r.miles);
    const after = nearest(restored.result.lat, restored.result.lon, dataCenters, dataCenters.length).map((r) => r.miles);
    expect(formatMiles(after[0])).toBe(formatMiles(before[0]));
    expect(withinSummary(after)).toBe(withinSummary(before));
    expect(shareHref(restored.result)).toBe(href);
  });

  it("shows a shared point without another geocode, and explains a location link that has none", () => {
    expect(restoreShare("/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147&lat=39.04&lon=-77.48")).toMatchObject({
      action: "show",
      address: "20686 Tally Ho Ct, Ashburn, VA 20147",
      result: { status: "ok", lat: 39.04, lon: -77.48 },
    });
    expect(restoreShare("?q=Your+location")).toEqual({
      action: "show",
      address: LOCATION_LABEL,
      result: { status: "invalid", message: "This link doesn't include a location. Search an address, or use your location." },
    });
    expect(restoreShare("?q=London&lat=51.5072&lon=-0.1276")).toMatchObject({
      action: "show",
      result: { status: "invalid", message: "How Close covers the US only." },
    });
  });

  it("still looks up an older link that only has an address", () => {
    expect(restoreShare("?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147")).toEqual({
      action: "lookup",
      address: "20686 Tally Ho Ct, Ashburn, VA 20147",
    });
    expect(restoreShare("?q=1+Main+St&lat=nope&lon=-77")).toEqual({ action: "lookup", address: "1 Main St" });
    expect(restoreShare("")).toEqual({ action: "clear" });
  });

  it("reads a URLSearchParams too, and trims and collapses whitespace", () => {
    expect(addressFromSearch(new URLSearchParams({ q: "  1 Harrison   St SE,\tLeesburg, VA " }))).toBe("1 Harrison St SE, Leesburg, VA");
  });

  it("is null for a missing, empty or oversized address", () => {
    expect(addressFromSearch("")).toBeNull();
    expect(addressFromSearch("?other=1")).toBeNull();
    expect(addressFromSearch("?q=")).toBeNull();
    expect(addressFromSearch("?q=%20%20")).toBeNull();
    expect(addressFromSearch(`?q=${"a".repeat(201)}`)).toBeNull();
  });
});
