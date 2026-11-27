import { expect, test } from "@playwright/test";

const answer = {
  status: "ok",
  summary: "The nearest listed site is about 2 miles away and is operating. A second site sits farther out.",
  takeaways: ["The closest site is operating.", "One pin is a city or county center.", "No current air reading was included."],
  basedOn: ["Sue Data Centers registry"],
  missing: ["A current AirNow reading is not configured."],
  approximateNote: "A rough distance is to the listed point.",
};

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        address: "1 HARRISON ST SE, LEESBURG, VA, 20175",
        lat: 39.1135,
        lon: -77.564,
        countyFips: "51107",
        countyName: "Loudoun County",
      },
    }),
  );
  await page.route("**/api/meaning", (route) => route.fulfill({ json: answer }));
});

test("the result card explains the location from the recorded facts", async ({ page, isMobile }) => {
  const viewport = page.viewportSize();
  expect(viewport).toEqual(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });

  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Ask the map" })).toHaveCount(0);
  await page.getByLabel("US street address").fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();

  const button = page.getByRole("button", { name: "What does this mean for me?" });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByText(answer.summary)).toBeVisible();
  await expect(page.getByText("The closest site is operating.")).toBeVisible();
  await expect(page.getByText("Based on Sue Data Centers registry.")).toBeVisible();
  await expect(page.getByText(/Not in this summary: A current AirNow reading/)).toBeVisible();
  await expect(page.getByText(answer.approximateNote)).toBeVisible();
});
