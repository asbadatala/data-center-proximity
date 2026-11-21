import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ParcelPoint } from "../lib/domain";
import { bandParcels, countByBand, parseParcelDataset } from "../lib/parcel-bands";

// One degree of latitude is about 69.1 miles.
const MI = 1 / 69.09;
const site = { lat: 39, lon: -77.5 };
const points: ParcelPoint[] = [
  [-77.5, 39 + 0.1 * MI, 0, 0],
  [-77.5, 39 + 0.4 * MI, 0, 0],
  [-77.5, 39 + 2 * MI, 1, 0],
  [-77.5, 39 + 10 * MI, 2, 0],
  [-77.5, 39 + 0.1 * MI, 3, 1],
];

describe("bandParcels", () => {
  it("keeps only the chosen housing type and bands by nearest site", () => {
    const owner = bandParcels(points, "owner", [site]);
    expect(owner.map((p) => p.band)).toEqual([0, 1, 3, 5]);
    expect(bandParcels(points, "rental", [site]).map((p) => p.band)).toEqual([0]);
  });

  it("uses the closest of several sites", () => {
    const far = { lat: 39 + 6 * MI, lon: -77.5 };
    expect(bandParcels(points, "owner", [site, far]).map((p) => p.band)).toEqual([0, 1, 3, 4]);
  });

  it("puts everything in the farthest band when no sites are shown", () => {
    expect(bandParcels(points, "owner", []).every((p) => p.band === 5)).toBe(true);
  });

  it("counts parcels per band", () => {
    expect(countByBand(bandParcels(points, "owner", [site]))).toEqual([1, 1, 0, 1, 0, 1]);
  });
});

describe("parseParcelDataset", () => {
  it("accepts the committed parcel file", () => {
    const data = parseParcelDataset(JSON.parse(readFileSync("public/data/parcels.json", "utf8")));
    expect(data.points.length).toBeGreaterThan(1000);
  });

  it("rejects malformed files", () => {
    expect(() => parseParcelDataset(null)).toThrow();
    expect(() => parseParcelDataset({ points: [] })).toThrow();
    const good = JSON.parse(readFileSync("public/data/parcels.json", "utf8"));
    expect(() => parseParcelDataset({ ...good, points: [[-77, 39, 0]] })).toThrow(/malformed/);
    expect(() => parseParcelDataset({ ...good, housingTypes: ["rental", "owner"] })).toThrow(/housing/);
  });
});
