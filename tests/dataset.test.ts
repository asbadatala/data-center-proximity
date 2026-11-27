import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import locationOverridesFile from "../data/location-overrides.json";
import overridesFile from "../data/precision-overrides.json";
import { DATA_CENTER_STATUSES, type DataCenter } from "../lib/domain";
import { parseLocationOverrides } from "../scripts/lib/location-overrides";
import { pinMoveMeters, parsePrecisionOverrides } from "../scripts/lib/precision-overrides";
import { applyDisplayNames, stateBboxMismatches } from "../scripts/lib/site-display";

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

  it("uses the Montana permit point for Kraken, keeps display names stable, and stays inside each tagged state", () => {
    const kraken = dcs.find((d) => d.id === "nydig-dfm-kraken-richland-mt");
    const override = parseLocationOverrides(locationOverridesFile)["nydig-dfm-kraken-richland-mt"];
    expect(kraken).toMatchObject({ lat: override.lat, lon: override.lon, precision: "exact", state: "MT" });
    expect(dcs.find((d) => d.id === "google-storey-county-nv")?.name).toBe("Google Data Center");
    expect(dcs.filter((d) => d.name === "Red Oak Campus")).toEqual([]);
    expect(new Set(dcs.map((d) => d.name)).size).toBe(dcs.length);
    expect(applyDisplayNames(dcs).map((d) => d.name)).toEqual(dcs.map((d) => d.name));
    expect(stateBboxMismatches(dcs)).toEqual([]);
  });

  it("still includes sites from each Northern Virginia county that hosts data centers, plus cancelled ones", () => {
    const counties = new Set(dcs.filter((d) => d.state === "VA").map((d) => d.county.replace(/ County$/, "")));
    for (const c of ["Loudoun", "Fairfax", "Prince William"]) expect(counties).toContain(c);
    expect(dcs.some((d) => d.status === "cancelled")).toBe(true);
  });
});
