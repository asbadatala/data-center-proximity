import { describe, expect, it } from "vitest";
import type { DataCenter } from "../lib/domain";
import {
  applyLocationOverrides,
  formatLocationOverrideWarning,
  parseLocationOverrides,
  type LocationOverride,
} from "../scripts/lib/location-overrides";

const site = (partial: Pick<DataCenter, "id" | "lat" | "lon" | "precision">): DataCenter => ({
  name: partial.id,
  operator: "Example",
  status: "permitted",
  reception: null,
  facilityType: "crypto_mining",
  city: "Sidney vicinity (unincorporated)",
  county: "Richland",
  state: "MT",
  capacityMw: null,
  sourceConfidence: "reported",
  sourceCount: 1,
  recordUpdated: "2026-10-08",
  profileUrl: "",
  ...partial,
});

const kraken = (): LocationOverride => ({
  precision: "exact",
  lat: 47.934,
  lon: -104.137,
  upstreamLat: 47.873,
  upstreamLon: -103.924,
  sourceUrl: "https://deq.mt.gov/files/Air/AirQuality/Documents/ARMpermits/5262-05.pdf",
  verifiedOn: "2026-11-27",
});

describe("applyLocationOverrides", () => {
  it("moves a site onto the permit point and labels that point exact, without changing the input", () => {
    const before = site({ id: "nydig-dfm-kraken-richland-mt", lat: 47.873, lon: -103.924, precision: "approximate" });
    const other = site({ id: "other", lat: 47.9, lon: -104.2, precision: "approximate" });
    const { sites, warnings } = applyLocationOverrides([before, other], { "nydig-dfm-kraken-richland-mt": kraken() });

    expect(warnings).toEqual([]);
    expect(sites[0]).toMatchObject({ lat: 47.934, lon: -104.137, precision: "exact" });
    expect(sites[0]).not.toBe(before);
    expect(before.lat).toBe(47.873);
    expect(sites[1]).toBe(other);
  });

  it("changes nothing when the site is already on the permit point", () => {
    const before = site({ id: "nydig-dfm-kraken-richland-mt", lat: 47.934, lon: -104.137, precision: "exact" });
    const { sites, warnings } = applyLocationOverrides([before], { "nydig-dfm-kraken-richland-mt": kraken() });
    expect(warnings).toEqual([]);
    expect(sites[0]).toBe(before);
  });

  it("labels the permit point exact when the coordinates are already there", () => {
    const before = site({ id: "nydig-dfm-kraken-richland-mt", lat: 47.934, lon: -104.137, precision: "approximate" });
    const { sites, warnings } = applyLocationOverrides([before], { "nydig-dfm-kraken-richland-mt": kraken() });
    expect(warnings).toEqual([]);
    expect(sites[0].precision).toBe("exact");
    expect(sites[0].lat).toBe(47.934);
  });

  it("skips a pin that has moved away from the checked registry point", () => {
    const before = site({ id: "nydig-dfm-kraken-richland-mt", lat: 46, lon: -110, precision: "approximate" });
    const { sites, warnings } = applyLocationOverrides([before], { "nydig-dfm-kraken-richland-mt": kraken() });
    expect(sites[0]).toBe(before);
    expect(warnings).toEqual([{ id: "nydig-dfm-kraken-richland-mt", reason: "moved", meters: expect.any(Number) }]);
    expect(warnings[0]).toMatchObject({ reason: "moved" });
    if (warnings[0].reason === "moved") expect(warnings[0].meters).toBeGreaterThan(100);
    expect(formatLocationOverrideWarning(warnings[0])).toMatch(/moved .* m/);
  });

  it("skips an id that is not in the registry", () => {
    const { sites, warnings } = applyLocationOverrides([], { "nydig-dfm-kraken-richland-mt": kraken() });
    expect(sites).toEqual([]);
    expect(warnings).toEqual([{ id: "nydig-dfm-kraken-richland-mt", reason: "missing" }]);
    expect(formatLocationOverrideWarning(warnings[0])).toMatch(/not in the registry/);
  });
});

describe("parseLocationOverrides", () => {
  it("reads a permit point and rejects a file that does not match the shape", () => {
    expect(parseLocationOverrides({ "nydig-dfm-kraken-richland-mt": kraken() })).toEqual({
      "nydig-dfm-kraken-richland-mt": kraken(),
    });
    expect(() => parseLocationOverrides({ bad: { ...kraken(), precision: "address" } })).toThrow(/precision/);
    expect(() => parseLocationOverrides({ bad: { ...kraken(), note: "extra" } })).toThrow(/unexpected field/);
    expect(() => parseLocationOverrides({ bad: { ...kraken(), verifiedOn: "November 27" } })).toThrow(/verifiedOn/);
    expect(() => parseLocationOverrides([])).toThrow(/not an object/);
  });
});
