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
  it("clears the legend and the sheet on a phone", () => {
    expect(fitPadding({ desktop: false, width: 390, height: 844, bottomInset: 422 })).toEqual({
      top: 96,
      right: 64,
      bottom: 454,
      left: 32,
    });
  });

  it("clears the legend at the bottom on desktop, whatever the inset", () => {
    expect(fitPadding({ desktop: true, width: 1020, height: 900, bottomInset: 0 })).toEqual({
      top: 32,
      right: 64,
      bottom: 112,
      left: 32,
    });
  });

  it("leaves a usable frame when the sheet covers most of the screen", () => {
    const p = fitPadding({ desktop: false, width: 390, height: 844, bottomInset: 788 });
    expect(844 - p.top - p.bottom).toBe(48);
  });
});
