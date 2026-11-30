import { expect, test } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { capacityText, pointNote, precisionLine, previewFacts, statusSentence } from "@/lib/domain";
import { formatMiles, milesAway } from "@/lib/format";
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
  await expect(result.getByRole("listitem").first()).toContainText(formatMiles(CLOSEST.miles));
  await expect(result.getByText(CLOSEST.site.name)).toBeVisible();
  await expect(result.getByText("≈", { exact: true }).first()).toBeVisible();
  // The answer is the list itself: the closest site first, each row opening that site. No sheet in between.
  const list = result.getByRole("list", { name: "Nearest data centers" });
  await expect(list.getByRole("listitem").first()).toContainText(CLOSEST.site.name);
  await expect(result.getByRole("button", { name: "Show distance details" })).toHaveCount(0);
  await expect(result.getByTestId("nearest-monitor")).toHaveCount(0);

  await list.getByRole("button", { name: new RegExp(CLOSEST.site.name) }).click();
  const dialog = page.getByRole("dialog", { name: CLOSEST.site.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(`${formatMiles(CLOSEST.miles)}`, { exact: true })).toBeVisible();
  await expect(dialog.getByText(/in a straight line/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await result.getByRole("button", { name: "Clear result" }).click();
  await expect(list).toHaveCount(0);
});

test("hovering a pin previews the site, and Details opens every detail", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone with the address card open opens the sheet instead of a second card");
  await search(page);
  const pin = pinFor(page, CLOSEST.site.id);
  await pin.hover();

  const preview = page.getByTestId("pin-preview");
  await expect(preview.getByText(CLOSEST.site.name, { exact: true })).toBeVisible();
  await expect(preview.getByTestId("preview-facts")).toHaveText(previewFacts(CLOSEST.site));
  await expect(preview.getByTestId("preview-distance")).toContainText(milesAway(CLOSEST.miles));
  await expect(preview.getByTestId("preview-distance").getByText("≈", { exact: true })).toBeVisible();
  // The hollow dot and the ≈ say it's approximate; the popup has no sentence for it.
  await expect(preview.getByTestId("precision-note")).toHaveCount(0);

  await preview.getByRole("button", { name: `Details about ${CLOSEST.site.name}` }).click();
  const dialog = page.getByRole("dialog", { name: CLOSEST.site.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(statusSentence(CLOSEST.site))).toBeVisible();
  await expect(dialog.getByTestId("precision-note")).toHaveText(pointNote(CLOSEST.site.precision));
  await expect(dialog.getByTestId("precision-line")).toHaveText(precisionLine(CLOSEST.site));
  const sources = dialog.getByTestId("site-sources").getByRole("link");
  await expect(sources).toHaveText([...new Set(CLOSEST.site.sources!.map((s) => s.name))]);
  await expect(sources.first()).toHaveAttribute("href", CLOSEST.site.sources![0].url);
  await expect(dialog.getByText("Site capacity", { exact: true })).toBeVisible();
  await expect(dialog.getByText(capacityText(CLOSEST.site.capacityMw))).toBeVisible();
  await expect(dialog.getByText("Deep data")).toHaveCount(0);
  await expect(dialog.getByText("Map point", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("region", { name: /Air quality near this data center/ })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(pin).toBeFocused();
});

test("tapping a pin while the address card is open does not cover it with a preview", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout");
  await search(page);
  const card = page.getByRole("region", { name: "Search result" });
  await pinFor(page, CLOSEST.site.id).tap();
  await expect(page.getByTestId("pin-preview")).toHaveCount(0);
  const dialog = page.getByRole("dialog", { name: CLOSEST.site.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(statusSentence(CLOSEST.site))).toBeVisible();
  await expect(card).toBeVisible();
  const overlap = await page.evaluate(() => {
    const result = document.querySelector("#result-heading")?.closest("section")?.getBoundingClientRect();
    const preview = document.querySelector("[data-testid=pin-preview]")?.getBoundingClientRect();
    if (!result || !preview) return false;
    return result.left < preview.right && preview.left < result.right && result.top < preview.bottom && preview.top < result.bottom;
  });
  expect(overlap).toBe(false);
});

test("a click shows the preview with no distance, and Details opens the sheet", async ({ page, isMobile }) => {
  const site = sites.find((d) => d.name === "CloudHQ LC1")!;
  const pin = await showSite(page, site);
  if (isMobile) await pin.tap();
  else await pin.click();

  const preview = page.getByTestId("pin-preview");
  await expect(preview.getByTestId("preview-distance")).toHaveCount(0);
  await expect(preview.getByTestId("preview-facts")).toHaveText(previewFacts(site));
  await expect(preview.getByTestId("precision-note")).toHaveCount(0);
  await expect(preview.getByTestId("air-permit-line")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await preview.getByRole("button", { name: `Details about ${site.name}` }).click();
  const dialog = page.getByRole("dialog", { name: site.name });
  await expect(dialog.getByText(statusSentence(site), { exact: true })).toBeVisible();
  await expect(dialog.getByTestId("precision-note")).toHaveText("Map point is the exact site");
  // Many merged records for one campus fold into one row per source.
  const rows = dialog.getByTestId("site-sources").getByRole("listitem");
  await expect(rows).toHaveCount(new Set(site.sources!.map((s) => s.name)).size);
  await expect(rows.filter({ hasText: "OpenStreetMap" })).toContainText(/· \d+ records/);
  await expect(dialog.getByText("144 MW")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("searching at a site lists it first at 0 mi, and its pin opens the same distance", async ({ page, isMobile }) => {
  const site = sites.find((d) => d.id === "cloudhq-lc1-va")!;
  await mockGeocode(page, { lat: site.lat, lon: site.lon });
  await page.goto("/");
  await search(page);
  await expect(page.getByRole("list", { name: "Nearest data centers" }).getByRole("listitem").first()).toContainText(formatMiles(0));

  const pin = pinFor(page, site.id);
  if (isMobile) {
    await pin.tap();
    await expect(page.getByTestId("pin-preview")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: site.name }).getByText(formatMiles(0), { exact: true })).toBeVisible();
  } else {
    await pin.hover();
    const distance = page.getByTestId("pin-preview").getByTestId("preview-distance");
    await expect(distance).toContainText(milesAway(0));
    await expect(distance).not.toContainText("about");
  }
});

test("a preview at the edge of the map stays inside the viewport", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop hover");
  const site = sites.find((d) => d.name === "CloudHQ LC1")!;
  await showSite(page, site);
  await page.evaluate((id) => {
    const map = document.querySelector<HTMLElement & { maplibreMap?: import("maplibre-gl").Map }>('[aria-label="Map of data centers"]')!.maplibreMap!;
    const pin = document.querySelector(`[data-pin~="${id}"]`)!;
    const pinBox = pin.getBoundingClientRect();
    const mapBox = map.getContainer().getBoundingClientRect();
    const dx = mapBox.right - 80 - (pinBox.left + pinBox.width / 2);
    map.panBy([-dx, 0], { duration: 0 });
  }, site.id);
  await pinFor(page, site.id).hover();
  const preview = page.locator(".dc-preview");
  await expect(preview).toBeVisible();
  await expect
    .poll(async () => {
      const box = await preview.boundingBox();
      const viewport = page.viewportSize()!;
      if (!box) return false;
      return box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1;
    })
    .toBe(true);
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
  await expect(preview.getByRole("button", { name: `Details about ${a.name}` })).toBeVisible();
  await expect(preview.getByRole("button", { name: `Details about ${b.name}` })).toBeVisible();
  await expect(preview.getByRole("button", { name: /^Details about / }).first()).toBeFocused();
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

test("there is no Settings button: the theme and an About link are in Layers, and the credit links to the sources", async ({ page }) => {
  await expect(page.locator(".maplibregl-ctrl-attrib")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
  const sheet = page.locator("[popover][aria-label='Map layers']");
  await page.getByRole("button", { name: "Map layers" }).click();
  await expect(sheet.getByRole("radio", { name: "System" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "About this map" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: /How Close · © OpenStreetMap · Sue registry/ }).click();
  await expect(page).toHaveURL(/\/methodology#sources$/);
  const sources = page.getByRole("heading", { name: "Sources and credits" });
  await expect(sources).toBeInViewport();
  for (const name of ["SueDataCenters.org", "OpenFreeMap", "OpenMapTiles", "ATTAINS", "Photon"]) {
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
  }
});

test("the streams note opens from its info icon, and keeps its link reachable", async ({ page }) => {
  await page.getByRole("button", { name: "Map layers" }).click();
  const sheet = page.locator("[popover][aria-label='Map layers']");
  const streams = sheet.getByRole("checkbox", { name: /Impaired waters/ });
  const info = sheet.getByRole("button", { name: "About impaired waters" });
  await info.click();
  // The icon sits in the row's label, but tapping it opens the note instead of toggling the layer.
  await expect(streams).not.toBeChecked();
  const link = sheet.getByRole("link", { name: "About this layer" });
  await expect(link).toBeVisible();
  await link.hover();
  await expect(link).toBeVisible();
});

test("every pin is one circle layer, and the open site's status is plain text in the details", async ({ page }) => {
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
  await expect(dialog.getByText(statusSentence(site))).toBeVisible();
  // No status icon. The air trend charts are the only images, and they are charts, not icons.
  await expect(dialog.locator("img")).toHaveCount(0);
  await expect(dialog.getByRole("img").and(dialog.locator(":not([data-testid=trend-chart] svg)"))).toHaveCount(0);
});
