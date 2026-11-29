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
  await expect(live).toContainText("AQI 21 (Good)");
  await expect(live).toContainText("mainly PM2.5");
  await expect(live).toContainText("Ashburn monitor (Northern Virginia reporting area)");
  await expect(live).toContainText(/Observed \d{1,2} [AP]M [A-Z]{2,5}/);
  await expect(live).toContainText("preliminary and may change after quality checks");
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]).search).toBe("?lat=39.05&lon=-77.50");
  expect(requests[0]).not.toMatch(/key/i);
  await expect(
    monitor.getByText(
      /^Current air quality: AQI 21 \(Good\), mainly PM2\.5, from the Ashburn monitor \(Northern Virginia reporting area\), which can be miles from this address\./,
    ),
  ).toBeVisible();
  await expect(monitor.getByText(/^Nearest air monitor/)).toHaveText(
    "Nearest air monitor: Broad Run High School, Ashburn, 1.3 mi · 2025 PM2.5 avg 6.8 µg/m³ (incomplete year; federal limit 9), NO2 avg 5.1 ppb (federal limit 53)",
  );
  await expect(monitor.getByText(/^Source: EPA AirNow \(current AQI\) and EPA Air Quality System, 2025 annual means\./)).toBeVisible();
  await expect(monitor.getByText(/Being near a data center doesn't mean it caused any of these readings\./)).toBeVisible();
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
    await expect(monitor.getByText(/^Nearest air monitor: Broad Run High School/)).toBeVisible();
    await expect(monitor.getByText(/^Source: EPA Air Quality System, 2025 annual means\./)).toBeVisible();
    await expect(monitor).not.toContainText("AirNow");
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
  await expect(dialog.getByTestId("nearest-monitor").getByText(/^Nearest air monitor: Broad Run High School/)).toBeVisible();
});

test("on a phone the live reading opens on the answer card without clipping it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  const { monitor, dialog } = await search(page, LIVE);
  const live = monitor.getByTestId("live-aqi");
  await expect(live).toContainText("AQI 21 (Good)");
  await expect(live).toContainText(/Observed \d{1,2} [AP]M [A-Z]{2,5}/);
  await expect(monitor.getByText(/^Nearest air monitor: Broad Run High School/)).toBeVisible();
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
  await expect(monitor.getByText(/^Nearest air monitor: .*, [\d.]+ mi · 2025 /)).toBeVisible();
  await expect(monitor.getByText(/^Source: EPA Air Quality System, 2025 annual means\./)).toBeVisible();
  await expect(monitor).not.toContainText("AirNow");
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
  await expect(live).toContainText("AQI 73 (Moderate)");
  await expect(live).toContainText("South Phoenix monitor");
  await expect(live).toContainText(/Observed \d{1,2} [AP]M [A-Z]{2,5}/);
  await expect(live).toContainText("preliminary");
  expect(requests.map((u) => new URL(u).search)).toEqual(["?lat=33.45&lon=-112.05"]);
  await expect(monitor.getByText(/^Source: EPA AirNow \(current AQI\) and EPA Air Quality System, 2025 annual means\./)).toBeVisible();
});

test("the live reading still shows when the monitor file can't be loaded", async ({ page }) => {
  await page.route("**/data/air-monitors.json", (route) => route.fulfill({ status: 500, body: "nope" }));
  await page.route("**/api/aqi**", (route) =>
    route.fulfill({ json: { status: "ok", aqi: 21, category: "Good", pollutant: "PM2.5", siteName: "Ashburn", reportingArea: "Northern Virginia", observedAt: new Date().toISOString() } }),
  );
  const { monitor } = await searchAt(page, PHOENIX);
  await expect(monitor.getByTestId("live-aqi")).toContainText("AQI 21 (Good)");
  await expect(monitor.getByText(/^Source: EPA AirNow \(current AQI\)\./)).toBeVisible();
  await expect(monitor.getByText(/^Nearest air monitor/)).toHaveCount(0);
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
    await expect(monitor.getByText(/^Nearest air monitor/)).toBeVisible();
    await page.waitForTimeout(500);
    expect(aqiRequests).toEqual([]);
    await expect(monitor.getByTestId("live-aqi")).toHaveCount(0);
  });
});
