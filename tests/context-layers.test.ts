import { describe, expect, it } from "vitest";
import { CONTEXT_CREDITS, CONTEXT_HELP, classMeaning, polygonClasses } from "../lib/context-layers";
import { CONTEXT_STATE_KEY, DEFAULT_CONTEXT_STATE, parseContextState } from "../lib/context-state";
import { DEFAULT_MAP_LAYERS, MAP_LAYERS_KEY } from "../lib/map-layers";
import {
  LayerError,
  NRI_CLASSES,
  SIZE_BUDGETS,
  WRI_CLASSES,
  checkSize,
  classCounts,
  hazardFeatures,
  transmissionFeatures,
  waterFeatures,
} from "../scripts/lib/context-layers";
import manifest from "../data/layers-manifest.json";
import { statSync } from "node:fs";

const square = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
const line = { type: "LineString", coordinates: [[0, 0], [1, 1]] };
const fc = (features: { geometry: unknown; properties: Record<string, unknown> }[]) => ({
  type: "FeatureCollection",
  features: features.map((f) => ({ type: "Feature", ...f })),
});

const county = (props: Record<string, unknown> = {}) => ({
  geometry: square,
  properties: { STCOFIPS: "51107", COUNTY: "Loudoun", COUNTYTYPE: "County", STATEABBRV: "VA", RISK_RATNG: "Relatively Low", ...props },
});
const basin = (props: Record<string, unknown> = {}) => ({
  geometry: square,
  properties: { id: "b1", name_1: "Virginia", cat: 2, label: "Medium - High (20-40%)", ...props },
});
const wire = (props: Record<string, unknown> = {}) => ({
  geometry: line,
  properties: { ID: "1", VOLTAGE: 345, VOLT_CLASS: "345", OWNER: "DOMINION ENERGY", ...props },
});

describe("transmission voltage filter", () => {
  it("keeps 345 kV and up, and drops lower and unknown voltages", () => {
    const out = transmissionFeatures(
      fc([
        wire({ ID: "a", VOLTAGE: 345 }),
        wire({ ID: "b", VOLTAGE: 500, VOLT_CLASS: "500" }),
        wire({ ID: "c", VOLTAGE: 765, VOLT_CLASS: "735 AND ABOVE" }),
        wire({ ID: "d", VOLTAGE: 344.9 }),
        wire({ ID: "e", VOLTAGE: 230, VOLT_CLASS: "220-287" }),
        wire({ ID: "f", VOLTAGE: -999, VOLT_CLASS: "NOT AVAILABLE" }),
        wire({ ID: "g", VOLTAGE: -999999, VOLT_CLASS: "NOT AVAILABLE" }),
        wire({ ID: "h", VOLTAGE: null }),
        wire({ ID: "i", VOLTAGE: "unknown" }),
      ]),
    );
    expect(out.features.map((f) => [f.properties!.id, f.properties!.kv, f.properties!.cls])).toEqual([
      ["a", 345, "345"],
      ["b", 500, "500"],
      ["c", 765, "735 AND ABOVE"],
    ]);
  });

  it("keeps the owner, blanks HIFLD's NOT AVAILABLE, and rejects a class it doesn't know", () => {
    const out = transmissionFeatures(fc([wire(), wire({ ID: "2", OWNER: "NOT AVAILABLE" })]));
    expect(out.features.map((f) => f.properties!.owner)).toEqual(["DOMINION ENERGY", ""]);
    expect(() => transmissionFeatures(fc([wire({ VOLT_CLASS: "345-500" })]))).toThrow(/unexpected class "345-500"/);
  });

  it("fails when no line is left", () => {
    expect(() => transmissionFeatures(fc([wire({ VOLTAGE: 115 })]))).toThrow(LayerError);
  });
});

describe("class labels", () => {
  it("keeps FEMA's labels word for word and builds a county name", () => {
    const out = hazardFeatures(fc([county(), county({ STCOFIPS: "51510", COUNTY: "Alexandria", COUNTYTYPE: "City", RISK_RATNG: "Very High" })]));
    expect(out.features.map((f) => f.properties)).toEqual([
      { fips: "51107", name: "Loudoun County, VA", rating: "Relatively Low" },
      { fips: "51510", name: "Alexandria City, VA", rating: "Very High" },
    ]);
  });

  it("rejects a FEMA label that isn't one of its classes, or a renamed one", () => {
    expect(() => hazardFeatures(fc([county({ RISK_RATNG: "High" })]))).toThrow(/unexpected class "High"/);
    expect(() => hazardFeatures(fc([county({ RISK_RATNG: "very high" })]))).toThrow(LayerError);
    expect(() => hazardFeatures(fc([county({ RISK_RATNG: undefined })]))).toThrow(/missing RISK_RATNG/);
  });

  it("keeps WRI's category and label together, US states only", () => {
    const out = waterFeatures(fc([basin(), basin({ id: "b2", name_1: "Ontario" }), basin({ id: "b3", cat: -1, label: "Arid and Low Water Use" })]));
    expect(out.features.map((f) => f.properties!.label)).toEqual(["Medium - High (20-40%)", "Arid and Low Water Use"]);
    expect(() => waterFeatures(fc([basin({ cat: 2, label: "High (40-80%)" })]))).toThrow(/unexpected class 2/);
    expect(() => waterFeatures(fc([basin({ cat: 5, label: "Extreme" })]))).toThrow(LayerError);
  });

  it("gives every source class a legend color, so none falls through to the default", () => {
    for (const dark of [false, true]) {
      expect(polygonClasses("hazard", dark).map((s) => s.label)).toEqual([...NRI_CLASSES]);
      expect(polygonClasses("water", dark).map((s) => s.label)).toEqual(WRI_CLASSES.map((c) => c.label));
    }
  });

  it("fails on a missing geometry, and on no features at all", () => {
    expect(() => hazardFeatures(fc([{ geometry: line, properties: county().properties }]))).toThrow(/no Polygon/);
    expect(() => hazardFeatures(fc([]))).toThrow(/no features/);
    expect(() => waterFeatures(fc([basin({ name_1: "Ontario" })]))).toThrow(/no features/);
  });
});

describe("credits", () => {
  it("names each source, its license, and the HIFLD snapshot date", () => {
    expect(CONTEXT_CREDITS).toEqual({
      hazard: "FEMA NRI v1.20",
      water: "WRI Aqueduct 4.0 (CC BY 4.0)",
      transmission: "HIFLD lines, Feb 2025 snapshot",
    });
  });
});

describe("size budget", () => {
  it("passes at the budget and fails one byte over", () => {
    expect(() => checkSize("transmission", SIZE_BUDGETS.transmission)).not.toThrow();
    expect(() => checkSize("transmission", SIZE_BUDGETS.transmission + 1)).toThrow(/over its 2,600,000-byte budget/);
    expect(() => checkSize("hazard", 100, 99)).toThrow(LayerError);
  });

  it("holds every committed layer under its budget, and the manifest matches the files", () => {
    for (const [layer, file] of [
      ["hazard", "public/data/layers/hazard-risk.pmtiles"],
      ["water", "public/data/layers/water-stress.pmtiles"],
      ["transmission", "public/data/layers/transmission.pmtiles"],
    ] as const) {
      const bytes = statSync(file).size;
      expect(bytes, file).toBeLessThanOrEqual(SIZE_BUDGETS[layer]);
      expect(manifest[layer].bytes, file).toBe(bytes);
      expect(manifest[layer].features, file).toBeGreaterThan(0);
    }
  });
});

describe("idempotency", () => {
  it("gives the same output for the same input in any order, and when run on its own output", () => {
    const counties = [county({ STCOFIPS: "51510", COUNTY: "Alexandria", COUNTYTYPE: "City" }), county()];
    const once = hazardFeatures(fc(counties));
    expect(hazardFeatures(fc([...counties].reverse()))).toEqual(once);
    expect(JSON.stringify(hazardFeatures(fc(counties)))).toBe(JSON.stringify(once));
    const wires = [wire({ ID: "b", VOLTAGE: 500, VOLT_CLASS: "500" }), wire({ ID: "a" })];
    expect(transmissionFeatures(fc(wires))).toEqual(transmissionFeatures(fc([...wires].reverse())));
    const basins = [basin({ id: "z" }), basin({ id: "a" })];
    expect(waterFeatures(fc(basins))).toEqual(waterFeatures(fc([...basins].reverse())));
  });

  it("counts every class in legend order", () => {
    const out = hazardFeatures(fc([county(), county({ STCOFIPS: "1", RISK_RATNG: "Very High" })]));
    expect(classCounts(out, "rating", NRI_CLASSES)).toEqual({
      "Very High": 1,
      "Relatively High": 0,
      "Relatively Moderate": 0,
      "Relatively Low": 1,
      "Very Low": 0,
      "Insufficient Data": 0,
      "Not Applicable": 0,
    });
  });
});

describe("saved context layers", () => {
  it("starts with every context layer off, keeps one area and the lines, and drops junk", () => {
    expect(parseContextState(null)).toEqual({ area: null, transmission: false });
    expect(parseContextState(JSON.stringify({ area: "water", transmission: true }))).toEqual({ area: "water", transmission: true });
    expect(parseContextState(JSON.stringify({ area: "flood", transmission: "yes" }))).toEqual(DEFAULT_CONTEXT_STATE);
    expect(parseContextState("not json")).toEqual(DEFAULT_CONTEXT_STATE);
  });

  it("is saved apart from the other map layers, so the first page load never reads it", () => {
    expect(CONTEXT_STATE_KEY).not.toBe(MAP_LAYERS_KEY);
    expect(Object.keys(DEFAULT_MAP_LAYERS).sort()).toEqual(["basemap", "sites", "streams"]);
  });
});

describe("context layer help", () => {
  it("says which end of each scale is worse, in plain words", () => {
    expect(CONTEXT_HELP.hazard.scale).toEqual({ low: "Lower risk", high: "Higher risk" });
    expect(CONTEXT_HELP.water.scale).toEqual({ low: "Plenty of water", high: "Little to spare" });
    expect(CONTEXT_HELP.hazard.why).toMatch(/^Darker is worse/);
    expect(CONTEXT_HELP.water.why).toMatch(/^Darker is worse/);
    expect(CONTEXT_HELP.transmission.why).toMatch(/^Not good or bad/);
  });

  it("explains a tapped class against the rest of the country", () => {
    expect(classMeaning("hazard", "Very High")).toBe("Among the highest natural hazard risk in the US");
    expect(classMeaning("water", "Low (<10%)")).toBe("Among the lowest water stress in the US");
    expect(classMeaning("hazard", "Insufficient Data")).toBeNull();
  });
});
