import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import locationOverridesFile from "../data/location-overrides.json";
import overridesFile from "../data/precision-overrides.json";
import withheldGuard from "../data/withheld-guard.json";
import { DATA_CENTER_STATUSES, type DataCenter } from "../lib/domain";
import { parseLocationOverrides } from "../scripts/lib/location-overrides";
import { pinMoveMeters, parsePrecisionOverrides } from "../scripts/lib/precision-overrides";
import { applyDisplayNames, stateBboxMismatches } from "../scripts/lib/site-display";
import { pointHash } from "../scripts/lib/sources";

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
    // A merged Salem, VA site is also "Google Data Center", so both now carry a qualifier.
    expect(dcs.find((d) => d.id === "google-storey-county-nv")?.name).toBe("Google Data Center (Google, NV)");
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

describe("published coordinates", () => {
  // Data Centers Near Me withholds Cleanview's coordinates. The build hashes each one into withheld-guard.json.
  // A Sue pin that sits on the same spot was published by Sue first and is not moved by the merge, so only a point
  // that a merged source placed (pointFrom) counts.
  it("publishes no coordinate from a coordinateWithheld record", () => {
    const withheld = new Set(withheldGuard.hashes);
    expect(withheld.size).toBeGreaterThan(300);
    const placed = dcs.filter((d) => d.pointFrom);
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.filter((d) => withheld.has(pointHash(d.lat, d.lon))).map((d) => d.id)).toEqual([]);
    const pins = (JSON.parse(readFileSync("public/data/sites.geojson", "utf8")) as { features: { properties: { id: string }; geometry: { coordinates: [number, number] } }[] }).features;
    const placedIds = new Set(placed.map((d) => d.id));
    expect(
      pins.filter((f) => placedIds.has(f.properties.id) && withheld.has(pointHash(f.geometry.coordinates[1], f.geometry.coordinates[0]))),
    ).toEqual([]);
  });

  it("lists every site's sources: Sue first for a registry site, and the one that placed the pin", () => {
    for (const d of dcs) {
      const names = (d.sources ?? []).map((s) => s.name);
      expect(names.length, d.id).toBeGreaterThan(0);
      if (d.profileUrl.startsWith("https://suedatacenters.org/")) expect(names[0], d.id).toBe("SueDataCenters.org");
      if (d.pointFrom) expect(names, d.id).toContain(d.pointFrom.source);
    }
  });
});
