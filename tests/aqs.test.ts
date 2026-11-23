import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { COVERAGE_BOUNDS } from "../lib/domain";
import { nearestMonitors, type AirMonitor } from "../lib/environment";
import { parseAnnualMonitors, parseCsvLine, unzipFirst } from "../scripts/lib/aqs";

// Rows from EPA's 2025 annual concentration by monitor file: Broad Run High School, Lee District
// Park, McMillan (D.C.), and one California monitor outside the area.
const csv = readFileSync(path.join(__dirname, "fixtures", "aqs-annual-2025.csv"), "utf8");
const AREA: [[number, number], [number, number]] = [
  [COVERAGE_BOUNDS[0][0] - 0.3, COVERAGE_BOUNDS[0][1] - 0.3],
  [COVERAGE_BOUNDS[1][0] + 0.3, COVERAGE_BOUNDS[1][1] + 0.3],
];

describe("parseAnnualMonitors", () => {
  const monitors = parseAnnualMonitors(csv, AREA);

  it("reads the annual PM2.5 and NO2 means for each monitor in the area", () => {
    expect(monitors).toEqual([
      {
        id: "11-001-0043",
        name: "MCMILLAN NCore-PAMS",
        lat: 38.921847,
        lon: -77.013178,
        // Two NO2 monitors, both complete: the one with more samples. Two PM2.5 monitors: the
        // year-round one, as measured (events included), not the 121-sample one.
        readings: { no2: { mean: 7.678995, complete: true }, pm25: { mean: 6.632877, complete: true } },
      },
      {
        id: "51-059-0030",
        name: "Lee District Park",
        lat: expect.any(Number),
        lon: expect.any(Number),
        readings: { pm25: { mean: 6.215616, complete: true } },
      },
      {
        id: "51-107-1005",
        name: "Broad Run High School, Ashburn",
        lat: 39.02473,
        lon: -77.48925,
        readings: { no2: { mean: 5.064059, complete: true }, pm25: { mean: 6.76858, complete: false } },
      },
    ]);
  });

  it("names all-caps sites in title case", () => {
    const row = csv.split("\n")[1].replace('"MCMILLAN  NCore-PAMS"', '"RIVER TERRACE"');
    expect(parseAnnualMonitors([csv.split("\n")[0], row].join("\n"), AREA)[0].name).toBe("River Terrace");
  });

  it("fails loudly when EPA renames a column", () => {
    expect(() => parseAnnualMonitors(csv.replace("Arithmetic Mean", "Mean"), AREA)).toThrow('no "Arithmetic Mean" column');
  });
});

describe("parseCsvLine", () => {
  it("handles quoted commas and escaped quotes", () => {
    expect(parseCsvLine('"a,b",1,"say ""hi""",')).toEqual(["a,b", "1", 'say "hi"', ""]);
  });
});

describe("unzipFirst", () => {
  it("inflates the single file in an archive", () => {
    const data = deflateRawSync("hello,csv\n");
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt16LE(5, 26);
    expect(unzipFirst(Buffer.concat([header, Buffer.from("a.csv"), data]))).toBe("hello,csv\n");
  });

  it("rejects anything else", () => {
    expect(() => unzipFirst(Buffer.from("<html>"))).toThrow("not a zip file");
  });
});

describe("nearestMonitors", () => {
  const monitor = (id: string, lat: number, readings: AirMonitor["readings"]): AirMonitor => ({ id, name: id, lat, lon: -77.5, readings });
  const both = { pm25: { mean: 7, complete: true }, no2: { mean: 5, complete: true } };
  const HOME = [39, -77.5] as const;

  it("shows all of the nearest monitor's readings on one line", () => {
    const lines = nearestMonitors(...HOME, [monitor("far", 39.5, both), monitor("near", 39.02, both)]);
    expect(lines.map((l) => [l.monitor.id, l.pollutants])).toEqual([["near", ["pm25", "no2"]]]);
    expect(lines[0].miles).toBeCloseTo(1.38, 2);
  });

  it("adds the nearest PM2.5 monitor when the nearest one doesn't measure it", () => {
    const lines = nearestMonitors(...HOME, [
      monitor("no2 only", 39.01, { no2: both.no2 }),
      monitor("pm far", 39.3, { pm25: both.pm25 }),
      monitor("pm mid", 39.1, { pm25: both.pm25 }),
    ]);
    expect(lines.map((l) => [l.monitor.id, l.pollutants])).toEqual([
      ["no2 only", ["no2"]],
      ["pm mid", ["pm25"]],
    ]);
  });

  it("is empty with no monitors", () => {
    expect(nearestMonitors(...HOME, [])).toEqual([]);
  });
});
