import { expect, type Page } from "@playwright/test";

const panel = (page: Page) => page.locator("[popover][aria-label='Map layers']");

export async function openMapLayers(page: Page) {
  const sheet = panel(page);
  const open = await sheet.evaluate((el) => el.matches(":popover-open")).catch(() => false);
  if (!open) await page.getByRole("button", { name: "Map layers" }).click();
  await expect(sheet).toBeVisible();
}

export async function closeMapLayers(page: Page) {
  const sheet = panel(page);
  const open = await sheet.evaluate((el) => el.matches(":popover-open")).catch(() => false);
  if (open) await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
}
