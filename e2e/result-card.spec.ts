import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import { pointSentence, type DataCenter } from "@/lib/domain";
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
  await expect(card.getByText("Distance", { exact: true })).toBeVisible();
  return card;
}

test("the card has one button, and the card or the arrow opens details", async ({ page }) => {
  const card = await search(page);
  await expect(card.getByRole("button")).toHaveCount(1);
  await expect(card.getByRole("button", { name: "Show distance details" })).toHaveAttribute("aria-haspopup", "dialog");
  await expect(card.getByTestId("nearest-monitor")).toHaveCount(0);
  await expect(card.getByTestId("air-quality-toggle")).toHaveCount(0);
  await expect(card.getByTestId("precision-note")).toHaveCount(0);
  await expect(card.getByTestId("air-permit-line")).toHaveCount(0);
  await expect(card.getByRole("heading", { name: "Next closest" })).toHaveCount(0);
  await expect(card.getByText("Approximate location")).toHaveCount(0);

  const distanceBox = (await card.locator(".text-3xl").boundingBox())!;
  const arrowBox = (await card.getByTestId("result-details-arrow").boundingBox())!;
  const countsBox = (await card.getByText(/within/).boundingBox())!;
  const closeBox = (await page.getByRole("button", { name: "Clear result" }).boundingBox())!;
  // The one arrow sits beside the distance, under the close button, and above the counts.
  expect(arrowBox.x).toBeGreaterThan(distanceBox.x + distanceBox.width - 2);
  expect(arrowBox.y).toBeLessThan(distanceBox.y + distanceBox.height);
  expect(arrowBox.y + arrowBox.height).toBeGreaterThan(distanceBox.y);
  expect(arrowBox.y + arrowBox.height / 2).toBeGreaterThan(closeBox.y + closeBox.height / 2);
  expect(countsBox.y).toBeGreaterThan(arrowBox.y + arrowBox.height / 2);

  await card.getByRole("button", { name: "Show distance details" }).click({ position: { x: 24, y: 40 } });
  const dialog = page.getByRole("dialog", { name: "1 Test St, VA 20147" });
  await expect(dialog).toBeVisible();
  const [closest] = nearest(HOME.lat, HOME.lon, dataCenters as DataCenter[], 1);
  await expect(dialog.getByTestId("precision-note")).toHaveText(pointSentence(closest.site.precision));
  await expect(dialog.getByRole("heading", { name: "Next closest" })).toBeVisible();
  const monitor = dialog.getByTestId("nearest-monitor");
  await expect(monitor.getByText(/PM2\.5 avg/)).toBeVisible();
  await expect(monitor.getByText(/NO2 avg/)).toBeVisible();
  await expect(monitor.getByText(/^Source: EPA Air Quality System, 2025 annual means\./)).toBeVisible();
  await expect(monitor.getByRole("link", { name: "About these readings" })).toHaveAttribute("href", "/methodology#air-monitors");
  await expect(card.getByTestId("nearest-monitor")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await card.getByTestId("result-details-arrow").click();
  await expect(dialog).toBeVisible();
  await expect(monitor).toBeVisible();

  const longName = dialog.getByText("STACK NVA Loudoun 144MW Hyperscale Campus", { exact: true });
  await expect(longName).toBeVisible();
  await expect(longName).toHaveClass(/line-clamp-2/);
  expect(await longName.evaluate((el) => getComputedStyle(el).webkitLineClamp)).toBe("2");
  expect(await longName.evaluate((el) => getComputedStyle(el).whiteSpace)).not.toBe("nowrap");
});

test("focus stays inside, the backdrop closes it, and a phone gets a bottom sheet", async ({ page, isMobile }) => {
  const card = await search(page);
  await card.getByRole("button", { name: "Show distance details" }).click();
  const dialog = page.getByRole("dialog", { name: "1 Test St, VA 20147" });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(400);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog")))).toBe(true);
  }

  const box = (await dialog.boundingBox())!;
  const view = page.viewportSize()!;
  if (isMobile) {
    expect(Math.round(box.y + box.height)).toBe(view.height);
    expect(Math.round(box.width)).toBe(view.width);
  } else {
    expect(box.y).toBeGreaterThan(8);
    expect(box.y + box.height).toBeLessThan(view.height - 8);
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
  }

  await page.mouse.click(isMobile ? 20 : 40, 8);
  await expect(dialog).toBeHidden();
});

test("on a phone the resolved address shows, and the chevron and Clear are separate targets", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.setViewportSize({ width: 390, height: 844 });
  const card = await search(page);
  const heading = page.locator("#result-heading");
  await expect(heading).toBeVisible();
  await expect(heading).toHaveText("1 Test St, VA 20147");
  const headingBox = (await heading.boundingBox())!;
  expect(headingBox.height).toBeGreaterThan(16);
  expect(headingBox.height).toBeLessThan(52);

  const arrow = card.getByTestId("result-details-arrow");
  const clear = page.getByRole("button", { name: "Clear result" });
  const arrowBox = (await arrow.boundingBox())!;
  const clearBox = (await clear.boundingBox())!;
  expect(Math.round(arrowBox.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(arrowBox.height)).toBeGreaterThanOrEqual(44);
  expect(Math.round(clearBox.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(clearBox.height)).toBeGreaterThanOrEqual(44);
  const overlaps =
    arrowBox.x < clearBox.x + clearBox.width &&
    arrowBox.x + arrowBox.width > clearBox.x &&
    arrowBox.y < clearBox.y + clearBox.height &&
    arrowBox.y + arrowBox.height > clearBox.y;
  expect(overlaps).toBe(false);

  const hit = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return {
      clear: Boolean(el?.closest('[aria-label="Clear result"]')),
      details: Boolean(el?.closest('[aria-label="Show distance details"]')),
    };
  }, { x: arrowBox.x + arrowBox.width / 2, y: arrowBox.y + arrowBox.height / 2 });
  expect(hit).toEqual({ clear: false, details: true });

  await arrow.click();
  const dialog = page.getByRole("dialog", { name: "1 Test St, VA 20147" });
  await expect(dialog).toBeVisible();
  const longName = dialog.getByText("STACK NVA Loudoun 144MW Hyperscale Campus", { exact: true });
  const line = await longName.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  expect((await longName.boundingBox())!.height).toBeGreaterThan(line * 1.4);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await clear.click();
  await expect(heading).toHaveCount(0);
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
  await expect(card.getByText(coarse, { exact: true }).first()).toBeVisible();
  await expect(card.getByText("≈", { exact: true }).first()).toBeVisible();
  await expect(card.getByText(precise, { exact: true })).toHaveCount(0);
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
  await expect(card.getByText(site.name, { exact: true })).toBeVisible();
  await expect(card.getByText("Denied (under appeal)")).toBeVisible();
});
