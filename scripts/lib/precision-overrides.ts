/**
 * Precision labels we have checked ourselves, applied when the registry is rebuilt.
 *
 * The monthly refresh rewrites data-centers.json from the Sue CSV, so a one-off edit of that file
 * would be lost. This file records, by stable site id, that the registry's own pin was already on
 * the building. It stores that pin (latitude, longitude) only so a later upstream move can be
 * detected. It does not store coordinates, names, or other attributes from any outside dataset.
 */
import { readFile } from "node:fs/promises";
import type { DataCenter } from "../../lib/domain";
import { haversineMiles } from "../../lib/geo";

/** A pin farther than this from the verified point is no longer the one that was checked. */
export const MAX_PIN_MOVE_M = 100;

const METERS_PER_MILE = 1609.344;

const OVERRIDE_KEYS = ["precision", "verifiedVia", "verifiedOn", "lat", "lon"] as const;

export type PrecisionOverride = {
  precision: "exact";
  verifiedVia: string;
  verifiedOn: string;
  lat: number;
  lon: number;
};

export type PrecisionOverrides = Record<string, PrecisionOverride>;

export type PrecisionOverrideWarning =
  | { id: string; reason: "missing" }
  | { id: string; reason: "moved"; meters: number };

export type AppliedPrecisionOverrides = {
  sites: DataCenter[];
  warnings: PrecisionOverrideWarning[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isIsoDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

function fail(id: string, message: string): never {
  throw new Error(`precision override ${id}: ${message}`);
}

function parseOne(id: string, value: unknown): PrecisionOverride {
  if (!id) fail("(blank)", "id is empty");
  if (!isRecord(value)) fail(id, "entry is not an object");
  for (const key of Object.keys(value)) {
    if (!OVERRIDE_KEYS.includes(key as (typeof OVERRIDE_KEYS)[number])) {
      fail(id, `unexpected field ${JSON.stringify(key)}`);
    }
  }
  if (value.precision !== "exact") fail(id, `precision must be "exact"`);
  if (typeof value.verifiedVia !== "string" || value.verifiedVia.trim() === "") fail(id, "verifiedVia is empty");
  if (typeof value.verifiedOn !== "string" || !isIsoDate(value.verifiedOn)) fail(id, "verifiedOn is not a calendar date");
  if (typeof value.lat !== "number" || !Number.isFinite(value.lat) || value.lat < -90 || value.lat > 90) {
    fail(id, "lat is not a latitude");
  }
  if (typeof value.lon !== "number" || !Number.isFinite(value.lon) || value.lon < -180 || value.lon > 180) {
    fail(id, "lon is not a longitude");
  }
  return {
    precision: "exact",
    verifiedVia: value.verifiedVia,
    verifiedOn: value.verifiedOn,
    lat: value.lat,
    lon: value.lon,
  };
}

/** Rejects a file that is not a map of site id to a verified exact pin. */
export function parsePrecisionOverrides(value: unknown): PrecisionOverrides {
  if (!isRecord(value)) throw new Error("precision overrides: file is not an object");
  const out: PrecisionOverrides = {};
  for (const [id, entry] of Object.entries(value)) out[id] = parseOne(id, entry);
  return out;
}

export async function loadPrecisionOverrides(file: string): Promise<PrecisionOverrides> {
  return parsePrecisionOverrides(JSON.parse(await readFile(file, "utf8")));
}

export function pinMoveMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return haversineMiles(lat1, lon1, lat2, lon2) * METERS_PER_MILE;
}

/**
 * Sets precision to the verified label when the site is still present and its upstream pin is still
 * within maxMoveM of the verified point. A missing id or a moved pin is skipped: the site keeps the
 * precision the registry supplied. Coordinates are never written.
 */
export function applyPrecisionOverrides(
  sites: readonly DataCenter[],
  overrides: PrecisionOverrides,
  options?: { maxMoveM?: number },
): AppliedPrecisionOverrides {
  const maxMoveM = options?.maxMoveM ?? MAX_PIN_MOVE_M;
  const byId = new Map(sites.map((site) => [site.id, site]));
  const warnings: PrecisionOverrideWarning[] = [];
  const applied = new Set<string>();

  for (const [id, override] of Object.entries(overrides)) {
    const site = byId.get(id);
    if (!site) {
      warnings.push({ id, reason: "missing" });
      continue;
    }
    const meters = pinMoveMeters(site.lat, site.lon, override.lat, override.lon);
    if (meters > maxMoveM) {
      warnings.push({ id, reason: "moved", meters });
      continue;
    }
    applied.add(id);
  }

  warnings.sort((a, b) => a.id.localeCompare(b.id));
  return {
    sites: sites.map((site) => (applied.has(site.id) ? { ...site, precision: "exact" } : site)),
    warnings,
  };
}

export function formatPrecisionOverrideWarning(warning: PrecisionOverrideWarning): string {
  if (warning.reason === "missing") {
    return `precision override ${warning.id}: site is not in the registry; skipped`;
  }
  return `precision override ${warning.id}: coordinates moved ${Math.round(warning.meters)} m from the verified pin; keeping upstream precision`;
}
