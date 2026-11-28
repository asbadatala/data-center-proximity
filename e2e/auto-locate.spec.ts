import { expect, test, type Page } from "@playwright/test";

const LEESBURG = { latitude: 39.1135, longitude: -77.564 };

/** The Permissions API says no, so an automatic try never calls getCurrentPosition. */
async function denyGeolocation(page: Page) {
  await page.addInitScript(() => {
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (desc) => {
      if ((desc as { name?: string }).name === "geolocation") {
        return Promise.resolve({
          state: "denied",
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent() {
            return false;
          },
        } as unknown as PermissionStatus);
      }
      return query(desc);
    };
  });
}

test.describe("auto-locate", () => {
  test.use({ geolocation: LEESBURG, permissions: ["geolocation"] });

  test("locates on open, presses the button, and shows its tooltip", async ({ page }) => {
    await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
    await page.route("**/api/geocode**", (route) =>
      route.fulfill({
        json: {
          status: "ok",
          address: "1 Harrison St SE, Leesburg, VA",
          lat: 39.113,
          lon: -77.564,
          countyFips: null,
          countyName: null,
        },
      }),
    );
    await page.goto("/");

    await expect(page.getByRole("dialog", { name: "How Close" })).toHaveCount(0);
    const button = page.getByRole("button", { name: "Use my location" });
    await expect(page.locator("#result-heading")).toHaveText("Your location");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveClass(/(?:^|\s)bg-neutral-100(?:\s|$)/);
    await expect(button).toHaveClass(/(?:^|\s)dark:bg-neutral-800(?:\s|$)/);
    await expect(button).not.toHaveClass(/bg-blue-700|dark:bg-blue-300/);

    await button.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Use my location");

    await page.getByLabel("US street address").fill("1 Harrison St SE, Leesburg, VA");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.locator("#result-heading")).toHaveText("1 Harrison St SE, Leesburg, VA");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).not.toHaveClass(/(?:^|\s)bg-neutral-100(?:\s|$)/);

    await page.getByRole("button", { name: "Use my location" }).click();
    await expect(page.locator("#result-heading")).toHaveText("Your location");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveClass(/(?:^|\s)bg-neutral-100(?:\s|$)/);

    await page.getByRole("button", { name: "Clear result" }).click();
    await expect(page.locator("#result-heading")).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).not.toHaveClass(/(?:^|\s)bg-neutral-100(?:\s|$)/);
  });
});

test.describe("shared place", () => {
  test.use({ geolocation: LEESBURG, permissions: ["geolocation"] });

  test("does not replace a shared place with the device", async ({ page }) => {
    await page.goto("/?q=1600+Pennsylvania+Ave+NW&lat=38.8977&lon=-77.0365");
    await expect(page.getByRole("dialog", { name: "How Close" })).toHaveCount(0);
    await expect(page.locator("#result-heading")).toHaveText("1600 Pennsylvania Ave NW");
    await expect(page.getByRole("button", { name: "Use my location" })).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/q=1600\+Pennsylvania\+Ave\+NW&lat=38\.8977&lon=-77\.0365$/);
  });
});

test("a denied permission keeps the default map and stays quiet", async ({ page }) => {
  await denyGeolocation(page);
  await page.goto("/");
  const button = page.getByRole("button", { name: "Use my location" });
  await expect(page.getByRole("dialog", { name: "How Close" })).toHaveCount(0);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#result-heading")).toHaveCount(0);
  await expect(page.getByText("Location access is turned off for this site.")).toHaveCount(0);
  await expect(page.getByText("Finding your location")).toHaveCount(0);
});
