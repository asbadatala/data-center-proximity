import { expect, test } from "@playwright/test";
import { DISTANCE_BAND_LABELS } from "@/lib/domain";
import { PARCELS_ENABLED } from "@/lib/features";
import { expectParcelArea, expectPopulatedMap, stableMapPixelCounts } from "./map-pixels";

test("toggling a legend band hides and shows those homes on the map", async ({ page }) => {
  test.skip(!PARCELS_ENABLED, "The parcels layer is off");
  await page.goto("/");
  await expectParcelArea(page);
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
  test.skip(!PARCELS_ENABLED, "The parcels layer is off");
  await page.goto("/");
  await expect(page.getByRole("group", { name: /by distance/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Data center pins" })).toHaveCount(0);
});

test("with the parcels layer off there is no housing toggle, legend or parcels request", async ({ page }) => {
  test.skip(PARCELS_ENABLED, "The parcels layer is on");
  const parcelRequests: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/data/parcels.json")) parcelRequests.push(req.url());
  });
  await page.goto("/");
  await expectPopulatedMap(page);
  await expect(page.getByRole("group", { name: /by distance/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Show homes for" })).toHaveCount(0);
  await expect(page.getByText("Miles to nearest data center")).toHaveCount(0);
  expect(parcelRequests).toEqual([]);
});
