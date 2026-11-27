/**
 * Permit coordinates, applied when the registry is rebuilt.
 *
 * A precision override never moves a pin. It only labels a pin exact while the registry point is
 * still the one that was checked on the building. An address override places one published street
 * address with the Census geocoder. A plant location stated in a permit is neither of those.
 * This file records that point by site id, plus the registry point that was checked, so a later
 * upstream move is left alone instead of being pulled back to a stale correction.
 */
import { readFile } from "node:fs/promises";
import type { DataCenter } from "../../lib/domain";
import { haversineMiles } from "../../lib/geo";

/** A registry pin farther than this from the checked point is no longer the one that was corrected. */
export const MAX_UPSTREAM_MOVE_M = 100;

const METERS_PER_MILE = 1609.344;

const OVERRIDE_KEYS = ["precision", "lat", "lon", "upstreamLat", "upstreamLon", "sourceUrl", "verifiedOn"] as const;

export type LocationOverride = {
  precision: "exact";
  lat: number;
  lon: number;
  upstreamLat: number;
  upstreamLon: number;
  sourceUrl: string;
  verifiedOn: string;
};

export type LocationOverrides = Record<string, LocationOverride>;

export type LocationOverrideWarning =
  | { id: string; reason: "missing" }
  | { id: string; reason: "moved"; meters: number };

export type AppliedLocationOverrides = {
  sites: DataCenter[];
  warnings: LocationOverrideWarning[];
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
  throw new Error(`location override ${id}: ${message}`);
}

function coordinate(id: string, key: string, value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < -max || value > max) {
    fail(id, `${key} is not a ${max === 90 ? "latitude" : "longitude"}`);
  }
  return value;
}

function parseOne(id: string, value: unknown): LocationOverride {
  if (!id) fail("(blank)", "id is empty");
  if (!isRecord(value)) fail(id, "entry is not an object");
  for (const key of Object.keys(value)) {
    if (!OVERRIDE_KEYS.includes(key as (typeof OVERRIDE_KEYS)[number])) {
      fail(id, `unexpected field ${JSON.stringify(key)}`);
    }
  }
  if (value.precision !== "exact") fail(id, `precision must be "exact"`);
  if (typeof value.sourceUrl !== "string" || !isWebUrl(value.sourceUrl)) fail(id, "sourceUrl must be an http or https URL");
  if (typeof value.verifiedOn !== "string" || !isIsoDate(value.verifiedOn)) fail(id, "verifiedOn is not a calendar date");
  return {
    precision: "exact",
    lat: coordinate(id, "lat", value.lat, 90),
    lon: coordinate(id, "lon", value.lon, 180),
    upstreamLat: coordinate(id, "upstreamLat", value.upstreamLat, 90),
    upstreamLon: coordinate(id, "upstreamLon", value.upstreamLon, 180),
    sourceUrl: value.sourceUrl,
    verifiedOn: value.verifiedOn,
  };
}

/** Rejects a file that is not a map of site id to a permit point. */
export function parseLocationOverrides(value: unknown): LocationOverrides {
  if (!isRecord(value)) throw new Error("location overrides: file is not an object");
  const out: LocationOverrides = {};
  for (const [id, entry] of Object.entries(value)) out[id] = parseOne(id, entry);
  return out;
}

export async function loadLocationOverrides(file: string): Promise<LocationOverrides> {
  return parseLocationOverrides(JSON.parse(await readFile(file, "utf8")));
}

/**
 * Moves a site to its permit point when the site is still present and its pin is still within
 * maxUpstreamMoveM of the checked registry point. The permit states the plant location, so the
 * pin is labeled exact. A missing id or a moved pin is skipped.
 */
export function applyLocationOverrides(
  sites: readonly DataCenter[],
  overrides: LocationOverrides,
  options?: { maxUpstreamMoveM?: number },
): AppliedLocationOverrides {
  const maxUpstreamMoveM = options?.maxUpstreamMoveM ?? MAX_UPSTREAM_MOVE_M;
  const byId = new Map(sites.map((site) => [site.id, site]));
  const warnings: LocationOverrideWarning[] = [];
  const applied = new Map<string, Pick<DataCenter, "lat" | "lon" | "precision">>();

  for (const [id, override] of Object.entries(overrides)) {
    const site = byId.get(id);
    if (!site) {
      warnings.push({ id, reason: "missing" });
      continue;
    }
    if (site.lat === override.lat && site.lon === override.lon) {
      if (site.precision !== "exact") applied.set(id, { lat: override.lat, lon: override.lon, precision: "exact" });
      continue;
    }
    const meters = haversineMiles(site.lat, site.lon, override.upstreamLat, override.upstreamLon) * METERS_PER_MILE;
    if (meters > maxUpstreamMoveM) {
      warnings.push({ id, reason: "moved", meters });
      continue;
    }
    applied.set(id, { lat: override.lat, lon: override.lon, precision: "exact" });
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

export function formatLocationOverrideWarning(warning: LocationOverrideWarning): string {
  if (warning.reason === "missing") return `location override ${warning.id}: site is not in the registry; skipped`;
  return `location override ${warning.id}: coordinates moved ${Math.round(warning.meters)} m from the checked registry pin; keeping the registry point`;
}
