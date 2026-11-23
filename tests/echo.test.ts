import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { echoReportUrl, isDataCenterIndustry, parseEchoFacilities } from "../scripts/lib/echo";

// Four facilities from ECHO's air facility search for Loudoun County.
const body = readFileSync(path.join(__dirname, "fixtures", "echo-loudoun.json"), "utf8");

describe("parseEchoFacilities", () => {
  const rows = parseEchoFacilities(body);

  it("reads compliance fields, dates and numbers", () => {
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({
      name: "ALIGNED DATA CENTERS IAD03",
      sourceId: "VA0000005110774247",
      street: "RELOCATION DRIVE",
      city: "STERLING",
      registryId: "110071903163",
      fips: "51107",
      naics: ["518210"],
      sics: [],
      lat: 38.9700316,
      lon: -77.464002,
      status: "Operating",
      classification: "80% Synthetic Minor Emissions",
      complianceStatus: "No Violation Identified",
      quartersInViolation: 0,
      inspections: 6,
      lastInspection: "2026-08-21",
      formalActions: 0,
      lastFormalAction: null,
      penaltiesUsd: 0,
      lastPenalty: null,
    });
  });

  it("tells data processing facilities from others", () => {
    expect(rows.map(isDataCenterIndustry)).toEqual([true, true, true, false]);
  });

  it("throws on ECHO errors so they aren't cached", () => {
    const throttled = JSON.stringify({ Results: { Error: { ErrorMessage: "Too many requests" } } });
    expect(() => parseEchoFacilities(throttled)).toThrow("Too many requests");
  });

  it("links the facility report by registry id", () => {
    expect(echoReportUrl("110071903163")).toBe("https://echo.epa.gov/detailed-facility-report?fid=110071903163");
  });
});
