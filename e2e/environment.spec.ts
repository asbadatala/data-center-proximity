import { expect, test, type Page } from "@playwright/test";
import airPermits from "@/data/air-permits.json";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { ENVIRONMENT_NOTE, type AirPermitsDataset } from "@/lib/environment";
import { tapToSnap } from "./sheet";

const sites = dataCenters as DataCenter[];
const records = (airPermits as AirPermitsDataset).sites;
const UNMATCHED = sites.find((d) => records[d.id]?.length === 0)!;
const OUT_OF_SCOPE = sites.find((d) => !(d.id in records))!;

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function openSite(page: Page, name: string) {
  await page.goto("/");
  await tapToSnap(page, "full");
  await page.getByRole("button", { name: new RegExp(`^${escape(name)}`) }).click();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  return page.getByRole("region", { name: "Environmental context" });
}

test("a site with a matched permit shows the permit, generators and EPA compliance", async ({ page }) => {
  const section = await openSite(page, "Aligned IAD-03");
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByText("Virginia air permit 74247-1, issued Jan 6, 2023.")).toBeVisible();
  await expect(section.getByText("Permitted to run 50 emergency generators (146 MW).")).toBeVisible();
  await expect(
    section.getByText("EPA: operating, 80% synthetic minor source. Compliance now: No Violation Identified. Quarters in violation: 0 of the last 12."),
  ).toBeVisible();
  await expect(section.getByRole("link", { name: "Permit PDF" })).toHaveAttribute("href", /deq\.virginia\.gov\/home\/showpublisheddocument\//);
  await expect(section.getByRole("link", { name: "EPA facility report" })).toHaveAttribute(
    "href",
    "https://echo.epa.gov/detailed-facility-report?fid=110071903163",
  );
  await expect(section.getByText(/Possible match/)).toHaveCount(0);
  await expect(section.getByText(/Air permits from Virginia DEQ, as of \w{3} \d+, \d{4}\./)).toBeVisible();
  await expect(section.getByText(ENVIRONMENT_NOTE)).toBeVisible();
  await expect(section).not.toContainText(/impact|emit/i);
});

test("a likely match says it isn't confirmed", async ({ page }) => {
  const section = await openSite(page, "Digital Realty ACC3");
  await expect(section.getByText(/^Possible match, not confirmed: same operator \(Digital Realty\)/)).toBeVisible();
});

test("a covered site with no permit says so plainly", async ({ page }) => {
  const section = await openSite(page, UNMATCHED.name);
  await expect(section.getByText(/^No state air permit found\./)).toBeVisible();
  await expect(section.getByRole("link", { name: "Permit PDF" })).toHaveCount(0);
});

test("a site outside the covered jurisdictions isn't called unpermitted", async ({ page }) => {
  const section = await openSite(page, OUT_OF_SCOPE.name);
  await expect(section.getByText(/^Air permits are checked only for sites in Loudoun County/)).toBeVisible();
  await expect(section.getByText(/No state air permit found/)).toHaveCount(0);
});
