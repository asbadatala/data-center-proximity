import { expect, test, type Page } from "@playwright/test";

const COL1 = {
  id: "cologix-col1-columbus-oh",
  name: "Cologix COL1 (Columbus)",
  operator: "Cologix",
  status: "operational",
  reception: null,
  facilityType: "data_center",
  city: "Columbus",
  county: "Franklin",
  state: "OH",
  lat: 40.1164761,
  lon: -83.0021667,
  precision: "approximate",
  capacityMw: null,
  miles: 11,
};

const COL2 = { ...COL1, id: "cologix-col2-columbus-oh", name: "Cologix COL2 (Columbus)", lat: 40.1164691, lon: -83.0020077 };

const query = {
  mode: "near",
  place: "Columbus, Ohio",
  radius_mi: 20,
  sort: "distance",
  states: [] as string[],
  county: null,
  status: ["operational"],
  operator: null,
  reception: [] as string[],
  facility_type: null,
  capacity_mw_min: null,
  capacity_mw_max: null,
  limit: 50,
};

type MapHandle = HTMLElement & {
  maplibreMap?: {
    jumpTo: (options: object) => void;
    once: (event: "idle", cb: () => void) => void;
    queryRenderedFeatures: (options: object) => { properties: { id: string } }[];
  };
};

function answer(sites: (typeof COL1)[], status: string[]) {
  return {
    status: "ok",
    query: { ...query, status },
    origin: { lat: 39.9612, lon: -82.9988, label: "Columbus, OH" },
    chips: [
      { id: "place", label: "Within 20 mi of Columbus, OH" },
      ...(status.length ? [{ id: "status:operational", label: "Operating" }] : []),
    ],
    sites,
    total: sites.length,
    radiusUsesApproximatePoints: true,
    omittedUnknownCapacity: false,
  };
}

async function renderedIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const map = document.querySelector<MapHandle>('[aria-label="Map of data centers"]')?.maplibreMap;
    if (!map) return [];
    const ids: string[] = map.queryRenderedFeatures({ layers: ["data-centers"] }).map((feature) => feature.properties.id);
    return [...new Set(ids)].sort();
  });
}

async function frameColumbus(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector<MapHandle>('[aria-label="Map of data centers"]')?.maplibreMap))).toBe(true);
  await page.evaluate(async () => {
    const map = document.querySelector<MapHandle>('[aria-label="Map of data centers"]')!.maplibreMap!;
    const idle = new Promise<void>((resolve) => map.once("idle", resolve));
    map.jumpTo({ center: [-83.002, 40.1165], zoom: 14 });
    await idle;
  });
}

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/ask", async (route) => {
    const body = route.request().postDataJSON() as { question?: string; query?: { status?: string[] } };
    const status = body.query?.status ?? ["operational"];
    const sites = status.includes("operational") ? [COL1, COL2] : [COL1];
    await route.fulfill({ json: answer(sites, status) });
  });
});

test("a question shows the understood filter and only the matching pins", async ({ page, isMobile }) => {
  const viewport = page.viewportSize();
  expect(viewport).toEqual(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });

  await page.goto("/");
  await page.getByRole("radio", { name: "Ask" }).click();
  await page.getByLabel("Ask the map").fill("operating sites within 20 miles of Columbus");
  await page.getByRole("button", { name: "Submit question" }).click();

  const results = page.getByRole("region", { name: "Ask results" });
  await expect(results.getByRole("list", { name: "Understood filter" })).toContainText("Within 20 mi of Columbus, OH");
  await expect(results.getByRole("list", { name: "Understood filter" })).toContainText("Operating");
  await expect(results).toContainText("listed point");
  const row = results.getByRole("button", { name: /Cologix COL1/ });
  await expect(row).toHaveAccessibleName(/about/);

  await frameColumbus(page);
  await expect.poll(() => renderedIds(page)).toEqual([COL1.id, COL2.id].sort());

  await results.getByRole("button", { name: "Remove Operating" }).click();
  await expect(results.getByRole("list", { name: "Understood filter" })).not.toContainText("Operating");
  await frameColumbus(page);
  await expect.poll(() => renderedIds(page)).toEqual([COL1.id]);
});
