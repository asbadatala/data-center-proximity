import { expect, test } from "@playwright/test";

test("the news board lists sources, filters by topic, and updates the URL", async ({ page }) => {
  await page.goto("/news");
  await expect(page.getByRole("heading", { name: "News and research" })).toBeVisible();
  await expect(page.getByText("upsides and downsides of living near data centers")).toBeVisible();
  const articles = page.getByRole("article");
  await expect(articles.first()).toBeVisible();
  const allCount = await articles.count();

  const filters = page.getByRole("navigation", { name: "Filter by topic" });
  await filters.getByRole("link", { name: "Noise" }).click();
  await expect(page).toHaveURL(/\/news\?topic=noise$/);
  await expect(articles.first()).toBeVisible();
  expect(await articles.count()).toBeGreaterThan(0);
  expect(await articles.count()).toBeLessThan(allCount);
  await expect(page.getByRole("link", { name: "2024 United States Data Center Energy Usage Report" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Data Centers in Virginia" })).toBeVisible();

  await filters.getByRole("link", { name: "Noise" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/news$/);
  expect(await articles.count()).toBe(allCount);
});

test("settings opens the news board", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("link", { name: "News and research" }).click();
  await expect(page.getByRole("heading", { name: "News and research" })).toBeVisible();
});
