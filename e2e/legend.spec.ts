import { expect, test } from "@playwright/test";
import { expectPopulatedMap } from "./map-pixels";

test("the page does not load a housing layer", async ({ page }) => {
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
