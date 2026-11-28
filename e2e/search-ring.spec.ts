import { expect, test } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { keepDeviceLocationOff, mockGeocode, pinFor, search, showSite, silenceSuggestions } from "./sites";

const sites = dataCenters as DataCenter[];
// 0.34 miles northeast of Lumen McLean 1. Boone Boulevard is the other site nearby.
const HOME = { lat: 38.924338, lon: -77.207093 };

test.beforeEach(async ({ page, isMobile }) => {
  await keepDeviceLocationOff(page);
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await silenceSuggestions(page);
  await mockGeocode(page, HOME, "1750 TYSONS BLVD, MCLEAN, VA, 22102");
});

test("a search drops a focus ring left on a different data center", async ({ page }) => {
  const lumen = sites.find((d) => d.id === "lumen-mclean-1-va")!;
  const other = sites.find((d) => d.id === "digital-realty-8100-boone-boulevard-former-dupont-fabros-va3-va")!;
  await page.goto("/");
  const pin = await showSite(page, other, 13);
  await pin.focus();
  await expect(pin).toBeFocused();

  await search(page, "1750 Tysons Blvd, McLean, VA");
  await expect(page.getByText("Lumen McLean 1", { exact: true })).toBeVisible();
  await expect(pinFor(page, other.id)).not.toBeFocused();
  await expect(page.locator(".dc-pin:focus")).toHaveCount(0);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const map = (document.querySelector(".maplibregl-map") as HTMLElement & { maplibreMap: import("maplibre-gl").Map }).maplibreMap;
        const line = map.queryRenderedFeatures({ layers: ["home-line"] }).find((f) => f.geometry.type === "LineString");
        if (!line || line.geometry.type !== "LineString") return null;
        return line.geometry.coordinates;
      }),
    )
    .not.toBeNull();
  const ends = await page.evaluate(() => {
    const map = (document.querySelector(".maplibregl-map") as HTMLElement & { maplibreMap: import("maplibre-gl").Map }).maplibreMap;
    const line = map.queryRenderedFeatures({ layers: ["home-line"] }).find((f) => f.geometry.type === "LineString");
    return line && line.geometry.type === "LineString" ? line.geometry.coordinates : [];
  });
  const near = (point: number[], lat: number, lon: number) => Math.abs(point[0] - lon) < 1e-4 && Math.abs(point[1] - lat) < 1e-4;
  expect(ends.some((point) => near(point, HOME.lat, HOME.lon))).toBe(true);
  expect(ends.some((point) => near(point, lumen.lat, lumen.lon))).toBe(true);
  expect(ends.some((point) => near(point, other.lat, other.lon))).toBe(false);

  const ringed = await page.evaluate(() => {
    const map = (document.querySelector(".maplibregl-map") as HTMLElement & { maplibreMap: import("maplibre-gl").Map }).maplibreMap;
    return [...new Set(map.queryRenderedFeatures({ layers: ["data-center-rings"] }).map((f) => String(f.properties?.id)))];
  });
  expect(ringed).toEqual([]);

  // On a phone the hit target is 44px. Its focus outline must not grow into a circle around that box.
  // Focusing the pin can swap the button out before the style is read, so read it as focus arrives.
  if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
    await expect.poll(async () => {
      if ((await pin.count()) === 0) return "";
      return pin.evaluate((el) => {
        if (!el.isConnected) return "";
        let style = "";
        const read = () => {
          style = getComputedStyle(el).outlineStyle;
        };
        el.addEventListener("focus", read, true);
        el.focus();
        el.removeEventListener("focus", read, true);
        return style;
      });
    }).toBe("none");
  }
});
