import type { HousingType, JurisdictionId } from "../../lib/domain";

type Attrs = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

function lookup(table: Record<HousingType, readonly string[]>, value: string): HousingType | null {
  if (table.owner.includes(value)) return "owner";
  if (table.rental.includes(value)) return "rental";
  return null;
}

// Loudoun planning land use (LU_USE). The layer does not record tenure, so
// RES_MFA (garden, mid-rise and high-rise buildings) covers both apartment and
// condo buildings; it is treated as multifamily rental.
export const LOUDOUN_CODES = {
  owner: ["RES_SFD", "RES_SFA", "RES_MFST"],
  rental: ["RES_MFA"],
} as const;

// Fairfax assessor land use descriptions (LUC_DESC), whitespace-normalized.
export const FAIRFAX_CODES = {
  owner: [
    "Single-family, Detached",
    "Two or more Single-family, detached",
    "Single-family, Semidetached,garden court",
    "Duplex, either vertical or horizontal",
    "Townhouse in ownership development",
    "Townhouse in condominium development",
    "Garden Style condominium (=<4story)",
    "Multiplex in condominium development",
    "Medium rise apartments condo(5to8 stry)",
    "High rise apartments condo(=>9 comm)",
    "High rise apartments condo(=>9 no comm)",
  ],
  rental: [
    "Garden Apartments rental ( =<4 story)",
    "Medium rise apartments rental(5to8 stry)",
    "High rise apartments rental(=>9 no comm)",
    "High rise apartments rental(=>9 comm)",
    "Townhouse in rental development",
    "Multiplex in rental development",
  ],
} as const;

// Prince William assessor use codes (CAMA_USECODE).
export const PRINCE_WILLIAM_CODES = {
  owner: ["011", "012", "013", "014", "021", "031", "039", "041", "043", "044", "045", "047", "049"],
  rental: ["050", "052", "057", "058", "059"],
} as const;

// City of Manassas assessor use codes (USE_CODE). The city publishes no code
// legend; meanings were read from the records: 101 detached, 102 semi-detached,
// 103 townhouse, 105/205/206/207 condo units, 200C apartment complexes, and an
// "R" suffix on units held by a single apartment owner.
export const MANASSAS_CODES = {
  owner: ["101", "102", "103", "105", "205", "206", "207"],
  rental: ["200C", "105R", "205R"],
} as const;

// Manassas Park state land book class (taxStateCl) from the VGIN/VIMS tax
// table: 10 detached, 20 townhouse, 30 condo, 42 apartment complexes.
export const MANASSAS_PARK_CODES = {
  owner: ["10", "20", "30"],
  rental: ["42"],
} as const;

export const classifiers: Record<JurisdictionId, (a: Attrs) => HousingType | null> = {
  loudoun: (a) => lookup(LOUDOUN_CODES, str(a.LU_USE)),
  fairfax: (a) => lookup(FAIRFAX_CODES, str(a.LUC_DESC)),
  prince_william: (a) => {
    // Some homes bought for data center projects keep a residential code but
    // carry a "DataCenter - ..." description.
    if (str(a.UseDescription).toLowerCase().startsWith("datacenter")) return null;
    return lookup(PRINCE_WILLIAM_CODES, str(a.CAMA_USECODE));
  },
  manassas: (a) => lookup(MANASSAS_CODES, str(a.USE_CODE)),
  manassas_park: (a) => lookup(MANASSAS_PARK_CODES, str(a.taxStateCl)),
};

/** Deterministic, evenly spaced sample of up to `n` ids (sorted ascending). */
export function evenSample(ids: readonly number[], n: number): number[] {
  const sorted = [...ids].sort((a, b) => a - b);
  if (sorted.length <= n) return sorted;
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(sorted[Math.floor((i * sorted.length) / n)]);
  return out;
}

type Ring = number[][];

/** Area-weighted centroid of a polygon's largest ring, as [lon, lat]. */
export function polygonCentroid(rings: Ring[]): [number, number] | null {
  let best: { area: number; cx: number; cy: number } | null = null;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x0, y0] = ring[j];
      const [x1, y1] = ring[i];
      const cross = x0 * y1 - x1 * y0;
      a += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    }
    if (a === 0) {
      const n = ring.length;
      cx = ring.reduce((s, p) => s + p[0], 0) / n;
      cy = ring.reduce((s, p) => s + p[1], 0) / n;
    } else {
      cx /= 3 * a;
      cy /= 3 * a;
    }
    const area = Math.abs(a);
    if (!best || area > best.area) best = { area, cx, cy };
  }
  if (!best || !Number.isFinite(best.cx) || !Number.isFinite(best.cy)) return null;
  return [best.cx, best.cy];
}

export function sqlIn(field: string, values: readonly string[]): string {
  return `${field} IN (${values.map((v) => `'${v.replace(/'/g, "''")}'`).join(",")})`;
}
