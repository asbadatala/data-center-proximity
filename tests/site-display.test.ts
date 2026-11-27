import { describe, expect, it } from "vitest";
import type { DataCenter } from "../lib/domain";
import { applyDisplayNames, displayName, stateBboxMismatches } from "../scripts/lib/site-display";

const site = (partial: Pick<DataCenter, "id" | "name" | "city" | "operator" | "state" | "lat" | "lon">): DataCenter => ({
  status: "operational",
  reception: null,
  facilityType: "data_center",
  county: "",
  precision: "approximate",
  capacityMw: null,
  sourceConfidence: "reported",
  sourceCount: 1,
  recordUpdated: "2026-11-01",
  profileUrl: "",
  ...partial,
});

describe("displayName", () => {
  it("collapses repeated whitespace", () => {
    expect(displayName("Google  Data Center")).toBe("Google Data Center");
    expect(displayName("  Alpha\tBeta  ")).toBe("Alpha Beta");
  });

  it("strips a parenthetical that is only a status phrase", () => {
    expect(displayName("ArchGreen Doniphan Data Center (proposed)")).toBe("ArchGreen Doniphan Data Center");
    expect(displayName("Balico Data Center Campus and Gas Power Plant (withdrawn)")).toBe(
      "Balico Data Center Campus and Gas Power Plant",
    );
    expect(displayName("BlockOps Marion Bitcoin Mine (planned)")).toBe("BlockOps Marion Bitcoin Mine");
    expect(displayName("Culpeper Acquisitions Brandy Station Campus (denied)")).toBe(
      "Culpeper Acquisitions Brandy Station Campus",
    );
    expect(displayName("Giga Watt Mining Facility (former)")).toBe("Giga Watt Mining Facility");
    expect(displayName("Example Campus (under construction)")).toBe("Example Campus");
    expect(displayName("Example Campus (WITHDRAWN)")).toBe("Example Campus");
  });

  it("strips a trailing status clause that sits outside the parentheses", () => {
    expect(displayName("Boomtown Lawton Data Center, cancelled")).toBe("Boomtown Lawton Data Center");
    expect(displayName("Project Atlas (Coweta), withdrawn")).toBe("Project Atlas (Coweta)");
    expect(displayName("Crypto Colo Center McLouth Data Center (proposed), cancelled")).toBe(
      "Crypto Colo Center McLouth Data Center",
    );
  });

  it("drops only the status pieces of a mixed parenthetical", () => {
    expect(displayName("Sugar Hill Data Center (proposed, former Sugar Hill Golf Course)")).toBe(
      "Sugar Hill Data Center (former Sugar Hill Golf Course)",
    );
    expect(displayName("Eco-Yotta Data Center (proposed, County Route 9)")).toBe("Eco-Yotta Data Center (County Route 9)");
    expect(displayName("EdgeConneX MIA03 (Beacon Station, withdrawn)")).toBe("EdgeConneX MIA03 (Beacon Station)");
    expect(displayName("Green Digital Harrison Mine (proposed, withdrawn)")).toBe("Green Digital Harrison Mine");
    expect(displayName("Treetop East Fishkill Data Center (proposed, no application filed)")).toBe(
      "Treetop East Fishkill Data Center (no application filed)",
    );
    expect(displayName("San Mateo County Event Center Data Center (Global Stack proposal, dropped)")).toBe(
      "San Mateo County Event Center Data Center (Global Stack proposal)",
    );
  });

  it("keeps a former use, a former name, a year, and any other parenthetical that is not a status phrase", () => {
    expect(displayName("Bitfarms Sharon Facility (former Westinghouse plant)")).toBe(
      "Bitfarms Sharon Facility (former Westinghouse plant)",
    );
    expect(displayName("FirstLight Bedford Data Center (formerly ColoSpace)")).toBe(
      "FirstLight Bedford Data Center (formerly ColoSpace)",
    );
    expect(displayName("CleanSpark Limestone Bitcoin Mining Facility (closed 2026)")).toBe(
      "CleanSpark Limestone Bitcoin Mining Facility (closed 2026)",
    );
    expect(displayName("Coventry Mall Data Center (Shoppes at Coventry)")).toBe(
      "Coventry Mall Data Center (Shoppes at Coventry)",
    );
    expect(displayName("Cassville Data Center Campus (Undisclosed Developer)")).toBe(
      "Cassville Data Center Campus (Undisclosed Developer)",
    );
    expect(displayName("Lumen Miami 1 (5th Street, formerly Level(3) Miami)")).toBe(
      "Lumen Miami 1 (5th Street, formerly Level(3) Miami)",
    );
  });
});

describe("applyDisplayNames", () => {
  it("appends the city when that distinguishes two sites that share a name", () => {
    const sites = [
      site({ id: "a", name: "North Campus", city: "Austin", operator: "Acme", state: "TX", lat: 30, lon: -97 }),
      site({ id: "b", name: "North Campus", city: "Dallas", operator: "Acme", state: "TX", lat: 32, lon: -96 }),
    ];
    expect(applyDisplayNames(sites).map((s) => s.name)).toEqual(["North Campus (Austin)", "North Campus (Dallas)"]);
    expect(sites.map((s) => s.name)).toEqual(["North Campus", "North Campus"]);
  });

  it("appends the operator when both sites are in the same city", () => {
    const sites = [
      site({ id: "compass-red-oak-tx", name: "Red Oak Campus", city: "Red Oak", operator: "Compass Datacenters", state: "TX", lat: 32.5, lon: -96.8 }),
      site({ id: "databank-red-oak-tx", name: "Red Oak Campus", city: "Red Oak", operator: "DataBank", state: "TX", lat: 32.51, lon: -96.73 }),
    ];
    expect(applyDisplayNames(sites).map((s) => s.name)).toEqual([
      "Red Oak Campus (Compass Datacenters)",
      "Red Oak Campus (DataBank)",
    ]);
  });

  it("leaves a name alone when it is already unique, and a second pass changes nothing", () => {
    const sites = [
      site({ id: "a", name: "Google  Data Center", city: "", operator: "Google", state: "NV", lat: 39, lon: -119 }),
      site({ id: "b", name: "Red Oak Campus (DataBank)", city: "Red Oak", operator: "DataBank", state: "TX", lat: 32, lon: -96 }),
    ];
    const once = applyDisplayNames(sites);
    expect(once.map((s) => s.name)).toEqual(["Google Data Center", "Red Oak Campus (DataBank)"]);
    expect(applyDisplayNames(once)).toEqual(once);
  });
});

describe("stateBboxMismatches", () => {
  it("flags the Kraken registry point, which is in North Dakota, and accepts the Montana permit point", () => {
    const registry = site({
      id: "nydig-dfm-kraken-richland-mt",
      name: "NYDIG DFM Kraken Central Site",
      city: "Sidney vicinity (unincorporated)",
      operator: "NYDIG DFM",
      state: "MT",
      lat: 47.873,
      lon: -103.924,
    });
    const permit = { ...registry, lat: 47.934, lon: -104.137 };
    expect(stateBboxMismatches([registry]).map((m) => m.id)).toEqual(["nydig-dfm-kraken-richland-mt"]);
    expect(stateBboxMismatches([permit])).toEqual([]);
  });

  it("accepts a point inside the tagged state, including western Alaska across the antimeridian", () => {
    const nd = site({ id: "nd", name: "ND", city: "", operator: "", state: "ND", lat: 47.873, lon: -103.924 });
    const aleutian = site({ id: "ak", name: "AK", city: "", operator: "", state: "AK", lat: 52.0, lon: 174.0 });
    expect(stateBboxMismatches([nd, aleutian])).toEqual([]);
  });

  it("flags a point tagged Alaska that sits in the lower 48, and a state with no box", () => {
    const misplaced = site({ id: "nope", name: "Nope", city: "", operator: "", state: "AK", lat: 39, lon: -98 });
    const unknown = site({ id: "zz", name: "ZZ", city: "", operator: "", state: "ZZ", lat: 40, lon: -100 });
    expect(stateBboxMismatches([misplaced, unknown]).map((m) => m.id)).toEqual(["nope", "zz"]);
  });
});
