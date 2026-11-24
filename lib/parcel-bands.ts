import {
  DISTANCE_BAND_COUNT,
  DISTANCE_BAND_EDGES_MI,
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

type Located = { lat: number; lon: number };

// A little over the miles in a degree of latitude, so the box below errs on the side of keeping a site.
const MILES_PER_DEGREE = 68;
const LAST_EDGE_MI = DISTANCE_BAND_EDGES_MI[DISTANCE_BAND_EDGES_MI.length - 1];

/**
 * Sites farther than the last band edge from every parcel can't change a band, and the registry is national.
 * With none in reach, every parcel lands in the open-ended band, as it would anyway.
 */
function sitesNear(points: readonly ParcelPoint[], sites: readonly Located[]): readonly Located[] {
  if (!points.length) return sites;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const dLat = LAST_EDGE_MI / MILES_PER_DEGREE;
  const dLon = dLat / Math.cos((Math.max(Math.abs(south), Math.abs(north)) * Math.PI) / 180);
  return sites.filter((s) => s.lat >= south - dLat && s.lat <= north + dLat && s.lon >= west - dLon && s.lon <= east + dLon);
}

/** Assigns each parcel of one housing type to the distance band of its nearest site. */
export function bandParcels(points: readonly ParcelPoint[], housing: HousingType, sites: readonly Located[]): BandedParcel[] {
  const typeIdx = HOUSING_TYPES.indexOf(housing);
  const near = sitesNear(points, sites);
  const out: BandedParcel[] = [];
  for (const [lon, lat, , t] of points) {
    if (t !== typeIdx) continue;
    out.push({ lon, lat, band: distanceBand(nearestMiles(lat, lon, near)) });
  }
  return out;
}

export function countByBand(parcels: readonly BandedParcel[]): number[] {
  const counts: number[] = Array(DISTANCE_BAND_COUNT).fill(0);
  for (const p of parcels) counts[p.band]++;
  return counts;
}
