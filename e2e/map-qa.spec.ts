import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import { previewFacts, type DataCenter } from "@/lib/domain";
import { openMapLayers } from "./layers-menu";
import { expectPopulatedMap } from "./map-pixels";
import { showSite } from "./sites";

const MUSTANG = (dataCenters as DataCenter[]).find((d) => d.id === "beale-project-mustang-claremore-ok")!;
const okDetails = (res: { url: () => string }) => new URL(res.url()).pathname === "/data/sites/OK.json";

type Box = { x: number; y: number; width: number; height: number };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

test("layers open from the bottom of a phone and as a small panel on a desktop", async ({ page, isMobile }) => {
  await page.goto("/");
  await openMapLayers(page);
  const sheet = page.locator("[popover][aria-label='Map layers']");
  const box = (await sheet.boundingBox())!;
  const viewport = page.viewportSize()!;
  if (isMobile) {
    expect(box.y + box.height).toBeCloseTo(viewport.height, 0);
    expect(box.y).toBeGreaterThan(viewport.height * 0.4);
    expect(box.width).toBeGreaterThan(viewport.width * 0.9);
  } else {
    expect(box.width).toBeLessThan(400);
    expect(box.y).toBeGreaterThan(200);
  }
});

/** Tulsa's city-center point, shared by four sites. ZIP 74103 frames it. */
const CLUSTER = { lon: -95.9928, lat: 36.154 };

async function openTulsaCluster(page: Page) {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "74103",
        lat: 36.1555,
        lon: -95.989,
        countyFips: "40143",
        countyName: "Tulsa County",
      },
    }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("74103");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("Distance To Data Center (DTDC)", { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate((sel) => Boolean(document.querySelector<HTMLElement & { maplibreMap?: unknown }>(sel)?.maplibreMap), '[aria-label="Map of data centers"]'), {
      timeout: 20_000,
    })
    .toBe(true);
  // Sit the shared point in the open part of the map, below the result card and above the controls.
  await page.evaluate((site) => {
    const map = document.querySelector<HTMLElement & { maplibreMap: import("maplibre-gl").Map }>('[aria-label="Map of data centers"]')!.maplibreMap;
    map.fitBounds(
      [
        [site.lon, site.lat],
        [site.lon, site.lat],
      ],
      { padding: { top: 340, bottom: 200, left: 48, right: 80 }, maxZoom: 13, duration: 0 },
    );
  }, CLUSTER);
  await expect
    .poll(() =>
      page.evaluate((site) => {
        const map = document.querySelector<HTMLElement & { maplibreMap: import("maplibre-gl").Map }>('[aria-label="Map of data centers"]')!.maplibreMap;
        if (map.isMoving()) return false;
        const p = map.project([site.lon, site.lat]);
        return map.queryRenderedFeatures(p, { layers: ["data-centers"] }).length > 0;
      }, CLUSTER),
      { timeout: 20_000 },
    )
    .toBe(true);
  const spot = await page.evaluate((site) => {
    const el = document.querySelector<HTMLElement & { maplibreMap: import("maplibre-gl").Map }>('[aria-label="Map of data centers"]')!;
    const p = el.maplibreMap.project([site.lon, site.lat]);
    const box = el.getBoundingClientRect();
    return { x: box.x + p.x, y: box.y + p.y };
  }, CLUSTER);
  // A mouse click hovers first and skips the pan a finger-tap uses to clear the result card.
  if ((page.viewportSize()?.width ?? 0) < 768) await page.touchscreen.tap(spot.x, spot.y);
  else await page.mouse.click(spot.x, spot.y);
  await expect(page.getByTestId("pin-preview").getByText("4 data centers at this point")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        (sel) => !document.querySelector<HTMLElement & { maplibreMap?: { isMoving: () => boolean } }>(sel)?.maplibreMap?.isMoving(),
        '[aria-label="Map of data centers"]',
      ),
    )
    .toBe(true);
}

test("a multi-site popup scrolls, closes, and leaves the map controls clear", async ({ page }) => {
  await openTulsaCluster(page);
  const viewport = page.viewportSize()!;
  const preview = page.getByTestId("pin-preview");
  const popup = page.locator(".dc-preview");
  const metrics = await preview.evaluate((el) => ({
    client: el.clientHeight,
    scroll: el.scrollHeight,
    cue: getComputedStyle(el).backgroundImage,
  }));
  expect(metrics.scroll).toBeGreaterThan(metrics.client);
  expect(metrics.client).toBeLessThan(viewport.height * 0.5);
  expect(metrics.cue).toContain("radial-gradient");

  const popupBox = (await popup.boundingBox())!;
  expect(popupBox.height).toBeLessThan(viewport.height * 0.62);
  const zoom = (await page.locator(".maplibregl-ctrl-zoom-in").boundingBox())!;
  const layers = (await page.getByRole("button", { name: "Map layers" }).boundingBox())!;
  expect(overlaps(popupBox, zoom)).toBe(false);
  expect(overlaps(popupBox, layers)).toBe(false);

  await preview.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(preview.getByText("TulsaConnect East (DC-3)", { exact: true })).toBeInViewport();

  await popup.getByRole("button", { name: "Close" }).click();
  await expect(preview).toHaveCount(0);
});

test("tapping a site loads that state's details into the popup", async ({ page, isMobile }) => {
  await page.goto("/");
  const pin = await showSite(page, MUSTANG);
  const details = page.waitForResponse(okDetails);
  if (isMobile) await pin.tap();
  else await pin.click();
  expect((await details).status()).toBe(200);
  await expect(page.getByTestId("preview-facts")).toHaveText(previewFacts(MUSTANG));
});

test("a state file that fails to load does not blank the popup", async ({ page, isMobile }) => {
  await page.route("**/data/sites/OK.json", (route) => route.fulfill({ status: 500, body: "nope" }));
  await page.goto("/");
  const pin = await showSite(page, MUSTANG);
  const first = page.waitForResponse(okDetails);
  const second = page.waitForResponse(okDetails);
  if (isMobile) await pin.tap();
  else await pin.click();
  expect((await first).status()).toBe(500);
  expect((await second).status()).toBe(500);
  await expect(page.getByTestId("preview-facts")).toHaveText(previewFacts(MUSTANG));
});

test("a phone opens on the lower 48, not the hemisphere", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.goto("/");
  await expectPopulatedMap(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const map = document.querySelector<HTMLElement & { maplibreMap?: import("maplibre-gl").Map }>(
          '[aria-label="Map of data centers"]',
        )?.maplibreMap;
        if (!map || map.isMoving()) return null;
        const b = map.getBounds();
        const view = { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast(), zoom: map.getZoom() };
        return view.zoom > 3.4 && view.south > 15 && view.north < 58 && view.west > -115 && view.east < -75 ? view : null;
      }),
    )
    .toEqual(expect.anything());
});

test("a desktop still opens on the whole lower 48", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop layout");
  await page.goto("/");
  await expectPopulatedMap(page);
  const view = await page.evaluate(() => {
    const map = document.querySelector<HTMLElement & { maplibreMap: import("maplibre-gl").Map }>(
      '[aria-label="Map of data centers"]',
    )!.maplibreMap;
    const b = map.getBounds();
    return { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() };
  });
  expect(view.west).toBeLessThan(-120);
  expect(view.east).toBeGreaterThan(-72);
  expect(view.south).toBeGreaterThan(18);
  expect(view.north).toBeLessThan(55);
});
