import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import { EXAMPLE_ADDRESSES } from "../lib/examples";
import airPermits from "../data/air-permits.json";
import type { CoordinatePrecision, DataCenter } from "../lib/domain";
import { normalizeAddress } from "../lib/geocode";
import { nearest } from "../lib/geo";

type Expected = { lat: number; lon: number; nearest: RegExp; withinMiles: number; precision: CoordinatePrecision; deepData: boolean };

// Where the Census geocoder placed each example on 2026-11-24, and what should be nearest.
const GEOCODED: Record<string, Expected> = {
  "20686 Tally Ho Ct, Ashburn, VA 20147": { lat: 39.0436, lon: -77.482, nearest: /^Equinix Ashburn Campus/, withinMiles: 0.5, precision: "approximate", deepData: true },
  "555 Walnut St, Abilene, TX 79601": { lat: 32.4541, lon: -99.7312, nearest: /^Stargate Abilene$/, withinMiles: 5, precision: "approximate", deepData: false },
  "200 W Washington St, Phoenix, AZ 85003": { lat: 33.4483, lon: -112.0764, nearest: /^LKY Real Estate Fund IV/, withinMiles: 1, precision: "exact", deepData: false },
};

describe("example addresses", () => {
  it("are three full street addresses the geocoder takes as they are", () => {
    expect(EXAMPLE_ADDRESSES).toHaveLength(3);
    for (const { address } of EXAMPLE_ADDRESSES) expect(normalizeAddress(address)).toEqual({ ok: true, address });
  });

  it("show the map is national: at least one is outside Virginia", () => {
    expect(EXAMPLE_ADDRESSES.filter((e) => !/, VA \d{5}$/.test(e.address)).length).toBeGreaterThanOrEqual(1);
  });

  it("each sit close to a different data center, so each search has a real answer", () => {
    const names = new Set<string>();
    for (const { address } of EXAMPLE_ADDRESSES) {
      const at = GEOCODED[address];
      expect(at, address).toBeDefined();
      const [{ site, miles }] = nearest(at.lat, at.lon, dataCenters as DataCenter[], 1);
      expect(site.name).toMatch(at.nearest);
      expect(miles).toBeLessThanOrEqual(at.withinMiles);
      expect(site.precision).toBe(at.precision);
      expect(site.id in airPermits.sites).toBe(at.deepData);
      names.add(site.name);
    }
    expect(names.size).toBe(3);
  });
});
