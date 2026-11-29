import { expect, test } from "@playwright/test";

type MapContainer = HTMLElement & { maplibreMap?: { jumpTo: (o: object) => void; once: (e: "idle", cb: () => void) => void; queryRenderedFeatures: (o: object) => { properties: { id: string } }[] } };

/** Data Center Alley, zoomed in so each site is a separate dot. */
async function showAshburnPins(page: import("@playwright/test").Page) {
  const sel = '[aria-label="Map of data centers"]';
  await expect.poll(() => page.evaluate((s) => Boolean(document.querySelector<MapContainer>(s)?.maplibreMap), sel)).toBe(true);
  await page.evaluate(async (s) => {
    const map = document.querySelector<MapContainer>(s)!.maplibreMap!;
    const idle = new Promise<void>((resolve) => map.once("idle", resolve));
    map.jumpTo({ center: [-77.487, 39.044], zoom: 13 });
    await idle;
  }, sel);
}

const pinCount = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const map = document.querySelector<MapContainer>('[aria-label="Map of data centers"]')!.maplibreMap!;
    return new Set(map.queryRenderedFeatures({ layers: ["data-centers"] }).map((f) => f.properties.id)).size;
  });

test("hiding a status under Data centers in Layers removes its markers from the map", async ({ page }) => {
  await page.goto("/");
  await showAshburnPins(page);
  // Equinix Ashburn sits on its street address, south of this frame, so the alley shows five sites here.
  await expect.poll(() => pinCount(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(5);
  const before = await pinCount(page);

  await expect(page.getByRole("button", { name: /^Filters/ })).toHaveCount(0);
  const layers = page.getByRole("button", { name: /^Map layers/ });
  await layers.click();
  // The statuses are folded away until opened from the Data centers row.
  await expect(page.getByRole("checkbox", { name: /^Operating/ })).toBeHidden();
  await page.getByRole("button", { name: "Data center statuses" }).click();
  await page.getByRole("checkbox", { name: /^Operating/ }).uncheck();
  await expect(layers).toHaveAccessibleName("Map layers");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("checkbox", { name: /^Operating/ })).toBeHidden();

  // Operating sites are about half the markers, and at this zoom each one is drawn on its own.
  await expect.poll(() => pinCount(page)).toBeLessThan(before * 0.8);
  expect(await pinCount(page)).toBeGreaterThan(0);
});
