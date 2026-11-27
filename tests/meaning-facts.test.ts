import { describe, expect, it, vi } from "vitest";
import type { DataCenter } from "../lib/domain";
import { haversineMiles } from "../lib/geo";
import { hasBannedPhrase } from "../lib/meaning";
import { siteFacts } from "../lib/meaning-facts";
import { nearbyStreams } from "../lib/nearby-streams";
import { loadRegistry } from "../lib/registry";

function site(partial: Pick<DataCenter, "id" | "name" | "lat" | "lon" | "status"> & Partial<DataCenter>): DataCenter {
  return {
    operator: "Example",
    reception: null,
    facilityType: "data_center",
    city: "Town",
    county: "County",
    state: "VA",
    precision: "exact",
    capacityMw: 40,
    sourceConfidence: "high",
    sourceCount: 1,
    recordUpdated: "2026-01-01",
    profileUrl: "https://example.com",
    ...partial,
  };
}

describe("siteFacts", () => {
  const origin = { lat: 39, lon: -77 };
  const sites = [
    site({ id: "here", name: "Here", lat: 39, lon: -77, status: "operational", capacityMw: 120, operator: "Equinix" }),
    site({ id: "close", name: "Close", lat: 39.01, lon: -77, status: "operational", precision: "address" }),
    site({ id: "three", name: "Three", lat: 39.03, lon: -77, status: "permitted", precision: "approximate", operator: "  ", capacityMw: null }),
    site({ id: "ten", name: "Ten", lat: 39.12, lon: -77, status: "under_construction", precision: "address" }),
    site({ id: "twenty", name: "Twenty", lat: 39.3, lon: -77, status: "cancelled", precision: "representative_multi_site" }),
    site({ id: "far", name: "Far", lat: 39.5, lon: -77, status: "proposed" }),
  ];

  it("names the five closest and counts operating, planned, and cancelled inside each radius", () => {
    const facts = siteFacts(sites, origin.lat, origin.lon);
    const miles = Object.fromEntries(sites.map((item) => [item.id, haversineMiles(origin.lat, origin.lon, item.lat, item.lon)]));
    const closest = [...sites].sort((a, b) => miles[a.id] - miles[b.id] || a.name.localeCompare(b.name)).slice(0, 5);

    expect(facts.nearest.map((item) => item.name)).toEqual(closest.map((item) => item.name));
    expect(facts.nearest.map((item) => item.name)).not.toContain("Far");
    expect(facts.nearest.find((item) => item.name === "Here")).toMatchObject({
      miles: 0,
      status: "operational",
      operator: "Equinix",
      capacityMw: 120,
      pin: "exact",
      rough: false,
    });
    expect(facts.nearest.find((item) => item.name === "Three")).toMatchObject({ operator: null, capacityMw: null, pin: "city or county center", rough: true });
    expect(facts.roughPins).toBe(true);

    for (const withinMi of [3, 10, 25] as const) {
      const inside = sites.filter((item) => miles[item.id] <= withinMi);
      const count = facts.counts.find((item) => item.withinMi === withinMi)!;
      expect(count.operating).toBe(inside.filter((item) => item.status === "operational").length);
      expect(count.underConstructionOrProposed).toBe(
        inside.filter((item) => item.status === "under_construction" || item.status === "permitted" || item.status === "proposed").length,
      );
      expect(count.cancelled).toBe(inside.filter((item) => item.status === "cancelled").length);
    }
    expect(facts.counts[0].operating).toBeGreaterThan(0);
    expect(facts.counts[2].cancelled).toBe(1);
    expect(facts.counts[0].cancelled).toBe(0);
  });

  it("does not call a pin rough when every nearby pin is exact or a street address", () => {
    const facts = siteFacts(
      [site({ id: "a", name: "A", lat: 39, lon: -77, status: "operational" }), site({ id: "b", name: "B", lat: 39.01, lon: -77, status: "operational", precision: "address" })],
      39,
      -77,
    );
    expect(facts.roughPins).toBe(false);
    expect(facts.nearest.map((item) => item.pin)).toEqual(["exact", "street address"]);
  });
});

describe("hasBannedPhrase", () => {
  it("flags safety, health, and regulation claims and lets a plain distance through", () => {
    expect(hasBannedPhrase("You're safe here.")).toBe(true);
    expect(hasBannedPhrase("This is dangerous.")).toBe(true);
    expect(hasBannedPhrase("There is a health risk.")).toBe(true);
    expect(hasBannedPhrase("No regulation applies.")).toBe(true);
    expect(hasBannedPhrase("The nearest operating site is 2.2 miles away, at a city center.")).toBe(false);
  });
});

describe("nearbyStreams", () => {
  it("keeps impaired segments inside 5 miles and drops a failure to not included", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        features: [
          {
            attributes: {
              assessmentunitidentifier: "near",
              assessmentunitname: "Near Creek",
              ircategory: "5",
              reportingcycle: "2024",
              organizationid: "VA",
              pathogens: "Cause",
            },
            geometry: { paths: [[[-77, 39], [-77.001, 39]]] },
          },
          {
            attributes: {
              assessmentunitidentifier: "far",
              assessmentunitname: "Far Creek",
              ircategory: "4A",
              reportingcycle: "2024",
              organizationid: "VA",
            },
            geometry: { paths: [[[-76.5, 39], [-76.4, 39]]] },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const facts = await nearbyStreams(39, -77, fetchImpl);
    expect(facts.included).toBe(true);
    if (!facts.included) return;
    expect(facts.nearest.map((stream) => stream.name)).toEqual(["Near Creek"]);
    expect(facts.nearest[0].causes).toContain("bacteria");
    expect(facts.count).toBe(1);

    const down = vi.fn(async () => {
      throw new Error("timeout");
    }) as unknown as typeof fetch;
    expect(await nearbyStreams(39, -77, down)).toEqual({
      included: false,
      reason: "Impaired streams from EPA ATTAINS were not included.",
    });
  });
});

describe("the registry at the sample locations", () => {
  const registry = loadRegistry();

  it("finds a dense cluster of operating sites around Ashburn", () => {
    const facts = siteFacts(registry, 39.0438, -77.4874);
    const within10 = facts.counts.find((count) => count.withinMi === 10)!;
    expect(facts.nearest).toHaveLength(5);
    expect(within10.operating).toBeGreaterThan(10);
  });

  it("finds operating sites as the nearest to downtown Austin", () => {
    const facts = siteFacts(registry, 30.2672, -97.7431);
    expect(facts.nearest[0].status).toBe("operational");
    expect(facts.nearest[0].miles).toBeLessThan(5);
  });

  it("finds a cancelled site as the nearest to the Indianapolis Pike Township pin", () => {
    const facts = siteFacts(registry, 39.9242, -86.2031);
    expect(facts.nearest[0].status).toBe("cancelled");
    expect(facts.nearest[0].name).toContain("Pike Township");
  });

  it("finds little within 25 miles of Jordan, Montana", () => {
    const facts = siteFacts(registry, 47.3211, -106.9103);
    const within25 = facts.counts.find((count) => count.withinMi === 25)!;
    expect(within25.operating + within25.underConstructionOrProposed + within25.cancelled).toBeLessThan(3);
    expect(facts.nearest[0].miles).toBeGreaterThan(25);
  });
});
