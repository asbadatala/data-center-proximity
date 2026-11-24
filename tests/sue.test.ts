import { describe, expect, it } from "vitest";
import { parseSueCsv, withinBbox } from "../scripts/lib/sue";

const HEADER =
  "id,name,operator,company,facility_type,status,community_reception,source_confidence,city,county,state,latitude,longitude,coordinate_precision,capacity_mw_planned,capacity_mw_operational,record_updated,source_count,profile_url";

const row = (overrides: Partial<Record<string, string>> = {}) => {
  const base: Record<string, string> = {
    id: "aligned-iad-01-va",
    name: "Aligned IAD-01",
    operator: "Aligned Data Centers",
    company: "",
    facility_type: "data_center",
    status: "operational",
    community_reception: "",
    source_confidence: "reported",
    city: "Ashburn",
    county: "Loudoun",
    state: "VA",
    latitude: "39.0136079",
    longitude: "-77.4705563",
    coordinate_precision: "exact",
    capacity_mw_planned: "",
    capacity_mw_operational: "60",
    record_updated: "2026-09-01",
    source_count: "4",
    profile_url: "https://suedatacenters.org/data-centers/aligned-iad-01-va",
  };
  const merged = { ...base, ...overrides };
  return HEADER.split(",")
    .map((k) => {
      const v = merged[k] ?? "";
      return v.includes(",") ? `"${v}"` : v;
    })
    .join(",");
};

const csv = (...rows: string[]) => [HEADER, ...rows].join("\n") + "\n";

describe("parseSueCsv", () => {
  it("parses a valid row into a typed data center", () => {
    const { rows, rejected } = parseSueCsv(csv(row()));
    expect(rejected).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "aligned-iad-01-va",
      name: "Aligned IAD-01",
      operator: "Aligned Data Centers",
      status: "operational",
      reception: null,
      lat: 39.0136079,
      lon: -77.4705563,
      precision: "exact",
      capacityMw: 60,
      sourceCount: 4,
    });
  });

  it("strips a UTF-8 byte-order mark and keeps quoted commas", () => {
    const { rows } = parseSueCsv("\ufeff" + csv(row({ operator: "QTS, Compass" })));
    expect(rows[0].id).toBe("aligned-iad-01-va");
    expect(rows[0].operator).toBe("QTS, Compass");
  });

  it("keeps cancelled and contested sites", () => {
    const { rows } = parseSueCsv(
      csv(row({ id: "a", status: "cancelled", community_reception: "opposed" }), row({ id: "b", community_reception: "contested" })),
    );
    expect(rows.map((r) => [r.status, r.reception])).toEqual([
      ["cancelled", "opposed"],
      ["operational", "contested"],
    ]);
  });

  it("rejects rows with missing coordinates instead of crashing", () => {
    const { rows, rejected } = parseSueCsv(csv(row({ id: "ok" }), row({ id: "nocoords", latitude: "", longitude: "" })));
    expect(rows.map((r) => r.id)).toEqual(["ok"]);
    expect(rejected).toEqual([{ line: 3, id: "nocoords", reason: "missing coordinates" }]);
  });

  it("rejects unknown statuses, missing ids and out-of-range coordinates", () => {
    const { rows, rejected } = parseSueCsv(
      csv(row({ id: "x", status: "rumored" }), row({ id: "" }), row({ id: "y", latitude: "139" }), row({ id: "z", longitude: "abc" })),
    );
    expect(rows).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual([
      'unknown status "rumored"',
      "missing id",
      "coordinates out of range",
      "missing coordinates",
    ]);
  });

  it("treats an unknown reception as not stated", () => {
    const { rows } = parseSueCsv(csv(row({ community_reception: "lukewarm" })));
    expect(rows[0].reception).toBeNull();
  });

  it("keeps every precision the registry uses, and rejects one it doesn't", () => {
    const precisions = ["exact", "address", "approximate", "representative_multi_site"];
    const { rows } = parseSueCsv(csv(...precisions.map((p) => row({ id: p, coordinate_precision: p }))));
    expect(rows.map((r) => r.precision)).toEqual(precisions);
    const { rows: none, rejected } = parseSueCsv(csv(row({ coordinate_precision: "" }), row({ id: "b", coordinate_precision: "zip" })));
    expect(none).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual(['unknown coordinate_precision ""', 'unknown coordinate_precision "zip"']);
  });

  it("keeps sites anywhere in the country, and rejects a state that isn't a two-letter code", () => {
    const { rows, rejected } = parseSueCsv(
      csv(row({ id: "tx", state: "TX", latitude: "32.5", longitude: "-99.78" }), row({ id: "gu", state: "GU", latitude: "13.47", longitude: "144.75" }), row({ id: "x", state: "Texas" })),
    );
    expect(rows.map((r) => r.id)).toEqual(["tx", "gu"]);
    expect(rejected.map((r) => r.reason)).toEqual(['state "Texas" is not a two-letter code']);
  });

  it("logs short rows instead of throwing", () => {
    const { rows, rejected } = parseSueCsv(csv(row({ id: "ok" }), "broken,row"));
    expect(rows.map((r) => r.id)).toEqual(["ok"]);
    expect(rejected).toHaveLength(1);
  });

  it("fails loudly if the file format changes", () => {
    expect(() => parseSueCsv("foo,bar\n1,2\n")).toThrow(/missing columns/);
  });
});

describe("withinBbox", () => {
  it("keeps points inside the box and drops the rest", () => {
    const box = { minLat: 38.4, maxLat: 39.4, minLon: -78.0, maxLon: -77.0 };
    expect(withinBbox({ lat: 39.0136, lon: -77.4706 }, box)).toBe(true); // Ashburn
    expect(withinBbox({ lat: 37.199, lon: -77.363 }, box)).toBe(false); // Petersburg
  });
});
