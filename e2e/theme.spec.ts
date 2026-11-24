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

async function pick(page: Page, label: "System" | "Light" | "Dark") {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("radio", { name: label }).check();
  await page.keyboard.press("Escape");
}

test("System is the default and follows the emulated color scheme, live", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  expect(await isDarkPage(page)).toBe(false);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => isDarkPage(page)).toBe(true);
  await expect.poll(() => mapStyleIsDark(page)).toBe(true);
});

test("picking Dark darkens the page and map, survives a reload, and beats a light OS", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect.poll(() => mapStyleIsDark(page)).toBe(false);
  await pick(page, "Dark");
  await expect.poll(() => isDarkPage(page)).toBe(true);
  expect(await bodyBg(page)).toBe("rgb(28, 22, 18)");
  await expect.poll(() => mapStyleIsDark(page)).toBe(true);

  await page.reload();
  expect(await isDarkPage(page)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");
  await expect.poll(() => mapStyleIsDark(page)).toBe(true);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("picking Light beats a dark OS, and System goes back to following it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await pick(page, "Light");
  await expect.poll(() => isDarkPage(page)).toBe(false);
  await expect.poll(() => mapStyleIsDark(page)).toBe(false);
  await pick(page, "System");
  await expect.poll(() => isDarkPage(page)).toBe(true);
});
