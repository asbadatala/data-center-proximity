import { describe, expect, it } from "vitest";
import { applyQuery } from "../lib/apply-query";
import type { DataCenter } from "../lib/domain";
import type { MapQuery } from "../lib/map-query";

const origin = { lat: 39.9612, lon: -82.9988, label: "Columbus, OH" };

function site(partial: Partial<DataCenter> & Pick<DataCenter, "id" | "lat" | "lon">): DataCenter {
  return {
    name: partial.id,
    operator: "Example",
    status: "operational",
    reception: null,
    facilityType: "data_center",
    city: "Columbus",
    county: "Franklin",
    state: "OH",
    precision: "exact",
    capacityMw: 10,
    sourceConfidence: "confirmed",
    sourceCount: 1,
    recordUpdated: "2026-01-01",
    profileUrl: "https://example.test/site",
    ...partial,
  };
}

const registry: DataCenter[] = [
  site({ id: "ms-close", lat: 39.9612, lon: -82.9988, operator: "Microsoft", capacityMw: 150, name: "Microsoft Close" }),
  site({
    id: "google-near",
    lat: 40.05,
    lon: -82.9988,
    operator: "Google",
    capacityMw: 40,
    status: "proposed",
    reception: "contested",
    precision: "approximate",
    name: "Google Near",
  }),
  site({ id: "ms-far", lat: 41.5, lon: -82.9988, operator: "Microsoft", capacityMw: 200, name: "Microsoft Far" }),
  site({
    id: "amazon-tx",
    lat: 29.76,
    lon: -95.37,
    operator: "Amazon Web Services",
    capacityMw: 80,
    state: "TX",
    county: "Harris",
    city: "Houston",
    facilityType: "crypto_mining",
    reception: "opposed",
    status: "proposed",
    name: "Amazon Houston",
  }),
  site({ id: "unknown-mw", lat: 39.97, lon: -83.01, operator: "Equinix", capacityMw: null, name: "Equinix Unknown" }),
  site({ id: "alpha", lat: 39.97, lon: -83.0, operator: "Same", capacityMw: 50, name: "Alpha" }),
  site({ id: "beta", lat: 39.98, lon: -83.0, operator: "Same", capacityMw: 50, name: "Beta" }),
];

function near(partial: Partial<Extract<MapQuery, { mode: "near" }>> = {}): Extract<MapQuery, { mode: "near" }> {
  return {
    mode: "near",
    place: "Columbus",
    radius_mi: 20,
    sort: "distance",
    states: [],
    county: null,
    status: [],
    operator: null,
    reception: [],
    facility_type: null,
    capacity_mw_min: null,
    capacity_mw_max: null,
    limit: 50,
    ...partial,
  };
}

describe("applyQuery", () => {
  it("keeps sites inside the radius, notes approximate points, and sorts by distance", () => {
    const result = applyQuery(registry, near(), origin);
    expect(result.matches.map((match) => match.site.id)).toEqual(["ms-close", "alpha", "unknown-mw", "beta", "google-near"]);
    expect(result.total).toBe(5);
    expect(result.matches[0].miles).toBe(0);
    expect(result.matches.every((match) => (match.miles ?? Infinity) <= 20)).toBe(true);
    expect(result.radiusUsesApproximatePoints).toBe(true);
    expect(result.omittedUnknownCapacity).toBe(false);
  });

  it("does not flag the radius when every site inside it is exact", () => {
    const exactOnly = registry.filter((site) => site.precision === "exact");
    const result = applyQuery(exactOnly, near({ radius_mi: 5 }), origin);
    expect(result.matches.map((match) => match.site.id)).not.toContain("google-near");
    expect(result.radiusUsesApproximatePoints).toBe(false);
  });

  it("filters status, reception, county, state, facility, and a fuzzy operator", () => {
    const operating = applyQuery(registry, near({ status: ["operational"] }), origin);
    expect(operating.matches.map((match) => match.site.id)).not.toContain("google-near");

    const contested = applyQuery(registry, near({ reception: ["contested"], radius_mi: 30 }), origin);
    expect(contested.matches.map((match) => match.site.id)).toEqual(["google-near"]);

    const franklin = applyQuery(registry, near({ county: "franklin county" }), origin);
    expect(franklin.matches.every((match) => match.site.county === "Franklin")).toBe(true);

    const texas = applyQuery(
      registry,
      {
        mode: "catalog",
        sort: "capacity",
        states: ["TX"],
        county: null,
        status: ["proposed"],
        operator: null,
        reception: ["opposed"],
        facility_type: "crypto_mining",
        capacity_mw_min: null,
        capacity_mw_max: null,
        limit: 50,
      },
      null,
    );
    expect(texas.matches.map((match) => match.site.id)).toEqual(["amazon-tx"]);
    expect(texas.matches[0].miles).toBeNull();

    const microsoft = applyQuery(registry, near({ operator: "microsoft", radius_mi: 500 }), origin);
    expect(microsoft.matches.map((match) => match.site.id)).toEqual(["ms-close", "ms-far"]);

    const aws = applyQuery(
      registry,
      {
        mode: "catalog",
        sort: "capacity",
        states: [],
        county: null,
        status: [],
        operator: "AWS",
        reception: [],
        facility_type: null,
        capacity_mw_min: null,
        capacity_mw_max: null,
        limit: 50,
      },
      null,
    );
    expect(aws.matches.map((match) => match.site.id)).toEqual(["amazon-tx"]);
  });

  it("drops sites with no stated capacity when a megawatt bound is set, and sorts the largest first", () => {
    const result = applyQuery(registry, near({ capacity_mw_min: 100, sort: "capacity", radius_mi: 500 }), origin);
    expect(result.matches.map((match) => match.site.id)).toEqual(["ms-far", "ms-close"]);
    expect(result.omittedUnknownCapacity).toBe(true);
  });

  it("breaks capacity ties by name and honors the limit", () => {
    const tied = applyQuery(
      registry,
      {
        mode: "catalog",
        sort: "capacity",
        states: [],
        county: null,
        status: [],
        operator: "Same",
        reception: [],
        facility_type: null,
        capacity_mw_min: null,
        capacity_mw_max: null,
        limit: 1,
      },
      null,
    );
    expect(tied.total).toBe(2);
    expect(tied.matches.map((match) => match.site.name)).toEqual(["Alpha"]);
  });

  it("refuses a near query that has no origin", () => {
    expect(() => applyQuery(registry, near(), null)).toThrow(/origin/);
  });
});
