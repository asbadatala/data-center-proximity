import { expect, test } from "@playwright/test";
import { expectResultReady } from "./sites";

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
  await expectResultReady(page);
  await expect(result).toContainText("24444 Permian Circle");
  await expect(page).toHaveURL(/q=24444\+Permian\+Circle/);
  expect(geocoded).toEqual([]);
});

test("Enter uses a suggestion only after the typed address misses", async ({ page }) => {
  await typePartial(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Search result" })).toContainText("24444 Permian Circle");
  expect(geocoded).toEqual(["24444 permian"]);
});

test("Enter resolves the typed address instead of the first suggestion", async ({ page }) => {
  await page.route("**/api/suggest**", (route) =>
    route.fulfill({
      json: {
        suggestions: [
          {
            id: "se",
            primary: "1600 Pennsylvania Avenue Southeast",
            secondary: "Washington, DC 20003",
            address: "1600 Pennsylvania Avenue Southeast, Washington, DC 20003",
            lat: 38.8792,
            lon: -76.982,
          },
        ],
      },
    }),
  );
  await page.route("**/api/geocode**", (route) => {
    geocoded.push(new URL(route.request().url()).searchParams.get("address") ?? "");
    return route.fulfill({
      json: {
        status: "ok",
        address: "1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500",
        lat: 38.8987,
        lon: -77.0352,
        countyFips: "11001",
        countyName: "District of Columbia",
      },
    });
  });

  await page.goto("/");
  await page.getByLabel("US street address").pressSequentially("1600 Pennsylvania Ave NW Washington DC", { delay: 10 });
  await expect(page.getByRole("option", { name: /1600 Pennsylvania Avenue Southeast/ })).toBeVisible();
  await page.keyboard.press("Enter");

  const result = page.getByRole("region", { name: "Search result" });
  await expect(result).toContainText("1600 Pennsylvania Ave NW");
  await expect(result).not.toContainText("Southeast");
  expect(geocoded.some((address) => address.includes("1600 Pennsylvania"))).toBe(true);
});

test("Enter on a ZIP uses that ZIP and ignores a street suggestion", async ({ page }) => {
  await page.route("**/api/suggest**", (route) =>
    route.fulfill({
      json: {
        suggestions: [
          {
            id: "oregon",
            primary: "Forest Road 2017-400",
            secondary: "Deschutes, OR",
            address: "Forest Road 2017-400, Deschutes, OR",
            lat: 43.8,
            lon: -120.95,
          },
        ],
      },
    }),
  );
  await page.route("**/api/geocode**", (route) => {
    const address = new URL(route.request().url()).searchParams.get("address") ?? "";
    geocoded.push(address);
    if (address !== "20147") return route.fulfill({ json: { status: "no_match" } });
    return route.fulfill({
      json: {
        status: "ok",
        address: "ZIP code 20147",
        lat: 39.0419,
        lon: -77.4781,
        countyFips: null,
        countyName: null,
      },
    });
  });

  await page.goto("/");
  await page.getByLabel("US street address").pressSequentially("20147", { delay: 20 });
  await expect(page.getByRole("option", { name: /Forest Road/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("#result-heading")).toHaveText("ZIP code 20147");
  await expect(page.getByRole("region", { name: "Search result" })).not.toContainText("Forest Road");
  expect(geocoded).toContain("20147");
});

test("Enter shows no match instead of guessing when nothing resolves", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("US street address").fill("zzzzz road");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/couldn't find that address/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Search result" })).not.toContainText("mi");
});
