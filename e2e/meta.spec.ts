import { expect, test } from "@playwright/test";

test("an unknown path shows the site 404 and links back to the map", async ({ page }) => {
  const response = await page.goto("/this-page-is-not-on-the-map");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Page not found · How Close");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: /Back to the map/ }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
});

test("robots, sitemap, and icons are published", async ({ page }) => {
  const robots = await page.request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const robotsText = await robots.text();
  expect(robotsText).toContain("Allow: /");
  expect(robotsText).toContain("Sitemap: https://howclose.vercel.app/sitemap.xml");

  const sitemap = await page.request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const sitemapText = await sitemap.text();
  expect(sitemapText).toContain("https://howclose.vercel.app</loc>");
  expect(sitemapText).toContain("https://howclose.vercel.app/methodology</loc>");

  const manifest = await page.request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const icons = (await manifest.json()).icons as { src: string; sizes?: string; purpose?: string }[];
  expect(icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ src: "/icon-192.png", sizes: "192x192" }),
      expect.objectContaining({ src: "/icon-512.png", sizes: "512x512" }),
      expect.objectContaining({ src: "/icon-maskable-512.png", purpose: "maskable" }),
    ]),
  );

  await page.goto("/");
  const apple = page.locator('link[rel="apple-touch-icon"]');
  await expect(apple).toHaveAttribute("href", /\/apple-icon\.png/);
  await expect(apple).toHaveAttribute("sizes", "180x180");
  await expect(page.locator('link[rel="icon"][type="image/x-icon"]')).toHaveAttribute("sizes", "32x32");
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", /\/icon\.svg/);
  const appleHref = await apple.getAttribute("href");
  for (const path of [appleHref!, "/icon-192.png", "/icon-512.png", "/icon-maskable-192.png", "/icon-maskable-512.png"]) {
    const icon = await page.request.get(path);
    expect(icon.status(), path).toBe(200);
    expect(icon.headers()["content-type"], path).toContain("image/png");
  }
});
