import { expect, test } from "@playwright/test";

const content = (page: import("@playwright/test").Page, selector: string) => page.locator(selector).first().getAttribute("content");

test("the home page carries the site's link preview", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("How Close");
  expect(new URL((await content(page, 'meta[property="og:image"]'))!).pathname).toBe("/og/site");
  expect(await content(page, 'meta[name="twitter:card"]')).toBe("summary_large_image");
  expect(await content(page, 'meta[property="og:title"]')).toBe("How Close: how far is a US home from a data center?");
  expect(await content(page, 'meta[property="og:site_name"]')).toBe("How Close");
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe("https://howclose.vercel.app");
});

test("a sub-page title names the page and the site", async ({ page }) => {
  await page.goto("/methodology");
  await expect(page).toHaveTitle("Methodology and sources · How Close");
});

test("a shared result's link preview names its address and points at its own image", async ({ page }) => {
  await page.goto("/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147");
  expect(await content(page, 'meta[property="og:title"]')).toBe("Nearest data center to 20686 Tally Ho Ct, Ashburn, VA 20147");
  const image = new URL((await content(page, 'meta[property="og:image"]'))!);
  expect(image.pathname).toBe("/og/result");
  expect(image.searchParams.get("q")).toBe("20686 Tally Ho Ct, Ashburn, VA 20147");
  expect(await content(page, 'meta[name="twitter:image"]')).toBe(image.href);
  expect(await content(page, 'meta[name="robots"]')).toBe("noindex");
});

test("both preview images are PNGs at the size link previews want", async ({ request }) => {
  for (const path of ["/og/site", "/og/result?q=1+Harrison+St+SE%2C+Leesburg%2C+VA"]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"], path).toBe("image/png");
    const png = await res.body();
    expect(png.readUInt32BE(16), path).toBe(1200);
    expect(png.readUInt32BE(20), path).toBe(630);
  }
});

test("a result image for an address that can't be read falls back to the site image", async ({ request }) => {
  const res = await request.get("/og/result?q=%20");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
});
