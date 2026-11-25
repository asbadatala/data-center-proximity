import { expect, test, type Page } from "@playwright/test";
import { expectResultReady, revealAirQuality } from "./sites";

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/aqi**", (route) => route.fulfill({ json: { status: "unavailable", reason: "no_key" } }));
});

async function search(page: Page, home: { lat: number; lon: number; countyFips: string; countyName: string }) {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", ...home } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  await revealAirQuality(page);
  const monitor = page.getByTestId("nearest-monitor");
  const row = monitor.getByRole("button", { name: /^Air quality nearby/ });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(monitor.getByText(/^Source: EPA Air Quality System/)).toBeHidden();
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  return monitor;
}

test("the air quality row starts collapsed on a phone, with the nearest reading inline", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  await expect(page.getByTestId("nearest-monitor")).toBeHidden();
  await revealAirQuality(page);
  const row = page.getByTestId("nearest-monitor").getByRole("button", { name: /^Air quality nearby/ });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(row).toHaveText("Air quality nearby PM2.5 2025 avg 6.8 µg/m³ · 1.3 mi");
  expect((await row.boundingBox())!.height).toBeLessThan(48);
  await expect(page.getByText(/^Nearest air monitor:/)).toBeHidden();
});

test("a search shows the nearest air monitor with its distance, source and the federal limit", async ({ page }) => {
  // About 1.3 miles north of Broad Run High School.
  const monitor = await search(page, { lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" });
  await expect(monitor.getByText(/^Nearest air monitor/)).toHaveText(
    "Nearest air monitor: Broad Run High School, Ashburn, 1.3 mi · 2025 PM2.5 avg 6.8 µg/m³ (incomplete year; federal limit 9), NO2 avg 5.1 ppb (federal limit 53)",
  );
  await expect(monitor.getByText(/^Nearest PM2.5 monitor/)).toHaveCount(0);
  await expect(monitor.getByText(/^Source: EPA Air Quality System, 2025 annual means\./)).toBeVisible();
  await expect(monitor.getByText(/Being near a data center doesn't mean it caused any of these readings\./)).toBeVisible();
  await expect(monitor).not.toContainText(/impact|risk|score/i);
});

test("when the nearest monitor doesn't measure PM2.5, the nearest one that does is listed too", async ({ page }) => {
  // Half a mile north of James S. Long Park, which only measures NO2.
  const monitor = await search(page, { lat: 38.86, lon: -77.6346, countyFips: "51153", countyName: "Prince William County" });
  await expect(monitor.getByText(/^Nearest air monitor/)).toHaveText(
    "Nearest air monitor: James S. Long Park, 0.49 mi · 2025 NO2 avg 3.2 ppb (federal limit 53)",
  );
  await expect(monitor.getByText(/^Nearest PM2.5 monitor/)).toHaveText(
    "Nearest PM2.5 monitor: Broad Run High School, Ashburn, 14 mi · 2025 PM2.5 avg 6.8 µg/m³ (incomplete year; federal limit 9)",
  );
});
