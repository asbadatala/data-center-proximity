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
  await air.getByText(/^Air quality near /).click();
  const monitor = air.getByTestId("nearest-monitor");
  // The live AQI line (here: none nearby, since the route says no_key), then one row per yearly reading.
  await expect(monitor.getByRole("listitem")).toHaveCount(3);
  await expect(monitor.getByTestId("no-live-aqi")).toBeVisible();
  await expect(monitor.getByTestId("reading-pm25").getByRole("heading", { name: "PM2.5" })).toBeVisible();
  await expect(monitor.getByTestId("reading-no2").getByRole("heading", { name: "NO2" })).toBeVisible();
  await expect(monitor.getByTestId("mean-pm25")).toContainText("2025 average");
  await expect(monitor).not.toContainText("Source:");
  // The info icon opens the sources and caveat without folding the section closed.
  await air.getByRole("button", { name: "About air quality readings" }).click();
  await expect(air).toHaveJSProperty("open", true);
  await expect(air.getByRole("tooltip").getByRole("link", { name: "About these readings" })).toHaveAttribute("href", "/methodology#air-monitors");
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

test("the X buttons, Clear result and Clear address, have no tooltip", async ({ page, isMobile }) => {
  test.skip(isMobile, "Tooltips open on hover.");
  await search(page);
  await page.getByRole("button", { name: "Clear result" }).hover();
  await page.waitForTimeout(200);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.getByLabel("US street address").fill("1 Test");
  await page.getByRole("button", { name: "Clear address" }).hover();
  await page.waitForTimeout(200);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("on a 320 px phone a long answer scrolls inside the card and leaves Map layers and Zoom uncovered", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.setViewportSize({ width: 320, height: 568 });
  const card = await search(page);
  await card.getByText("Air quality near this address").click();
  const scroll = page.getByTestId("result-scroll");
  // Open, the air section makes the answer far taller than the screen.
  await expect.poll(() => scroll.evaluate((n) => n.scrollHeight - n.clientHeight)).toBeGreaterThan(100);
  const bottom = await card.evaluate((n) => n.getBoundingClientRect().bottom);
  for (const control of [page.getByRole("button", { name: "Map layers" }), page.locator(".maplibregl-ctrl-zoom-in")]) {
    expect(bottom).toBeLessThanOrEqual((await control.boundingBox())!.y);
  }
  // The end of the air text can still be reached.
  await scroll.evaluate((n) => n.scrollTo({ top: n.scrollHeight }));
  await expect(page.getByText("Air quality near this address").locator("xpath=ancestor::details[1]")).toBeInViewport();
});

test("a slow search shows that it is working: a turning ring, and a card with what is being searched", async ({ page }) => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/geocode**", async (route) => {
    await answered;
    await route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", ...HOME } });
  });
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St");
  await page.getByRole("button", { name: "Search" }).click();
  const working = page.getByTestId("searching-card");
  await expect(working).toContainText("Searching for 1 Test St…");
  await expect(working).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("button", { name: "Searching…" }).locator("svg.animate-spin")).toBeVisible();
  answer();
  await expect(page.locator("#result-heading")).toBeVisible();
  await expect(working).toHaveCount(0);
});

test("Enter shows it is working at once, even while the suggestion list it waits for is still on its way", async ({ page }) => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/suggest**", async (route) => {
    await answered;
    await route.fulfill({ json: { suggestions: [] } });
  });
  await page.route("**/api/geocode**", (route) => route.fulfill({ json: { status: "ok", address: "1 TEST ST, VA, 20147", ...HOME } }));
  await page.goto("/");
  const box = page.getByLabel("US street address");
  await box.pressSequentially("1 Test St");
  await box.press("Enter");
  await expect(page.getByRole("button", { name: "Searching…" }).locator("svg.animate-spin")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Searching…" })).toBeVisible();
  answer();
  await expect(page.locator("#result-heading")).toBeVisible();
});

test("a notice has no colored dot, and a too-short search asks for a ZIP code with an example", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("US street address").fill("x");
  await page.getByRole("button", { name: "Search" }).click();
  const notice = page.getByRole("region", { name: "Search result" }).getByRole("status");
  await expect(notice).toHaveText(/city, state and ZIP code, for example 1 Harrison St SE, Leesburg, VA 20175\./);
  await expect(notice.locator(".rounded-full.size-2")).toHaveCount(0);
});
