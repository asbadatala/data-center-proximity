import { describe, expect, it } from "vitest";
import { MIN_STREAMS_ZOOM, parseTileIndex, tileBounds, tilesIn } from "../lib/stream-tiles";

describe("tiles", () => {
  it("starts drawing at neighborhood zoom", () => {
    expect(MIN_STREAMS_ZOOM).toBe(11);
  });

  it("tileBounds and tilesIn agree: a point is in the tile whose bounds hold it", () => {
    // Houston, Texas, and Atlanta, Georgia.
    for (const [lon, lat, x, y] of [[-95.37, 29.76, 962, 1693], [-84.39, 33.75, 1087, 1639]] as const) {
      expect(tilesIn([[lon, lat], [lon, lat]])).toEqual([[x, y]]);
      const [[west, south], [east, north]] = tileBounds(x, y);
      expect(lon).toBeGreaterThan(west);
      expect(lon).toBeLessThan(east);
      expect(lat).toBeGreaterThan(south);
      expect(lat).toBeLessThan(north);
    }
  });

  it("lists every tile a view touches", () => {
    const [[w, s], [e, n]] = tileBounds(962, 1693);
    const [[w2], [e2, n2]] = tileBounds(963, 1692);
    const view = tilesIn([[w + 0.001, s + 0.001], [e2 - 0.001, n2 - 0.001]]);
    expect(view).toHaveLength(4);
    expect(view).toContainEqual([963, 1692]);
    expect(w2).toBeCloseTo(e);
    expect(n).toBeLessThan(n2);
  });

  it("keeps tiles on the grid at the edges of the map", () => {
    expect(tilesIn([[-200, -89], [200, 89]]).every(([x, y]) => x >= 0 && x < 4096 && y >= 0 && y < 4096)).toBe(true);
  }, 20_000);
});

describe("parseTileIndex", () => {
  it("accepts one canonical integer inside the grid", () => {
    expect(parseTileIndex("0")).toBe(0);
    expect(parseTileIndex("962")).toBe(962);
    expect(parseTileIndex("4095")).toBe(4095);
  });

  it.each([null, "", "4096", "-1", "01", "1.5", "1e3", "0x10", " 5", "99999", "abc", "12 "])("rejects %j", (raw) => {
    expect(parseTileIndex(raw)).toBeNull();
  });
});
