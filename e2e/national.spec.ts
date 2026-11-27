import { expect, test } from "@playwright/test";
import { openSite } from "./sites";

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

test("the country opens as individual dots, with no clusters", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".dc-cluster")).toHaveCount(0);
  const view = () =>
    page.evaluate(() => {
      const map = (document.querySelector(".maplibregl-map") as HTMLElement & { maplibreMap?: import("maplibre-gl").Map })?.maplibreMap;
      if (!map?.getLayer("data-centers")) return null;
      return {
        heat: Boolean(map.getLayer("data-center-heat")),
        clusters: Boolean(map.getLayer("data-center-clusters")),
        zoom: map.getZoom(),
        pins: new Set(map.queryRenderedFeatures({ layers: ["data-centers"] }).map((f) => f.properties.id)).size,
      };
    });
  await expect.poll(async () => (await view())?.pins ?? 0).toBeGreaterThan(100);
  const drawn = await view();
  expect(drawn?.heat).toBe(false);
  expect(drawn?.clusters).toBe(false);
  expect(drawn!.zoom).toBeLessThan(7);
});

test("a search outside Virginia labels a site placed from a street address", async ({ page }) => {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "555 WALNUT ST, ABILENE, TX, 79601",
        lat: 32.4541,
        lon: -99.7312,
        countyFips: "48441",
        countyName: "Taylor County",
      },
    }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("555 Walnut St, Abilene, TX 79601");
  await page.getByRole("button", { name: "Search" }).click();
  const result = page.getByRole("region", { name: "Search result" });
  await expect(result.getByText("Stargate Abilene", { exact: true })).toBeVisible();
  const card = page.locator("#result-heading").locator("xpath=ancestor::section[1]");
  await expect(card.getByTestId("precision-note")).toHaveCount(0);
  await expect(card.getByText("≈", { exact: true })).toHaveCount(0);
  await expect(result.getByText("4.6 mi", { exact: true }).first()).toBeVisible();

  await card.getByRole("button", { name: "Show distance details" }).click();
  const details = page.getByRole("dialog");
  const note = details.getByTestId("precision-note");
  await expect(note).toContainText("This data center was placed from a street address");
  await expect(note).toContainText("Usually within a few hundred feet of the building.");

  await details.getByRole("button", { name: /Stargate Abilene/ }).click();
  const dialog = page.getByRole("dialog", { name: "Stargate Abilene" });
  await expect(dialog.getByText("615 FM 2404, Abilene, TX 79601 (permit source)")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "615 FM 2404, Abilene, TX 79601" })).toHaveAttribute(
    "href",
    "https://www.tdlr.texas.gov/TABS/Search/Project/TABS2025011917",
  );
  await expect(dialog.getByText("This data center was placed from a street address. Usually within a few hundred feet of the building.")).toBeVisible();
});

test("a Washington site drops the repeated district, the Location label, and the raw ISO date", async ({ page }) => {
  await page.goto("/");
  const dialog = await openSite(page, {
    id: "coresite-dc2-washington-d-c-dc",
    name: "CoreSite DC2 - Washington, D.C.",
    lat: 38.903679,
    lon: -77.031877,
  });
  await expect(dialog.getByText("Washington, DC", { exact: true })).toBeVisible();
  await expect(dialog.getByText("District of Columbia")).toHaveCount(0);
  await expect(dialog.getByText(/^Location:/)).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "1099 14th St. NW, Washington, D.C. 20005" })).toBeVisible();
  await expect(dialog.getByText("1099 14th St. NW, Washington, D.C. 20005 (operator source)")).toBeVisible();
  await expect(dialog.getByText(/updated Oct 20, 2026/)).toBeVisible();
});

test("a phone can tap a dot at country zoom, a few pixels off its center", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await page.goto("/");
  // Near the middle of the opening frame. A phone fits the lower 48's height, so the west coast is a pan away.
  const site = { id: "kanza-park-flint-hills-emporia-ks", name: "Flint Hills Digital Campus", lon: -96.181623, lat: 38.4040054 };
  const map = '[aria-label="Map of data centers"]';
  // Country zoom packs sites about 16px apart, so the miss has to stay closer to this dot than to its neighbor.
  await expect
    .poll(() =>
      page.evaluate(
        ({ sel, site }) => {
          const m = document.querySelector<HTMLElement & { maplibreMap?: import("maplibre-gl").Map }>(sel)?.maplibreMap;
          if (!m?.getLayer("data-centers")) return false;
          const p = m.project([site.lon, site.lat]);
          return m.queryRenderedFeatures(p, { layers: ["data-centers"] }).some((f) => f.properties.id === site.id);
        },
        { sel: map, site },
      ),
    )
    .toBe(true);
  await expect(page.locator(".dc-pin")).toHaveCount(0);
  const box = await page.locator(map).boundingBox();
  const local = await page.evaluate(
    ({ sel, site }) => {
      const m = document.querySelector<HTMLElement & { maplibreMap: import("maplibre-gl").Map }>(sel)!.maplibreMap;
      const p = m.project([site.lon, site.lat]);
      return { x: p.x, y: p.y };
    },
    { sel: map, site },
  );
  await page.mouse.click(box!.x + local.x + 4, box!.y + local.y + 3);
  await expect(page.getByTestId("pin-preview").getByText(site.name, { exact: true })).toBeVisible();
});
