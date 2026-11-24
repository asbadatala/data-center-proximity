import { expect, test, type Page } from "@playwright/test";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { PARCELS_ENABLED } from "@/lib/features";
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

test.describe("inside coverage", () => {
  test.use({ geolocation: LEESBURG, permissions: ["geolocation"] });

  test("shows the nearest site to the device location without sending it anywhere", async ({ page }) => {
    const requests = recordRequests(page);
    await useMyLocation(page);
    const [closest] = nearest(LEESBURG.latitude, LEESBURG.longitude, dataCenters as DataCenter[], 1);
    const panel = page.getByRole("region", { name: "Search result" });
    await expect(panel.getByText("Your location", { exact: true })).toBeVisible();
    await expect(panel.getByText(formatMiles(closest.miles), { exact: true }).first()).toBeVisible();
    await expect(panel.getByText(closest.site.name).first()).toBeVisible();
    expect(requests.filter((u) => u.includes("/api/geocode"))).toEqual([]);
    expect(requests.filter((u) => /39\.11|77\.56/.test(u))).toEqual([]);
    // A precise fix. A site whose own map point is approximate is a different note, and still shown.
    await expect(page.getByText(/Approximate location \(±/)).toHaveCount(0);
  });
});

test.describe("coarse fix", () => {
  test.use({ geolocation: { ...LEESBURG, accuracy: 5000 }, permissions: ["geolocation"] });

  test("says the location is approximate", async ({ page }) => {
    await useMyLocation(page);
    await expect(page.getByRole("region", { name: "Search result" }).getByText("Your location", { exact: true })).toBeVisible();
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
    // The fallback answers 500ms after it is asked, so poll faster than the default backoff to still catch it busy.
    await expect.poll(() => geoCalls(page).then((c) => c.length), { intervals: [50] }).toBe(2);
    await expect(busy).toBeDisabled();
    await expect(page.getByRole("region", { name: "Search result" }).getByText("Your location", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use my location" })).toBeEnabled();
    const calls = await geoCalls(page);
    expect(calls.map((c) => c.enableHighAccuracy)).toEqual([true, false]);
    expect(calls[1].timeout).toBeGreaterThan(calls[0].timeout!);
    expect(requests.filter((u) => /39\.11|77\.56/.test(u))).toEqual([]);
  });

  test("on a Mac, points to Location Services when the fallback fails too", async ({ page }) => {
    await scriptGeolocation(page, [2, 3], "MacIntel");
    await useMyLocation(page);
    await expect(page.getByText(/System Settings > Privacy & Security > Location Services/)).toBeVisible();
    expect(await geoCalls(page)).toHaveLength(2);
  });
});

test.describe("outside Northern Virginia", () => {
  test.use({ geolocation: WASHINGTON_DC, permissions: ["geolocation"] });

  test("still shows the nearest site, anywhere in the country", async ({ page }) => {
    await useMyLocation(page);
    const [closest] = nearest(WASHINGTON_DC.latitude, WASHINGTON_DC.longitude, dataCenters as DataCenter[], 1);
    const panel = page.getByRole("region", { name: "Search result" });
    await expect(panel.getByText("Your location", { exact: true })).toBeVisible();
    await expect(panel.getByText(closest.site.name).first()).toBeVisible();
    await expect(page.getByText(/outside the area this tool covers/)).toHaveCount(0);
  });

  test("answers anywhere when the parcels layer is off", async ({ page }) => {
    test.skip(PARCELS_ENABLED, "The parcels layer is on");
    await useMyLocation(page);
    const [closest] = nearest(WASHINGTON_DC.latitude, WASHINGTON_DC.longitude, dataCenters as DataCenter[], 1);
    const panel = page.getByRole("region", { name: "Search result" });
    await expect(panel.getByText(formatMiles(closest.miles), { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/outside the area this tool covers/)).toHaveCount(0);
  });
});

test.describe("permission denied", () => {
  test.use({ geolocation: LEESBURG, permissions: [] });

  test("explains how to turn location back on", async ({ page }) => {
    await useMyLocation(page);
    await expect(page.getByText(/Location access is turned off for this site/)).toBeVisible();
  });

  test("does not retry", async ({ page }) => {
    await scriptGeolocation(page, [1]);
    await useMyLocation(page);
    await expect(page.getByText(/Location access is turned off for this site/)).toBeVisible();
    expect(await geoCalls(page)).toHaveLength(1);
  });
});
