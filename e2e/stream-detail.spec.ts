import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { StreamProperties } from "@/lib/environment";

const streams = JSON.parse(
  readFileSync(path.join(__dirname, "..", "public", "data", "impaired-streams.geojson"), "utf8"),
) as GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties>;

// South Fork Broad Run: Virginia's 2026 assessment (awaiting EPA approval) beside its EPA-approved 2024 one.
const SFBR_ID = "VAN-A09R_SOR01A04";
const DUTCHMAN_ID = "VAN-A01R_DUT01A06";
// Served in place of the shipped file, so these tests don't change when a refresh updates the real assessments.
const SAMPLE = readFileSync(path.join(__dirname, "..", "tests", "fixtures", "attains-rest", "stream-assessments-sample.json"), "utf8");
const SIDECAR = "**/data/stream-assessments.json";

type MapLike = {
  jumpTo: (o: object) => void;
  project: (p: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (p: [number, number], o: object) => unknown[];
};
type MapContainer = HTMLElement & { maplibreMap?: MapLike };
const MAP = '[aria-label="Map of data centers"]';

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(SIDECAR, (route) => route.fulfill({ contentType: "application/json", body: SAMPLE }));
  await page.goto("/");
  await page.getByRole("checkbox", { name: "Impaired streams" }).check();
});

/** Centers the map on the stream and taps it. */
async function tapStream(page: Page, id: string) {
  const line = streams.features.find((f) => f.properties.id === id)!.geometry.coordinates[0];
  const [lon, lat] = line[Math.floor(line.length / 2)];
  await expect
    .poll(() => page.evaluate((sel) => Boolean(document.querySelector<MapContainer>(sel)?.maplibreMap), MAP))
    .toBe(true);
  const point = await page.evaluate(
    ({ sel, lon, lat }) => {
      const el = document.querySelector<MapContainer>(sel)!;
      el.maplibreMap!.jumpTo({ center: [lon, lat], zoom: 14 });
      const box = el.getBoundingClientRect();
      const p = el.maplibreMap!.project([lon, lat]);
      return { x: box.left + p.x, y: box.top + p.y, local: [p.x, p.y] as [number, number] };
    },
    { sel: MAP, lon, lat },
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
}

test("the popup stays short: name, headline, approval tag and a Read more button", async ({ page }) => {
  await tapStream(page, SFBR_ID);
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByText("South Fork Broad Run", { exact: true })).toBeVisible();
  await expect(popup.getByText("Not safe for swimming (E. coli) · Aquatic life impaired")).toBeVisible();
  await expect(popup.getByText("Awaiting EPA approval")).toBeVisible();
  await expect(popup.getByRole("button", { name: "Read more" })).toBeVisible();
  await expect(popup).not.toContainText(/Causes:|fish consumption/i);
});

test("Read more opens the comparison of the 2026 and 2024 assessments, and Escape closes it", async ({ page }) => {
  await tapStream(page, SFBR_ID);
  const readMore = page.getByRole("button", { name: "Read more" });
  await readMore.click();

  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Awaiting EPA approval", { exact: true })).toBeVisible();

  // Uses, newest cycle beside the approved one.
  const table = dialog.getByRole("table");
  await expect(table.getByRole("columnheader", { name: /2026\s*Awaiting EPA/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /2024\s*EPA-approved/ })).toBeVisible();
  const fish = table.getByRole("row", { name: /Eating fish from here/ });
  await expect(fish).toContainText("Changed since 2024");
  await expect(fish.getByRole("cell").nth(0)).toHaveText("Not enough data");
  await expect(fish.getByRole("cell").nth(1)).toHaveText("Meets standards");
  const swimming = table.getByRole("row", { name: /Swimming and recreation/ });
  await expect(swimming).not.toContainText("Changed since");
  await expect(swimming.getByRole("cell").nth(0)).toHaveText("Impaired");
  await expect(swimming.getByRole("cell").nth(1)).toHaveText("Impaired");
  await expect(dialog.getByText("1 use changed between the two assessments.")).toBeVisible();

  await expect(dialog.getByText("E. coli bacteria")).toBeVisible();
  await expect(dialog.getByText(/Stream insect \(benthic\) community is unhealthy/)).toBeVisible();
  await expect(dialog.getByText(/On the impaired list since 2014/).first()).toBeVisible();
  await expect(dialog.getByText("No cleanup plan (TMDL) yet")).toBeVisible();
  await expect(dialog.getByText("Virginia scheduled one for 2026")).toBeVisible();
  await expect(dialog.getByText("High priority")).toBeVisible();
  await expect(dialog.getByText("Unknown", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Oct 17, 2025")).toBeVisible();
  await expect(dialog.getByText("Nov 2, 2023")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /2026 \(awaiting EPA approval\)/ })).toHaveAttribute(
    "href",
    `https://mywaterway.epa.gov/waterbody-report/21VASWCB/${SFBR_ID}/2026`,
  );
  await expect(dialog.getByRole("link", { name: /2024 \(EPA-approved\)/ })).toHaveAttribute(
    "href",
    `https://mywaterway.epa.gov/waterbody-report/21VASWCB/${SFBR_ID}/2024`,
  );
  await expect(dialog).not.toContainText(/miles long|stream length/i);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(readMore).toBeFocused();
});

test("focus stays inside the open dialog", async ({ page }) => {
  await tapStream(page, SFBR_ID);
  await page.getByRole("button", { name: "Read more" }).click();
  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog")))).toBe(true);
  }
});

test("the close button and a tap outside the dialog close it", async ({ page, isMobile }) => {
  await tapStream(page, SFBR_ID);
  await page.getByRole("button", { name: "Read more" }).click();
  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Read more" }).click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(isMobile ? 195 : 40, 30);
  await expect(dialog).toBeHidden();
});

test("it is a bottom sheet on a phone and a centered modal on desktop", async ({ page, isMobile }) => {
  await tapStream(page, SFBR_ID);
  await page.getByRole("button", { name: "Read more" }).click();
  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(500);
  const box = (await dialog.boundingBox())!;
  const view = page.viewportSize()!;
  if (isMobile) {
    expect(Math.round(box.y + box.height)).toBe(view.height);
    expect(box.width).toBe(view.width);
  } else {
    expect(box.y + box.height).toBeLessThan(view.height);
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
  }
});

test("without the newest assessment a stream keeps the map service popup and has no Read more", async ({ page }) => {
  await page.unroute(SIDECAR);
  await page.route(SIDECAR, (route) => route.fulfill({ status: 404 }));
  await page.reload();
  await page.getByRole("checkbox", { name: "Impaired streams" }).check();
  await tapStream(page, DUTCHMAN_ID);
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByText("Dutchman Creek", { exact: true })).toBeVisible();
  await expect(popup.getByRole("link", { name: "EPA waterbody report" })).toBeVisible();
  await expect(popup.getByRole("button", { name: "Read more" })).toHaveCount(0);
});
