import { expect, test, type Page } from "@playwright/test";
import { expectPopulatedMap } from "./map-pixels";

async function openMethodology(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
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

const camera = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const map = document.querySelector<HTMLElement & { maplibreMap?: { getZoom: () => number; getCenter: () => { lng: number; lat: number } } }>(
      '[aria-label="Map of data centers"]',
    )?.maplibreMap;
    if (!map) return null;
    const c = map.getCenter();
    return { zoom: map.getZoom(), lng: c.lng, lat: c.lat };
  });

test("map keeps its view after visiting the methodology page", async ({ page }) => {
  await page.goto("/");
  await expectPopulatedMap(page);
  const zoomIn = page.locator(".maplibregl-ctrl-zoom-in");
  await zoomIn.click();
  await zoomIn.click();
  let zoomed = await camera(page);
  await expect
    .poll(async () => {
      const prev = zoomed;
      zoomed = await camera(page);
      return zoomed !== null && prev !== null && zoomed.zoom === prev.zoom && zoomed.lng === prev.lng && zoomed.lat === prev.lat;
    })
    .toBe(true);

  await openMethodology(page);
  await page.goBack();
  await expect
    .poll(async () => {
      const back = await camera(page);
      return (
        back !== null &&
        zoomed !== null &&
        Math.abs(back.zoom - zoomed.zoom) < 0.01 &&
        Math.abs(back.lng - zoomed.lng) < 1e-6 &&
        Math.abs(back.lat - zoomed.lat) < 1e-6
      );
    }, { timeout: 20_000 })
    .toBe(true);
});
