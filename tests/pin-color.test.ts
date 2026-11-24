import { describe, expect, it } from "vitest";
import { DISTANCE_BAND_COLORS, PIN_COLOR } from "../lib/domain";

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

describe("data center pin", () => {
  it("keeps the pin color well apart from every distance band color", () => {
    const pin = lab(PIN_COLOR);
    for (const band of DISTANCE_BAND_COLORS) {
      const deltaE = Math.hypot(...lab(band).map((c, i) => c - pin[i]));
      expect(deltaE, band).toBeGreaterThan(40);
    }
  });
});
