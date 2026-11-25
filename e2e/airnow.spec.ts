import { expect, test, type Page } from "@playwright/test";
import { expectResultReady, revealAirQuality } from "./sites";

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
  await revealAirQuality(page);
  const monitor = page.getByTestId("nearest-monitor");
  return { monitor, row: monitor.getByRole("button", { name: /^Air quality nearby/ }) };
}

test("a live AirNow reading leads the collapsed row, labelled preliminary, with the AQS history in the details", async ({ page }) => {
  const requests: string[] = [];
  const { monitor, row } = await search(page, LIVE, requests);

  await expect(monitor.getByTestId("live-aqi")).toHaveText("AQI 21 · Good");
  await expect(monitor.getByTestId("live-note")).toHaveText(
    /^Ashburn monitor · AirNow, preliminary data · \d{1,2} [AP]M E[SD]T$/,
  );
  await expect(row).toHaveAttribute("aria-expanded", "false");
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]).search).toBe("?lat=39.05&lon=-77.50");
  expect(requests[0]).not.toMatch(/key/i);

  await row.click();
  await expect(
    monitor.getByText(
      /^Current air quality: AQI 21 \(Good\), mainly PM2\.5, from the Ashburn monitor \(Northern Virginia reporting area\), which can be miles from this address\./,
    ),
  ).toBeVisible();
  await expect(monitor.getByText(/preliminary and may change after quality checks/)).toBeVisible();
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
    const { monitor, row } = await search(page, body);
    await expect(row).toHaveText("Air quality nearby PM2.5 2025 avg 6.8 µg/m³ · 1.3 mi");
    await expect(monitor.getByTestId("live-aqi")).toHaveCount(0);
    await row.click();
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
  await revealAirQuality(page);
  await expect(page.getByTestId("nearest-monitor").getByRole("button", { name: /^Air quality nearby/ })).toHaveText(
    "Air quality nearby PM2.5 2025 avg 6.8 µg/m³ · 1.3 mi",
  );
});

test("the phone row is two lines at 390px: the AQI, then the monitor and the preliminary note", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  const { row } = await search(page, LIVE);
  await page.evaluate(() => document.fonts.ready);
  const aqi = row.getByTestId("live-aqi");
  const note = row.getByTestId("live-note");
  await expect(note).toBeVisible();
  const [aqiBox, noteBox, rowBox] = [await aqi.boundingBox(), await note.boundingBox(), await row.boundingBox()];
  expect(aqiBox!.height).toBeLessThan(20);
  expect(noteBox!.height).toBeLessThan(20);
  expect(noteBox!.y).toBeGreaterThan(aqiBox!.y);
  expect(rowBox!.height).toBeLessThan(56);
  // Nothing is cut off with an ellipsis, and nothing overflows the row.
  for (const el of [aqi, note]) expect(await el.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  expect(await row.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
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
  await revealAirQuality(page);
  const monitor = page.getByTestId("nearest-monitor");
  return { monitor, row: monitor.getByRole("button", { name: /^Air quality nearby/ }) };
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

  const { monitor, row } = await searchAt(page, PHOENIX);
  await expect(row).toHaveText(/^Air quality nearby (PM2\.5|NO2) 2025 avg \d+\.\d (µg\/m³|ppb) · \d+(\.\d+)? mi$/);
  await row.click();
  await expect(monitor.getByText(/^Nearest air monitor: .*, [\d.]+ mi · 2025 /)).toBeVisible();
  await expect(monitor.getByText(/^Source: EPA Air Quality System, 2025 annual means\./)).toBeVisible();
  await expect(monitor).not.toContainText("AirNow");
  expect(monitorFiles).toHaveLength(1);
});

test("a Phoenix address shows the live reading from the hourly-file fallback, in the monitor's own time zone", async ({ page }) => {
  const requests: string[] = [];
  const { monitor, row } = await (async () => {
    await page.route("**/api/aqi**", (route) => {
      requests.push(route.request().url());
      return route.fulfill({
        json: { status: "ok", aqi: 73, category: "Moderate", pollutant: "PM2.5", siteName: "South Phoenix", reportingArea: "Phoenix", observedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z") },
      });
    });
    return searchAt(page, PHOENIX);
  })();
  await expect(monitor.getByTestId("live-aqi")).toHaveText("AQI 73 · Moderate");
  await expect(monitor.getByTestId("live-note")).toHaveText(/^South Phoenix monitor · AirNow, preliminary data · \d{1,2} [AP]M E[SD]T$/);
  expect(requests.map((u) => new URL(u).search)).toEqual(["?lat=33.45&lon=-112.05"]);
  await row.click();
  await expect(monitor.getByText(/^Source: EPA AirNow \(current AQI\) and EPA Air Quality System, 2025 annual means\./)).toBeVisible();
});

test("the live reading still shows when the monitor file can't be loaded", async ({ page }) => {
  await page.route("**/data/air-monitors.json", (route) => route.fulfill({ status: 500, body: "nope" }));
  await page.route("**/api/aqi**", (route) =>
    route.fulfill({ json: { status: "ok", aqi: 21, category: "Good", pollutant: "PM2.5", siteName: "Ashburn", reportingArea: "Northern Virginia", observedAt: new Date().toISOString() } }),
  );
  const { monitor, row } = await searchAt(page, PHOENIX);
  await expect(monitor.getByTestId("live-aqi")).toHaveText("AQI 21 · Good");
  await row.click();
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
    await revealAirQuality(page);
    const monitor = page.getByTestId("nearest-monitor");
    await expect(monitor.getByRole("button", { name: /^Air quality nearby/ })).toBeVisible();
    await page.waitForTimeout(500);
    expect(aqiRequests).toEqual([]);
    await expect(monitor.getByTestId("live-aqi")).toHaveCount(0);
  });
});
