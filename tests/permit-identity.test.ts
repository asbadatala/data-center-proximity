import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { censusUrl, parseCensus } from "../scripts/lib/geocode";
import { permitIdentity } from "../scripts/lib/permit-identity";

// The cover pages of real permits, as pdf.js extracts them, from the holder's name to "in accordance with the Conditions".
const cover = (id: string) => permitIdentity(readFileSync(path.join(__dirname, "fixtures", "permits", `cover-${id}.txt`), "utf8"));

describe("permitIdentity", () => {
  it("reads the addresses and labels of a permit that covers several buildings", () => {
    const id = cover("74155-4");
    expect(id.addresses).toEqual([
      { street: "21955 Loudoun County Parkway", label: "LC1A" },
      { street: "44621 Waxpool Road", label: "LC2" },
      { street: "44631 Waxpool Road", label: "LC3" },
    ]);
    expect(id.city).toBe("Ashburn");
    expect([...id.codes].sort()).toEqual(["lc1", "lc1a", "lc1b", "lc2", "lc3"]);
  });

  it("reads building labels printed in parentheses after the address", () => {
    const id = cover("74120-7");
    expect(id.addresses.map((a) => `${a.label}: ${a.street}`)).toEqual([
      "VA3: 44245 Gigabit Plaza",
      "VA4: 44760 Gigabit Plaza",
      "VA5: 44761 Gigabit Plaza",
      "VA6: 44495 Gigabit Plaza",
      "VA7: 44395 Gigabit Plaza",
    ]);
  });

  it("reads a code beside the holder's name and ignores the holder's mailing address", () => {
    const id = cover("73370-16");
    expect(id.codes).toEqual(new Set(["acc10"]));
    expect(id.buildingCodes).toEqual(new Set());
    expect(id.addresses.map((a) => a.street)).toEqual(["21744 Sir Timothy Drive"]);
  });

  it("reads 'Building DC3' printed beside the address", () => {
    const id = cover("73199-3");
    expect(id.codes).toEqual(new Set(["dc3"]));
    expect(id.buildingCodes).toEqual(new Set(["dc3"]));
    expect(id.addresses.map((a) => a.street)).toEqual(["44470 Chilum Place"]);
  });

  it("is empty for text that isn't a permit cover page", () => {
    expect(permitIdentity("Nothing to see here.")).toEqual({ addresses: [], codes: new Set(), buildingCodes: new Set(), city: null });
  });
});

describe("parseCensus", () => {
  it("reads the first address match", () => {
    const body = JSON.stringify({
      result: { addressMatches: [{ coordinates: { x: -77.4466, y: 39.0127 }, matchedAddress: "44470 CHILUM PL, ASHBURN, VA, 20147" }] },
    });
    expect(parseCensus(body)).toEqual({ lat: 39.0127, lon: -77.4466, matched: "44470 CHILUM PL, ASHBURN, VA, 20147" });
  });

  it("returns null when nothing matched and rejects an unexpected response", () => {
    expect(parseCensus(JSON.stringify({ result: { addressMatches: [] } }))).toBeNull();
    expect(() => parseCensus("{}")).toThrow(/unexpected response/);
  });

  it("builds a one-line address query", () => {
    expect(censusUrl("1 Main St, Ashburn VA")).toContain("address=1+Main+St%2C+Ashburn+VA");
  });
});
