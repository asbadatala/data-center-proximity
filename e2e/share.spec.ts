import { expect, test, type Page } from "@playwright/test";
import { EXAMPLE_ADDRESSES } from "@/lib/examples";

const ASHBURN = { address: "20686 TALLY HO CT, ASHBURN, VA, 20147", lat: 39.0436, lon: -77.482 };
const LEESBURG = { address: "1 HARRISON ST SE, LEESBURG, VA, 20175", lat: 39.1157, lon: -77.5636 };
const [ashburnExample] = EXAMPLE_ADDRESSES;

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/suggest**", (route) => route.fulfill({ json: { suggestions: [] } }));
});

/** Answers each address with a fixed place and records what the app asked for. */
async function geocodeAs(page: Page, places: Record<string, typeof ASHBURN>) {
  const asked: string[] = [];
  await page.route("**/api/geocode**", (route) => {
    const address = new URL(route.request().url()).searchParams.get("address")!;
    asked.push(address);
    const place = places[address];
    if (!place) return route.fulfill({ json: { status: "no_match" } });
    return route.fulfill({
      json: { status: "ok", ...place, countyFips: "51107", countyName: "Loudoun County" },
    });
  });
  return asked;
}

const result = (page: Page) => page.getByRole("region", { name: "Search result" });
const answer = (page: Page) => page.getByText("to the nearest data center", { exact: true });
const intro = (page: Page) => page.getByRole("region", { name: "Getting started" });
const input = (page: Page) => page.getByLabel("US street address");

test("with nothing searched, the first screen says what the app does and offers three examples", async ({ page }) => {
  await page.goto("/");
  await expect(intro(page)).toBeVisible();
  await expect(intro(page)).toContainText("See how far any US address is from the nearest data centers");
  await expect(intro(page).getByRole("list").getByRole("button")).toHaveCount(3);
  await expect(page).toHaveURL(/\/$/);
});

test("the intro can be hidden to get at the map, and stays hidden after a search is cleared", async ({ page }) => {
  await geocodeAs(page, { [ashburnExample.address]: ASHBURN });
  await page.goto("/");
  await page.getByRole("button", { name: "Hide intro" }).click();
  await expect(intro(page)).toHaveCount(0);

  await input(page).fill(ashburnExample.address);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(answer(page)).toBeVisible();
  await page.getByRole("button", { name: "Clear result" }).click();
  await expect(answer(page)).toHaveCount(0);
  await expect(intro(page)).toHaveCount(0);
});

test("tapping an example runs a real search, fills the box and puts the address in the URL", async ({ page }) => {
  const asked = await geocodeAs(page, { [ashburnExample.address]: ASHBURN });
  await page.goto("/");
  await intro(page).getByRole("button", { name: new RegExp(ashburnExample.street) }).click();

  await expect(answer(page)).toBeVisible();
  expect(asked).toEqual([ashburnExample.address]);
  await expect(result(page)).toContainText("20686 Tally Ho Ct, Ashburn, VA 20147");
  await expect(result(page)).toContainText("Equinix Ashburn Campus");
  await expect(input(page)).toHaveValue(ashburnExample.address);
  await expect(intro(page)).toHaveCount(0);
  await expect(page).toHaveURL(`/?q=${encodeURIComponent("20686 Tally Ho Ct, Ashburn, VA 20147").replace(/%20/g, "+")}`);
});

test("opening a result's link restores it without searching again by hand", async ({ page }) => {
  const asked = await geocodeAs(page, { "20686 Tally Ho Ct, Ashburn, VA 20147": ASHBURN });
  await page.goto("/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147");

  await expect(answer(page)).toBeVisible();
  await expect(result(page)).toContainText("Equinix Ashburn Campus");
  await expect(input(page)).toHaveValue("20686 Tally Ho Ct, Ashburn, VA 20147");
  await expect(intro(page)).toHaveCount(0);
  expect(asked).toEqual(["20686 Tally Ho Ct, Ashburn, VA 20147"]);

  await page.reload();
  await expect(answer(page)).toBeVisible();
  await expect(page).toHaveURL(/\?q=20686\+Tally\+Ho\+Ct%2C\+Ashburn%2C\+VA\+20147$/);
});

test("a search, then its URL in a fresh tab, shows the same result", async ({ page, context }) => {
  await geocodeAs(page, { "1 Harrison St SE, Leesburg, VA": LEESBURG, "1 Harrison St SE, Leesburg, VA 20175": LEESBURG });
  await page.goto("/");
  await input(page).fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(answer(page)).toBeVisible();
  // The air quality row loads its monitor file after the result appears.
  await expect(page.getByTestId("nearest-monitor")).toBeVisible();
  const first = await result(page).innerText();

  const fresh = await context.newPage();
  await geocodeAs(fresh, { "1 Harrison St SE, Leesburg, VA 20175": LEESBURG });
  await fresh.goto(page.url());
  await expect(answer(fresh)).toBeVisible();
  await expect(fresh.getByTestId("nearest-monitor")).toBeVisible();
  expect(await result(fresh).innerText()).toBe(first);
});

test("each search is a history entry: Back and Forward walk the results, and the start is the intro", async ({ page }) => {
  await geocodeAs(page, {
    [ashburnExample.address]: ASHBURN,
    "1 Harrison St SE, Leesburg, VA": LEESBURG,
    "1 Harrison St SE, Leesburg, VA 20175": LEESBURG,
  });
  await page.goto("/");
  await intro(page).getByRole("button", { name: new RegExp(ashburnExample.street) }).click();
  await expect(result(page)).toContainText("20686 Tally Ho Ct");

  await input(page).fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(result(page)).toContainText("1 Harrison St SE");

  await page.goBack();
  await expect(result(page)).toContainText("20686 Tally Ho Ct");
  await expect(input(page)).toHaveValue("20686 Tally Ho Ct, Ashburn, VA 20147");

  await page.goBack();
  await expect(intro(page)).toBeVisible();
  await expect(answer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);

  await page.goForward();
  await page.goForward();
  await expect(result(page)).toContainText("1 Harrison St SE");
});

test("searching the same address again, or clearing the result, doesn't pile up history", async ({ page }) => {
  await geocodeAs(page, { [ashburnExample.address]: ASHBURN });
  await page.goto("/");
  const start = await page.evaluate(() => history.length);
  await intro(page).getByRole("button", { name: new RegExp(ashburnExample.street) }).click();
  await expect(answer(page)).toBeVisible();
  await page.getByRole("button", { name: "Search" }).click();
  await expect(answer(page)).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(start + 1);

  await page.getByRole("button", { name: "Clear result" }).click();
  await expect(intro(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(answer(page)).toBeVisible();
});

test("an address that isn't found doesn't leave a link that restores nothing", async ({ page }) => {
  await geocodeAs(page, { [ashburnExample.address]: ASHBURN });
  await page.goto("/");
  await intro(page).getByRole("button", { name: new RegExp(ashburnExample.street) }).click();
  await expect(page).toHaveURL(/\?q=/);

  await input(page).fill("99999 Nowhere Rd, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(result(page)).toContainText("couldn't find that address");
  await expect(page).toHaveURL(/\/$/);
});
