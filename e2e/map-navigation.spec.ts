import { expect, test, type Page } from "@playwright/test";
import { PARCELS_ENABLED } from "@/lib/features";
import { expectPopulatedMap, mapPixelCounts } from "./map-pixels";

async function openMethodology(page: Page) {
  await page.getByRole("button", { name: "About this map" }).click();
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
      return Math.abs(markers - zoomed.markers) / zoomed.markers < 0.1 && (!PARCELS_ENABLED || Math.abs(parcels - zoomed.parcels) / zoomed.parcels < 0.1);
    }, { timeout: 20_000 })
    .toBe(true);
});
