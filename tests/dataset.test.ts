import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import overridesFile from "../data/precision-overrides.json";
import { DATA_CENTER_STATUSES, JURISDICTIONS, type DataCenter, type ParcelDataset } from "../lib/domain";
import { pinMoveMeters, parsePrecisionOverrides } from "../scripts/lib/precision-overrides";

const parcels = JSON.parse(readFileSync("public/data/parcels.json", "utf8")) as ParcelDataset;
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

describe("committed parcel dataset", () => {
  it("covers every jurisdiction with both owner and rental parcels", () => {
    expect(parcels.jurisdictions).toEqual(JURISDICTIONS.map((j) => j.id));
    for (let j = 0; j < parcels.jurisdictions.length; j++) {
      for (let t = 0; t < parcels.housingTypes.length; t++) {
        expect(parcels.points.some((p) => p[2] === j && p[3] === t)).toBe(true);
      }
    }
  });

  it("keeps every point inside Northern Virginia", () => {
    for (const [lon, lat] of parcels.points) {
      expect(lat).toBeGreaterThan(38.4);
      expect(lat).toBeLessThan(39.4);
      expect(lon).toBeGreaterThan(-78);
      expect(lon).toBeLessThan(-77);
    }
  });

  it("stays small enough to load quickly on a phone", () => {
    expect(readFileSync("public/data/parcels.json").length).toBeLessThan(500_000);
  });
});
