import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import { boundsOf, fitPadding, initialCamera, insetShift, MAX_BOUNDS, mercatorY, previewCovered, previewMaxHeight, US_BOUNDS } from "../lib/camera";
import type { DataCenter } from "../lib/domain";

describe("boundsOf", () => {
  it("spans every point as [[west, south], [east, north]]", () => {
    expect(
      boundsOf([
        { lat: 39.11, lon: -77.56 },
        { lat: 39.09, lon: -77.52 },
      ]),
    ).toEqual([
      [-77.56, 39.09],
      [-77.52, 39.11],
    ]);
  });

  it("collapses to a point for a single location", () => {
    expect(boundsOf([{ lat: 39, lon: -77.5 }])).toEqual([
      [-77.5, 39],
      [-77.5, 39],
    ]);
  });
});

describe("insetShift", () => {
  const frame = { left: 8, top: 8, right: 400, bottom: 300 };

  it("does nothing when the box is already inside", () => {
    expect(insetShift({ left: 20, top: 20, right: 120, bottom: 80 }, frame)).toEqual({ x: 0, y: 0 });
  });

  it("pulls a box back from the right and bottom edges", () => {
    expect(insetShift({ left: 360, top: 260, right: 480, bottom: 340 }, frame)).toEqual({ x: -80, y: -40 });
  });

  it("pins a box that is larger than the frame to the top-left", () => {
    expect(insetShift({ left: 0, top: 0, right: 500, bottom: 400 }, frame)).toEqual({ x: 8, y: 8 });
  });
});

describe("fitPadding", () => {
  it("clears the search column at the top and the legend at the bottom on a phone", () => {
    expect(fitPadding({ width: 390, height: 844, covered: { top: 240, bottom: 84, left: 0 } })).toEqual({
      top: 272,
      right: 72,
      bottom: 116,
      left: 32,
    });
  });

  it("clears the search column along the left on desktop", () => {
    expect(fitPadding({ width: 1440, height: 900, covered: { top: 0, bottom: 0, left: 416 } })).toEqual({
      top: 32,
      right: 72,
      bottom: 32,
      left: 448,
    });
  });

  it("leaves a usable frame when floating UI covers most of the screen", () => {
    const p = fitPadding({ width: 390, height: 844, covered: { top: 600, bottom: 300, left: 0 } });
    expect(844 - p.top - p.bottom).toBe(48);
  });
});

/** Where a longitude and latitude land for a north-up camera, in pixels from the top-left. */
function screen(lat: number, lon: number, camera: { center: [number, number]; zoom: number }, width: number, height: number) {
  const world = 512 * 2 ** camera.zoom;
  return {
    x: width / 2 + ((lon + 180) / 360 - (camera.center[0] + 180) / 360) * world,
    y: height / 2 + (mercatorY(lat) - mercatorY(camera.center[1])) * world,
  };
}

describe("initialCamera", () => {
  const [[west, south], [east, north]] = US_BOUNDS;

  it("fits the lower 48 across a desktop screen", () => {
    const camera = initialCamera({ width: 1440, height: 900, covered: { top: 0, bottom: 0, left: 0 } })!;
    expect(camera.zoom).toBeCloseTo(4.13, 2);
    expect(screen(north, west, camera, 1440, 900).x).toBeGreaterThan(-1);
    expect(screen(south, east, camera, 1440, 900).x).toBeLessThan(1441);
    expect(screen(north, west, camera, 1440, 900).y).toBeGreaterThan(-1);
    expect(screen(south, east, camera, 1440, 900).y).toBeLessThan(901);
  });

  it("fills a phone with the lower 48's latitude and leaves the hemisphere off screen", () => {
    const camera = initialCamera({ width: 390, height: 844, covered: { top: 64, bottom: 0, left: 0 } })!;
    const top = screen(north, camera.center[0], camera, 390, 844).y;
    const bottom = screen(south, camera.center[0], camera, 390, 844).y;
    expect(top).toBeGreaterThan(60);
    expect(top).toBeLessThan(100);
    expect(bottom).toBeGreaterThan(700);
    expect(bottom).toBeLessThan(780);
    expect(screen(10, camera.center[0], camera, 390, 844).y).toBeGreaterThan(844);
    expect(screen(70, camera.center[0], camera, 390, 844).y).toBeLessThan(0);
    expect(screen(64.2, -153.5, camera, 390, 844).x).toBeLessThan(0);
    expect(screen(21.3, -157.8, camera, 390, 844).x).toBeLessThan(0);
    expect(screen(18.2, -66.4, camera, 390, 844).x).toBeGreaterThan(390);
  });

  it("returns nothing until the map has a size", () => {
    expect(initialCamera({ width: 0, height: 844, covered: { top: 0, bottom: 0, left: 0 } })).toBeNull();
  });
});

describe("previewMaxHeight", () => {
  it("fits a phone popup between the result card and the map controls", () => {
    const height = 844;
    const covered = { top: 320, bottom: 0, left: 0 };
    const limit = previewMaxHeight({ width: 390, height, covered, narrow: true });
    const frame = fitPadding({ width: 390, height, covered: previewCovered(covered, true) });
    expect(limit).toBeLessThan(380);
    expect(frame.top + limit + frame.bottom).toBeLessThanOrEqual(height);
    expect(frame.bottom).toBeGreaterThanOrEqual(168);
  });

  it("caps a desktop popup to a fraction of the screen", () => {
    const limit = previewMaxHeight({ width: 1440, height: 900, covered: { top: 0, bottom: 0, left: 416 }, narrow: false });
    expect(limit).toBe(405);
  });
});

describe("MAX_BOUNDS", () => {
  const [[west, south], [east, north]] = MAX_BOUNDS;
  // The box runs east from below -180, so a site east of the antimeridian (Guam) is read 360° lower.
  const lonInBox = (lon: number) => (lon > east ? lon - 360 : lon);

  it("holds every site in the registry", () => {
    const outside = (dataCenters as DataCenter[]).filter((d) => {
      const lon = lonInBox(d.lon);
      return lon < west || lon > east || d.lat < south || d.lat > north;
    });
    expect(outside.map((d) => d.name)).toEqual([]);
  });

  it("spans less than half the world, so the map can't zoom out to the globe", () => {
    expect(east - west).toBeLessThan(180);
    expect(west).toBeLessThan(-180);
  });
});
