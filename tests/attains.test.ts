import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COVERAGE_BOUNDS } from "../lib/domain";
import { attainsQueryUrl, dedupeStreamFeatures, toImpairedStreams } from "../lib/attains";

// Features from EPA's ATTAINS map service: Dutchman Creek and Milltown Creek, each returned five times.
const body = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-lines.json"), "utf8"));

describe("toImpairedStreams", () => {
  const streams = toImpairedStreams(body);

  it("keeps one feature per assessment unit, with each repeated path once", () => {
    expect(body.features).toHaveLength(10);
    expect(streams.features.map((f) => [f.properties.id, f.geometry.coordinates.length])).toEqual([
      ["VAN-A01R_DUT01A06", 1],
      ["VAN-A02R_MIH01A06", 1],
    ]);
    expect(streams.features[0].geometry.coordinates[0]).toEqual(body.features[0].geometry.paths[0]);
  });

  it("lists only the cause groups EPA marks as a cause", () => {
    expect(streams.features[0].properties).toEqual({
      id: "VAN-A01R_DUT01A06",
      name: "Dutchman Creek",
      org: "21VASWCB",
      category: "5",
      // Pathogens are "Insufficient Information" here, and oxygen "Meeting Criteria".
      causes: "impaired aquatic life, cause unknown",
      cycle: 2024,
    });
    expect(streams.features[1].properties.causes).toBe("impaired aquatic life, cause unknown, bacteria (pathogens)");
  });

  it("refuses a truncated response", () => {
    expect(() => toImpairedStreams({ ...body, exceededTransferLimit: true })).toThrow("more features than one query returns");
  });
});

describe("repeated segments", () => {
  // Recorded 2026-11-24: Atlanta's Proctor Creek and Woodall Creek each come back twice, a few hundred meters apart.
  const atlanta = toImpairedStreams(JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-map", "tile-ga-atlanta.json"), "utf8")));

  it("keeps the longer drawing of a segment EPA published twice", () => {
    const proctor = atlanta.features.find((f) => f.properties.id === "GAR031300020103")!;
    const woodall = atlanta.features.find((f) => f.properties.id === "GAR031300011209")!;
    expect(atlanta.features.filter((f) => f.properties.id === proctor.properties.id)).toHaveLength(1);
    expect(proctor.geometry.coordinates).toHaveLength(1);
    expect(proctor.geometry.coordinates[0]).toHaveLength(79);
    expect(woodall.geometry.coordinates[0]).toHaveLength(22);
  });

  it("collapses the same stream when two tiles both return it whole", () => {
    const [one] = atlanta.features;
    const copy = { ...one, geometry: { type: "MultiLineString" as const, coordinates: one.geometry.coordinates.map((p) => p.map((c) => [...c])) } };
    expect(dedupeStreamFeatures([one, copy])).toHaveLength(1);
  });
});

describe("attainsQueryUrl", () => {
  it("asks for Virginia's Category 4 and 5 waters in the area, simplified", () => {
    const params = new URL(attainsQueryUrl(COVERAGE_BOUNDS, { state: "VA" })).searchParams;
    expect(params.get("where")).toBe("state = 'VA' AND (ircategory LIKE '4%' OR ircategory LIKE '5%')");
    expect(params.get("geometry")).toBe("-77.96,38.47,-77.04,39.33");
    expect(params.get("maxAllowableOffset")).toBe("0.0005");
  });
});
