import { expect, test, type Page } from "@playwright/test";

const isDarkPage = (page: Page) => page.evaluate(() => document.documentElement.classList.contains("dark"));
const mapStyleIsDark = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector(".maplibregl-map") as (HTMLElement & { maplibreMap: import("maplibre-gl").Map }) | null;
    const map = el?.maplibreMap;
    if (!map?.isStyleLoaded()) return null;
    const raw = map.getPaintProperty("background", "background-color");
    const s = typeof raw === "string" ? raw : "";
    const hex = s.match(/^#([0-9a-f]{6})$/i);
    let channels: number[] | null = null;
    if (hex) {
      const n = parseInt(hex[1], 16);
      channels = [n >> 16, (n >> 8) & 255, n & 255];
    } else {
      const rgb = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
      if (rgb) channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    }
    if (channels) return channels.reduce((sum, c) => sum + c, 0) / 3 < 80;
    const hsl = s.match(/hsla?\(\s*[\d.]+[,\s]+[\d.]+%?[,\s]+([\d.]+)%/);
    if (hsl) return Number(hsl[1]) < 40;
    return null;
  });
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
// null means the style is still loading. Other map tests allow 20s for that.
const expectMapDark = (page: Page, dark: boolean) => expect.poll(() => mapStyleIsDark(page), { timeout: 20_000 }).toBe(dark);

async function pick(page: Page, label: "System" | "Light" | "Dark") {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("radio", { name: label }).check();
  await page.keyboard.press("Escape");
}

test("a first visit stays light when the OS is dark, and System still follows it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  expect(await isDarkPage(page)).toBe(false);
  await expectMapDark(page, false);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  await page.keyboard.press("Escape");
  // Nothing is saved, so a later OS change does not restyle the page.
  await page.emulateMedia({ colorScheme: "light" });
  expect(await isDarkPage(page)).toBe(false);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await isDarkPage(page)).toBe(false);

  await pick(page, "System");
  await expect.poll(() => isDarkPage(page)).toBe(true);
  await expectMapDark(page, true);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => isDarkPage(page)).toBe(false);
  await expectMapDark(page, false);
});

test("picking Dark darkens the page and map, survives a reload, and beats a light OS", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expectMapDark(page, false);
  await pick(page, "Dark");
  await expect.poll(() => isDarkPage(page)).toBe(true);
  expect(await bodyBg(page)).toBe("rgb(28, 22, 18)");
  await expectMapDark(page, true);

  await page.reload();
  expect(await isDarkPage(page)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");
  await expectMapDark(page, true);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("picking Light beats a dark OS, and System goes back to following it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await pick(page, "Light");
  await expect.poll(() => isDarkPage(page)).toBe(false);
  await expectMapDark(page, false);
  await pick(page, "System");
  await expect.poll(() => isDarkPage(page)).toBe(true);
});
