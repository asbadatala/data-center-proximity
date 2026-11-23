import { expect, test } from "@playwright/test";
import { settledSheetHeight, sheet, sheetHandle, tapToSnap } from "./sheet";

test.beforeEach(({ isMobile }) => test.skip(!isMobile, "The bottom sheet is phone-only"));

test("sheet snaps between peek, half and full by tap and drag", async ({ page }) => {
  await page.goto("/");
  const viewport = page.viewportSize()!;
  const search = page.getByLabel("Northern Virginia address");

  await expect(sheet(page)).toHaveAttribute("data-snap", "half");
  expect(await settledSheetHeight(page)).toBeCloseTo(viewport.height / 2, -1);

  await tapToSnap(page, "full");
  expect(await settledSheetHeight(page)).toBeGreaterThan(viewport.height * 0.85);
  await expect(page.getByRole("heading", { name: /^All data centers/ })).toBeInViewport();

  await tapToSnap(page, "peek");
  const peek = await settledSheetHeight(page);
  expect(peek).toBeLessThan(200);
  await expect(search).toBeInViewport();
  await expect(page.getByRole("button", { name: "Use my location" })).toBeInViewport();

  // Drag the handle about a third of the screen up: it settles at half.
  const box = (await sheetHandle(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, y - (viewport.height * 0.33 * i) / 10);
  await page.mouse.up();
  await expect(sheet(page)).toHaveAttribute("data-snap", "half");
  expect(await settledSheetHeight(page)).toBeCloseTo(viewport.height / 2, -1);

  // The map above the sheet still gets touches.
  const top = await page.evaluate(() => document.elementFromPoint(window.innerWidth / 2, window.innerHeight * 0.3)?.tagName);
  expect(top).toBe("CANVAS");
});

test("a search opens the result card at half height", async ({ page }) => {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "1 HARRISON ST SE, LEESBURG, VA, 20175",
        lat: 39.1135,
        lon: -77.564,
        countyFips: "51107",
        countyName: "Loudoun County",
        inCoverage: true,
      },
    }),
  );
  await page.goto("/");
  await tapToSnap(page, "peek");
  await page.getByLabel("Northern Virginia address").fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(sheet(page)).toHaveAttribute("data-snap", "half");
  await expect(page.getByText("to the nearest data center", { exact: true })).toBeInViewport();
});

for (const width of [375, 390]) {
  test(`no horizontal scroll and 44px tap targets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await tapToSnap(page, "full");
    await page.getByRole("button", { name: /^Filters/ }).click();
    await expect(page.getByRole("checkbox", { name: /^Operating/ })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("aside button, aside a, aside input:not([type=checkbox]), aside label:not(.sr-only), [data-map-overlay] button, .maplibregl-ctrl button, .maplibregl-ctrl summary")]
        .filter((el) => el.checkVisibility())
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 || r.height < 44)
        .map(({ el, r }) => `${el.tagName} "${el.textContent?.trim() || el.getAttribute("aria-label")}" ${r.width}x${r.height}`),
    );
    expect(small).toEqual([]);
  });
}
