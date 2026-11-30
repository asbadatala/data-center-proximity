import { expect, test, type Page } from "@playwright/test";
import { closeMapLayers, openMapLayers } from "./layers-menu";
import { expectPopulatedMap } from "./map-pixels";
import { expectResultReady } from "./sites";

const MAP = '[aria-label="Map of data centers"]';

type Box = { x: number; y: number; width: number; height: number };

type MapLike = {
  getStyle: () => { sources: Record<string, unknown> };
  getLayer: (id: string) => unknown;
  getLayoutProperty: (id: string, name: string) => unknown;
  loaded: () => boolean;
  once: (event: string, cb: () => void) => void;
  jumpTo: (o: object) => void;
};

const map = (page: Page) =>
  page.evaluate((sel) => {
    const m = document.querySelector<HTMLElement & { maplibreMap?: MapLike }>(sel)?.maplibreMap;
    if (!m) return null;
    return {
      satellite: Boolean(m.getStyle()?.sources?.satellite),
      sites: Boolean(m.getLayer("data-centers")) && m.getLayoutProperty("data-centers", "visibility") !== "none",
      streams: Boolean(m.getLayer("streams")) && m.getLayoutProperty("streams", "visibility") !== "none",
      loaded: m.loaded(),
    };
  }, MAP);

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

async function box(page: Page, locator: ReturnType<Page["locator"]>): Promise<Box> {
  const value = await locator.boundingBox();
  expect(value).toBeTruthy();
  return value!;
}

test("map layers open from one button and there is no air-monitor toggle", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "Impaired waters" })).toHaveCount(0);
  await openMapLayers(page);
  await expect(page.getByRole("radio", { name: "Default" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Satellite" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Data centers" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Impaired waters" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: /air monitor/i })).toHaveCount(0);
  await closeMapLayers(page);
  await expect(page.getByRole("checkbox", { name: "Data centers" })).toBeHidden();
});

test("data centers and impaired streams toggle the map, and the choice survives a reload", async ({ page }) => {
  await page.goto("/");
  await expectPopulatedMap(page);
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Data centers" }).uncheck();
  await expect.poll(async () => (await map(page))?.sites).toBe(false);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await expect.poll(async () => (await map(page))?.streams).toBe(true);
  await page.getByRole("radio", { name: "Satellite" }).check();
  await expect.poll(async () => (await map(page))?.satellite).toBe(true);
  await expect(page.getByRole("link", { name: /Esri, Maxar, Earthstar Geographics/ })).toBeVisible();

  await page.reload();
  await openMapLayers(page);
  await expect(page.getByRole("checkbox", { name: "Data centers" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Impaired waters" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Satellite" })).toBeChecked();
  await expect.poll(async () => (await map(page))?.satellite).toBe(true);
  await expect.poll(async () => (await map(page))?.streams).toBe(true);
  await expect.poll(async () => (await map(page))?.sites).toBe(false);

  await page.getByRole("checkbox", { name: "Data centers" }).check();
  await page.getByRole("checkbox", { name: "Impaired waters" }).uncheck();
  await expect.poll(async () => (await map(page))?.sites).toBe(true);
  await expect.poll(async () => (await map(page))?.streams).toBe(false);
});

test("the layers button stays clear of search, settings, zoom, and the answer card", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "1 HARRISON ST SE, LEESBURG, VA, 20175",
        lat: 39.1135,
        lon: -77.564,
        countyFips: "51107",
        countyName: "Loudoun County",
      },
    }),
  );
  await page.goto("/");
  const layers = page.getByRole("button", { name: "Map layers" });
  await expect(page.getByRole("region", { name: "Getting started" })).toHaveCount(0);
  const resting = await box(page, layers);
  expect(overlaps(resting, await box(page, page.getByRole("search")))).toBe(false);
  expect(overlaps(resting, await box(page, page.locator(".maplibregl-ctrl-zoom-in")))).toBe(false);
  expect(overlaps(resting, await box(page, page.locator(".maplibregl-ctrl-zoom-out")))).toBe(false);

  await page.getByLabel("US street address").fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
  const answer = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  const withAnswer = await box(page, layers);
  expect(overlaps(withAnswer, await box(page, answer))).toBe(false);
  expect(overlaps(withAnswer, await box(page, page.locator(".maplibregl-ctrl-zoom-in")))).toBe(false);
});

test("390x844 layers screenshots", async ({ page, isMobile }) => {
  test.skip(!isMobile, "390x844 shots");
  await page.goto("/");
  await expectPopulatedMap(page);
  await page.screenshot({ path: "/opt/cursor/artifacts/layers-closed.png" });

  await openMapLayers(page);
  await page.screenshot({ path: "/opt/cursor/artifacts/layers-sheet.png" });

  await page.getByRole("radio", { name: "Satellite" }).check();
  await closeMapLayers(page);
  await expect.poll(async () => (await map(page))?.satellite).toBe(true);
  await page.evaluate((sel) => {
    document.querySelector<HTMLElement & { maplibreMap?: MapLike }>(sel)!.maplibreMap!.jumpTo({
      center: [-77.49, 39.04],
      zoom: 11,
    });
  }, MAP);
  await expect.poll(async () => (await map(page))?.loaded).toBe(true);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: "/opt/cursor/artifacts/layers-satellite.png" });

  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await expect.poll(async () => (await map(page))?.streams).toBe(true);
  await page.getByRole("checkbox", { name: "Impaired waters" }).uncheck();
  await expect.poll(async () => (await map(page))?.streams).toBe(false);
  await page.screenshot({ path: "/opt/cursor/artifacts/layers-streams-off.png" });
});

test("Map layers tells a screen reader whether its panel is open", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Map layers" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await openMapLayers(page);
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await closeMapLayers(page);
  await expect(button).toHaveAttribute("aria-expanded", "false");
});
