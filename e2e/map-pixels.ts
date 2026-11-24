import { expect, type Page } from "@playwright/test";
import { DISTANCE_BAND_COLORS, PIN_COLOR } from "@/lib/domain";
import { PARCELS_ENABLED } from "@/lib/features";

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
// Parcels are drawn at 0.85 opacity over the near-white Positron base map.
const overBasemap = ([r, g, b]: Rgb): Rgb => [r, g, b].map((c) => Math.round(c * 0.85 + 245 * 0.15)) as Rgb;
const MARKER_COLORS = [hex(PIN_COLOR)];
const PARCEL_COLORS = DISTANCE_BAND_COLORS.map((c) => overBasemap(hex(c)));

/**
 * Counts pixels on the visible map canvas that match the data center pin color and the parcel palette.
 * The search column and the map legend float over the canvas and use the same colors, so they are masked out.
 */
export async function mapPixelCounts(page: Page): Promise<{ markers: number; parcels: number }> {
  const png = await page
    .locator("canvas.maplibregl-canvas")
    .filter({ visible: true })
    .screenshot({ mask: [page.locator("[data-map-overlay]")], maskColor: "#000000" });
  return page.evaluate(
    async ({ b64, markerColors, parcelColors }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, img.width, img.height).data;
      const near = (i: number, colors: number[][], tol: number) =>
        colors.some(([r, g, b]) => Math.abs(px[i] - r) + Math.abs(px[i + 1] - g) + Math.abs(px[i + 2] - b) <= tol);
      let markers = 0;
      let parcels = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (near(i, markerColors, 12)) markers++;
        else if (near(i, parcelColors, 30)) parcels++;
      }
      return { markers, parcels };
    },
    { b64: png.toString("base64"), markerColors: MARKER_COLORS, parcelColors: PARCEL_COLORS },
  );
}

// A fully drawn map has thousands of each; an empty one has almost none.
export async function expectPopulatedMap(page: Page) {
  await expect.poll(async () => (await mapPixelCounts(page)).markers, { timeout: 20_000 }).toBeGreaterThan(500);
  if (PARCELS_ENABLED) await expect.poll(async () => (await mapPixelCounts(page)).parcels, { timeout: 20_000 }).toBeGreaterThan(2000);
}

/** Waits until two consecutive counts match, so a fly or fade has finished. */
export async function stableMapPixelCounts(page: Page): Promise<{ markers: number; parcels: number }> {
  let last = await mapPixelCounts(page);
  await expect
    .poll(async () => {
      const prev = last;
      last = await mapPixelCounts(page);
      return last.markers === prev.markers && last.parcels === prev.parcels;
    })
    .toBe(true);
  return last;
}
