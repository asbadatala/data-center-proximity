import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { nearest } from "@/lib/geo";

// 1 Harrison St SE, Leesburg: its nearest site sits east of it and fell off the right edge of a phone.
const HOME = { lat: 39.1135, lon: -77.564 };
const [CLOSEST] = nearest(HOME.lat, HOME.lon, dataCenters as DataCenter[], 1);
// Longer than the 800ms fit plus the 1.5s window in which MapView re-aims as the answer card settles.
const SETTLE_MS = 2000;
// Marker radius at the fitted zoom.
const MARKER_PX = 11;

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

type Point = { lat: number; lon: number };

/** Problems with where the points land on screen: outside the canvas or under the search column, legend or map controls. */
async function framingProblems(page: Page, points: Point[]): Promise<string[]> {
  return page.evaluate(
    ({ points, pad }) => {
      type MapLike = { project: (p: [number, number]) => { x: number; y: number }; isMoving: () => boolean };
      const container = document.querySelector<HTMLElement & { maplibreMap?: MapLike }>('[aria-label="Map of data centers"]')!;
      const map = container.maplibreMap!;
      if (map.isMoving()) return ["map still moving"];
      const box = container.getBoundingClientRect();
      const covers = [...document.querySelectorAll("[data-map-overlay], .maplibregl-ctrl-group, .maplibregl-ctrl-attrib")]
        .map((el) => ({ name: el.tagName + "." + el.className.toString().split(" ")[0], r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0);
      return points.flatMap(({ lat, lon }, i) => {
        const p = map.project([lon, lat]);
        const x = box.left + p.x;
        const y = box.top + p.y;
        const where = `point ${i} at ${Math.round(x)},${Math.round(y)}`;
        if (x - pad < box.left || x + pad > box.right || y - pad < box.top || y + pad > box.bottom) return [`${where} is off the map`];
        return covers
          .filter(({ r }) => x + pad > r.left && x - pad < r.right && y + pad > r.top && y - pad < r.bottom)
          .map(({ name }) => `${where} is under ${name}`);
      });
    },
    { points, pad: MARKER_PX },
  );
}

async function expectFramed(page: Page) {
  await page.waitForTimeout(SETTLE_MS);
  await expect.poll(() => framingProblems(page, [HOME, CLOSEST.site])).toEqual([]);
}

test("a search frames the home and its nearest site in the visible map", async ({ page }) => {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "1 HARRISON ST SE, LEESBURG, VA, 20175",
        ...HOME,
        countyFips: "51107",
        countyName: "Loudoun County",
      },
    }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("Distance to nearest data center: about", { exact: true })).toBeVisible();
  await expectFramed(page);
});

test.describe("from the device location", () => {
  test.use({ geolocation: { latitude: HOME.lat, longitude: HOME.lon }, permissions: ["geolocation"] });

  test("Use my location frames the location and its nearest site in the visible map", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Use my location" }).click();
    await expect(page.getByText("Distance to nearest data center: about", { exact: true })).toBeVisible();
    await expectFramed(page);
  });
});
