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

test.describe("inside coverage", () => {
  test.use({ geolocation: LEESBURG, permissions: ["geolocation"] });

  test("shows the nearest site to the device location without sending it anywhere", async ({ page }) => {
    const requests = recordRequests(page);
    await useMyLocation(page);
    const [closest] = nearest(LEESBURG.latitude, LEESBURG.longitude, dataCenters as DataCenter[], 1);
    const panel = page.getByRole("complementary");
    await expect(panel.getByText("Your location", { exact: true })).toBeVisible();
    await expect(panel.getByText(formatMiles(closest.miles), { exact: true }).first()).toBeVisible();
    await expect(panel.getByText(closest.site.name).first()).toBeVisible();
    expect(requests.filter((u) => u.includes("/api/geocode"))).toEqual([]);
    expect(requests.filter((u) => /39\.11|77\.56/.test(u))).toEqual([]);
  });
});

test.describe("outside coverage", () => {
  test.use({ geolocation: WASHINGTON_DC, permissions: ["geolocation"] });

  test("explains that the location is outside the covered area", async ({ page }) => {
    await useMyLocation(page);
    await expect(page.getByText(/Your location is outside the area this tool covers/)).toBeVisible();
  });
});

test.describe("permission denied", () => {
  test.use({ geolocation: LEESBURG, permissions: [] });

  test("explains how to turn location back on", async ({ page }) => {
    await useMyLocation(page);
    await expect(page.getByText(/Location access is turned off for this site/)).toBeVisible();
  });
});
