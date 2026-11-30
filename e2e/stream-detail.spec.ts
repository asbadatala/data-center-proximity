import { expect, test } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { closeMapLayers, openMapLayers } from "./layers-menu";
import { showSite } from "./sites";
import { VIRGINIA, find, mockStreamApi, showStream, tapStream, waterbody } from "./stream-mocks";

// South Fork Broad Run: Virginia's 2026 assessment (awaiting EPA approval) beside its EPA-approved 2024 one.
const SFBR = find(VIRGINIA, "VAN-A09R_SOR01A04");
const SFBR_ID = SFBR.properties.id;

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await mockStreamApi(page);
  await page.goto("/");
  await openMapLayers(page);
  await page.getByRole("checkbox", { name: "Impaired waters" }).check();
  await closeMapLayers(page);
});

test("the first paint after a stream click is the compact popup", async ({ page }) => {
  // Sample every frame from before the click. The first popup text is the first paint, not the settled one.
  await page.evaluate(() => {
    const paints: string[] = [];
    (window as unknown as { __streamPaints: string[] }).__streamPaints = paints;
    const tick = () => {
      const popup = document.querySelector("[data-testid=stream-popup]");
      const dialog = document.querySelector("[data-testid=stream-detail]");
      const text = `${popup?.textContent ?? ""} ${dialog?.textContent ?? ""}`.replace(/\s+/g, " ").trim();
      if (text && paints.at(-1) !== text) paints.push(text);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await tapStream(page, SFBR);

  await expect.poll(() => page.evaluate(() => (window as unknown as { __streamPaints: string[] }).__streamPaints[0] ?? "")).toMatch(/Loading details/);
  const paints = await page.evaluate(() => (window as unknown as { __streamPaints: string[] }).__streamPaints);
  expect(paints[0]).toMatch(/South Fork Broad Run/);
  expect(paints[0]).not.toMatch(/Details|Causes:|EPA waterbody report|What the water is used for|When it was assessed/);
  await expect(page.getByRole("button", { name: "Details about South Fork Broad Run", exact: true })).toBeVisible();
  const settled = await page.evaluate(() => (window as unknown as { __streamPaints: string[] }).__streamPaints);
  expect(settled.some((text) => /Causes:|EPA waterbody report|What the water is used for|When it was assessed/.test(text))).toBe(false);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the popup stays short: name, headline, approval tag and a Read more button", async ({ page }) => {
  await tapStream(page, SFBR);
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByText("South Fork Broad Run", { exact: true })).toBeVisible();
  await expect(popup.getByText(`Segment ${SFBR_ID}`)).toBeVisible();
  // One problem per line, so a glance shows how many there are.
  const problems = popup.getByRole("list", { name: "Problems" }).getByRole("listitem");
  await expect(problems).toHaveText(["Not safe for swimming (E. coli)", "Aquatic life impaired"]);
  await expect(popup).not.toContainText("from the address you searched");
  const chip = popup.getByText("Awaiting EPA approval");
  const readMore = popup.getByRole("button", { name: "Details about South Fork Broad Run", exact: true });
  await expect(chip).toBeVisible();
  await expect(readMore).toBeVisible();
  const chipBox = (await chip.boundingBox())!;
  const readMoreBox = (await readMore.boundingBox())!;
  expect(readMoreBox.y).toBeGreaterThanOrEqual(chipBox.y + chipBox.height - 1);
  expect(Math.abs(readMoreBox.x - chipBox.x)).toBeLessThan(4);
  await expect(popup).not.toContainText(/Causes:|fish consumption/i);
});

test("Read more opens the comparison of the 2026 and 2024 assessments, and Escape closes it", async ({ page }) => {
  await tapStream(page, SFBR);
  const popup = page.getByTestId("stream-popup");
  const readMore = popup.getByRole("button", { name: "Details about South Fork Broad Run", exact: true });
  await readMore.click();

  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await expect(dialog).toBeVisible();
  await expect(popup).toBeHidden();
  await expect(dialog.getByText(`Segment ${SFBR_ID}`)).toBeVisible();
  // The table's column headers carry the approval status; the dialog doesn't repeat it as a chip or a paragraph.
  await expect(dialog.getByText("Awaiting EPA approval", { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(/hasn't approved it yet/)).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: /What the water is used for/ })).toHaveCount(0);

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
  await expect(dialog.getByText(/use changed between the two assessments/)).toHaveCount(0);
  await expect(dialog.getByText(/^EPA category/)).toHaveCount(0);

  await expect(dialog.getByText("E. coli bacteria")).toBeVisible();
  await expect(dialog.getByText(/Stream insect \(benthic\) community is unhealthy/)).toBeVisible();
  await expect(dialog.getByText(/On the impaired list since 2014/).first()).toBeVisible();
  await expect(dialog.getByText("No cleanup plan (TMDL) yet")).toBeVisible();
  await expect(dialog.getByText("The state scheduled one for 2026")).toBeVisible();
  await expect(dialog.getByText("High priority")).toBeVisible();
  await expect(dialog.getByText("Unknown", { exact: true })).toBeVisible();
  // Sources follow the causes they explain, and the cleanup plan comes after both.
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["What is causing it", "Likely sources", "Cleanup plan (TMDL)", "EPA reports"]);
  const tmdlNote = dialog.getByText("A TMDL is the plan that limits how much pollution a stream can take in.");
  await expect(tmdlNote).toBeHidden();
  await dialog.getByRole("button", { name: "What is a TMDL?" }).click();
  await expect(tmdlNote).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tmdlNote).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "When it was assessed" })).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: /How's My Waterway report, 2026 \(awaiting EPA approval\)\s+assessed Oct 17, 2025/ })).toHaveAttribute(
    "href",
    `https://mywaterway.epa.gov/waterbody-report/21VASWCB/${SFBR_ID}/2026`,
  );
  await expect(dialog.getByRole("link", { name: /How's My Waterway report, 2024 \(EPA-approved\)\s+assessed Nov 2, 2023/ })).toHaveAttribute(
    "href",
    `https://mywaterway.epa.gov/waterbody-report/21VASWCB/${SFBR_ID}/2024`,
  );
  await expect(dialog).not.toContainText(/miles long|stream length/i);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(popup).toBeVisible();
  await expect(readMore).toBeFocused();
});

test("focus stays inside the open dialog", async ({ page }) => {
  await tapStream(page, SFBR);
  await page.getByRole("button", { name: "Details about South Fork Broad Run", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog")))).toBe(true);
  }
});

test("the close button and a tap outside the dialog close it", async ({ page, isMobile }) => {
  await tapStream(page, SFBR);
  await page.getByRole("button", { name: "Details about South Fork Broad Run", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "South Fork Broad Run" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Details about South Fork Broad Run", exact: true }).click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(isMobile ? 195 : 40, 30);
  await expect(dialog).toBeHidden();
});

test("it is a bottom sheet on a phone and a centered modal on desktop", async ({ page, isMobile }) => {
  await tapStream(page, SFBR);
  await page.getByRole("button", { name: "Details about South Fork Broad Run", exact: true }).click();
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

test("a stream click shows the popup immediately, then fills in the details", async ({ page }) => {
  let release: (body: ReturnType<typeof waterbody.rest>) => void = () => {};
  const pending = new Promise<ReturnType<typeof waterbody.rest>>((resolve) => {
    release = resolve;
  });
  await page.unroute("**/api/waterbody?*");
  await page.route("**/api/waterbody?*", async (route) => {
    await route.fulfill({ json: await pending });
  });

  await tapStream(page, SFBR);
  const popup = page.getByTestId("stream-popup");
  await expect(popup).toBeVisible();
  await expect(popup.getByText("South Fork Broad Run", { exact: true })).toBeVisible();
  await expect(popup.getByTestId("stream-popup-loading")).toBeVisible();
  await expect(popup.getByText("Loading details")).toBeAttached();
  await expect(popup.getByRole("button", { name: "Details about South Fork Broad Run", exact: true })).toHaveCount(0);

  release(waterbody.rest(SFBR_ID));
  await expect(popup.getByRole("button", { name: "Details about South Fork Broad Run", exact: true })).toBeVisible();
  await expect(popup.getByTestId("stream-popup-loading")).toHaveCount(0);
});

test("the stream and data center popups share the circular close button and the Details label", async ({ page, isMobile }) => {
  await tapStream(page, SFBR);
  const streamClose = page.locator(".dc-preview [data-popup-close]");
  await expect(streamClose).toHaveCount(1);
  await expect(streamClose).toHaveClass(/rounded-full/);
  await expect(page.getByTestId("stream-popup").getByRole("button", { name: "Details about South Fork Broad Run", exact: true })).toBeVisible();
  await expect(page.locator(".maplibregl-popup-close-button")).toHaveCount(0);
  await streamClose.click();
  await expect(page.getByTestId("stream-popup")).toHaveCount(0);

  const site = (dataCenters as DataCenter[])[0];
  const pin = await showSite(page, site);
  if (isMobile) await pin.tap();
  else await pin.click();
  const preview = page.getByTestId("pin-preview");
  await expect(preview.getByRole("button", { name: `Details about ${site.name}`, exact: true })).toBeVisible();
  const pinClose = page.locator(".dc-preview [data-popup-close]");
  await expect(pinClose).toHaveClass(/rounded-full/);
  await expect(page.locator(".maplibregl-popup-close-button")).toHaveCount(0);
});

test("when EPA has no assessment to compare, the stream keeps its map service popup and has no Read more", async ({ page }) => {
  await page.unroute("**/api/waterbody?*");
  await page.route("**/api/waterbody?*", (route) => route.fulfill({ json: waterbody.unavailable() }));
  await tapStream(page, SFBR);
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByText("South Fork Broad Run", { exact: true })).toBeVisible();
  await expect(popup.getByRole("link", { name: "EPA waterbody report" })).toBeVisible();
  await expect(popup.getByRole("button", { name: "Details about South Fork Broad Run", exact: true })).toHaveCount(0);
});

test("hovering a stream previews it like a pin, and moving away closes the preview", async ({ page, isMobile }) => {
  test.skip(isMobile, "A touch screen has no hover.");
  const { x, y } = await showStream(page, SFBR);
  await page.mouse.move(x, y);
  const popup = page.getByTestId("stream-popup");
  await expect(popup.getByText("South Fork Broad Run", { exact: true })).toBeVisible();

  // Moving across to Details the way a hand does, through the gap and the popup's padding, keeps it open.
  const details = popup.getByRole("button", { name: "Details about South Fork Broad Run", exact: true });
  const target = (await details.boundingBox())!;
  await page.mouse.move(target.x + 10, target.y + target.height / 2, { steps: 25 });
  await page.waitForTimeout(400);
  await expect(popup).toBeVisible();
  await details.click();
  await expect(page.getByTestId("stream-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  // Closing Details hands the popup back to the mouse: it's there to take focus back, then goes when the pointer
  // is elsewhere, the way it did before Details.
  await expect(popup).toBeVisible();
  await page.mouse.move(5, 300, { steps: 10 });
  await expect(popup).toHaveCount(0);

  await page.mouse.move(x, y, { steps: 5 });
  await expect(popup).toBeVisible();

  // Off the line and the popup, the preview closes.
  await page.mouse.move(5, 300);
  await expect(popup).toHaveCount(0);

  // A click is the same preview: like a data center pin's, it closes once the mouse moves away.
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
  await expect(popup).toBeVisible();
  await page.mouse.move(5, 300, { steps: 10 });
  await expect(popup).toHaveCount(0);
});

test("the close buttons have no tooltip", async ({ page }) => {
  await tapStream(page, SFBR);
  await page.locator(".dc-preview [data-popup-close]").hover();
  await page.waitForTimeout(200);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});
