import { expect, test } from "@playwright/test";

const PERMIAN = {
  id: "W:956631941",
  primary: "24444 Permian Circle",
  secondary: "Stone Ridge, VA 20105",
  address: "24444 Permian Circle, Stone Ridge, VA 20105",
  lat: 38.9415703,
  lon: -77.5667615,
};

let geocoded: string[] = [];

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  geocoded = [];
  await page.route("**/api/geocode**", (route) => {
    geocoded.push(new URL(route.request().url()).searchParams.get("address") ?? "");
    return route.fulfill({ json: { status: "no_match" } });
  });
  await page.route("**/api/suggest**", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    if (!q.toLowerCase().includes("permian")) return route.fulfill({ json: { suggestions: [] } });
    return route.fulfill({ json: { suggestions: [PERMIAN] } });
  });
});

const option = (page: import("@playwright/test").Page) => page.getByRole("option", { name: /24444 Permian Circle/ });

async function typePartial(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("US street address").pressSequentially("24444 permian", { delay: 20 });
  await expect(option(page)).toBeVisible();
  await expect(option(page)).toContainText("Stone Ridge, VA 20105");
}

test("typing a partial address offers a suggestion, and picking it searches that point", async ({ page }) => {
  await typePartial(page);
  const gear = await page.getByRole("button", { name: "Settings" }).boundingBox();
  const list = await page.getByRole("listbox", { name: "Address suggestions" }).boundingBox();
  expect(gear!.y + gear!.height).toBeLessThanOrEqual(list!.y + 1);

  await option(page).click();
  const result = page.getByRole("region", { name: "Search result" });
  await expect(result.getByText("Distance to nearest data center: about", { exact: true })).toBeVisible();
  await expect(result).toContainText("24444 Permian Circle");
  await expect(page).toHaveURL(/q=24444\+Permian\+Circle/);
  expect(geocoded).toEqual([]);
});

test("Enter without highlighting picks the top suggestion", async ({ page }) => {
  await typePartial(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Search result" })).toContainText("24444 Permian Circle");
  expect(geocoded).toEqual([]);
});
