import { expect, test } from "@playwright/test";
import { expectPopulatedMap, stableMapPixelCounts } from "./map-pixels";
import { sheet, tapToSnap } from "./sheet";

test("hiding a status in the Filters menu removes its markers from the map", async ({ page }) => {
  await page.goto("/");
  await expectPopulatedMap(page);
  const before = await stableMapPixelCounts(page);
  const snap = (await sheet(page).getAttribute("data-snap")) as "peek" | "half" | "full";

  const filters = page.getByRole("button", { name: /^Filters/ });
  await filters.click();
  await page.getByRole("checkbox", { name: /^Operating/ }).uncheck();
  await expect(filters).toHaveAccessibleName("Filters 1 changed");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("checkbox", { name: /^Operating/ })).toBeHidden();
  // On phones the filters open in the full-height sheet; compare the map at the same sheet height.
  await tapToSnap(page, snap);

  // Operating sites are about half the markers.
  const after = await stableMapPixelCounts(page);
  expect(after.markers).toBeLessThan(before.markers * 0.8);
  expect(after.markers).toBeGreaterThan(0);
});
