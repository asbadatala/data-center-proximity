import {
  DISTANCE_BAND_COUNT,
  HOUSING_TYPES,
  JURISDICTIONS,
  type DistanceBandIndex,
  type HousingType,
  type ParcelDataset,
  type ParcelPoint,
} from "./domain";
import { distanceBand, nearestMiles } from "./geo";

export type BandedParcel = { lon: number; lat: number; band: DistanceBandIndex };

/** Runtime check for the fetched parcel file, so a bad deploy fails loudly instead of drawing nonsense. */
export function parseParcelDataset(value: unknown): ParcelDataset {
  const v = value as Partial<ParcelDataset> | null;
  if (!v || !Array.isArray(v.points) || !Array.isArray(v.housingTypes) || !Array.isArray(v.jurisdictions)) {
    throw new Error("Parcel file is missing points, housingTypes or jurisdictions");
  }
  if (v.housingTypes.join() !== HOUSING_TYPES.join()) throw new Error("Parcel file has unexpected housing types");
  if (v.jurisdictions.join() !== JURISDICTIONS.map((j) => j.id).join()) {
    throw new Error("Parcel file has unexpected jurisdictions");
  }
  const ok = (p: unknown): p is ParcelPoint =>
    Array.isArray(p) &&
    p.length === 4 &&
    p.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90;
  if (!v.points.every(ok)) throw new Error("Parcel file has malformed points");
  return v as ParcelDataset;
}

/** Assigns each parcel of one housing type to the distance band of its nearest site. */
export function bandParcels(
  points: readonly ParcelPoint[],
  housing: HousingType,
  sites: readonly { lat: number; lon: number }[],
): BandedParcel[] {
  const typeIdx = HOUSING_TYPES.indexOf(housing);
  const out: BandedParcel[] = [];
  for (const [lon, lat, , t] of points) {
    if (t !== typeIdx) continue;
    out.push({ lon, lat, band: distanceBand(nearestMiles(lat, lon, sites)) });
  }
  return out;
}

export function countByBand(parcels: readonly BandedParcel[]): number[] {
  const counts: number[] = Array(DISTANCE_BAND_COUNT).fill(0);
  for (const p of parcels) counts[p.band]++;
  return counts;
}
