import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import overridesFile from "../data/precision-overrides.json";
import { DATA_CENTER_STATUSES, type DataCenter } from "../lib/domain";
import { pinMoveMeters, parsePrecisionOverrides } from "../scripts/lib/precision-overrides";

const dcs = dataCenters as DataCenter[];

describe("committed data center dataset", () => {
  it("has unique ids, known statuses and usable coordinates", () => {
    expect(new Set(dcs.map((d) => d.id)).size).toBe(dcs.length);
    for (const d of dcs) {
      expect(DATA_CENTER_STATUSES).toContain(d.status);
      expect(Number.isFinite(d.lat) && Number.isFinite(d.lon)).toBe(true);
      expect(d.name.length).toBeGreaterThan(0);
    }
  });

  it("keeps every checked pin labeled exact while that pin is still the verified point", () => {
    const overrides = parsePrecisionOverrides(overridesFile);
    const byId = new Map(dcs.map((d) => [d.id, d]));
    expect(Object.keys(overrides).length).toBeGreaterThan(0);
    for (const [id, override] of Object.entries(overrides)) {
      const site = byId.get(id);
      expect(site, id).toBeDefined();
      expect(pinMoveMeters(site!.lat, site!.lon, override.lat, override.lon), id).toBeLessThanOrEqual(100);
      expect(site!.precision, id).toBe("exact");
      expect(site!.lat, id).toBe(override.lat);
      expect(site!.lon, id).toBe(override.lon);
    }
  });

  it("still includes sites from each Northern Virginia county that hosts data centers, plus cancelled ones", () => {
    const counties = new Set(dcs.filter((d) => d.state === "VA").map((d) => d.county.replace(/ County$/, "")));
    for (const c of ["Loudoun", "Fairfax", "Prince William"]) expect(counties).toContain(c);
    expect(dcs.some((d) => d.status === "cancelled")).toBe(true);
  });
});
