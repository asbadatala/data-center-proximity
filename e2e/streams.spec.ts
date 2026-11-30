import { expect, test, type Page } from "@playwright/test";
import { closeMapLayers, openMapLayers } from "./layers-menu";
import { GEORGIA, GREENVILLE_POINTS, MAP, MIAMI_AREAS, TEXAS, find, mockStreamApi, showStream, tapStream, tapWaterAt, waterbody, type MapContainer } from "./stream-mocks";

// Houston, Texas: a bayou the map service lists with low oxygen and bacteria.
const BAYOU = find(TEXAS, "TX-1013C_01");
const [HOUSTON_LON, HOUSTON_LAT] = BAYOU.geometry.coordinates[0][0];

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

const streamsVisible = (page: Page) =>
  page.evaluate((sel) => {
    const map = document.querySelector<MapContainer>(sel)?.maplibreMap;
    return Boolean(map?.getLayer("streams"));
  }, MAP);

const flyTo = (page: Page, lon: number, lat: number, zoom: number) =>
  page.evaluate(({ sel, lon, lat, zoom }) => document.querySelector<MapContainer>(sel)!.maplibreMap!.jumpTo({ center: [lon, lat], zoom }), { sel: MAP, lon, lat, zoom });

/** Overlays (search column, map controls) that cover part of the open stream popup. */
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

test("impaired streams are off by default, and zoomed out they ask for a closer look instead of loading", async ({ page }) => {
  const tiles = await mockStreamApi(page);
  await page.goto("/");
  await expect(page.getByText("Impaired streams are in Layers")).toHaveCount(0);
  await openMapLayers(page);
  const toggle = page.getByRole("checkbox", { name: "Impaired waters" });
  await expect(toggle).not.toBeChecked();
  await expect(page.locator(MAP)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(tiles).toEqual([]);
  expect(await streamsVisible(page)).toBe(false);

  await toggle.check();
  await expect.poll(() => streamsVisible(page)).toBe(true);
  // The panel says to zoom in, under the toggle; nothing is laid over the map.
  await expect(page.getByRole("status").filter({ hasText: "Zoom in closer to see them" })).toBeVisible();
  await expect(page.locator(MAP).getByRole("status")).toBeHidden();
  // The explanation sits behind the info icon beside the toggle, not in a paragraph.
  await expect(page.getByRole("button", { name: "About impaired waters" })).toBeVisible();
  expect(tiles).toEqual([]);
});

test("zooming in anywhere in the country loads that area's tiles, one request per z12 tile", async ({ page }) => {
  const tiles = await mockStreamApi(page);
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
  const hint = page.getByRole("status", { includeHidden: true }).filter({ hasText: "Zoom in closer to see them" });
  await expect(hint).toBeAttached();
  await expect.poll(() => streamsVisible(page)).toBe(true);
  await expect(page.locator(MAP).getByRole("status")).toBeHidden();

  await flyTo(page, HOUSTON_LON, HOUSTON_LAT, 13);
  await expect(hint).toHaveCount(0);
  await expect.poll(() => tiles).toContain("962/1693");
  expect(new Set(tiles).size).toBe(tiles.length);
  expect(tiles.every((t) => /^\d+\/\d+$/.test(t))).toBe(true);

  const [atl] = GEORGIA;
  const [lon, lat] = atl.geometry.coordinates[0][0];
  await flyTo(page, lon, lat, 13);
  await expect.poll(() => tiles).toContain("1087/1639");

  await flyTo(page, lon, lat, 8);
  await expect(hint).toBeAttached();
  await expect(page.locator(MAP).getByRole("status")).toBeHidden();
});

test("tapping a Texas stream shows its name and causes, and turning the layer off hides it", async ({ page }) => {
  // EPA's assessment lookup has nothing, so this is the popup built from the tile alone.
  await mockStreamApi(page, { waterbody: waterbody.unavailable });
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
  await expect.poll(() => streamsVisible(page)).toBe(true);

  const { x, y } = await showStream(page, BAYOU);
  await page.mouse.click(x, y);
  const popup = page.getByTestId("stream-popup");
  await expect(popup).toBeVisible();
  await expect(popup.getByText("Unnamed Non-Tidal Tributary of Buffalo Bayou Tidal", { exact: true })).toBeVisible();
  await expect(popup.getByText("Segment TX-1013C_01")).toBeVisible();
  await expect(popup.getByText("Causes: low oxygen, bacteria (pathogens).")).toBeVisible();
  await expect(popup.getByText(/^EPA category 5: impaired, cleanup plan \(TMDL\) needed\. Reported in the 2026 assessment\.$/)).toBeVisible();
  await expect(popup.getByRole("link", { name: "EPA waterbody report" })).toHaveAttribute(
    "href",
    "https://mywaterway.epa.gov/waterbody-report/TCEQMAIN/TX-1013C_01/2026",
  );
  await expect(popup.getByText("Source: EPA ATTAINS.")).toBeVisible();
  await expect(popup).not.toContainText(/impact|data center/i);
  await expect(popup.getByRole("button", { name: /^Details about / })).toHaveCount(0);
  await expect.poll(() => popupCovered(page)).toEqual([]);

  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).uncheck();
  await expect.poll(() => streamsVisible(page)).toBe(false);
  await expect(popup).toHaveCount(0);
});

test("without the newest assessment, Read more shows the EPA-approved one alone", async ({ page }) => {
  // What /api/waterbody answers with no DATA_GOV_API_KEY: the map service's approved cycle.
  await mockStreamApi(page, { waterbody: waterbody.mapService });
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
  await tapStream(page, BAYOU);

  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByRole("list", { name: "Problems" }).getByRole("listitem")).toHaveText(["Aquatic life impaired", "Not safe for swimming"]);
  await expect(popup.getByText("Awaiting EPA approval")).toHaveCount(0);
  await popup.getByRole("button", { name: /^Details about / }).click();

  const dialog = page.getByRole("dialog", { name: "Unnamed Non-Tidal Tributary of Buffalo Bayou Tidal" });
  await expect(dialog).toBeVisible();
  const table = dialog.getByRole("table");
  await expect(table.getByRole("columnheader", { name: /2026\s*EPA-approved/ })).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveCount(2);
  await expect(table.getByRole("row", { name: /Swimming and recreation/ }).getByRole("cell").first()).toHaveText("Impaired");
  await expect(dialog.getByText("Awaiting EPA approval")).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: /How's My Waterway report, 2026 \(EPA-approved\)/ })).toHaveAttribute(
    "href",
    "https://mywaterway.epa.gov/waterbody-report/TCEQMAIN/TX-1013C_01/2026",
  );
});

test("when EPA's map service is down the layer says so, then recovers the next time the map moves", async ({ page }) => {
  let down = true;
  const tiles = await mockStreamApi(page, { streamsDown: () => down });
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
  await expect.poll(() => streamsVisible(page)).toBe(true);
  await flyTo(page, HOUSTON_LON, HOUSTON_LAT, 13);
  const note = page.getByRole("status").filter({ hasText: "Impaired waters unavailable right now" });
  await expect(note).toBeVisible();
  expect(tiles.length).toBeGreaterThan(0);
  await openMapLayers(page);
  await expect(page.getByRole("checkbox", { name: "Impaired waters" })).toBeChecked();
  await closeMapLayers(page);

  down = false;
  await flyTo(page, HOUSTON_LON + 0.001, HOUSTON_LAT, 13);
  await expect(note).toBeHidden();
  await expect.poll(() => streamsVisible(page)).toBe(true);
});

test("the layer comes back, in the dark color, when the map is rebuilt for the dark theme", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.emulateMedia({ colorScheme: "dark" });
  await mockStreamApi(page);
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
  await showStream(page, BAYOU);

  await openMapLayers(page);
  await page.getByRole("radio", { name: "Dark" }).check();
  await closeMapLayers(page);
  await expect
    .poll(() =>
      page.evaluate((sel) => {
        const map = document.querySelector<MapContainer & { maplibreMap: { getPaintProperty: (l: string, p: string) => unknown } }>(sel)?.maplibreMap;
        try {
          return map?.getPaintProperty("streams", "line-color");
        } catch {
          return undefined;
        }
      }, MAP),
    )
    .toBe("#2dd4bf");
  expect(errors).toEqual([]);
});

test("states that report lakes and bays as areas, or stations as points, show them and open the same popup", async ({ page }) => {
  // Florida reports impaired water only as areas, and South Carolina only as points: neither has a stream line.
  await mockStreamApi(page, { waterbody: waterbody.mapService });
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);

  const runoff = MIAMI_AREAS.find((f) => f.properties.id === "FL3291")!;
  // Inside Direct Runoff to Bay and no other Miami area.
  await tapWaterAt(page, [-80.2366, 25.7372], "streams-areas-fill");
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByText(runoff.properties.name, { exact: true })).toBeVisible();
  await expect(popup.getByText(`Segment ${runoff.properties.id}`)).toBeVisible();

  const [station] = GREENVILLE_POINTS;
  await tapWaterAt(page, station.geometry.coordinates[0] as number[], "streams-points");
  await expect(popup.getByText(`Segment ${station.properties.id}`)).toBeVisible();
});

test("a searched address inside an assessed area says so, instead of 0 miles away", async ({ page, isMobile }) => {
  // Inside Miami's Direct Runoff to Bay: a drainage area, mostly dry land.
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address: "1 TEST ST, MIAMI, FL, 33135", lat: 25.7372, lon: -80.2366, countyFips: "12086", countyName: "Miami-Dade County" } }),
  );
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await mockStreamApi(page, { waterbody: waterbody.mapService });
  await page.goto("/");
  await page.getByLabel("US street address").fill("1 Test St, Miami");
  await page.getByRole("button", { name: "Search" }).click();
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
  // On a phone the result card covers the top of the map. Fold it to the search bar; the search still holds.
  const results = page.getByTestId("result-scroll");
  if (isMobile) await results.evaluate((el) => ((el as HTMLElement).closest("[data-map-overlay]") as HTMLElement).style.setProperty("display", "none"));

  await tapWaterAt(page, [-80.2366, 25.7372], "streams-areas-fill");
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByTestId("stream-distance")).toHaveText("Your address is inside this assessed area");
  await expect(popup).not.toContainText(/0 miles/);
  await popup.getByRole("button", { name: /^Details about / }).click();
  await expect(page.getByTestId("stream-inside")).toContainText("doesn't mean the water is at your address");
});
