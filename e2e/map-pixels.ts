import { expect, type Page } from "@playwright/test";
import { DISTANCE_BAND_COLORS, PIN_COLOR } from "@/lib/domain";
// Exact dots are the solid accent. Approximate dots at country zoom are that color at 0.6 over the liberty land (#f8f4f0).
import { PARCELS_ENABLED } from "@/lib/features";

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
// Parcels are drawn at 0.85 opacity over a near-white land. The layer is off, so this blend is unused.
const overBasemap = ([r, g, b]: Rgb): Rgb => [r, g, b].map((c) => Math.round(c * 0.85 + 245 * 0.15)) as Rgb;
const MARKER_COLORS = [hex(PIN_COLOR), hex("#EA957C")];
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
        if (near(i, markerColors, 24)) markers++;
        else if (near(i, parcelColors, 30)) parcels++;
      }
      return { markers, parcels };
    },
    { b64: png.toString("base64"), markerColors: MARKER_COLORS, parcelColors: PARCEL_COLORS },
  );
}

type MapContainer = HTMLElement & {
  maplibreMap?: {
    fitBounds: (bounds: [[number, number], [number, number]], options: { padding: number; animate: boolean }) => void;
    once: (event: "idle", cb: () => void) => void;
  };
};

/** The sampled homes exist only in Northern Virginia, so parcel checks frame that area. */
export async function showParcelArea(page: Page) {
  const sel = '[aria-label="Map of data centers"]';
  await expect.poll(() => page.evaluate((s) => Boolean(document.querySelector<MapContainer>(s)?.maplibreMap), sel)).toBe(true);
  await page.evaluate(async (s) => {
    const map = document.querySelector<MapContainer>(s)!.maplibreMap!;
    const idle = new Promise<void>((resolve) => map.once("idle", resolve));
    map.fitBounds(
      [
        [-77.96, 38.47],
        [-77.04, 39.33],
      ],
      { padding: 24, animate: false },
    );
    await idle;
  }, sel);
}

// A fully drawn national map is a field of small dots; the homes are a Northern Virginia layer.
// The dots are a couple of pixels, so a color count is a poor signal. The rendered sites are the signal.
export async function expectPopulatedMap(page: Page) {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const map = document.querySelector<HTMLElement & { maplibreMap?: { queryRenderedFeatures: (o: object) => { properties: { id: string } }[] } }>(
            '[aria-label="Map of data centers"]',
          )?.maplibreMap;
          if (!map?.queryRenderedFeatures) return 0;
          return new Set(map.queryRenderedFeatures({ layers: ["data-centers"] }).map((f) => f.properties.id)).size;
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(100);
  if (PARCELS_ENABLED) await expect.poll(async () => (await mapPixelCounts(page)).parcels, { timeout: 20_000 }).toBeGreaterThan(2000);
}

export async function expectParcelArea(page: Page) {
  await showParcelArea(page);
  await expectPopulatedMap(page);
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
