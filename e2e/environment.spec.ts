import { expect, test, type Page } from "@playwright/test";
import airPermits from "@/data/air-permits.json";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { airPermitDetail, airPermitLine, airPermitStatus, complianceSentence, ENVIRONMENT_NOTE, OUTSIDE_PERMIT_COVERAGE, type AirPermitsDataset } from "@/lib/environment";
import { nearest } from "@/lib/geo";
import { mockGeocode, openSite as openDetail, search } from "./sites";

const sites = dataCenters as DataCenter[];
const records = (airPermits as AirPermitsDataset).sites;
const unmatched = (status: DataCenter["status"]) => sites.find((d) => d.status === status && records[d.id]?.length === 0)!;
const echoOf = (name: string) => records[sites.find((d) => d.name === name)!.id].find((r) => r.echo)!.echo!;
const OUT_OF_SCOPE = sites.find((d) => d.state === "TX" && !(d.id in records) && sites.filter((s) => s.name === d.name).length === 1)!;

test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
});

async function openSite(page: Page, name: string) {
  await page.goto("/");
  const dialog = await openDetail(page, sites.find((d) => d.name === name)!);
  await expect(dialog.getByRole("heading", { name, level: 2 })).toBeVisible();
  return dialog.getByRole("region", { name: "Environmental context" });
}

test("a site with a matched permit shows the permit, generators and EPA compliance", async ({ page }) => {
  const section = await openSite(page, "Aligned IAD-03");
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByText("Virginia air permit 74247-1, issued Jan 6, 2023.")).toBeVisible();
  await expect(section.getByText("Permitted to run 50 emergency generators (146 MW).")).toBeVisible();
  await expect(section.getByText("Backup generators.")).toBeVisible();
  await expect(section.getByText(complianceSentence(echoOf("Aligned IAD-03")))).toBeVisible();
  await expect(section.getByRole("link", { name: "Permit PDF" })).toHaveAttribute("href", /deq\.virginia\.gov\/home\/showpublisheddocument\//);
  await expect(section.getByRole("link", { name: "EPA facility report" })).toHaveAttribute(
    "href",
    "https://echo.epa.gov/detailed-facility-report?fid=110071903163",
  );
  await expect(section.getByText(/Possible match/)).toHaveCount(0);
  await expect(section.getByText(/Air permits from Virginia DEQ, as of \w{3} \d+, \d{4}\./)).toBeVisible();
  await expect(section.getByText(ENVIRONMENT_NOTE)).toHaveCount(0);
  await expect(section).not.toContainText(/impact|emit/i);
});

test("a likely match says it isn't confirmed", async ({ page }) => {
  const section = await openSite(page, "Digital Realty ACC3");
  await expect(section.getByText(/Possible match, not confirmed: /).first()).toBeVisible();
  const generators = section.getByText(/Permitted to run 18 emergency generators/);
  await expect(generators).toContainText("Possible match, not confirmed:");
});

test("a site filled in from the permit's own cover page shows its permit, generators and EPA compliance", async ({ page }) => {
  const section = await openSite(page, "NTT Ashburn VA5 Data Center");
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByText(/^Virginia air permit 74120-7, issued /)).toBeVisible();
  await expect(section.getByText("Permitted to run 109 emergency generators (306 MW).")).toBeVisible();
  await expect(section.getByText(complianceSentence(echoOf("NTT Ashburn VA5 Data Center")))).toBeVisible();
  await expect(section.getByText(/Possible match/)).toHaveCount(0);
});

test("a permit tied to a building by its code is only a possible match when the code is all we have", async ({ page }) => {
  const section = await openSite(page, "CloudHQ LC1");
  await expect(
    section.getByText(
      "Possible match, not confirmed: Permit filed under Iskander (LC-1A) Jamshid (LC-1B) Kaveh (LC2) Lohrasp Ventures (LC3), which is for building LC1, and the permit address is 0.11 mi from this site.",
    ),
  ).toBeVisible();
  await expect(section.getByText(/^Virginia air permit 74155-4/)).toBeVisible();
});

for (const status of ["proposed", "cancelled", "permitted", "under_construction", "operational"] as const) {
  test(`a covered ${status} site with no permit says so in one line, up top`, async ({ page }) => {
    const site = unmatched(status);
    const permitStatus = airPermitStatus(site.status, records[site.id]);
    const section = await openSite(page, site.name);
    const dialog = page.getByRole("dialog", { name: site.name });
    await expect(dialog.getByTestId("air-permit-line")).toHaveText(airPermitLine(permitStatus)!);
    await expect(dialog.getByTestId("air-permit-line")).toBeInViewport();
    await expect(section.getByText(airPermitDetail(permitStatus)!, { exact: true })).toBeVisible();
    await expect(section.getByRole("link", { name: "Permit PDF" })).toHaveCount(0);
    await expect(section.getByText(/Air permits from Virginia DEQ, as of/)).toBeVisible();
  });
}

test("the status line names the permit for a matched site", async ({ page }) => {
  await openSite(page, "Aligned IAD-03");
  await expect(page.getByRole("dialog").getByTestId("air-permit-line")).toHaveText("Virginia air permit 74247-1");
});

for (const status of ["proposed", "operational"] as const) {
  test(`the nearest ${status} unmatched site's modal carries its status line`, async ({ page }) => {
    const site = unmatched(status);
    const closest = nearest(site.lat, site.lon, sites, 1)[0].site;
    await mockGeocode(page, { lat: site.lat, lon: site.lon });
    await page.goto("/");
    await search(page);
    const card = page.getByRole("region", { name: "Search result" });
    await expect(card).toContainText(closest.name);
    await expect(card.getByTestId("air-permit-line")).toHaveCount(0);
    await card.getByRole("list", { name: "Nearest data centers" }).getByRole("button", { name: new RegExp(closest.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
    const line = page.getByRole("dialog", { name: closest.name }).getByTestId("air-permit-line");
    await expect(line).toBeVisible();
    await expect(line).toHaveText(airPermitLine(airPermitStatus(closest.status, records[closest.id]))!);
  });
}

test("a site with no permit match never claims no permit exists unless it isn't built", async ({ page }) => {
  const section = await openSite(page, unmatched("operational").name);
  await expect(section.getByText(/may exist under another name/)).toBeVisible();
  await expect(section.getByText(/none is expected/)).toHaveCount(0);
});

test("a site outside the covered jurisdictions isn't called unpermitted", async ({ page }) => {
  const section = await openSite(page, OUT_OF_SCOPE.name);
  await expect(section.getByText(OUTSIDE_PERMIT_COVERAGE)).toBeVisible();
  await expect(section.getByText(/No air permit/)).toHaveCount(0);
  await expect(page.getByRole("dialog").getByTestId("air-permit-line")).toHaveCount(0);
});
