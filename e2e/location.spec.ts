import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import { nearest } from "@/lib/geo";

const LEESBURG = { latitude: 39.1135, longitude: -77.564 };
const WASHINGTON_DC = { latitude: 38.9072, longitude: -77.0369 };

/** Records every request URL, so tests can prove the coordinates never leave the browser. */
function recordRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url() + (r.postData() ?? "")));
  return urls;
}

async function useMyLocation(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Use my location" }).click();
}

/** "Your location" stays the result name, on a phone and on a wide screen. */
async function expectLocationLabel(page: Page) {
  const heading = page.locator("#result-heading");
  await expect(heading).toHaveText("Your location");
  await expect(heading).toBeVisible();
}

test.describe("inside coverage", () => {
  test.use({ geolocation: LEESBURG, permissions: ["geolocation"] });

  test("the search box keeps its placeholder after using location, and after a reload", async ({ page }) => {
    await useMyLocation(page);
    const heading = page.locator("#result-heading");
    const box = page.getByRole("combobox");
    await expect(heading).toHaveText("Your location");
    await expect(box).toHaveValue("");
    // The link says q=Your location; reloading it must not type that into the box.
    await page.reload();
    await expect(heading).toHaveText("Your location");
    await expect(box).toHaveValue("");
    await expect(box).toHaveAttribute("placeholder", "Search address here");
  });

  test("shows the nearest site to the device location without sending it anywhere", async ({ page }) => {
    const requests = recordRequests(page);
    await useMyLocation(page);
    const [closest] = nearest(LEESBURG.latitude, LEESBURG.longitude, dataCenters as DataCenter[], 1);
    const panel = page.getByRole("region", { name: "Search result" });
    await expectLocationLabel(page);
    const first = panel.getByRole("listitem").first();
    await expect(first).toContainText(closest.site.name);
    await expect(first).toContainText(formatMiles(closest.miles));
    expect(requests.filter((u) => u.includes("/api/geocode"))).toEqual([]);
    expect(requests.filter((u) => /39\.11|77\.56/.test(u))).toEqual([]);
    // A precise fix. A site whose own map point is approximate is a different note, and still shown.
    await expect(page.getByText(/Approximate location \(±/)).toHaveCount(0);
  });

  test("a shared location restores the same distance without geocoding", async ({ page, context }) => {
    await useMyLocation(page);
    await expectLocationLabel(page);
    const read = async (p: Page) => {
      const text = await p.getByRole("region", { name: "Search result" }).innerText();
      // The whole list, in order: every name and distance must come back the same.
      return { miles: text.match(/\d+(?:\.\d+)? mi/)?.[0] ?? "", list: text };
    };
    const first = await read(page);
    expect(first.miles).not.toBe("");
    await expect(page).toHaveURL(/q=Your\+location&lat=39\.1135&lon=-77\.564$/);

    const fresh = await context.newPage();
    const requests = recordRequests(fresh);
    await fresh.goto(page.url());
    await expectLocationLabel(fresh);
    await expect.poll(() => read(fresh)).toEqual(first);
    expect(requests.filter((u) => u.includes("/api/geocode"))).toEqual([]);
  });
});

test.describe("coarse fix", () => {
  test.use({ geolocation: { ...LEESBURG, accuracy: 5000 }, permissions: ["geolocation"] });

  test("says the location is approximate", async ({ page }) => {
    await useMyLocation(page);
    await expectLocationLabel(page);
    await expect(page.getByText("Approximate location (±3.1 mi)", { exact: true })).toBeVisible();
  });
});

type Outcome = number | { latitude: number; longitude: number; accuracy: number };

/** Replaces the browser's geolocation with one that answers each request, after a delay, with the next outcome. */
async function scriptGeolocation(page: Page, outcomes: Outcome[], platform?: string) {
  await page.addInitScript(
    ({ outcomes, platform }) => {
      const calls: PositionOptions[] = [];
      (window as unknown as { geoCalls: PositionOptions[] }).geoCalls = calls;
      if (platform) Object.defineProperty(Navigator.prototype, "platform", { get: () => platform });
      // The page asks for location on its own unless permission is denied. These tests script the click.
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
        value(ok: PositionCallback, fail: PositionErrorCallback, options: PositionOptions) {
          calls.push(options);
          const next = outcomes[calls.length - 1];
          setTimeout(() => {
            if (typeof next === "number") fail({ code: next, message: "" } as GeolocationPositionError);
            else ok({ coords: next, timestamp: Date.now() } as unknown as GeolocationPosition);
          }, 500);
        },
      });
    },
    { outcomes, platform },
  );
}

const geoCalls = (page: Page) => page.evaluate(() => (window as unknown as { geoCalls: PositionOptions[] }).geoCalls);

test.describe("precise fix unavailable", () => {
  test("retries once with low accuracy, staying in one locating state", async ({ page }) => {
    const requests = recordRequests(page);
    await scriptGeolocation(page, [2, { ...LEESBURG, accuracy: 30 }]);
    await page.goto("/");
    await page.getByRole("button", { name: "Use my location" }).evaluate((b: HTMLElement) => {
      b.click();
      b.click();
    });
    const busy = page.getByRole("button", { name: "Finding your location" });
    await expect(busy).toBeDisabled();
    await expect(page.getByRole("status")).toHaveText("Finding your location…");
    // The fallback answers 500ms after it is asked, so poll faster than the default backoff to still catch it busy.
    await expect.poll(() => geoCalls(page).then((c) => c.length), { intervals: [50] }).toBe(2);
    await expect(busy).toBeDisabled();
    await expectLocationLabel(page);
    await expect(page.getByRole("button", { name: "Use my location" })).toBeEnabled();
    const calls = await geoCalls(page);
    expect(calls.map((c) => c.enableHighAccuracy)).toEqual([true, false]);
    expect(calls[1].timeout).toBeGreaterThan(calls[0].timeout!);
    expect(requests.filter((u) => /39\.11|77\.56/.test(u))).toEqual([]);
  });

  test("says when location is unavailable", async ({ page }) => {
    await scriptGeolocation(page, [2, 2]);
    await useMyLocation(page);
    await expect(page.getByRole("status")).toHaveText("Your location is unavailable right now.");
    expect(await geoCalls(page)).toHaveLength(2);
  });

  test("says when the fallback times out", async ({ page }) => {
    await scriptGeolocation(page, [2, 3], "MacIntel");
    await useMyLocation(page);
    await expect(page.getByRole("status")).toHaveText("Finding your location timed out. Try again.");
    expect(await geoCalls(page)).toHaveLength(2);
  });

  test("puts keyboard focus back on Use my location after it fails", async ({ page }) => {
    await scriptGeolocation(page, [2, 2]);
    await page.goto("/");
    const button = page.getByRole("button", { name: "Use my location" });
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toHaveText(/unavailable|couldn't find/);
    await expect(button).toBeFocused();
  });
});

test.describe("outside Northern Virginia", () => {
  test.use({ geolocation: WASHINGTON_DC, permissions: ["geolocation"] });

  test("still shows the nearest site, anywhere in the country", async ({ page }) => {
    await useMyLocation(page);
    const [closest] = nearest(WASHINGTON_DC.latitude, WASHINGTON_DC.longitude, dataCenters as DataCenter[], 1);
    const panel = page.getByRole("region", { name: "Search result" });
    await expectLocationLabel(page);
    const first = panel.getByRole("listitem").first();
    await expect(first).toContainText(closest.site.name);
    await expect(first).toContainText(formatMiles(closest.miles));
    await expect(page.getByText(/outside the area this tool covers/)).toHaveCount(0);
  });
});

test.describe("outside the United States", () => {
  test("does not measure a point in London", async ({ page }) => {
    await scriptGeolocation(page, [{ latitude: 51.5072, longitude: -0.1276, accuracy: 20 }]);
    await useMyLocation(page);
    const panel = page.getByRole("region", { name: "Search result" });
    await expect(panel).toContainText("How Close covers the US only.");
    await expect(panel).not.toContainText("mi");
    await expect(page).toHaveURL(/\/$/);
  });

  test("does not measure a point in the open Atlantic", async ({ page }) => {
    await scriptGeolocation(page, [{ latitude: 36, longitude: -58, accuracy: 20 }]);
    await useMyLocation(page);
    const panel = page.getByRole("region", { name: "Search result" });
    await expect(panel).toContainText("How Close covers the US only.");
    await expect(panel).not.toContainText("mi");
  });
});

test.describe("permission denied", () => {
  test.use({ geolocation: LEESBURG, permissions: [] });

  test("explains how to turn location back on", async ({ page }) => {
    await useMyLocation(page);
    await expect(page.getByRole("status")).toHaveText("Location access is turned off for this site.");
  });

  test("does not retry", async ({ page }) => {
    await scriptGeolocation(page, [1]);
    await useMyLocation(page);
    await expect(page.getByRole("status")).toHaveText("Location access is turned off for this site.");
    expect(await geoCalls(page)).toHaveLength(1);
  });
});
