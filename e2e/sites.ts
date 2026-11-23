import { expect, type Page } from "@playwright/test";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The pin for a site: its own, or the one it shares with other sites at the same point. */
export const pinFor = (page: Page, id: string) => page.locator(`[data-pin~="${id}"]`);

/** Opens a site's details from the keyboard, the way a screen reader or keyboard user would. */
export async function openSite(page: Page, site: { id: string; name: string }) {
  const pin = pinFor(page, site.id);
  await pin.focus();
  await page.keyboard.press("Enter");
  if ((await pin.getAttribute("data-pin"))!.includes(" ")) {
    await page.getByRole("button", { name: new RegExp(`^Read more about ${escape(site.name)}$`) }).click();
  }
  const dialog = page.getByRole("dialog", { name: site.name });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function mockGeocode(page: Page, home: { lat: number; lon: number }, address = "1 HARRISON ST SE, LEESBURG, VA, 20175") {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address, ...home, countyFips: "51107", countyName: "Loudoun County", inCoverage: true } }),
  );
}

export async function search(page: Page, text = "1 Harrison St SE, Leesburg, VA") {
  await page.getByLabel("Northern Virginia address").fill(text);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("to the nearest data center", { exact: true })).toBeVisible();
}
