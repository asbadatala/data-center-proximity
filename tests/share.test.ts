import { describe, expect, it } from "vitest";
import type { GeocodeResult } from "../lib/geocode";
import { addressFromSearch, shareHref } from "../lib/share";

const found = (address: string, inCoverage = true): GeocodeResult => ({
  status: "ok",
  address,
  lat: 39.04,
  lon: -77.48,
  countyFips: "51107",
  countyName: "Loudoun County",
  inCoverage,
});

describe("shareHref", () => {
  it("puts the matched address in the query, tidied the way the result card shows it", () => {
    expect(shareHref(found("20686 TALLY HO CT, ASHBURN, VA, 20147"))).toBe("/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147");
  });

  it("is the bare home page when there is nothing to restore", () => {
    expect(shareHref(null)).toBe("/");
    expect(shareHref({ status: "no_match" })).toBe("/");
    expect(shareHref({ status: "unavailable", message: "down" })).toBe("/");
    expect(shareHref({ status: "invalid", message: "short" })).toBe("/");
    expect(shareHref(found(""))).toBe("/");
  });

  it("also links an address outside the covered area, which restores to the same notice", () => {
    expect(shareHref(found("1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500", false))).toContain("q=1600+Pennsylvania+Ave+NW");
  });
});

describe("addressFromSearch", () => {
  it("round-trips whatever shareHref wrote, including punctuation", () => {
    for (const address of ["20686 TALLY HO CT, ASHBURN, VA, 20147", "5 O'NEILL RD #4, FAIRFAX, VA, 22030", "12 A&B ST, MANASSAS, VA, 20110"]) {
      const href = shareHref(found(address));
      const search = href.slice(href.indexOf("?"));
      const restored = addressFromSearch(search);
      expect(restored).not.toBeNull();
      expect(shareHref(found(restored!))).toBe(href);
    }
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
