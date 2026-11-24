import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import { EXAMPLE_ADDRESSES } from "../lib/examples";
import type { DataCenter } from "../lib/domain";
import { normalizeAddress } from "../lib/geocode";
import { nearest } from "../lib/geo";

// Where the Census geocoder placed each example on 2026-11-24, and what should be nearest.
const GEOCODED: Record<string, { lat: number; lon: number; nearest: RegExp; withinMiles: number }> = {
  "20686 Tally Ho Ct, Ashburn, VA 20147": { lat: 39.0436, lon: -77.482, nearest: /^Equinix Ashburn Campus/, withinMiles: 0.5 },
  "8202 Westwood Mews Ct, Vienna, VA 22182": { lat: 38.9056, lon: -77.2306, nearest: /^Digital Realty 8100 Boone/, withinMiles: 1 },
  "16599 Nicarter Ln, Gainesville, VA 20155": { lat: 38.795, lon: -77.6741, nearest: /^Prince William Digital Gateway/, withinMiles: 1 },
};

describe("example addresses", () => {
  it("are three full street addresses the geocoder takes as they are", () => {
    expect(EXAMPLE_ADDRESSES).toHaveLength(3);
    for (const { address } of EXAMPLE_ADDRESSES) expect(normalizeAddress(address)).toEqual({ ok: true, address });
  });

  it("each sit close to a different data center, so each search has a real answer", () => {
    const names = new Set<string>();
    for (const { address } of EXAMPLE_ADDRESSES) {
      const at = GEOCODED[address];
      expect(at, address).toBeDefined();
      const [{ site, miles }] = nearest(at.lat, at.lon, dataCenters as DataCenter[], 1);
      expect(site.name).toMatch(at.nearest);
      expect(miles).toBeLessThanOrEqual(at.withinMiles);
      names.add(site.name);
    }
    expect(names.size).toBe(3);
  });
});
