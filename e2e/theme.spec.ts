import { expect, test, type Page } from "@playwright/test";

const isDarkPage = (page: Page) => page.evaluate(() => document.documentElement.classList.contains("dark"));
const mapStyleIsDark = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector(".maplibregl-map") as (HTMLElement & { maplibreMap: import("maplibre-gl").Map }) | null;
    const map = el?.maplibreMap;
    if (!map?.isStyleLoaded()) return null;
    const [r] = String(map.getPaintProperty("background", "background-color")).match(/\d+/) ?? ["255"];
    return Number(r) < 100;
  });
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function pick(page: Page, label: "System" | "Light" | "Dark") {
  await page.getByRole("button", { name: "About this map" }).click();
  await page.getByRole("radio", { name: label }).check();
  await page.keyboard.press("Escape");
}

test("System is the default and follows the emulated color scheme, live", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  expect(await isDarkPage(page)).toBe(false);
  await page.getByRole("button", { name: "About this map" }).click();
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
  expect(await bodyBg(page)).toBe("rgb(10, 10, 10)");
  await expect.poll(() => mapStyleIsDark(page)).toBe(true);

  await page.reload();
  expect(await isDarkPage(page)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");
  await expect.poll(() => mapStyleIsDark(page)).toBe(true);
  await page.getByRole("button", { name: "About this map" }).click();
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
