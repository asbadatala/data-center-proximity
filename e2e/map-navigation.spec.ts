import { expect, test, type Page } from "@playwright/test";
import { DISTANCE_BAND_COLORS, STATUS_COLORS } from "@/lib/domain";

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
// Parcels are drawn at 0.85 opacity over the near-white Positron base map.
const overBasemap = ([r, g, b]: Rgb): Rgb => [r, g, b].map((c) => Math.round(c * 0.85 + 245 * 0.15)) as Rgb;
const MARKER_COLORS = Object.values(STATUS_COLORS).map(hex);
const PARCEL_COLORS = DISTANCE_BAND_COLORS.map((c) => overBasemap(hex(c)));

/** Counts pixels on the visible map canvas that match the data center and parcel palettes. */
async function mapPixelCounts(page: Page): Promise<{ markers: number; parcels: number }> {
  const png = await page.locator("canvas.maplibregl-canvas").filter({ visible: true }).screenshot();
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
async function expectPopulatedMap(page: Page) {
  await expect.poll(async () => (await mapPixelCounts(page)).markers, { timeout: 20_000 }).toBeGreaterThan(500);
  await expect.poll(async () => (await mapPixelCounts(page)).parcels, { timeout: 20_000 }).toBeGreaterThan(2000);
}

async function openMethodology(page: Page) {
  await page.getByRole("link", { name: "Methodology and sources" }).click();
  await expect(page.getByRole("heading", { name: "Methodology and sources" })).toBeVisible();
}

test("map is populated again after visiting the methodology page", async ({ page }) => {
  await page.goto("/");
  await expectPopulatedMap(page);

  await openMethodology(page);
  await page.goBack();
  await expectPopulatedMap(page);

  await openMethodology(page);
  await page.getByRole("link", { name: "← Back to the map" }).first().click();
  await expectPopulatedMap(page);
});

test("map keeps its view after visiting the methodology page", async ({ page }) => {
  await page.goto("/");
  await expectPopulatedMap(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  let zoomed = await mapPixelCounts(page);
  await expect
    .poll(async () => {
      const prev = zoomed;
      zoomed = await mapPixelCounts(page);
      return zoomed.markers === prev.markers && zoomed.parcels === prev.parcels;
    })
    .toBe(true);

  await openMethodology(page);
  await page.goBack();
  // The full-region view draws several times as many marker and parcel pixels as this zoomed one.
  await expect
    .poll(async () => {
      const { markers, parcels } = await mapPixelCounts(page);
      return Math.abs(markers - zoomed.markers) / zoomed.markers < 0.1 && Math.abs(parcels - zoomed.parcels) / zoomed.parcels < 0.1;
    }, { timeout: 20_000 })
    .toBe(true);
});
