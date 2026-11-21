import { describe, expect, it } from "vitest";
import { distanceBand, haversineMiles, nearest, nearestMiles } from "../lib/geo";

const WASHINGTON_DC = [38.9072, -77.0369] as const;
const NEW_YORK_CITY = [40.7128, -74.006] as const;

describe("haversineMiles", () => {
  // Ported from the original tests/test_distance.py.
  it("is zero from a point to itself", () => {
    expect(haversineMiles(...WASHINGTON_DC, ...WASHINGTON_DC)).toBe(0);
  });

  it("puts DC to NYC at about 204 miles", () => {
    expect(Math.abs(haversineMiles(...WASHINGTON_DC, ...NEW_YORK_CITY) - 204)).toBeLessThan(3);
  });

  it("is symmetric", () => {
    expect(haversineMiles(...WASHINGTON_DC, ...NEW_YORK_CITY)).toBeCloseTo(
      haversineMiles(...NEW_YORK_CITY, ...WASHINGTON_DC),
      10,
    );
  });

  it("measures one degree of latitude as about 69 miles", () => {
    expect(haversineMiles(39, -77.5, 40, -77.5)).toBeCloseTo(69.09, 1);
  });

  it("handles short, home-to-site distances", () => {
    // ~0.25 mi due north at NoVA latitudes.
    expect(haversineMiles(39.0, -77.45, 39.003618, -77.45)).toBeCloseTo(0.25, 2);
  });
});

describe("distanceBand", () => {
  it("puts values on a band edge in the closer band", () => {
    expect(distanceBand(0)).toBe(0);
    expect(distanceBand(0.25)).toBe(0);
    expect(distanceBand(0.2501)).toBe(1);
    expect(distanceBand(1)).toBe(2);
    expect(distanceBand(3)).toBe(3);
    expect(distanceBand(5)).toBe(4);
  });

  it("puts anything past 5 miles in the open-ended band", () => {
    expect(distanceBand(5.01)).toBe(5);
    expect(distanceBand(Infinity)).toBe(5);
  });
});

describe("nearest", () => {
  const sites = [
    { id: "far", lat: 39.1, lon: -77.5 },
    { id: "near", lat: 39.001, lon: -77.5 },
    { id: "mid", lat: 39.02, lon: -77.5 },
  ];

  it("returns the closest sites first, limited to the count", () => {
    const result = nearest(39.0, -77.5, sites, 2);
    expect(result.map((r) => r.site.id)).toEqual(["near", "mid"]);
    expect(result[0].miles).toBeLessThan(result[1].miles);
  });

  it("returns an empty list when there are no sites", () => {
    expect(nearest(39, -77.5, [], 3)).toEqual([]);
    expect(nearestMiles(39, -77.5, [])).toBe(Infinity);
  });

  it("agrees with nearest() on the minimum distance", () => {
    expect(nearestMiles(39.0, -77.5, sites)).toBeCloseTo(nearest(39.0, -77.5, sites, 1)[0].miles, 10);
  });
});
