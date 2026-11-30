import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import { type DataCenter } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import { nearest } from "@/lib/geo";
import { openSite, pinFor } from "./sites";

const SITE = (dataCenters as DataCenter[]).find((d) => d.name === "Aligned IAD-03")!;

test.beforeEach(({ isMobile }) => test.skip(!isMobile, "Phone layout"));

/** A real touch drag, so the page sees touch pointer events. */
async function swipe(page: Page, from: { x: number; y: number }, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: from.y + (dy * i) / 10 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("the map fills the screen under a floating search bar", async ({ page }) => {
  await page.goto("/");
  const viewport = page.viewportSize()!;
  const map = (await page.getByRole("region", { name: "Map of data centers" }).boundingBox())!;
  expect(map).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height });
  await expect(page.getByRole("search")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Use my location" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Map layers" })).toBeInViewport();
  const touchesMap = await page.evaluate(
    () => document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)?.closest('[aria-label="Map of data centers"]') != null,
  );
  expect(touchesMap).toBe(true);
});

test("the status filters open in the Layers sheet, from the bottom of the screen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Map layers" }).click();
  await page.getByRole("button", { name: "Data center statuses" }).click();
  const box = (await page.getByRole("checkbox", { name: /^Operating/ }).locator("xpath=ancestor::*[@popover]").boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(page.viewportSize()!.height, 0);
  await page.getByRole("button", { name: "Close layers" }).click();
  await expect(page.getByRole("checkbox", { name: /^Operating/ })).toBeHidden();
});

test("Read more opens a full-height sheet that swipes down to close", async ({ page }) => {
  await page.goto("/");
  const viewport = page.viewportSize()!;
  const dialog = await openSite(page, SITE);
  await expect
    .poll(async () => {
      const box = (await dialog.boundingBox())!;
      return Math.round(box.y + box.height);
    })
    .toBe(viewport.height);
  expect((await dialog.boundingBox())!.height).toBeGreaterThan(viewport.height * 0.9);
  await expect(dialog.getByRole("region", { name: /Air quality near this data center/ })).toBeAttached();

  const heading = (await dialog.getByRole("heading", { name: SITE.name }).boundingBox())!;
  await swipe(page, { x: heading.x + 20, y: heading.y + 4 }, 300);
  await expect(dialog).toHaveCount(0);
  await expect(pinFor(page, SITE.id)).toBeFocused();
});

test("a short drag on the sheet springs back instead of closing", async ({ page }) => {
  await page.goto("/");
  const dialog = await openSite(page, SITE);
  const heading = (await dialog.getByRole("heading", { name: SITE.name }).boundingBox())!;
  await swipe(page, { x: heading.x + 20, y: heading.y + 4 }, 60);
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await dialog.boundingBox())!.y).toBeLessThan(40);
});

test("a search result stays a short distance answer", async ({ page }) => {
  const home = { lat: 39.1135, lon: -77.564 };
  const sites = dataCenters as DataCenter[];
  const ranked = nearest(home.lat, home.lon, sites, sites.length);
  const [first] = ranked;
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "1 HARRISON ST SE, LEESBURG, VA, 20175",
        ...home,
        countyFips: "51107",
        countyName: "Loudoun County",
      },
    }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();

  const card = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  const list = card.getByRole("list", { name: "Nearest data centers" });
  await expect(list).toBeVisible();
  // Closest first: the first row is the nearest site, with its distance and the ≈ for an approximate pin.
  const rows = list.getByRole("listitem");
  await expect(rows.first()).toContainText(first.site.name);
  await expect(rows.first()).toContainText(formatMiles(first.miles));
  await expect(rows.first().getByText("≈", { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(Math.min(5, ranked.length));
  // No "within 1 mile" summary: the list is the answer.
  await expect(card.getByText(/within \d+ miles?/)).toHaveCount(0);

  const heading = page.locator("#result-heading");
  await expect(heading).toHaveText("1 Harrison St SE, Leesburg, VA 20175");
  await expect(card.getByRole("button", { name: "Show distance details" })).toHaveCount(0);
  await expect(card.getByTestId("nearest-monitor")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  const wording = await card.evaluate((el) => el.textContent ?? "");
  expect(wording).toContain("approximately");
  expect(wording).not.toContain("DTDC");
  expect(wording).not.toMatch(/\babout\s+\d/);
  expect(wording).not.toMatch(/\b(grade|score|safe|risky)\b/i);

  // A row opens that site; there is no sheet in between.
  await rows.first().getByRole("button").click();
  await expect(page.getByRole("dialog", { name: first.site.name })).toBeVisible();
});

for (const width of [375, 390]) {
  test(`no horizontal scroll and 44px tap targets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Map layers" }).click();
    await page.getByRole("button", { name: "Data center statuses" }).click();
    await expect(page.getByRole("checkbox", { name: /^Operating/ })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const small = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          "[data-map-overlay] button, [data-map-overlay] a, [data-map-overlay] input:not([type=checkbox]), [data-map-overlay] label:not(.sr-only), [popover] button, [popover] label, .maplibregl-ctrl button, .maplibregl-ctrl summary, .dc-pin",
        ),
      ]
        .filter((el) => el.checkVisibility())
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 || r.height < 44)
        .map(({ el, r }) => `${el.tagName} "${el.textContent?.trim() || el.getAttribute("aria-label")}" ${r.width}x${r.height}`),
    );
    expect(small).toEqual([]);
  });
}
