import { expect, type Page } from "@playwright/test";

// A fully drawn national map is a field of small dots. The dots are a couple of pixels, so a color
// count is a poor signal. The rendered sites are the signal.
export async function expectPopulatedMap(page: Page) {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const map = document.querySelector<HTMLElement & { maplibreMap?: { queryRenderedFeatures: (o: object) => { properties: { id: string } }[] } }>(
            '[aria-label="Map of data centers"]',
          )?.maplibreMap;
          if (!map?.queryRenderedFeatures) return 0;
          return new Set(map.queryRenderedFeatures({ layers: ["data-centers"] }).map((f) => f.properties.id)).size;
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(100);
}
