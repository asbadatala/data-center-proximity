import { expect, type Page } from "@playwright/test";
import type { Snap } from "@/lib/sheet";

export const sheet = (page: Page) => page.locator("aside[data-snap]");
export const sheetHandle = (page: Page) => page.getByRole("button", { name: /^(Expand|Collapse) panel$/ });

/** Taps the handle until the mobile sheet reaches `snap`; does nothing where there is no handle (desktop). */
export async function tapToSnap(page: Page, snap: Snap) {
  if (!(await sheetHandle(page).isVisible())) return;
  for (let i = 0; i < 3 && (await sheet(page).getAttribute("data-snap")) !== snap; i++) await sheetHandle(page).click();
  await expect(sheet(page)).toHaveAttribute("data-snap", snap);
}

/** Current rendered sheet height once its transition settles. */
export async function settledSheetHeight(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(async () => {
      const h = (await sheet(page).boundingBox())!.height;
      const same = Math.abs(h - last) < 1;
      last = h;
      return same;
    })
    .toBe(true);
  return last;
}
