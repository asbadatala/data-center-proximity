import { expect, test } from "@playwright/test";
import { expectResultReady, keepDeviceLocationOff } from "./sites";

const PERMIAN = {
  id: "W:956631941",
  primary: "24444 Permian Circle",
  secondary: "Stone Ridge, VA 20105",
  address: "24444 Permian Circle, Stone Ridge, VA 20105",
  lat: 38.9415703,
  lon: -77.5667615,
};

let geocoded: string[] = [];

test.beforeEach(async ({ page, isMobile }) => {
  await keepDeviceLocationOff(page);
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  geocoded = [];
  await page.route("**/api/geocode**", (route) => {
    geocoded.push(new URL(route.request().url()).searchParams.get("address") ?? "");
    return route.fulfill({ json: { status: "no_match" } });
  });
  await page.route("**/api/suggest**", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    if (!q.toLowerCase().includes("permian")) return route.fulfill({ json: { suggestions: [] } });
    return route.fulfill({ json: { suggestions: [PERMIAN] } });
  });
});

const option = (page: import("@playwright/test").Page) => page.getByRole("option", { name: /24444 Permian Circle/ });

async function typePartial(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("US street address").pressSequentially("24444 permian", { delay: 20 });
  await expect(option(page)).toBeVisible();
  await expect(option(page)).toContainText("Stone Ridge, VA 20105");
}

test("typing a partial address offers a suggestion, and picking it searches that point", async ({ page }) => {
  await typePartial(page);
  const bar = await page.getByRole("search").boundingBox();
  const list = await page.getByRole("listbox", { name: "Address suggestions" }).boundingBox();
  expect(bar!.y + bar!.height).toBeLessThanOrEqual(list!.y + 1);

  await option(page).click();
  const result = page.getByRole("region", { name: "Search result" });
  await expectResultReady(page);
  await expect(result).toContainText("24444 Permian Circle");
  await expect(page).toHaveURL(/q=24444\+Permian\+Circle/);
  expect(geocoded).toEqual([]);
});

test("Enter uses a suggestion only after the typed address misses", async ({ page }) => {
  await typePartial(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Search result" })).toContainText("24444 Permian Circle");
  expect(geocoded).toEqual(["24444 permian"]);
});

test("Enter resolves the typed address instead of the first suggestion", async ({ page }) => {
  await page.route("**/api/suggest**", (route) =>
    route.fulfill({
      json: {
        suggestions: [
          {
            id: "se",
            primary: "1600 Pennsylvania Avenue Southeast",
            secondary: "Washington, DC 20003",
            address: "1600 Pennsylvania Avenue Southeast, Washington, DC 20003",
            lat: 38.8792,
            lon: -76.982,
          },
        ],
      },
    }),
  );
  await page.route("**/api/geocode**", (route) => {
    geocoded.push(new URL(route.request().url()).searchParams.get("address") ?? "");
    return route.fulfill({
      json: {
        status: "ok",
        address: "1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500",
        lat: 38.8987,
        lon: -77.0352,
        countyFips: "11001",
        countyName: "District of Columbia",
      },
    });
  });

  await page.goto("/");
  await page.getByLabel("US street address").pressSequentially("1600 Pennsylvania Ave NW Washington DC", { delay: 10 });
  await expect(page.getByRole("option", { name: /1600 Pennsylvania Avenue Southeast/ })).toBeVisible();
  await page.keyboard.press("Enter");

  const result = page.getByRole("region", { name: "Search result" });
  await expect(result).toContainText("1600 Pennsylvania Ave NW");
  await expect(result).not.toContainText("Southeast");
  expect(geocoded.some((address) => address.includes("1600 Pennsylvania"))).toBe(true);
});

test("Enter on a ZIP uses that ZIP and ignores a street suggestion", async ({ page }) => {
  await page.route("**/api/suggest**", (route) =>
    route.fulfill({
      json: {
        suggestions: [
          {
            id: "oregon",
            primary: "Forest Road 2017-400",
            secondary: "Deschutes, OR",
            address: "Forest Road 2017-400, Deschutes, OR",
            lat: 43.8,
            lon: -120.95,
          },
        ],
      },
    }),
  );
  await page.route("**/api/geocode**", (route) => {
    const address = new URL(route.request().url()).searchParams.get("address") ?? "";
    geocoded.push(address);
    if (address !== "20147") return route.fulfill({ json: { status: "no_match" } });
    return route.fulfill({
      json: {
        status: "ok",
        address: "ZIP code 20147",
        lat: 39.0419,
        lon: -77.4781,
        countyFips: null,
        countyName: null,
      },
    });
  });

  await page.goto("/");
  await page.getByLabel("US street address").pressSequentially("20147", { delay: 20 });
  await expect(page.getByRole("option", { name: /Forest Road/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("#result-heading")).toHaveText("ZIP code 20147");
  await expect(page.getByRole("region", { name: "Search result" })).not.toContainText("Forest Road");
  expect(geocoded).toContain("20147");
});

test("Enter shows no match instead of guessing when nothing resolves", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("US street address").fill("zzzzz road");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/couldn't find that address/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Search result" })).not.toContainText("mi");
});

test("Enter does not swap in a different street", async ({ page }) => {
  await page.route("**/api/suggest**", (route) =>
    route.fulfill({
      json: {
        suggestions: [
          {
            id: "kitts",
            primary: "43950 Kitts Hill Terrace",
            secondary: "Ashburn, VA",
            address: "43950 Kitts Hill Terrace, Ashburn, VA",
            lat: 39.04,
            lon: -77.49,
          },
        ],
      },
    }),
  );
  await page.goto("/");
  const input = page.getByLabel("US street address");
  await input.fill("43950 Hawthorn Terrace");
  await expect(page.getByRole("option", { name: /Kitts Hill/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/couldn't find that address/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Search result" })).not.toContainText("Kitts Hill");
  await expect(input).toHaveValue("43950 Hawthorn Terrace");
});

test("Enter before suggestions arrive still searches", async ({ page }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/suggest**", async (route) => {
    await gate;
    return route.fulfill({
      json: {
        suggestions: [
          {
            id: "austin",
            primary: "Austin",
            secondary: "TX",
            address: "Austin, TX",
            lat: 30.267,
            lon: -97.743,
          },
        ],
      },
    });
  });
  await page.goto("/");
  const input = page.getByLabel("US street address");
  await input.fill("Austin");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/couldn't find that address/)).toHaveCount(0);
  release();
  await expect(page.locator("#result-heading")).toHaveText("Austin, TX");
});

test("ArrowDown reopens suggestions after Escape", async ({ page }) => {
  await typePartial(page);
  await page.keyboard.press("Escape");
  await expect(option(page)).toBeHidden();
  await page.keyboard.press("ArrowDown");
  await expect(option(page)).toBeVisible();
});

test("the field clears its own text and the placeholder fits at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const input = page.getByLabel("US street address");
  const fit = await input.evaluate((el) => {
    const style = getComputedStyle(el);
    const probe = document.createElement("span");
    probe.style.font = style.font;
    probe.style.letterSpacing = style.letterSpacing;
    probe.style.whiteSpace = "nowrap";
    probe.style.position = "absolute";
    probe.textContent = el.getAttribute("placeholder");
    document.body.appendChild(probe);
    const text = probe.getBoundingClientRect().width;
    probe.remove();
    const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    return text <= el.clientWidth - pad;
  });
  expect(fit).toBe(true);

  await input.fill("ZIP code 20147");
  await page.getByRole("button", { name: "Clear address" }).click();
  await expect(input).toHaveValue("");
});

test("a place outside the US and an unknown ZIP say so", async ({ page }) => {
  await page.goto("/");
  const input = page.getByLabel("US street address");
  await input.fill("Paris, France");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/United States/)).toBeVisible();

  await input.fill("00000");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/couldn't find that ZIP code/i)).toBeVisible();
});

test("typing a new address hides the last result, so its suggestions are the only list; Escape twice brings it back", async ({ page }) => {
  await typePartial(page);
  await option(page).click();
  const results = page.getByRole("list", { name: "Nearest data centers" });
  await expect(results).toBeVisible();
  const input = page.getByLabel("US street address");
  await expect(input).toHaveValue("");

  await input.pressSequentially("24444 Permian");
  await expect(option(page)).toBeVisible();
  await expect(results).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(option(page)).toHaveCount(0);
  await expect(results).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("");
  await expect(results).toBeVisible();
});
