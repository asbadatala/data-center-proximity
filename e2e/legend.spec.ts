import { expect, test } from "@playwright/test";
import { DISTANCE_BAND_LABELS } from "@/lib/domain";
import { expectPopulatedMap, stableMapPixelCounts } from "./map-pixels";

test("toggling a legend band hides and shows those homes on the map", async ({ page }) => {
  await page.goto("/");
  await expectPopulatedMap(page);
  const legend = page.getByRole("group", { name: /by distance to the nearest data center/ });
  const bandButtons = DISTANCE_BAND_LABELS.map((label) => legend.getByRole("button", { name: new RegExp(`^${label}, `) }));
  await expect(bandButtons[0]).toBeVisible();

  const counts = await Promise.all(
    bandButtons.map(async (b) => Number((await b.getAttribute("aria-label"))!.match(/, ([\d,]+) homes$/)![1].replace(/,/g, ""))),
  );
  const biggest = bandButtons[counts.indexOf(Math.max(...counts))];
  const before = await stableMapPixelCounts(page);

  await biggest.focus();
  await page.keyboard.press("Enter");
  await expect(biggest).toHaveAttribute("aria-pressed", "false");
  const hidden = await stableMapPixelCounts(page);
  expect(hidden.parcels).toBeLessThan(before.parcels * 0.85);

  await biggest.click();
  await expect(biggest).toHaveAttribute("aria-pressed", "true");
  const shown = await stableMapPixelCounts(page);
  expect(shown.parcels).toBeGreaterThan(hidden.parcels);
});

test("the legend has no data center status key", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("group", { name: /by distance/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Data center pins" })).toHaveCount(0);
});
