/**
 * Street-address placements, applied when the registry is rebuilt.
 *
 * The monthly refresh rewrites data-centers.json from the Sue CSV, so a one-off edit of that file
 * would be lost. This file records, by stable site id, a point from the US Census Bureau geocoder
 * for one published street address. It stores the registry pin that was checked (upstreamLat,
 * upstreamLon) only so a later upstream move can be detected. It does not store coordinates from
 * any other geocoder.
 */
import { readFile } from "node:fs/promises";
import { LOCATION_SOURCE_TYPES, type DataCenter, type LocationSource, type LocationSourceType } from "../../lib/domain";
import { haversineMiles } from "../../lib/geo";

/** A registry pin farther than this from the checked point is no longer the one that was placed. */
export const MAX_UPSTREAM_MOVE_M = 100;

/** A site that shows a street address must sit within this of that address's Census point. */
export const MAX_ADDRESS_PIN_MI = 1;

const METERS_PER_MILE = 1609.344;

const OVERRIDE_KEYS = [
  "precision",
  "lat",
  "lon",
  "upstreamLat",
  "upstreamLon",
  "address",
  "sourceType",
  "sourceUrl",
  "geocoder",
  "verifiedOn",
] as const;

export type AddressOverride = {
  precision: "address";
  lat: number;
  lon: number;
  upstreamLat: number;
  upstreamLon: number;
  address: string;
  sourceType: LocationSourceType;
  sourceUrl: string;
  geocoder: "census";
  verifiedOn: string;
};

export type AddressOverrides = Record<string, AddressOverride>;

export type AddressOverrideWarning =
  | { id: string; reason: "missing" }
  | { id: string; reason: "exact" }
  | { id: string; reason: "moved"; meters: number };

export type AppliedAddressOverrides = {
  sites: DataCenter[];
  warnings: AddressOverrideWarning[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isIsoDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const isWebUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

function fail(id: string, message: string): never {
  throw new Error(`address override ${id}: ${message}`);
}

function coordinate(id: string, key: string, value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < -max || value > max) {
    fail(id, `${key} is not a ${max === 90 ? "latitude" : "longitude"}`);
  }
  return value;
}

function parseOne(id: string, value: unknown): AddressOverride {
  if (!id) fail("(blank)", "id is empty");
  if (!isRecord(value)) fail(id, "entry is not an object");
  for (const key of Object.keys(value)) {
    if (!OVERRIDE_KEYS.includes(key as (typeof OVERRIDE_KEYS)[number])) {
      fail(id, `unexpected field ${JSON.stringify(key)}`);
    }
  }
  if (value.precision !== "address") fail(id, `precision must be "address"`);
  if (typeof value.address !== "string" || value.address.trim() === "") fail(id, "address is empty");
  if (typeof value.sourceType !== "string" || !LOCATION_SOURCE_TYPES.includes(value.sourceType as LocationSourceType)) {
    fail(id, `sourceType must be ${LOCATION_SOURCE_TYPES.join(", ")}`);
  }
  if (typeof value.sourceUrl !== "string" || !isWebUrl(value.sourceUrl)) fail(id, "sourceUrl must be an http or https URL");
  if (value.geocoder !== "census") fail(id, `geocoder must be "census"`);
  if (typeof value.verifiedOn !== "string" || !isIsoDate(value.verifiedOn)) fail(id, "verifiedOn is not a calendar date");
  const sourceType = value.sourceType as LocationSourceType;
  return {
    precision: "address",
    lat: coordinate(id, "lat", value.lat, 90),
    lon: coordinate(id, "lon", value.lon, 180),
    upstreamLat: coordinate(id, "upstreamLat", value.upstreamLat, 90),
    upstreamLon: coordinate(id, "upstreamLon", value.upstreamLon, 180),
    address: value.address,
    sourceType,
    sourceUrl: value.sourceUrl,
    geocoder: "census",
    verifiedOn: value.verifiedOn,
  };
}

/** Rejects a file that is not a map of site id to a Census address placement. */
export function parseAddressOverrides(value: unknown): AddressOverrides {
  if (!isRecord(value)) throw new Error("address overrides: file is not an object");
  const out: AddressOverrides = {};
  for (const [id, entry] of Object.entries(value)) out[id] = parseOne(id, entry);
  return out;
}

export async function loadAddressOverrides(file: string): Promise<AddressOverrides> {
  return parseAddressOverrides(JSON.parse(await readFile(file, "utf8")));
}

/**
 * Places a site at its address point when the site is still present, is not already exact, and its
 * upstream pin is still within maxUpstreamMoveM of the checked point. A missing id, an exact site,
 * or a moved pin is skipped. Exact wins, including a precision override applied earlier.
 */
export function applyAddressOverrides(
  sites: readonly DataCenter[],
  overrides: AddressOverrides,
  options?: { maxUpstreamMoveM?: number },
): AppliedAddressOverrides {
  const maxUpstreamMoveM = options?.maxUpstreamMoveM ?? MAX_UPSTREAM_MOVE_M;
  const byId = new Map(sites.map((site) => [site.id, site]));
  const warnings: AddressOverrideWarning[] = [];
  const applied = new Map<string, Pick<DataCenter, "lat" | "lon" | "precision" | "locationSource">>();

  for (const [id, override] of Object.entries(overrides)) {
    const site = byId.get(id);
    if (!site) {
      warnings.push({ id, reason: "missing" });
      continue;
    }
    if (site.precision === "exact") {
      warnings.push({ id, reason: "exact" });
      continue;
    }
    if (
      site.precision === "address" &&
      site.lat === override.lat &&
      site.lon === override.lon &&
      site.locationSource?.address === override.address &&
      site.locationSource.sourceType === override.sourceType &&
      site.locationSource.sourceUrl === override.sourceUrl &&
      site.locationSource.geocoder === "census"
    ) {
      continue;
    }
    const meters = haversineMiles(site.lat, site.lon, override.upstreamLat, override.upstreamLon) * METERS_PER_MILE;
    if (meters > maxUpstreamMoveM) {
      warnings.push({ id, reason: "moved", meters });
      continue;
    }
    const locationSource: LocationSource = {
      address: override.address,
      sourceType: override.sourceType,
      sourceUrl: override.sourceUrl,
      geocoder: "census",
    };
    applied.set(id, { lat: override.lat, lon: override.lon, precision: "address", locationSource });
  }

  warnings.sort((a, b) => a.id.localeCompare(b.id));
  return {
    sites: sites.map((site) => {
      const next = applied.get(site.id);
      return next ? { ...site, ...next } : site;
    }),
    warnings,
  };
}

export function formatAddressOverrideWarning(warning: AddressOverrideWarning): string {
  if (warning.reason === "missing") return `address override ${warning.id}: site is not in the registry; skipped`;
  if (warning.reason === "exact") return `address override ${warning.id}: already exact; skipped`;
  return `address override ${warning.id}: coordinates moved ${Math.round(warning.meters)} m from the verified pin; keeping upstream precision`;
}

export type AddressPinGap = { id: string; miles: number | null };

/**
 * Sites that show a street address whose pin is not that address's Census point.
 * `miles` is null when the address is not one of the stored placements.
 */
export function addressPinGaps(sites: readonly DataCenter[], overrides: AddressOverrides): AddressPinGap[] {
  const gaps: AddressPinGap[] = [];
  for (const site of sites) {
    const address = site.locationSource?.address;
    if (!address) continue;
    const override = overrides[site.id];
    if (!override || override.address !== address) {
      gaps.push({ id: site.id, miles: null });
      continue;
    }
    const miles = haversineMiles(site.lat, site.lon, override.lat, override.lon);
    if (miles > MAX_ADDRESS_PIN_MI) gaps.push({ id: site.id, miles });
  }
  gaps.sort((a, b) => a.id.localeCompare(b.id));
  return gaps;
}

export function formatAddressPinGap(gap: AddressPinGap): string {
  if (gap.miles === null) return `address pin ${gap.id}: shows an address that is not its Census placement`;
  return `address pin ${gap.id}: pin is ${gap.miles.toFixed(2)} mi from the Census point for its address`;
}
