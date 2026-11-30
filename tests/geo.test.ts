import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import { withinSummary } from "../lib/format";
import { distanceBand, dropCancelledUnlessOnly, EARTH_RADIUS_MILES, excludedCancelledMiles, haversineMiles, inCoverage, insideWater, milesToLines, milesToWater, nearest, nearestMiles } from "../lib/geo";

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

describe("dropCancelledUnlessOnly", () => {
  it("leaves a closer cancelled site out of the nearest list and the mile counts", () => {
    const sites = [
      { id: "gone", status: "cancelled", lat: 39.001, lon: -77.5 },
      { id: "open", status: "operational", lat: 39.05, lon: -77.5 },
    ];
    const ranked = nearest(39, -77.5, dropCancelledUnlessOnly(sites), sites.length);
    expect(ranked.map((r) => r.site.id)).toEqual(["open"]);
    expect(ranked[0].miles).toBeGreaterThan(3);
    const excluded = excludedCancelledMiles(39, -77.5, sites);
    expect(excluded.some((miles) => miles <= 3)).toBe(true);
    expect(withinSummary(ranked.map((r) => r.miles), excluded)).toBe("No operating or planned data centers within 3 miles");
  });

  it("keeps a denied appeal ahead of a farther site and still drops cancelled", () => {
    const sites = [
      { id: "gone", status: "cancelled", lat: 39.001, lon: -77.5 },
      { id: "appeal", status: "denied_under_appeal", lat: 39.002, lon: -77.5 },
      { id: "open", status: "operational", lat: 39.05, lon: -77.5 },
    ];
    expect(nearest(39, -77.5, dropCancelledUnlessOnly(sites), 1).map((r) => r.site.id)).toEqual(["appeal"]);
  });

  it("ranks cancelled sites when the list has no other status", () => {
    const sites = [
      { id: "far", status: "cancelled", lat: 39.05, lon: -77.5 },
      { id: "near", status: "cancelled", lat: 39.001, lon: -77.5 },
    ];
    expect(nearest(39, -77.5, dropCancelledUnlessOnly(sites), 1).map((r) => r.site.id)).toEqual(["near"]);
  });

  it("keeps the plain wording at Rock Springs, where no cancelled site is inside 3 miles", () => {
    const rockSprings = { lat: 41.5875, lon: -109.2029 };
    const pool = dropCancelledUnlessOnly(dataCenters);
    const ranked = nearest(rockSprings.lat, rockSprings.lon, pool, dataCenters.length);
    const excluded = excludedCancelledMiles(rockSprings.lat, rockSprings.lon, dataCenters);
    expect(ranked[0].miles).toBeGreaterThan(3);
    expect(excluded.some((miles) => miles <= 3)).toBe(false);
    expect(withinSummary(ranked.map((r) => r.miles), excluded)).toBe("No data centers within 3 miles");
  });

  it("counts Servistar at 2 miles and does not qualify the empty 1-mile radius", () => {
    const site = dataCenters.find((d) => d.id === "servistar-westfield-ma")!;
    const delta = 2 / EARTH_RADIUS_MILES;
    const phi = (site.lat * Math.PI) / 180;
    const lat = (Math.asin(Math.sin(phi) * Math.cos(delta) + Math.cos(phi) * Math.sin(delta)) * 180) / Math.PI;
    expect(haversineMiles(lat, site.lon, site.lat, site.lon)).toBeCloseTo(2, 5);
    const pool = dropCancelledUnlessOnly(dataCenters);
    const ranked = nearest(lat, site.lon, pool, dataCenters.length);
    const excluded = excludedCancelledMiles(lat, site.lon, dataCenters);
    expect(ranked.filter((r) => r.miles <= 1)).toEqual([]);
    expect(ranked.filter((r) => r.miles <= 3).map((r) => r.site.id)).toEqual([site.id]);
    expect(excluded.some((miles) => miles <= 1)).toBe(false);
    expect(withinSummary(ranked.map((r) => r.miles), excluded)).toBe("None within 1 mile, 1 within 3 miles");
  });
});

describe("inCoverage", () => {
  it("includes the states, D.C., Puerto Rico, and the territories the registry maps", () => {
    const places = [
      ["Key West", 24.555, -81.78],
      ["Eastport, Maine", 44.906, -66.99],
      ["Cape Alava, Washington", 48.17, -124.73],
      ["Anchorage", 61.218, -149.9],
      ["Utqiagvik", 71.29, -156.79],
      ["Adak", 51.88, -176.66],
      ["Attu", 52.92, 173.18],
      ["Honolulu", 21.307, -157.858],
      ["San Juan", 18.466, -66.106],
      ["Washington, D.C.", 38.907, -77.037],
    ] as const;
    for (const [name, lat, lon] of places) expect(inCoverage(lat, lon), name).toBe(true);
  });

  it("includes every site in the registry", () => {
    expect(dataCenters.length).toBeGreaterThan(2000);
    for (const site of dataCenters) expect(inCoverage(site.lat, site.lon), site.id).toBe(true);
  });

  it("rejects the other continents, the open Atlantic, and a non-number", () => {
    expect(inCoverage(51.5072, -0.1276)).toBe(false);
    expect(inCoverage(36, -58)).toBe(false);
    expect(inCoverage(19.43, -99.13)).toBe(false);
    expect(inCoverage(Number.NaN, -77)).toBe(false);
    expect(inCoverage(39, Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("milesToLines", () => {
  // A north-south line at -77.5 from 39.0 to 39.1.
  const line = [[[-77.5, 39.0], [-77.5, 39.1]]];

  it("measures to the middle of a segment, not just its ends", () => {
    // 0.01° of longitude east of the line's midpoint is about 0.54 mi at this latitude.
    expect(milesToLines(39.05, -77.49, line)).toBeCloseTo(haversineMiles(39.05, -77.49, 39.05, -77.5), 3);
  });

  it("measures to the nearest end beyond the segment", () => {
    expect(milesToLines(39.2, -77.5, line)).toBeCloseTo(haversineMiles(39.2, -77.5, 39.1, -77.5), 6);
  });

  it("is zero on the line and takes the closest of several lines", () => {
    expect(milesToLines(39.05, -77.5, line)).toBeCloseTo(0, 6);
    expect(milesToLines(39.05, -77.3, [...line, [[-77.31, 39.0], [-77.31, 39.1]]])).toBeCloseTo(0.54, 1);
  });
});

describe("milesToWater", () => {
  // A square lake from -77.5 to -77.4 and 39.0 to 39.1, with a square island in the middle.
  const lake = {
    type: "MultiPolygon" as const,
    coordinates: [
      [
        [[-77.5, 39.0], [-77.4, 39.0], [-77.4, 39.1], [-77.5, 39.1], [-77.5, 39.0]],
        [[-77.46, 39.04], [-77.44, 39.04], [-77.44, 39.06], [-77.46, 39.06], [-77.46, 39.04]],
      ],
    ],
  };

  it("is zero from inside a lake, and says so", () => {
    expect(milesToWater(39.02, -77.48, lake)).toBe(0);
    expect(insideWater(39.02, -77.48, lake)).toBe(true);
  });

  it("is not inside from outside, from an island, or for a stream or a point", () => {
    expect(insideWater(39.05, -77.3, lake)).toBe(false);
    expect(insideWater(39.05, -77.45, lake)).toBe(false);
    expect(insideWater(39.05, -77.5, { type: "MultiLineString", coordinates: [[[-77.5, 39.0], [-77.5, 39.1]]] })).toBe(false);
    expect(insideWater(39.0, -77.5, { type: "MultiPoint", coordinates: [[-77.5, 39.0]] })).toBe(false);
  });

  it("measures to the nearest shore from outside, including from an island", () => {
    expect(milesToWater(39.05, -77.3, lake)).toBeCloseTo(haversineMiles(39.05, -77.3, 39.05, -77.4), 3);
    expect(milesToWater(39.05, -77.45, lake)).toBeCloseTo(haversineMiles(39.05, -77.45, 39.05, -77.44), 2);
  });

  it("measures to the nearest monitoring point", () => {
    const points = { type: "MultiPoint" as const, coordinates: [[-77.5, 39.0], [-77.3, 39.0]] };
    expect(milesToWater(39.0, -77.31, points)).toBeCloseTo(haversineMiles(39.0, -77.31, 39.0, -77.3), 6);
  });

  it("measures a stream line the same way milesToLines does", () => {
    const line = { type: "MultiLineString" as const, coordinates: [[[-77.5, 39.0], [-77.5, 39.1]]] };
    expect(milesToWater(39.05, -77.49, line)).toBe(milesToLines(39.05, -77.49, line.coordinates));
  });
});
