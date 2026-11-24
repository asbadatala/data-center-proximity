import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { StreamProperties } from "@/lib/environment";

const streams = JSON.parse(
  readFileSync(path.join(__dirname, "..", "public", "data", "impaired-streams.geojson"), "utf8"),
) as GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties>;
// A western Loudoun creek, away from any data center marker.
const CREEK = streams.features.find((f) => f.properties.id === "VAN-A01R_DUT01A06")!;
const line = CREEK.geometry.coordinates[0];
const [LON, LAT] = line[Math.floor(line.length / 2)];

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

type MapLike = {
  getLayer: (id: string) => unknown;
  getLayoutProperty: (id: string, p: string) => unknown;
  jumpTo: (o: object) => void;
  panBy: (offset: [number, number], o: object) => void;
  project: (p: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (p: [number, number], o: object) => unknown[];
  loaded: () => boolean;
};
type MapContainer = HTMLElement & { maplibreMap?: MapLike };
const MAP = '[aria-label="Map of data centers"]';

const streamsVisible = (page: Page) =>
  page.evaluate((sel) => {
    const map = document.querySelector<MapContainer>(sel)?.maplibreMap;
    return Boolean(map?.getLayer("streams")) && map!.getLayoutProperty("streams", "visibility") !== "none";
  }, MAP);

/** Overlays (search column, legend, map controls) that cover part of the open stream popup. */
const popupCovered = (page: Page) =>
  page.evaluate(() => {
    const popup = document.querySelector(".maplibregl-popup-content")!.getBoundingClientRect();
    return [...document.querySelectorAll("[data-map-overlay], .maplibregl-ctrl-group")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < popup.right && popup.left < r.right && r.top < popup.bottom && popup.top < r.bottom;
      })
      .map((el) => el.getAttribute("aria-label") ?? el.tagName);
  });

test("impaired streams are off by default and load only when turned on", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("/");
  const toggle = page.getByRole("checkbox", { name: "Impaired streams" });
  await expect(toggle).not.toBeChecked();
  await expect(page.locator(MAP)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(requests.filter((u) => u.includes("impaired-streams"))).toEqual([]);

  await toggle.check();
  await expect.poll(() => streamsVisible(page)).toBe(true);
  expect(requests.filter((u) => u.includes("impaired-streams"))).toEqual([expect.stringMatching(/\/data\/impaired-streams\.geojson$/)]);
  expect(requests.some((u) => /epa\.gov/.test(u))).toBe(false);
  await expect(page.getByText(/^Streams Virginia reported to EPA as impaired in its 2024 assessment/)).toBeVisible();
});

test("tapping a stream shows its name and causes, and turning the layer off hides it", async ({ page }) => {
  // This is the popup for a stream without a newest assessment.
  await page.route("**/data/stream-assessments.json", (route) => route.fulfill({ status: 404 }));
  await page.goto("/");
  await page.getByRole("button", { name: "Hide intro" }).click();
  await page.getByRole("checkbox", { name: "Impaired streams" }).check();
  await expect.poll(() => streamsVisible(page)).toBe(true);

  // Near the top of the map, where the popup would hide behind the search column unless it opens downward or the map pans.
  await page.evaluate(
    ({ sel, lon, lat }) => {
      const map = document.querySelector<MapContainer>(sel)!.maplibreMap!;
      map.jumpTo({ center: [lon, lat], zoom: 14 });
      const { y } = map.project([lon, lat]);
      map.panBy([0, y - 250], { duration: 0 });
    },
    { sel: MAP, lon: LON, lat: LAT },
  );
  const point = await page.evaluate(
    ({ sel, lon, lat }) => {
      const el = document.querySelector<MapContainer>(sel)!;
      const p = el.maplibreMap!.project([lon, lat]);
      const box = el.getBoundingClientRect();
      return { x: box.left + p.x, y: box.top + p.y, local: [p.x, p.y] as [number, number] };
    },
    { sel: MAP, lon: LON, lat: LAT },
  );
  await expect
    .poll(() =>
      page.evaluate(
        ({ sel, local }) => document.querySelector<MapContainer>(sel)!.maplibreMap!.queryRenderedFeatures(local, { layers: ["streams"] }).length,
        { sel: MAP, local: point.local },
      ),
    )
    .toBeGreaterThan(0);

  await page.mouse.click(point.x, point.y);
  const popup = page.getByTestId("stream-popup");
  await expect(popup).toBeVisible();
  await expect(popup.getByText("Dutchman Creek", { exact: true })).toBeVisible();
  await expect(popup.getByText(`Causes: ${CREEK.properties.causes}.`)).toBeVisible();
  await expect(popup.getByText(/^EPA category 5: impaired, cleanup plan \(TMDL\) needed\. Virginia's 2024 assessment\.$/)).toBeVisible();
  await expect(popup.getByRole("link", { name: "EPA waterbody report" })).toHaveAttribute("href", CREEK.properties.url);
  await expect(popup.getByText("Source: EPA ATTAINS.")).toBeVisible();
  await expect(popup).not.toContainText(/impact|data center/i);
  await expect.poll(() => popupCovered(page)).toEqual([]);

  await page.getByRole("checkbox", { name: "Impaired streams" }).uncheck();
  await expect.poll(() => streamsVisible(page)).toBe(false);
  await expect(popup).toHaveCount(0);
});
