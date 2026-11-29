import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import { type DataCenter } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import { nearest } from "@/lib/geo";

// About 1.3 miles north of Broad Run High School, which reports both PM2.5 and NO2.
const HOME = { lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" };

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/aqi**", (route) => route.fulfill({ json: { status: "unavailable", reason: "no_key" } }));
});

async function search(page: Page) {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", ...HOME } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  const card = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  await expect(card.getByRole("list", { name: "Nearest data centers" })).toBeVisible();
  return card;
}

test("the answer lists the five nearest sites, closest first, and each row opens that site", async ({ page }) => {
  const card = await search(page);
  const ranked = nearest(HOME.lat, HOME.lon, dataCenters as DataCenter[], 5);
  const rows = card.getByRole("list", { name: "Nearest data centers" }).getByRole("listitem");
  await expect(rows).toHaveCount(5);
  for (const [i, { site, miles }] of ranked.entries()) {
    await expect(rows.nth(i)).toContainText(site.name);
    await expect(rows.nth(i)).toContainText(formatMiles(miles));
  }
  // A row is the name and the distance, nothing else.
  await expect(rows.first()).not.toContainText(/Operating|Proposed|Approximate location/);
  await expect(card.getByRole("button", { name: "Show distance details" })).toHaveCount(0);
  await expect(card.getByRole("heading", { name: "Next closest" })).toHaveCount(0);

  await rows.nth(1).getByRole("button").click();
  const dialog = page.getByRole("dialog", { name: ranked[1].site.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/in a straight line/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(rows).toHaveCount(5);
});

test("air quality is folded under the list and opens in place", async ({ page }) => {
  const card = await search(page);
  const air = card.getByTestId("air-quality");
  await expect(air.getByTestId("nearest-monitor")).toHaveCount(0);
  await air.getByText("Air quality nearby").click();
  const monitor = air.getByTestId("nearest-monitor");
  await expect(monitor.getByText(/PM2\.5 avg/)).toBeVisible();
  await expect(monitor.getByText(/NO2 avg/)).toBeVisible();
  await expect(monitor.getByText(/^Source: EPA Air Quality System, 2025 annual means\./)).toBeVisible();
  await expect(monitor.getByRole("link", { name: "About these readings" })).toHaveAttribute("href", "/methodology#air-monitors");
});

test("a long name wraps to two lines and Clear removes the answer", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  const card = await search(page);
  const longName = card.getByText("STACK NVA Loudoun 144MW Hyperscale Campus", { exact: true });
  await expect(longName).toBeVisible();
  await expect(longName).toHaveClass(/line-clamp-2/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const clear = page.getByRole("button", { name: "Clear result" });
  const clearBox = (await clear.boundingBox())!;
  expect(Math.round(clearBox.width)).toBeGreaterThanOrEqual(44);
  await clear.click();
  await expect(page.locator("#result-heading")).toHaveCount(0);
});

test("a ZIP centroid distance is marked approximate and rounded coarser than a street address", async ({ page }) => {
  const { lat, lon } = { lat: 39.74782, lon: -104.995336 };
  const [closest] = nearest(lat, lon, dataCenters as DataCenter[], 1);
  const coarse = formatMiles(closest.miles, true);
  const precise = formatMiles(closest.miles);
  expect(closest.miles).toBeGreaterThan(0.05);
  expect(closest.miles).toBeLessThan(1);
  expect(coarse).not.toBe(precise);

  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "ZIP code 80202", lat, lon, countyFips: null, countyName: null } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("80202");
  await page.getByRole("button", { name: "Search" }).click();
  const card = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  await expect(page.locator("#result-heading")).toHaveText("ZIP code 80202");
  const first = card.getByRole("listitem").first();
  await expect(first).toContainText(coarse);
  await expect(first.getByText("≈", { exact: true })).toBeVisible();
  await expect(first).not.toContainText(precise);
});

test("199 Servistar Industrial Way ranks the denied Westfield campus first", async ({ page }) => {
  const site = (dataCenters as DataCenter[]).find((d) => d.id === "servistar-westfield-ma")!;
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "199 Servistar Industrial Way, Westfield, MA",
        lat: site.lat,
        lon: site.lon,
        countyFips: null,
        countyName: null,
      },
    }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("199 Servistar Industrial Way, Westfield, MA");
  await page.getByRole("button", { name: "Search" }).click();
  const card = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  const first = card.getByRole("list", { name: "Nearest data centers" }).getByRole("listitem").first();
  await expect(first).toContainText(site.name);
  await first.getByRole("button").click();
  await expect(page.getByRole("dialog", { name: site.name }).getByText(/Denied \(under appeal\)/).first()).toBeVisible();
});
