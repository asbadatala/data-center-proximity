import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { nearestMonitors, readMonitorsDataset, type AirMonitor } from "../lib/environment";
import { EARTH_RADIUS_MILES, haversineMiles } from "../lib/geo";
import { parseAnnualMonitors, parseCsvLine, unzipFirst } from "../scripts/lib/aqs";

// Rows from EPA's 2025 annual concentration by monitor file: Broad Run High School, Lee District
// Park, McMillan (D.C.), a California monitor, Hilo (Hawaii), Bayamon (Puerto Rico) and a monitor in Nogales, Mexico.
const csv = readFileSync(path.join(__dirname, "fixtures", "aqs-annual-2025.csv"), "utf8");

describe("parseAnnualMonitors", () => {
  const monitors = parseAnnualMonitors(csv);

  it("reads the annual PM2.5 and NO2 means for every U.S. monitor, rounded to what the app shows", () => {
    expect(monitors).toEqual([
      {
        id: "06-007-0008",
        name: "Chico-East Avenue",
        lat: 39.7617,
        lon: -121.8405,
        readings: { pm25: { mean: 7.7, complete: false } },
      },
      {
        id: "11-001-0043",
        name: "MCMILLAN NCore-PAMS",
        lat: 38.9218,
        lon: -77.0132,
        // Two NO2 monitors, both complete: the one with more samples. Two PM2.5 monitors: the
        // year-round one, as measured (events included), not the 121-sample one.
        readings: { no2: { mean: 7.7, complete: true }, pm25: { mean: 6.6, complete: true } },
      },
      { id: "15-001-1006", name: "Hilo", lat: 19.7176, lon: -155.1105, readings: { pm25: { mean: 3.1, complete: true } } },
      {
        id: "51-059-0030",
        name: "Lee District Park",
        lat: expect.any(Number),
        lon: expect.any(Number),
        readings: { pm25: { mean: 6.2, complete: true } },
      },
      {
        id: "51-107-1005",
        name: "Broad Run High School, Ashburn",
        lat: 39.0247,
        lon: -77.4892,
        readings: { no2: { mean: 5.1, complete: true }, pm25: { mean: 6.8, complete: false } },
      },
      { id: "72-021-0010", name: "Bayamon", lat: 18.4201, lon: -66.1506, readings: { pm25: { mean: 6.3, complete: true } } },
    ]);
  });

  it("leaves out monitors in Mexico and Canada", () => {
    expect(monitors.map((m) => m.id)).not.toContain("80-026-0006");
    const canada = csv.split("\n")[1].replace('"11","001","0043"', '"CC","001","0043"');
    expect(parseAnnualMonitors([csv.split("\n")[0], canada].join("\n"))).toEqual([]);
  });

  it("skips a mean below zero, and the site when it has no other reading", () => {
    const [header, row] = csv.split("\n");
    const cells = parseCsvLine(row);
    cells[parseCsvLine(header).indexOf("Arithmetic Mean")] = "-0.31";
    const line = cells.map((c) => `"${c}"`).join(",");
    expect(parseAnnualMonitors([header, line].join("\n"))).toEqual([]);
  });

  it("names all-caps sites in title case", () => {
    const row = csv.split("\n")[1].replace('"MCMILLAN  NCore-PAMS"', '"RIVER TERRACE"');
    expect(parseAnnualMonitors([csv.split("\n")[0], row].join("\n"))[0].name).toBe("River Terrace");
  });

  it("fails loudly when EPA renames a column", () => {
    expect(() => parseAnnualMonitors(csv.replace("Arithmetic Mean", "Mean"))).toThrow('no "Arithmetic Mean" column');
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

  it("drops a monitor more than 50 miles away, and says nothing when every monitor is", () => {
    const deg = (miles: number) => (miles / EARTH_RADIUS_MILES) * (180 / Math.PI);
    const inside = monitor("inside", HOME[0] + deg(49), both);
    const outside = monitor("outside", HOME[0] + deg(51), both);
    expect(haversineMiles(HOME[0], HOME[1], inside.lat, inside.lon)).toBeLessThanOrEqual(50);
    expect(haversineMiles(HOME[0], HOME[1], outside.lat, outside.lon)).toBeGreaterThan(50);
    expect(nearestMonitors(...HOME, [outside, inside]).map((l) => l.monitor.id)).toEqual(["inside"]);
    expect(nearestMonitors(...HOME, [outside])).toEqual([]);
  });

  it("does not fill in a pollutant from a monitor beyond 50 miles", () => {
    const deg = (miles: number) => (miles / EARTH_RADIUS_MILES) * (180 / Math.PI);
    const lines = nearestMonitors(...HOME, [
      monitor("no2", HOME[0] + deg(2), { no2: both.no2 }),
      monitor("pm", HOME[0] + deg(80), { pm25: both.pm25 }),
    ]);
    expect(lines.map((l) => l.monitor.id)).toEqual(["no2"]);
  });
});

describe("readMonitorsDataset", () => {
  const dataset = { asOf: "2026-11-24", year: 2025, url: "https://aqs.epa.gov/x.zip", monitors: [
    { id: "1", name: "A", lat: 33.45, lon: -112.07, readings: { pm25: { mean: 8.1, complete: true } } },
  ] };

  it("accepts a well-formed dataset", () => {
    expect(readMonitorsDataset(JSON.parse(JSON.stringify(dataset)))).toEqual(dataset);
  });

  it("drops malformed monitors and readings, and rejects anything that isn't the dataset", () => {
    const bad = [{ id: 2, name: "B" }, { ...dataset.monitors[0], lat: "33" }, { ...dataset.monitors[0], readings: { pm25: { mean: "8", complete: true }, no2: { mean: 4, complete: true } } }];
    const read = readMonitorsDataset({ ...dataset, monitors: [...dataset.monitors, ...bad] });
    expect(read?.monitors.map((m) => m.readings)).toEqual([{ pm25: { mean: 8.1, complete: true } }, { no2: { mean: 4, complete: true } }]);
    for (const json of [null, "x", [], {}, { ...dataset, monitors: [] }, { ...dataset, year: "2025" }, { ...dataset, monitors: [bad[0]] }]) {
      expect(readMonitorsDataset(json)).toBeNull();
    }
  });

  it("reads the shipped public/data/air-monitors.json whole, nationwide, within its size budget", () => {
    const file = path.join(__dirname, "..", "public", "data", "air-monitors.json");
    const text = readFileSync(file, "utf8");
    const raw = JSON.parse(text);
    expect(text.length).toBeLessThan(200_000);
    expect(readMonitorsDataset(raw)?.monitors).toHaveLength(raw.monitors.length);
    const states = new Set(raw.monitors.map((m: AirMonitor) => m.id.slice(0, 2)));
    for (const code of ["04", "02", "15", "72", "06", "51"]) expect(states).toContain(code);
    expect(states).not.toContain("80");
  });
});
