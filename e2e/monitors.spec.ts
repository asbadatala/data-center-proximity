import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { expectResultReady, openResultDetails, openSite } from "./sites";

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
  const dialog = await openResultDetails(page);
  return dialog.getByTestId("nearest-monitor");
}

test("air quality stays off the card until the details open", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  const card = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  await expect(card.getByTestId("nearest-monitor")).toHaveCount(0);
  const dialog = await openResultDetails(page);
  const monitor = dialog.getByTestId("nearest-monitor");
  const pm = monitor.getByTestId("reading-pm25");
  await expect(pm.getByRole("heading", { name: "PM2.5", exact: true })).toBeVisible();
  await expect(pm.getByTestId("mean-pm25")).toHaveText(/^2025 average\s*6\.8 µg\/m³ · Healthy limit 9$/);
  await expect(pm).toContainText("6.8 µg/m³ · Healthy limit 9");
  await expect(pm).toContainText("Broad Run High School, Ashburn · 1.3 mi");
  const no2 = monitor.getByTestId("reading-no2");
  await expect(no2).toContainText("5.1 ppb · Healthy limit 53");
  await expect(no2).toContainText("Broad Run High School, Ashburn · 1.3 mi");
  await expect(monitor).not.toContainText("incomplete");
});

test("a search shows the nearest air monitor with its distance, source and the healthy limit", async ({ page }) => {
  // About 1.3 miles north of Broad Run High School.
  const monitor = await search(page, { lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" });
  const pm = monitor.getByTestId("reading-pm25");
  await expect(pm.getByRole("heading", { name: "PM2.5", exact: true })).toBeVisible();
  await expect(pm.getByTestId("mean-pm25")).toHaveText(/^2025 average\s*6\.8 µg\/m³ · Healthy limit 9$/);
  await expect(pm).toContainText("6.8 µg/m³ · Healthy limit 9");
  await expect(pm).toContainText("Broad Run High School, Ashburn · 1.3 mi");
  const no2 = monitor.getByTestId("reading-no2");
  await expect(no2).toContainText("5.1 ppb · Healthy limit 53");
  await expect(no2).toContainText("Broad Run High School, Ashburn · 1.3 mi");
  await expect(monitor).not.toContainText("incomplete");
  // The source and the caveat are in the info note beside the heading, not under the readings.
  await expect(monitor).not.toContainText("Source:");
  const info = page.getByTestId("air-quality").getByRole("button", { name: "About air quality readings" });
  await info.click();
  const note = page.getByTestId("air-quality").getByRole("tooltip");
  await expect(note).toContainText("EPA monitors");
  await expect(note).toContainText("backup generators");
  await expect(note).toContainText("Being near a data center doesn't mean it caused these readings.");
  // Short enough to read at a glance: the detail is on the methodology page.
  expect((await note.textContent())!.length).toBeLessThan(300);
  await expect(note.getByRole("link", { name: "About these readings" })).toHaveAttribute("href", "/methodology#air-monitors");
  await expect(monitor).not.toContainText(/impact|risk|score/i);
});

test("when the nearest monitor doesn't measure PM2.5, the nearest one that does is listed too", async ({ page }) => {
  // Half a mile north of James S. Long Park, which only measures NO2.
  const monitor = await search(page, { lat: 38.86, lon: -77.6346, countyFips: "51153", countyName: "Prince William County" });
  // Each reading names the monitor it came from.
  await expect(monitor.getByTestId("reading-no2")).toContainText("3.2 ppb · Healthy limit 53");
  await expect(monitor.getByTestId("reading-no2")).toContainText("James S. Long Park · 0.49 mi");
  await expect(monitor.getByTestId("reading-pm25")).toContainText("6.8 µg/m³ · Healthy limit 9");
  await expect(monitor.getByTestId("reading-pm25")).toContainText("Broad Run High School, Ashburn · 14 mi");
});

test("each reading shows its worst days or hours against the short-term limit, and a five-year trend", async ({ page }) => {
  const monitor = await search(page, { lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" });
  // Broad Run High School's 2025 98th-percentile day and peak hour, against the 24-hour and 1-hour standards.
  await expect(monitor.getByTestId("peak-pm25")).toHaveText(/Worst days\s*19\.8 µg\/m³ · Healthy limit 35/);
  await expect(monitor.getByTestId("peak-no2")).toHaveText(/Worst hours\s*33\.4 ppb · Healthy limit 100/);
  // The summary isn't printed; it is part of the chart's accessible name.
  await expect(monitor).not.toContainText("about the same");

  // Each trend is a chart: years along the bottom, the limit drawn when it is near the values, and a readout on hover.
  const chart = monitor.getByTestId("reading-pm25").getByTestId("trend-chart");
  const svg = chart.getByRole("img", { name: /PM2\.5 yearly average, 2021 to 2025\. 2021–2025: about the same \(7\.4 to 6\.8\)/ });
  await expect(svg).toBeVisible();
  expect((await svg.boundingBox())!.height).toBeGreaterThanOrEqual(100);
  for (const year of ["2021", "2025"]) await expect(svg.getByText(year, { exact: true })).toBeVisible();
  await expect(chart.getByTestId("trend-limit")).toContainText("Limit 9");
  // NO2's limit of 53 is far above values near 5, so it is left off rather than squashing the line; the row above names it.
  const no2 = monitor.getByTestId("reading-no2").getByTestId("trend-chart");
  await expect(no2.getByTestId("trend-limit")).toHaveCount(0);
  await expect(no2).not.toContainText("well above this chart");
  await svg.focus();
  await expect(chart.getByTestId("trend-readout")).toHaveText("6.8 µg/m³ · 2025");
  await page.keyboard.press("ArrowLeft");
  await expect(chart.getByTestId("trend-readout")).toHaveText("7.3 µg/m³ · 2024");
  // The values are in a table too, so nothing depends on hovering.
  await expect(chart.getByRole("table", { name: "PM2.5 yearly average" }).getByRole("row")).toHaveCount(5);
  await expect(monitor).not.toContainText("Regional reading");
});

test("a pollutant with no monitor in range says so, and a far monitor is called regional", async ({ page }) => {
  // East Wenatchee, Washington: the nearest PM2.5 monitor is about 33 miles off, and the nearest NO2 one about 98.
  const site = (dataCenters as DataCenter[]).find((d) => d.id === "actapio-east-wenatchee-wa")!;
  await page.goto("/");
  const dialog = await openSite(page, site);
  const monitor = dialog.getByTestId("nearest-monitor");
  await monitor.scrollIntoViewIfNeeded();
  await expect(monitor.getByTestId("reading-pm25")).toContainText(/Ellensburg - Ruby St · 3\d mi · Regional reading, not local/);
  await expect(monitor.getByTestId("no-monitor-no2")).toHaveText(/NO2\s*No monitor within 50 mi/);
});

test("every data center's detail view shows air quality around the site, without permit records", async ({ page }) => {
  // A Texas site: before, only Northern Virginia sites had an environmental section, and it held permits.
  const site = (dataCenters as DataCenter[]).find((d) => d.state === "TX" && d.precision === "exact")!;
  await page.goto("/");
  const dialog = await openSite(page, site);
  const air = dialog.getByRole("region", { name: /Air quality near this data center/ });
  await air.scrollIntoViewIfNeeded();
  await expect(air.getByTestId("nearest-monitor")).toBeVisible();
  await expect(air.getByTestId(/^(reading|no-monitor)-pm25$/)).toBeVisible();
  await expect(air.getByTestId(/^(reading|no-monitor)-no2$/)).toBeVisible();
  await expect(dialog).not.toContainText(/air permit|ECHO|Permit PDF|Environmental context/i);
});

test("an opened air section scrolls inside the result card instead of running off the screen", async ({ page }) => {
  // search() opens the air section.
  await search(page, { lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" });
  const scroller = page.getByTestId("result-scroll");
  await expect(scroller.getByTestId("nearest-monitor")).toBeVisible();
  const viewport = page.viewportSize()!;
  const box = (await scroller.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  const { scrollHeight, clientHeight } = await scroller.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
  expect(scrollHeight).toBeGreaterThan(clientHeight);
  // Scrolling reaches the last reading, and the close button stays put.
  await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(scroller.getByTestId("reading-no2")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Clear result" })).toBeInViewport();
});
