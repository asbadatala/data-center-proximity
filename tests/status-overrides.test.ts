import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import statusOverridesFile from "../data/status-overrides.json";
import { STATUS_LABELS, type DataCenter } from "../lib/domain";
import { withinSummary } from "../lib/format";
import { dropCancelledUnlessOnly, excludedCancelledMiles, nearest } from "../lib/geo";
import {
  applyStatusOverrides,
  formatStatusOverrideWarning,
  parseStatusOverrides,
  statusOverrideFlags,
  type StatusOverride,
} from "../scripts/lib/status-overrides";

const sites = dataCenters as DataCenter[];

const correction = (over: Partial<StatusOverride> = {}): StatusOverride => ({
  status: "denied_under_appeal",
  whenStatus: "cancelled",
  sourceUrl: "https://example.com/appeal",
  date: "2026-11-04",
  ...over,
});

const row = (id: string, status: DataCenter["status"]): DataCenter =>
  ({
    id,
    name: id,
    operator: "Example",
    status,
    reception: null,
    facilityType: "data_center",
    city: "Ashburn",
    county: "Loudoun",
    state: "VA",
    lat: 39,
    lon: -77.5,
    precision: "address",
    capacityMw: null,
    sourceConfidence: "reported",
    sourceCount: 1,
    recordUpdated: "2026-11-01",
    profileUrl: "",
  }) as DataCenter;

describe("applyStatusOverrides", () => {
  it("replaces the registry status and keeps the source on the record", () => {
    const before = row("servistar-westfield-ma", "cancelled");
    const { sites: next, warnings } = applyStatusOverrides([before], { "servistar-westfield-ma": correction() });
    expect(warnings).toEqual([]);
    expect(next[0]).toMatchObject({
      status: "denied_under_appeal",
      statusSource: { url: "https://example.com/appeal", date: "2026-11-04" },
    });
    expect(before.status).toBe("cancelled");
  });

  it("leaves a site alone once the correction is already on it", () => {
    const before = { ...row("servistar-westfield-ma", "denied_under_appeal"), statusSource: { url: "https://example.com/appeal", date: "2026-11-04" } };
    const { sites: next, warnings } = applyStatusOverrides([before], { "servistar-westfield-ma": correction() });
    expect(warnings).toEqual([]);
    expect(next[0]).toBe(before);
  });

  it("flags an upstream status change and does not overwrite it", () => {
    const before = row("aligned-pataskala-licking-oh", "operational");
    const { sites: next, warnings } = applyStatusOverrides([before, row("other", "cancelled")], {
      "aligned-pataskala-licking-oh": correction(),
    });
    expect(next.map((site) => site.status)).toEqual(["operational", "cancelled"]);
    expect(warnings).toEqual([{ id: "aligned-pataskala-licking-oh", reason: "upstream", status: "operational" }]);
    expect(formatStatusOverrideWarning(warnings[0])).toMatch(/upstream status is operational/);
  });

  it("flags a site that left the registry", () => {
    const { warnings } = applyStatusOverrides([], { "servistar-westfield-ma": correction() });
    expect(statusOverrideFlags([], { "servistar-westfield-ma": correction() })).toEqual([
      formatStatusOverrideWarning({ id: "servistar-westfield-ma", reason: "missing" }),
    ]);
    expect(warnings).toEqual([{ id: "servistar-westfield-ma", reason: "missing" }]);
  });

  it("rejects a correction that is not a denied appeal", () => {
    expect(() => parseStatusOverrides({ "servistar-westfield-ma": { ...correction(), status: "operational" } })).toThrow(/denied_under_appeal/);
  });
});

describe("committed status corrections", () => {
  const overrides = parseStatusOverrides(statusOverridesFile);

  it("moves only Pataskala and Westfield, and leaves AWS Calvert cancelled", () => {
    expect(Object.keys(overrides).sort()).toEqual(["aligned-pataskala-licking-oh", "servistar-westfield-ma"]);
    const byId = new Map(sites.map((site) => [site.id, site]));
    for (const [id, override] of Object.entries(overrides)) {
      expect(byId.get(id), id).toMatchObject({
        status: "denied_under_appeal",
        statusSource: { url: override.sourceUrl, date: override.date },
      });
    }
    expect(byId.get("aws-calvert-cliffs-md")?.status).toBe("cancelled");
    expect(sites.filter((site) => site.status === "denied_under_appeal").map((site) => site.id).sort()).toEqual(
      Object.keys(overrides).sort(),
    );
    expect(statusOverrideFlags(sites, overrides)).toEqual([]);
  });

  it("ranks Servistar first at 199 Servistar Industrial Way, Westfield, MA", () => {
    const site = sites.find((d) => d.id === "servistar-westfield-ma")!;
    expect(site.locationSource?.address).toBe("199 Servistar Industrial Way, Westfield, MA");
    expect(STATUS_LABELS[site.status]).toBe("Denied (under appeal)");
    const pool = dropCancelledUnlessOnly(sites);
    const ranked = nearest(site.lat, site.lon, pool, sites.length);
    expect(ranked[0].site.id).toBe(site.id);
    expect(ranked[0].miles).toBeLessThan(0.01);
  });

  it("says no active data centers when the only sites inside the radius are cancelled", () => {
    const site = sites.find((d) => d.id === "a1-data-center-millville-nj")!;
    expect(site.status).toBe("cancelled");
    const pool = dropCancelledUnlessOnly(sites);
    expect(pool.some((s) => s.id === site.id)).toBe(false);
    const ranked = nearest(site.lat, site.lon, pool, sites.length);
    const excluded = excludedCancelledMiles(site.lat, site.lon, sites);
    expect(ranked[0].miles).toBeGreaterThan(3);
    expect(ranked.filter((r) => r.miles <= 1)).toEqual([]);
    expect(excluded.some((miles) => miles <= 3)).toBe(true);
    expect(withinSummary(ranked.map((r) => r.miles), excluded)).toBe("No operating or planned data centers within 3 miles");
  });
});
