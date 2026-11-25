import type { DataCenter } from "./domain";
import { haversineMiles } from "./geo";
import type { MapQuery } from "./map-query";

export type AskOrigin = { lat: number; lon: number; label: string };

export type AskMatch = { site: DataCenter; miles: number | null };

export type ApplyResult = {
  matches: AskMatch[];
  /** How many sites matched before `limit`. */
  total: number;
  /** A radius cut used a listed point that is not the site's own location. */
  radiusUsesApproximatePoints: boolean;
  /** A megawatt bound left out sites whose capacity is not in the registry. */
  omittedUnknownCapacity: boolean;
};

const OPERATOR_ALIASES: Record<string, readonly string[]> = {
  aws: ["amazon"],
  amazon: ["aws"],
  google: ["alphabet"],
  alphabet: ["google"],
  meta: ["facebook"],
  facebook: ["meta"],
};

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function operatorMatches(operator: string, name: string, needle: string): boolean {
  const wanted = norm(needle);
  if (wanted.length < 2) return false;
  const hay = norm(`${operator} ${name}`);
  const terms = [wanted, ...(OPERATOR_ALIASES[wanted] ?? []).map(norm)];
  return terms.some((term) => hay.includes(term));
}

function countyMatches(siteCounty: string, query: string): boolean {
  const strip = (value: string) => norm(value).replace(/\bcounty\b/g, "").trim();
  const site = strip(siteCounty);
  const wanted = strip(query);
  if (!site || !wanted) return false;
  return site === wanted || site.includes(wanted) || wanted.includes(site);
}

function capacityInRange(mw: number | null, query: MapQuery): boolean | "unknown" {
  const bounded = query.capacity_mw_min != null || query.capacity_mw_max != null;
  if (!bounded) return true;
  if (mw == null) return "unknown";
  if (query.capacity_mw_min != null && mw < query.capacity_mw_min) return false;
  if (query.capacity_mw_max != null && mw > query.capacity_mw_max) return false;
  return true;
}

function compareCapacity(a: DataCenter, b: DataCenter): number {
  const rank = (mw: number | null) => (mw == null ? Number.NEGATIVE_INFINITY : mw);
  return rank(b.capacityMw) - rank(a.capacityMw) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * Filters and sorts the registry. A near query requires the geocoded origin;
 * calling it without one is a programming error.
 */
export function applyQuery(registry: readonly DataCenter[], query: MapQuery, origin: AskOrigin | null): ApplyResult {
  if (query.mode === "near" && !origin) throw new Error("A near query needs an origin.");

  let omittedUnknownCapacity = false;
  let radiusUsesApproximatePoints = false;
  const rows: AskMatch[] = [];

  for (const site of registry) {
    if (query.states.length > 0 && !query.states.includes(site.state as (typeof query.states)[number])) continue;
    if (query.county && !countyMatches(site.county, query.county)) continue;
    if (query.status.length > 0 && !query.status.includes(site.status)) continue;
    if (query.reception.length > 0 && (site.reception == null || !query.reception.includes(site.reception))) continue;
    if (query.facility_type && site.facilityType !== query.facility_type) continue;
    if (query.operator && !operatorMatches(site.operator, site.name, query.operator)) continue;

    const miles = query.mode === "near" && origin ? haversineMiles(origin.lat, origin.lon, site.lat, site.lon) : null;
    if (query.mode === "near" && miles != null && miles > query.radius_mi) continue;

    const capacity = capacityInRange(site.capacityMw, query);
    if (capacity === "unknown") {
      omittedUnknownCapacity = true;
      continue;
    }
    if (!capacity) continue;

    if (query.mode === "near" && site.precision !== "exact") radiusUsesApproximatePoints = true;
    rows.push({ site, miles });
  }

  rows.sort((a, b) => {
    if (query.sort === "distance" && a.miles != null && b.miles != null && a.miles !== b.miles) return a.miles - b.miles;
    return compareCapacity(a.site, b.site);
  });

  return {
    matches: rows.slice(0, query.limit),
    total: rows.length,
    radiusUsesApproximatePoints,
    omittedUnknownCapacity,
  };
}
