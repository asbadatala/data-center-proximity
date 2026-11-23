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

test("the legend keys every data center status on one line", async ({ page }) => {
  await page.goto("/");
  const legend = page.locator("[data-map-overlay]").filter({ has: page.getByRole("group", { name: /by distance/ }) });
  const items = legend.getByRole("list", { name: "Data center pins" }).getByRole("listitem");
  await expect(items).toHaveText(["Active", "Building", "Permitted", "Proposed", "Dropped"]);
  const box = (await legend.boundingBox())!;
  const rows = new Set<number>();
  for (const item of await items.all()) {
    await expect(item.locator("img")).toHaveJSProperty("complete", true);
    const b = (await item.boundingBox())!;
    rows.add(Math.round(b.y));
    expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width);
  }
  expect(rows.size).toBe(1);
});
