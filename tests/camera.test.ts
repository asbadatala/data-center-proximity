import { describe, expect, it } from "vitest";
import { boundsOf, fitPadding } from "../lib/camera";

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
