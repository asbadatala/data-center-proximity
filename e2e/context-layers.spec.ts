import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { openMapLayers } from "./layers-menu";
import { showSite } from "./sites";

const sites = dataCenters as DataCenter[];
// A Loudoun County site, so the hazard county under the pin is never empty.
const SITE = sites.find((d) => d.name === "CloudHQ LC1")!;

type MapState = { hazard: boolean; water: boolean; lines: boolean; requested: string[] };

async function mapState(page: Page): Promise<MapState | null> {
  return page.evaluate(() => {
    const m = (document.querySelector('[aria-label="Map of data centers"]') as unknown as {
      maplibreMap?: { getLayer: (id: string) => unknown };
    })?.maplibreMap;
    if (!m) return null;
    const requested = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((n) => n.includes("/data/layers/"))
      .map((n) => n.slice(n.lastIndexOf("/") + 1));
    return {
      hazard: Boolean(m.getLayer("context-hazard")),
      water: Boolean(m.getLayer("context-water")),
      lines: Boolean(m.getLayer("context-transmission")),
      requested: [...new Set(requested)].sort(),
    };
  });
}

const toggle = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name.replace(/[()+]/g, "\\$&")}`) });

test("each context layer turns on and off from Layers, loads only when first shown, and the two area layers exclude each other", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: false, water: false, lines: false, requested: [] });

  await openMapLayers(page);
  const hazard = toggle(page, "Hazard risk (FEMA)");
  const water = toggle(page, "Water stress (WRI)");
  const lines = toggle(page, "Transmission lines (345 kV+)");
  for (const box of [hazard, water, lines]) await expect(box).not.toBeChecked();

  await hazard.check();
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: true, water: false });
  // The key is on the map, not in Layers, and says which end is worse. On a phone it starts folded to its title.
  // On a phone the Layers sheet covers the map, so the key is read with the sheet closed.
  const legend = page.getByTestId("map-legend");
  await page.keyboard.press("Escape");
  if (isMobile) await legend.getByRole("button", { name: /Show legend/ }).click();
  await expect(legend.getByRole("button", { name: /Legend/ })).toBeVisible();
  await expect(legend).toContainText("Natural hazard risk");
  await expect(legend).toContainText("Lower risk");
  await expect(legend).toContainText("Higher risk");
  // Which way is worse is behind the layer's info icon, not in the key.
  const worse = legend.getByText(/^Darker is worse/);
  await expect(worse).toBeHidden();
  await legend.getByRole("button", { name: "What natural hazard risk means" }).click();
  await expect(worse).toBeVisible();
  await legend.getByRole("button", { name: "What natural hazard risk means" }).press("Escape");
  await openMapLayers(page);
  await expect(page.locator("[popover][aria-label='Map layers']").getByTestId("map-legend")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /FEMA NRI v1\.20/ })).toBeVisible();

  await water.check();
  await expect(hazard).not.toBeChecked();
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: false, water: true });
  await expect(legend).not.toContainText("Natural hazard risk");
  await expect(legend).toContainText("Water stress");
  await expect(legend).toContainText("Little to spare");

  await hazard.check();
  await expect(water).not.toBeChecked();
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: true, water: false });

  // The lines sit over either area layer.
  await lines.check();
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: true, lines: true });
  await expect(legend).toContainText("345 kV");

  await hazard.uncheck();
  await lines.uncheck();
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: false, water: false, lines: false });
  expect((await mapState(page))!.requested).toEqual(["hazard-risk.pmtiles", "transmission.pmtiles", "water-stress.pmtiles"]);
});

test("the lines stay over the shading in whichever order they are turned on", async ({ page }) => {
  await page.goto("/");
  await openMapLayers(page);
  await toggle(page, "Transmission lines (345 kV+)").check();
  await toggle(page, "Hazard risk (FEMA)").check();
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: true, lines: true });
  const order = () =>
    page.evaluate(() => {
      const m = (document.querySelector('[aria-label="Map of data centers"]') as unknown as {
        maplibreMap: { getStyle: () => { layers: { id: string }[] } };
      }).maplibreMap;
      const ids = m.getStyle().layers.map((l) => l.id);
      return ["context-hazard", "context-water", "context-transmission", "data-center-rings", "data-centers"].map((id) => ids.indexOf(id));
    });
  const [hazard, , lines, rings, pins] = await order();
  expect(hazard).toBeLessThan(lines);
  expect(lines).toBeLessThan(rings);
  expect(rings).toBeLessThan(pins);
  // Swapping the shading keeps it under the lines too.
  await toggle(page, "Water stress (WRI)").check();
  await expect.poll(() => mapState(page)).toMatchObject({ water: true, lines: true });
  const [, water, lines2] = await order();
  expect(water).toBeLessThan(lines2);
});

test("a pin tap still opens the site while an area layer and the lines are on", async ({ page, isMobile }) => {
  await page.goto("/");
  await openMapLayers(page);
  await toggle(page, "Hazard risk (FEMA)").check();
  await toggle(page, "Transmission lines (345 kV+)").check();
  await page.keyboard.press("Escape");
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: true, lines: true });

  const pin = await showSite(page, SITE);
  if (isMobile) await pin.tap();
  else await pin.click();
  const preview = page.getByTestId("pin-preview");
  await expect(preview).toBeVisible();
  await expect(page.getByTestId("context-popup")).toHaveCount(0);
  await preview.getByRole("button", { name: `Details about ${SITE.name}` }).click();
  await expect(page.getByRole("dialog", { name: SITE.name })).toBeVisible();
});

test("a tap on the hazard layer away from any pin shows only the class and the county", async ({ page, isMobile }) => {
  await page.goto("/");
  await openMapLayers(page);
  await toggle(page, "Hazard risk (FEMA)").check();
  await page.keyboard.press("Escape");
  await expect.poll(() => mapState(page)).toMatchObject({ hazard: true });
  // Central Kansas: few sites, one county per tap.
  await page.evaluate(() => {
    const m = (document.querySelector('[aria-label="Map of data centers"]') as unknown as { maplibreMap: { jumpTo: (o: object) => void } }).maplibreMap;
    m.jumpTo({ center: [-99.3, 38.6], zoom: 7 });
  });
  await page.waitForFunction(() => {
    const m = (document.querySelector('[aria-label="Map of data centers"]') as unknown as {
      maplibreMap: { queryRenderedFeatures: (o: object) => unknown[]; loaded: () => boolean };
    }).maplibreMap;
    return m.loaded() && m.queryRenderedFeatures({ layers: ["context-hazard"] }).length > 0;
  });
  const box = (await page.locator('[aria-label="Map of data centers"]').boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (isMobile) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  const popup = page.getByTestId("context-popup");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText(/, KS$/);
  // The class, then what it means for someone living there.
  await expect(popup).toContainText(/natural hazard risk in the US/);
  await expect(popup).not.toContainText(/\d/);
});

test("a layer left on comes back after a reload, with its legend and its credit, and the credit clears the controls", async ({ page }) => {
  await page.goto("/");
  await openMapLayers(page);
  await toggle(page, "Water stress (WRI)").check();
  await toggle(page, "Transmission lines (345 kV+)").check();
  await page.reload();
  await expect.poll(() => mapState(page)).toMatchObject({ water: true, lines: true });

  const credit = page.getByTestId("layer-credit");
  await expect(credit).toHaveText("WRI Aqueduct 4.0 (CC BY 4.0) · HIFLD lines, Feb 2025 snapshot");
  // Measured, not looked at: the credit stays inside the viewport and off the base credit and the zoom buttons.
  const box = (await credit.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  const base = (await page.getByRole("link", { name: /How Close · © OpenStreetMap/ }).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(base.y + 1);
  for (const name of ["Zoom in", "Zoom out", "Map layers"]) {
    const control = (await page.getByRole("button", { name }).first().boundingBox())!;
    const overlaps = box.x < control.x + control.width && control.x < box.x + box.width && box.y < control.y + control.height && control.y < box.y + box.height;
    expect(overlaps, name).toBe(false);
  }

  // The legend comes back on the map with the layer; it sits above the credit and stays clear of the controls.
  const legend = page.getByTestId("map-legend");
  await expect(legend).toBeVisible();
  const key = (await legend.boundingBox())!;
  expect(key.y + key.height).toBeLessThanOrEqual(box.y + 1);
  for (const name of ["Zoom in", "Zoom out", "Map layers"]) {
    const control = (await page.getByRole("button", { name }).first().boundingBox())!;
    const overlaps = key.x < control.x + control.width && control.x < key.x + key.width && key.y < control.y + control.height && control.y < key.y + key.height;
    expect(overlaps, name).toBe(false);
  }
  await openMapLayers(page);
  await expect(toggle(page, "Water stress (WRI)")).toBeChecked();
});
