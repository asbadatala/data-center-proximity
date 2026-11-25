import { expect, test } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { STATUS_LABELS } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import { nearest } from "@/lib/geo";
import { mockGeocode, openSite, pinFor, search, showSite } from "./sites";

const sites = dataCenters as DataCenter[];
const HOME = { lat: 39.1135, lon: -77.564 };
const [CLOSEST] = nearest(HOME.lat, HOME.lon, sites, 1);

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await mockGeocode(page, HOME);
  await page.goto("/");
});

test("a search shows the answer under the search bar, which opens the nearest site and can be dismissed", async ({ page }) => {
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await search(page);
  const result = page.getByRole("region", { name: "Search result" });
  await expect(result.getByText(formatMiles(CLOSEST.miles), { exact: true })).toBeVisible();
  await expect(result.getByText(CLOSEST.site.name)).toBeVisible();
  await result.getByRole("button", { name: /^Air quality nearby/ }).click();
  await expect(result.getByTestId("nearest-monitor").getByText(/^Nearest air monitor: /)).toBeVisible();

  await result.getByRole("button", { name: new RegExp(`${CLOSEST.site.name}`) }).click();
  const dialog = page.getByRole("dialog", { name: CLOSEST.site.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(`${formatMiles(CLOSEST.miles)}`, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await result.getByRole("button", { name: "Clear result" }).click();
  await expect(page.getByText("Distance to nearest data center: about", { exact: true })).toHaveCount(0);
});

test("hovering or tapping a pin previews the site, and Read more opens every detail", async ({ page, isMobile }) => {
  await search(page);
  const pin = pinFor(page, CLOSEST.site.id);
  if (isMobile) await pin.tap();
  else await pin.hover();

  const preview = page.getByTestId("pin-preview");
  await expect(preview.getByText(CLOSEST.site.name, { exact: true })).toBeVisible();
  await expect(preview.getByText(CLOSEST.site.operator || "Operator not stated", { exact: true })).toBeVisible();
  await expect(preview.getByText(STATUS_LABELS[CLOSEST.site.status])).toBeVisible();
  await expect(preview.getByText(`${formatMiles(CLOSEST.miles)} from your search`)).toBeVisible();

  await preview.getByRole("button", { name: `Read more about ${CLOSEST.site.name}` }).click();
  const dialog = page.getByRole("dialog", { name: CLOSEST.site.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Environmental context" })).toBeVisible();
  await expect(dialog.getByText("Operator", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(pin).toBeFocused();
});

test("pins are reachable from the keyboard, and Esc returns focus to the pin", async ({ page }) => {
  const site = sites.find((d) => d.name === "Aligned IAD-03")!;
  const dialog = await openSite(page, site);
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(pinFor(page, site.id)).toBeFocused();
  await expect(page.getByTestId("pin-preview").getByText(site.name, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pin-preview")).toHaveCount(0);
});

test("the open site's pin is ringed on the map until its details close", async ({ page }) => {
  const site = sites.find((d) => d.name === "Aligned IAD-03")!;
  const ringed = () =>
    page.evaluate(() => {
      const map = (document.querySelector(".maplibregl-map") as HTMLElement & { maplibreMap: import("maplibre-gl").Map }).maplibreMap;
      return [...new Set(map.queryRenderedFeatures({ layers: ["data-center-rings"] }).map((f) => f.properties.id))];
    });
  const dialog = await openSite(page, site);
  await expect.poll(ringed).toEqual([site.id]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect.poll(ringed).toEqual([]);
});

test("a point shared by two sites lists both in its preview", async ({ page }) => {
  const [a, b] = sites.filter((d) => d.lat === 38.53 && d.lon === -77.8);
  const pin = await showSite(page, a);
  await expect(pin).toHaveAttribute("aria-label", new RegExp(`^2 data centers: `));
  await pin.focus();
  await page.keyboard.press("Enter");
  const preview = page.getByTestId("pin-preview");
  await expect(preview.getByRole("button", { name: `Read more about ${a.name}` })).toBeVisible();
  await expect(preview.getByRole("button", { name: `Read more about ${b.name}` })).toBeVisible();
  await expect(preview.getByRole("button", { name: /^Read more about / }).first()).toBeFocused();
});

test("the detail closes from its close button and from the backdrop", async ({ page }) => {
  const site = sites.find((d) => d.name === "Aligned IAD-03")!;
  let dialog = await openSite(page, site);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);

  dialog = await openSite(page, site);
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
});

test("settings holds the theme, the explainer and the sources", async ({ page }) => {
  await expect(page.locator(".maplibregl-ctrl-attrib")).toHaveCount(0);
  const sheet = page.locator("[popover][aria-label='Settings']");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(sheet.getByRole("radio", { name: "System" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "How far is this home from a data center?" })).toBeVisible();
  await expect(sheet.getByText("Those sites are hollow dots.")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "SueDataCenters.org" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "OpenFreeMap" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "OpenMapTiles" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "OpenStreetMap contributors" })).toBeVisible();
  await expect(sheet.getByText("EPA AirNow")).toBeVisible();
  await expect(sheet.getByText("Air Quality System")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "ATTAINS" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Methodology and sources" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet.getByRole("link", { name: "Methodology and sources" })).toBeHidden();

  await page.getByRole("button", { name: "How Close · © OpenStreetMap · Sue registry" }).click();
  await expect(sheet.getByRole("heading", { name: "Sources and credits" })).toBeInViewport();
});

test("every pin uses one icon, and status shows only as plain text in the details", async ({ page }) => {
  const site = sites.find((d) => d.name === "Aligned IAD-03")!;
  await page.goto("/");
  await showSite(page, site);
  const layers = await page.evaluate(() => {
    const map = (document.querySelector(".maplibregl-map") as HTMLElement & { maplibreMap: import("maplibre-gl").Map }).maplibreMap;
    return map
      .getStyle()
      .layers.filter((l) => "source" in l && l.source === "data-centers")
      .map((l) => ({ id: l.id, type: l.type, icon: l.type === "symbol" ? map.getLayoutProperty(l.id, "icon-image") : null, filter: map.getFilter(l.id) }));
  });
  expect(layers.map((l) => l.id)).toEqual(["data-center-rings", "data-centers"]);
  expect(layers.find((l) => l.id === "data-centers")).toMatchObject({ type: "circle", icon: null });
  expect(layers.find((l) => l.id === "data-centers")!.filter ?? null).toBeNull();
  expect(layers.find((l) => l.id === "data-center-rings")!.filter).toEqual(["==", ["get", "id"], ""]);
  const dialog = await openSite(page, site);
  await expect(dialog.getByText(STATUS_LABELS[site.status]).first()).toBeVisible();
  await expect(dialog.locator("img")).toHaveCount(0);
});
