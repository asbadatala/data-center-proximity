import { expect, test, type Page } from "@playwright/test";

const LEESBURG = { latitude: 39.1135, longitude: -77.564 };

test.use({ storageState: { cookies: [], origins: [] } });

async function promptGeolocation(page: Page) {
  await page.addInitScript(() => {
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (desc) => {
      if ((desc as { name?: string }).name === "geolocation") {
        return Promise.resolve({
          state: "prompt",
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

async function recordLocate(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { geoCalls: number }).geoCalls = 0;
    Object.defineProperty(Geolocation.prototype, "getCurrentPosition", {
      configurable: true,
      value(ok: PositionCallback) {
        (window as unknown as { geoCalls: number }).geoCalls += 1;
        setTimeout(() => {
          ok({
            coords: { latitude: 39.1135, longitude: -77.564, accuracy: 20 },
            timestamp: Date.now(),
          } as GeolocationPosition);
        }, 0);
      },
    });
  });
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { geoCalls: number }).geoCalls);
const welcome = (page: Page) => page.getByRole("dialog", { name: "Welcome to How Close" });
const address = (page: Page) => page.getByLabel("US street address");

async function expectFocusOutline(locator: ReturnType<Page["getByRole"]>) {
  await expect(locator).toBeFocused();
  const outline = await locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThan(0);
}

async function expectWelcomeDoesNotOpen(page: Page) {
  const appeared = await welcome(page)
    .waitFor({ state: "visible", timeout: 1_000 })
    .then(() => true)
    .catch(() => false);
  expect(appeared).toBe(false);
}

test.describe("welcome choice", () => {
  test.use({ permissions: [], geolocation: undefined });

  test("Find data centers near me asks for location, then shows again on the next visit", async ({ page }) => {
    await promptGeolocation(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await recordLocate(page);
    await page.goto("/");
    const dialog = welcome(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("hover or tap a dot for a summary", { exact: false })).toBeVisible();
    await expect(dialog).toBeFocused();
    const find = dialog.getByRole("button", { name: "Find data centers near me" });
    const explore = dialog.getByRole("button", { name: "Let me explore first" });
    expect(await find.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
    expect(await dialog.getByRole("heading").evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
    expect(await calls(page)).toBe(0);

    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expectFocusOutline(find);
    await page.keyboard.press("Tab");
    await expectFocusOutline(explore);

    await page.setViewportSize({ width: 1280, height: 800 });
    expect(await dialog.getByRole("heading").evaluate((el) => getComputedStyle(el).fontSize)).toBe("18px");
    await page.setViewportSize({ width: 390, height: 844 });

    await find.click();
    await expect(page.locator("#address")).toBeFocused();
    await expect(page.locator("#result-heading")).toHaveText("Your location");
    expect(await calls(page)).toBeGreaterThan(0);

    await page.goto("/");
    await expect(welcome(page)).toBeVisible();
    await expect(page.locator("#result-heading")).toHaveCount(0);
    expect(await calls(page)).toBe(0);
  });

  test("Let me explore first, Close, and Escape return focus; each new load shows the modal again", async ({ page }) => {
    await promptGeolocation(page);
    await page.setViewportSize({ width: 320, height: 700 });
    await recordLocate(page);
    await page.goto("/");
    const dialog = welcome(page);
    await expect(dialog).toBeVisible();
    const find = dialog.getByRole("button", { name: "Find data centers near me" });
    const explore = dialog.getByRole("button", { name: "Let me explore first" });
    const close = dialog.getByRole("button", { name: "Close" });
    expect((await find.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await explore.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await explore.click();
    await expect(dialog).toHaveCount(0);
    await expect(address(page)).toBeFocused();
    await expect(page.locator("#result-heading")).toHaveCount(0);
    expect(await calls(page)).toBe(0);

    await page.reload();
    await expect(welcome(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(welcome(page)).toHaveCount(0);
    await expect(address(page)).toBeFocused();
    expect(await calls(page)).toBe(0);

    await page.reload();
    await welcome(page).getByRole("button", { name: "Close" }).click();
    await expect(welcome(page)).toHaveCount(0);
    await expect(address(page)).toBeFocused();
    expect(await calls(page)).toBe(0);

    await page.reload();
    await expect(welcome(page)).toBeVisible();
    expect(await calls(page)).toBe(0);
  });
});

test.describe("already granted", () => {
  test.use({ geolocation: LEESBURG, permissions: ["geolocation"] });

  test("locates quietly and skips the welcome modal", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#result-heading")).toHaveText("Your location");
    await expect(welcome(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Use my location" })).toHaveAttribute("aria-pressed", "true");
  });
});

test("a blocked first visit skips the welcome modal, and Use my location explains", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { geoCalls: number }).geoCalls = 0;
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
    Object.defineProperty(Geolocation.prototype, "getCurrentPosition", {
      configurable: true,
      value(_ok: PositionCallback, fail?: PositionErrorCallback | null) {
        (window as unknown as { geoCalls: number }).geoCalls += 1;
        setTimeout(() => fail?.({ code: 1 } as GeolocationPositionError), 0);
      },
    });
  });
  await page.goto("/");
  await expectWelcomeDoesNotOpen(page);
  await expect(page.locator("#result-heading")).toHaveCount(0);
  expect(await calls(page)).toBe(0);
  await expect(page.getByText("Location access is turned off for this site.")).toHaveCount(0);

  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(page.getByRole("status")).toHaveText("Location access is turned off for this site.");
  await expect(welcome(page)).toHaveCount(0);
  expect(await calls(page)).toBe(1);
});

test("a shared link skips the welcome modal", async ({ page }) => {
  await promptGeolocation(page);
  await recordLocate(page);
  await page.goto("/?q=1600+Pennsylvania+Ave+NW&lat=38.8977&lon=-77.0365");
  await expect(page.locator("#result-heading")).toHaveText("1600 Pennsylvania Ave NW");
  await expect(welcome(page)).toHaveCount(0);
  expect(await calls(page)).toBe(0);
});