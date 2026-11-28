import { describe, expect, it } from "vitest";
import { DENIED_PIN } from "../components/data-center-layers";
import { PIN_COLOR } from "../lib/domain";

// The impaired-stream line, from MapView's STREAM_COLORS.light.
const STREAM_TEAL = "#0d9488";

/** Relative luminance, then the WCAG contrast ratio. */
function contrast(hex: string, other: string): number {
  const lum = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    const channel = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const r = channel(n >> 16);
    const g = channel((n >> 8) & 255);
    const b = channel(n & 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(hex), lum(other)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/** sRGB hex to CIELAB (D65). A distance of about 2 is just noticeable. */
function lab(hex: string): number[] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// OpenFreeMap liberty background, and the dark style's background.
const LIGHT_LAND = "#f8f4f0";
const DARK_LAND = "#0c0c0c";

describe("data center pin", () => {
  it("clears 3:1 against both base-map land colors", () => {
    expect(contrast(PIN_COLOR, LIGHT_LAND)).toBeGreaterThanOrEqual(3);
    expect(contrast(PIN_COLOR, DARK_LAND)).toBeGreaterThanOrEqual(3);
  });

  it("stays far from the impaired-stream teal", () => {
    const pin = lab(PIN_COLOR);
    const stream = lab(STREAM_TEAL);
    const deltaE = Math.hypot(...stream.map((c, i) => c - pin[i]));
    expect(deltaE).toBeGreaterThan(40);
  });
});

describe("denied under appeal pin", () => {
  it("clears 3:1 on both base maps and stays apart from the other markers", () => {
    expect(contrast(DENIED_PIN, LIGHT_LAND)).toBeGreaterThanOrEqual(3);
    expect(contrast(DENIED_PIN, DARK_LAND)).toBeGreaterThanOrEqual(3);
    expect(Math.hypot(...lab(STREAM_TEAL).map((c, i) => c - lab(DENIED_PIN)[i]))).toBeGreaterThan(40);
    expect(Math.hypot(...lab(PIN_COLOR).map((c, i) => c - lab(DENIED_PIN)[i]))).toBeGreaterThan(40);
  });
});
