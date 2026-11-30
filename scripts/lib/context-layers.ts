/**
 * The three optional context layers: what each one keeps from its source, and the checks that fail the build.
 * Pure, so the build step and its tests share one definition.
 *
 * FEMA's and WRI's class labels are kept word for word. A label this file doesn't list fails the build, so a
 * source release that renames or re-bins its classes is caught before it reaches the map.
 */
import { createHash } from "node:crypto";
import { NRI_CLASSES, TRANSMISSION_CLASSES as DRAWN, WRI_CLASSES, type ContextLayerId } from "../../lib/context-layers";

export type LayerId = ContextLayerId;

export { NRI_CLASSES, WRI_CLASSES };
/** The HIFLD VOLT_CLASS words drawn. */
export const TRANSMISSION_CLASSES: readonly string[] = DRAWN.map((c) => c.cls);
export const MIN_KV = 345;

/** States and DC whose Aqueduct basins are kept: the contiguous US, Alaska and Hawaii. */
export const AQUEDUCT_STATES = new Set([
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia",
  "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine",
  "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada",
  "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma",
  "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont",
  "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
]);

/** Each output's ceiling in bytes. Measured at about 70% of it, so a source that doubles in detail fails. */
export const SIZE_BUDGETS: Record<LayerId, number> = {
  hazard: 4_500_000,
  water: 6_000_000,
  transmission: 2_600_000,
};

export const LAYER_FILES: Record<LayerId, string> = {
  hazard: "public/data/layers/hazard-risk.pmtiles",
  water: "public/data/layers/water-stress.pmtiles",
  transmission: "public/data/layers/transmission.pmtiles",
};

export class LayerError extends Error {}

type Feature = { type: "Feature"; geometry: { type: string; coordinates: unknown } | null; properties: Record<string, unknown> | null };
export type FeatureCollection = { type: "FeatureCollection"; features: Feature[] };

function features(layer: LayerId, fc: unknown): Feature[] {
  const list = (fc as FeatureCollection | null)?.features;
  if (!Array.isArray(list)) throw new LayerError(`${layer}: not a FeatureCollection`);
  return list;
}

function need(layer: LayerId, i: number, props: Record<string, unknown> | null, key: string): unknown {
  const v = props?.[key];
  if (v === undefined || v === null || v === "") throw new LayerError(`${layer}: feature ${i} is missing ${key}`);
  return v;
}

const POLYGON = new Set(["Polygon", "MultiPolygon"]);
const LINE = new Set(["LineString", "MultiLineString"]);

function geometry(layer: LayerId, i: number, f: Feature, kinds: Set<string>) {
  if (!f.geometry || !kinds.has(f.geometry.type)) throw new LayerError(`${layer}: feature ${i} has no ${[...kinds].join(" or ")}`);
  return f.geometry;
}

/** A tiny property set per county: its FEMA class and its name. Counties keep FEMA's order (by FIPS). */
export function hazardFeatures(fc: unknown): FeatureCollection {
  const out = features("hazard", fc).map((f, i) => {
    const rating = String(need("hazard", i, f.properties, "RISK_RATNG"));
    if (!(NRI_CLASSES as readonly string[]).includes(rating)) throw new LayerError(`hazard: unexpected class "${rating}" on feature ${i}`);
    const county = String(need("hazard", i, f.properties, "COUNTY"));
    const type = String(f.properties?.COUNTYTYPE ?? "");
    const state = String(need("hazard", i, f.properties, "STATEABBRV"));
    const fips = String(need("hazard", i, f.properties, "STCOFIPS"));
    // "Fairfax County, VA"; an independent city, borough or parish keeps its own word.
    const name = `${county}${type && !county.endsWith(type) ? ` ${type}` : ""}, ${state}`;
    return { type: "Feature" as const, geometry: geometry("hazard", i, f, POLYGON), properties: { fips, name, rating } };
  });
  if (out.length === 0) throw new LayerError("hazard: no features");
  out.sort((a, b) => cmp(a.properties.fips, b.properties.fips));
  return { type: "FeatureCollection", features: out };
}

/** US basins only, each with WRI's category and label, and the state it falls in. */
export function waterFeatures(fc: unknown): FeatureCollection {
  const out: Feature[] = [];
  features("water", fc).forEach((f, i) => {
    const state = String(need("water", i, f.properties, "name_1"));
    if (!AQUEDUCT_STATES.has(state)) return;
    const cat = Number(need("water", i, f.properties, "cat"));
    const label = String(need("water", i, f.properties, "label"));
    const known = WRI_CLASSES.find((c) => c.cat === cat);
    if (!known || known.label !== label) throw new LayerError(`water: unexpected class ${cat} "${label}" on feature ${i}`);
    const id = String(need("water", i, f.properties, "id"));
    out.push({ type: "Feature", geometry: geometry("water", i, f, POLYGON), properties: { id, state, cat, label } });
  });
  if (out.length === 0) throw new LayerError("water: no features");
  out.sort((a, b) => cmp(String(a.properties!.id), String(b.properties!.id)));
  return { type: "FeatureCollection", features: out };
}

/** 345 kV and up. HIFLD writes an unknown voltage as -999 or -999999; those, and a blank, are dropped. */
export function transmissionFeatures(fc: unknown): FeatureCollection {
  const out: Feature[] = [];
  features("transmission", fc).forEach((f, i) => {
    const kv = Number(f.properties?.VOLTAGE);
    if (!Number.isFinite(kv) || kv < MIN_KV) return;
    const cls = String(need("transmission", i, f.properties, "VOLT_CLASS"));
    if (!TRANSMISSION_CLASSES.includes(cls)) throw new LayerError(`transmission: unexpected class "${cls}" at ${kv} kV on feature ${i}`);
    const id = String(need("transmission", i, f.properties, "ID"));
    const owner = String(f.properties?.OWNER ?? "").trim();
    out.push({
      type: "Feature",
      geometry: geometry("transmission", i, f, LINE),
      properties: { id, kv: Math.round(kv), cls, owner: owner === "NOT AVAILABLE" ? "" : owner },
    });
  });
  if (out.length === 0) throw new LayerError("transmission: no features");
  out.sort((a, b) => cmp(String(a.properties!.id), String(b.properties!.id)));
  return { type: "FeatureCollection", features: out };
}

export function checkSize(layer: LayerId, bytes: number, budget = SIZE_BUDGETS[layer]): void {
  if (bytes > budget) throw new LayerError(`${layer}: ${bytes.toLocaleString("en-US")} bytes is over its ${budget.toLocaleString("en-US")}-byte budget`);
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Counts per class label, in the order the legend lists them, for the manifest and the PR. */
export function classCounts(fc: FeatureCollection, key: string, order: readonly string[]): Record<string, number> {
  const counts = Object.fromEntries(order.map((k) => [k, 0]));
  for (const f of fc.features) counts[String(f.properties?.[key])] += 1;
  return counts;
}
