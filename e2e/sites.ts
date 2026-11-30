import { expect, type Page } from "@playwright/test";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The pin for a site: its own, or the one it shares with other sites at the same point. */
export const pinFor = (page: Page, id: string) => page.locator(`[data-pin~="${id}"]`);

type MapContainer = HTMLElement & { maplibreMap?: import("maplibre-gl").Map };

/**
 * Moves the map to a site and waits for its button. The country view has no button per site; a tap there is a
 * padding box on the canvas, so keyboard and hover checks zoom in first.
 */
export async function showSite(page: Page, site: { id: string; lat: number; lon: number }, zoom = 14) {
  const map = '[aria-label="Map of data centers"]';
  await expect.poll(() => page.evaluate((sel) => Boolean(document.querySelector<MapContainer>(sel)?.maplibreMap), map)).toBe(true);
  await page.evaluate(
    ({ sel, lat, lon, zoom }) => document.querySelector<MapContainer>(sel)!.maplibreMap!.jumpTo({ center: [lon, lat], zoom }),
    { sel: map, lat: site.lat, lon: site.lon, zoom },
  );
  const pin = pinFor(page, site.id);
  await expect(pin).toBeAttached();
  return pin;
}

/** Opens a site's details from the keyboard, the way a screen reader or keyboard user would. */
export async function openSite(page: Page, site: { id: string; name: string; lat: number; lon: number }) {
  const pin = await showSite(page, site);
  await pin.focus();
  await page.keyboard.press("Enter");
  if ((await pin.getAttribute("data-pin"))!.includes(" ")) {
    await page.getByRole("button", { name: new RegExp(`^Details about ${escape(site.name)}$`) }).click();
  }
  const dialog = page.getByRole("dialog", { name: site.name });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function mockGeocode(page: Page, home: { lat: number; lon: number }, address = "1 HARRISON ST SE, LEESBURG, VA, 20175") {
  await page.route("**/api/geocode**", (route) =>
    route.fulfill({ json: { status: "ok", address, ...home, countyFips: "51107", countyName: "Loudoun County" } }),
  );
}

/**
 * Tests that start from an empty map. A permission of "prompt" would ask for the device on open.
 * Granted stays granted, so a test that allows location still locates.
 */
export async function keepDeviceLocationOff(page: Page) {
  await page.addInitScript(() => {
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (desc) => {
      if ((desc as { name?: string }).name !== "geolocation") return query(desc);
      return query(desc).then((status) =>
        status.state === "prompt"
          ? ({
              state: "denied",
              onchange: null,
              addEventListener() {},
              removeEventListener() {},
              dispatchEvent() {
                return false;
              },
            } as unknown as PermissionStatus)
          : status,
      );
    };
  });
}

/** Keeps typed searches on the Census path. Suggestion tests mock `/api/suggest` themselves. */
export async function silenceSuggestions(page: Page) {
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
}

/** Tailwind's `md` breakpoint. Below it, the result card uses the compact phone layout. */
export const isPhoneLayout = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768;

/** The distance answer is on screen, on a phone and on a wide screen. */
/** The search answer is on screen: the list of nearest data centers. */
export async function expectResultReady(page: Page) {
  await expect(page.getByRole("list", { name: "Nearest data centers" })).toBeVisible();
}

/** Opens "Air quality near …" on the search answer and returns that section, where the monitor readings are. */
export async function openResultDetails(page: Page) {
  const air = page.getByTestId("air-quality");
  if (!(await air.evaluate((el) => (el as HTMLDetailsElement).open))) await air.getByText(/^Air quality near /).click();
  await expect(air.getByTestId("nearest-monitor")).toBeVisible();
  return air;
}

export async function search(page: Page, text = "1 Harrison St SE, Leesburg, VA") {
  await silenceSuggestions(page);
  await page.getByLabel("US street address").fill(text);
  await page.getByRole("button", { name: "Search" }).click();
  await expectResultReady(page);
}
