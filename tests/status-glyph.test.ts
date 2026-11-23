import { describe, expect, it } from "vitest";
import { DATA_CENTER_STATUSES, DISTANCE_BAND_COLORS, PIN_COLOR } from "../lib/domain";
import { statusGlyphSvg, statusGlyphUrl } from "../lib/status-glyph";

/** sRGB hex to CIELAB (D65), where a distance of about 2 is just noticeable. */
function lab(hex: string): number[] {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

describe("status glyphs", () => {
  it("gives every status its own shape", () => {
    const shapes = DATA_CENTER_STATUSES.map((s) => statusGlyphSvg(s, 20));
    expect(new Set(shapes).size).toBe(DATA_CENTER_STATUSES.length);
  });

  it("draws every pin in the one pin color on a white halo, so status never shows as a color", () => {
    for (const s of DATA_CENTER_STATUSES) {
      const colors = new Set(statusGlyphSvg(s, 20).match(/#[0-9a-f]{3,6}\b/gi));
      expect(colors, s).toEqual(new Set(["#fff", PIN_COLOR]));
    }
  });

  it("keeps the pin color well apart from every distance band color", () => {
    const pin = lab(PIN_COLOR);
    for (const band of DISTANCE_BAND_COLORS) {
      const deltaE = Math.hypot(...lab(band).map((c, i) => c - pin[i]));
      expect(deltaE, band).toBeGreaterThan(40);
    }
  });

  it("sizes the SVG in pixels and encodes it as a data URL", () => {
    expect(statusGlyphSvg("permitted", 44)).toContain('width="44" height="44"');
    const url = statusGlyphUrl("proposed", 12);
    expect(url.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(url.slice("data:image/svg+xml,".length))).toBe(statusGlyphSvg("proposed", 12));
  });
});
