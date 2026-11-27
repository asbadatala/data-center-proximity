import { expect, test, type Page } from "@playwright/test";

const ASHBURN_QUERY = "20686 Tally Ho Ct, Ashburn, VA 20147";
const ASHBURN = { address: "20686 TALLY HO CT, ASHBURN, VA, 20147", lat: 39.0436, lon: -77.482 };
const LEESBURG = { address: "1 HARRISON ST SE, LEESBURG, VA, 20175", lat: 39.1157, lon: -77.5636 };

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
const answer = (page: Page) => page.getByText("Distance To Data Center (DTDC)", { exact: true });

/** The card text after the nearest site's capacity has filled in, when the record has one. */
async function settledResult(page: Page) {
  await expect(answer(page)).toBeVisible();
  await result(page)
    .getByTestId("nearest-capacity")
    .waitFor({ state: "visible", timeout: 3_000 })
    .catch(() => undefined);
  return result(page).innerText();
}
const intro = (page: Page) => page.getByRole("region", { name: "Getting started" });
const input = (page: Page) => page.getByLabel("US street address");

async function searchFor(page: Page, address: string) {
  await input(page).fill(address);
  await page.getByRole("button", { name: "Search" }).click();
}

test("an empty map has no intro, and clearing a search stays that way", async ({ page }) => {
  await geocodeAs(page, { [ASHBURN_QUERY]: ASHBURN });
  await page.goto("/");
  await expect(intro(page)).toHaveCount(0);

  await searchFor(page, ASHBURN_QUERY);
  await expect(answer(page)).toBeVisible();
  await page.getByRole("button", { name: "Clear result" }).click();
  await expect(answer(page)).toHaveCount(0);
  await expect(intro(page)).toHaveCount(0);
});

test("a typed search fills the box and puts the address in the URL", async ({ page }) => {
  const asked = await geocodeAs(page, { [ASHBURN_QUERY]: ASHBURN });
  await page.goto("/");
  await searchFor(page, ASHBURN_QUERY);

  await expect(answer(page)).toBeVisible();
  expect(asked).toEqual([ASHBURN_QUERY]);
  await expect(result(page)).toContainText(ASHBURN_QUERY);
  await expect(result(page)).toContainText("STACK NVA Loudoun");
  await expect(input(page)).toHaveValue(ASHBURN_QUERY);
  await expect(intro(page)).toHaveCount(0);
  await expect(page).toHaveURL(`/?q=${encodeURIComponent(ASHBURN_QUERY).replace(/%20/g, "+")}&lat=39.0436&lon=-77.482`);
});

test("a shared link shows the distance headline in view, and the address once", async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  const suggestQueries: string[] = [];
  // A real Photon hit, so the list can open over the result the way a shared link does in production.
  await page.route("**/api/suggest**", (route) => {
    suggestQueries.push(new URL(route.request().url()).searchParams.get("q") ?? "");
    return route.fulfill({
      json: {
        suggestions: [
          {
            id: "W:1",
            primary: "20686 Tally Ho Court",
            secondary: "Ashburn, VA 20147",
            address: "20686 Tally Ho Court, Ashburn, VA 20147",
            lat: ASHBURN.lat,
            lon: ASHBURN.lon,
          },
        ],
      },
    });
  });
  await geocodeAs(page, { [ASHBURN_QUERY]: ASHBURN });
  await page.goto("/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147");

  const headline = answer(page);
  await expect(headline).toBeVisible();
  await expect(headline).toBeInViewport();
  // The map keeps moving for a moment, which restarts the 250ms suggestion debounce. Wait that out.
  await page.waitForTimeout(1000);
  expect(suggestQueries).toEqual([]);
  await expect(headline).toBeVisible();
  await expect(headline).toBeInViewport();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("option", { name: /Tally Ho/ })).toHaveCount(0);
  expect(
    await headline.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!top) return false;
      if (top === el || el.contains(top)) return true;
      // The card's details button covers the headline so a tap anywhere opens the dialog. A suggestion list would not.
      const button = top.closest("button");
      return button?.getAttribute("aria-label") === "Show distance details" && button.closest("section") === el.closest("section");
    }),
  ).toBe(true);
  // The box keeps the searched address, and the card states it once. A suggestion row would be a second copy.
  await expect(result(page).getByRole("heading", { name: ASHBURN_QUERY })).toHaveCount(1);
  await expect(result(page)).toContainText("STACK NVA Loudoun");
  await expect(input(page)).toHaveValue(ASHBURN_QUERY);
});

test("opening a result's link restores it without searching again by hand", async ({ page }) => {
  const asked = await geocodeAs(page, { "20686 Tally Ho Ct, Ashburn, VA 20147": ASHBURN });
  await page.goto("/?q=20686+Tally+Ho+Ct%2C+Ashburn%2C+VA+20147");

  await expect(answer(page)).toBeVisible();
  await expect(result(page)).toContainText("STACK NVA Loudoun");
  await expect(input(page)).toHaveValue(ASHBURN_QUERY);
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
  const first = await settledResult(page);

  const fresh = await context.newPage();
  const askedAgain = await geocodeAs(fresh, { "1 Harrison St SE, Leesburg, VA 20175": LEESBURG });
  await fresh.goto(page.url());
  expect(await settledResult(fresh)).toBe(first);
  expect(askedAgain).toEqual([]);
});

test("each search is a history entry: Back and Forward walk the results, and the start is the empty map", async ({ page }) => {
  await geocodeAs(page, {
    [ASHBURN_QUERY]: ASHBURN,
    "1 Harrison St SE, Leesburg, VA": LEESBURG,
    "1 Harrison St SE, Leesburg, VA 20175": LEESBURG,
  });
  await page.goto("/");
  await searchFor(page, ASHBURN_QUERY);
  await expect(result(page)).toContainText("20686 Tally Ho Ct");

  await input(page).fill("1 Harrison St SE, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(result(page)).toContainText("1 Harrison St SE");

  await page.goBack();
  await expect(result(page)).toContainText("20686 Tally Ho Ct");
  await expect(input(page)).toHaveValue("20686 Tally Ho Ct, Ashburn, VA 20147");

  await page.goBack();
  await expect(intro(page)).toHaveCount(0);
  await expect(answer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(input(page)).toHaveValue("");

  await page.goForward();
  await page.goForward();
  await expect(result(page)).toContainText("1 Harrison St SE");
});

test("searching the same address again, or clearing the result, doesn't pile up history", async ({ page }) => {
  await geocodeAs(page, { [ASHBURN_QUERY]: ASHBURN });
  await page.goto("/");
  const start = await page.evaluate(() => history.length);
  await searchFor(page, ASHBURN_QUERY);
  await expect(answer(page)).toBeVisible();
  await page.getByRole("button", { name: "Search" }).click();
  await expect(answer(page)).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(start + 1);

  await page.getByRole("button", { name: "Clear result" }).click();
  await expect(intro(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(input(page)).toHaveValue("");
  await page.goBack();
  await expect(answer(page)).toBeVisible();
  await expect(input(page)).toHaveValue(ASHBURN_QUERY);
});

test("Clear and Back empty the box, including after a ZIP result", async ({ page }) => {
  await geocodeAs(page, { "20147": { address: "ZIP code 20147", lat: 39.0419, lon: -77.4781 } });
  await page.goto("/");
  await searchFor(page, "20147");
  await expect(page.locator("#result-heading")).toHaveText("ZIP code 20147");
  await expect(input(page)).toHaveValue("20147");

  await page.getByRole("button", { name: "Clear result" }).click();
  await expect(answer(page)).toHaveCount(0);
  await expect(input(page)).toHaveValue("");
  await expect(page).toHaveURL(/\/$/);

  await page.goBack();
  await expect(page.locator("#result-heading")).toHaveText("ZIP code 20147");
  await expect(input(page)).toHaveValue("ZIP code 20147");

  await page.goBack();
  await expect(answer(page)).toHaveCount(0);
  await expect(input(page)).toHaveValue("");
});

test("a your-location link without a point explains itself instead of geocoding", async ({ page }) => {
  const asked = await geocodeAs(page, {});
  await page.goto("/?q=Your+location");
  await expect(page.getByRole("region", { name: "Search result" })).toContainText(
    "This link doesn't include a location. Search an address, or use your location.",
  );
  expect(asked).toEqual([]);
});

test("an address that isn't found doesn't leave a link that restores nothing", async ({ page }) => {
  await geocodeAs(page, { [ASHBURN_QUERY]: ASHBURN });
  await page.goto("/");
  await searchFor(page, ASHBURN_QUERY);
  await expect(page).toHaveURL(/\?q=/);

  await input(page).fill("99999 Nowhere Rd, Leesburg, VA");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(result(page)).toContainText("couldn't find that address");
  await expect(page).toHaveURL(/\/$/);
});
