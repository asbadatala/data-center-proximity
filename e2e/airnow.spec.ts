import { expect, test, type Page } from "@playwright/test";
import { expectResultReady, openResultDetails } from "./sites";

// About 1.3 miles north of Broad Run High School, the nearest AQS monitor.
const HOME = { lat: 39.044, lon: -77.4893, countyFips: "51107", countyName: "Loudoun County" };

const LIVE = {
  status: "ok",
  aqi: 21,
  category: "Good",
  pollutant: "PM2.5",
  siteName: "Ashburn",
  reportingArea: "Northern Virginia",
  // Today in Eastern time, so the row shows just the hour.
  observedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
};

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

async function search(page: Page, aqi: object, requests: string[] = []) {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", ...HOME } }),
  );
  await page.route("**/api/aqi**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: aqi });
  });
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  const dialog = await openResultDetails(page);
  const monitor = dialog.getByTestId("nearest-monitor");
  await expect(monitor).toBeVisible();
  return { monitor, dialog };
}

test("a live AirNow reading leads the details, labelled preliminary, with the AQS history beside it", async ({ page }) => {
  const requests: string[] = [];
  const { monitor } = await search(page, LIVE, requests);

  const live = monitor.getByTestId("live-aqi");
  await expect(live).toContainText("Current AQI21 · Good");
  await expect(live).toContainText("Mainly PM2.5");
  await expect(live).toContainText("Ashburn monitor (Northern Virginia)");
  await expect(live).toContainText(/Observed \d{1,2} [AP]M [A-Z]{2,5}/);
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]).search).toBe("?lat=39.05&lon=-77.50");
  expect(requests[0]).not.toMatch(/key/i);
  await expect(monitor.getByTestId("reading-pm25")).toContainText("6.8 µg/m³ · Healthy limit 9");
  await expect(monitor.getByTestId("reading-no2")).toContainText("5.1 ppb · Healthy limit 53");
  // The live reading's caveats are in the info note: preliminary, and possibly miles away.
  await page.getByTestId("air-quality").getByRole("button", { name: "About air quality readings" }).click();
  const note = page.getByTestId("air-quality").getByRole("tooltip");
  await expect(note).toContainText("AirNow");
  await expect(note).toContainText("preliminary");
  await expect(note).toContainText("miles away");
  await expect(monitor).not.toContainText(/impact|risk|score/i);
});

for (const [name, body] of Object.entries({
  "unavailable (no key)": { status: "unavailable", reason: "no_key" },
  "unavailable (upstream error)": { status: "unavailable", reason: "upstream_error" },
  "unavailable (no station)": { status: "unavailable", reason: "no_station" },
  invalid: { status: "invalid", message: "nope" },
  "ok with a non-numeric AQI": { status: "ok", aqi: "not a number" },
  "ok without a site name": { ...LIVE, siteName: undefined },
})) {
  test(`falls back to the AQS monitor when the route says: ${name}`, async ({ page }) => {
    const { monitor } = await search(page, body);
    await expect(monitor.getByTestId("live-aqi")).toHaveCount(0);
    await expect(monitor.getByTestId("reading-pm25")).toContainText("Broad Run High School");
    // The missing reading is said, not left as a gap.
    await expect(monitor.getByTestId("no-live-aqi")).toHaveText(/Current AQI\s*No current reading nearby/);
  });
}

test("falls back to the AQS monitor when the route fails outright", async ({ page }) => {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", ...HOME } }),
  );
  await page.route("**/api/aqi**", (route) => route.abort());
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  const dialog = await openResultDetails(page);
  await expect(dialog.getByTestId("nearest-monitor").getByTestId("reading-pm25")).toContainText("Broad Run High School");
  await expect(dialog.getByTestId("no-live-aqi")).toBeVisible();
});

test("on a phone the live reading opens on the answer card without clipping it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  const { monitor, dialog } = await search(page, LIVE);
  const live = monitor.getByTestId("live-aqi");
  await expect(live).toContainText("21 · Good");
  await expect(live).toContainText(/Observed \d{1,2} [AP]M [A-Z]{2,5}/);
  await expect(monitor.getByTestId("reading-pm25")).toContainText("Broad Run High School");
  // It opens in place on the answer card, without widening the page.
  expect(await dialog.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

const PHOENIX = { lat: 33.4484, lon: -112.074, countyFips: "04013", countyName: "Maricopa County" };

async function searchAt(page: Page, home: typeof PHOENIX) {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, PHOENIX, AZ", inCoverage: true, ...home } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  const dialog = await openResultDetails(page);
  const monitor = dialog.getByTestId("nearest-monitor");
  await expect(monitor).toBeVisible();
  return { monitor, dialog };
}

test("a Phoenix address loads the national monitor file only after the search, and shows a labeled annual mean", async ({ page }) => {
  const monitorFiles: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/data/air-monitors.json")) monitorFiles.push(req.url());
  });
  await page.route("**/api/aqi**", (route) => route.fulfill({ json: { status: "unavailable", reason: "upstream_error" } }));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(monitorFiles).toHaveLength(0);

  const { monitor } = await searchAt(page, PHOENIX);
  await expect(monitor.getByTestId("reading-pm25")).toContainText(/2025 average.*Healthy limit 9/);
  await expect(monitor.getByTestId("reading-pm25")).toContainText(/ · [\d.]+ mi/);
  // No live reading: the card says so in one line instead of leaving a gap.
  await expect(monitor.getByTestId("live-aqi")).toHaveCount(0);
  await expect(monitor.getByTestId("no-live-aqi")).toHaveText(/No current reading nearby/);
  expect(monitorFiles).toHaveLength(1);
});

test("a Phoenix address shows the live reading from the hourly-file fallback, in the monitor's own time zone", async ({ page }) => {
  const requests: string[] = [];
  const { monitor } = await (async () => {
    await page.route("**/api/aqi**", (route) => {
      requests.push(route.request().url());
      return route.fulfill({
        json: { status: "ok", aqi: 73, category: "Moderate", pollutant: "PM2.5", siteName: "South Phoenix", reportingArea: "Phoenix", observedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z") },
      });
    });
    return searchAt(page, PHOENIX);
  })();
  const live = monitor.getByTestId("live-aqi");
  await expect(live).toContainText("73 · Moderate");
  await expect(live).toContainText("South Phoenix monitor");
  await expect(live).toContainText(/Observed \d{1,2} [AP]M [A-Z]{2,5}/);
  expect(requests.map((u) => new URL(u).search)).toEqual(["?lat=33.45&lon=-112.05"]);
  await expect(monitor.getByTestId("reading-pm25")).toBeVisible();
});

test("the live reading still shows when the monitor file can't be loaded", async ({ page }) => {
  await page.route("**/data/air-monitors.json", (route) => route.fulfill({ status: 500, body: "nope" }));
  await page.route("**/api/aqi**", (route) =>
    route.fulfill({ json: { status: "ok", aqi: 21, category: "Good", pollutant: "PM2.5", siteName: "Ashburn", reportingArea: "Northern Virginia", observedAt: new Date().toISOString() } }),
  );
  const { monitor } = await searchAt(page, PHOENIX);
  await expect(monitor.getByTestId("live-aqi")).toContainText("21 · Good");
  await expect(monitor.getByTestId("reading-pm25")).toHaveCount(0);
});

test("the real route without a key answers unavailable, rejects points outside the United States, and redirects to the rounded URL", async ({ request }) => {
  test.skip(!!process.env.AIRNOW_API_KEY, "Needs the key unset");
  const res = await request.get("/api/aqi?lat=39.05&lon=-77.50");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "unavailable", reason: "no_key" });
  expect((await request.get("/api/aqi?lat=51.5&lon=-0.13")).status()).toBe(400);
  const redirected = await request.get("/api/aqi?lat=39.0437&lon=-77.4891");
  expect(redirected.url()).toMatch(/\/api\/aqi\?lat=39\.05&lon=-77\.50$/);
});

test.describe("device location", () => {
  test.use({ geolocation: { latitude: 39.1135, longitude: -77.564 }, permissions: ["geolocation"] });

  test("never asks for live air quality, so the position stays in the browser", async ({ page }) => {
    const aqiRequests: string[] = [];
    await page.route("**/api/aqi**", (route) => {
      aqiRequests.push(route.request().url());
      return route.fulfill({ json: LIVE });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Use my location" }).click();
    await expectResultReady(page);
    const dialog = await openResultDetails(page);
    const monitor = dialog.getByTestId("nearest-monitor");
    await expect(monitor.getByTestId("reading-pm25")).toBeVisible();
    await page.waitForTimeout(500);
    expect(aqiRequests).toEqual([]);
    await expect(monitor.getByTestId("live-aqi")).toHaveCount(0);
    // A device location never asks for live AQI, so there's nothing to report missing.
    await expect(monitor.getByTestId("no-live-aqi")).toHaveCount(0);
  });
});
