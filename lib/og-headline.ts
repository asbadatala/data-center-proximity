import type { DataCenter } from "./domain";
import { distanceBand, dropCancelledUnlessOnly, excludedCancelledMiles, nearest } from "./geo";
import { formatAddress, formatMiles, withinSummary } from "./format";
import type { GeocodeResult } from "./geocode";

export type OgHeadline =
  | { kind: "site" }
  | {
      kind: "nearest";
      address: string;
      miles: number;
      milesText: string;
      site: DataCenter;
      band: number;
      within: string;
    };

/** What a result's link preview says: the nearest site and how far, from the geocoded address alone. */
export function ogHeadline(result: GeocodeResult, sites: readonly DataCenter[]): OgHeadline {
  if (result.status !== "ok") return { kind: "site" };
  const address = formatAddress(result.address);
  const pool = dropCancelledUnlessOnly(sites);
  const ranked = nearest(result.lat, result.lon, pool, sites.length);
  if (!ranked.length) return { kind: "site" };
  const { site, miles } = ranked[0];
  return {
    kind: "nearest",
    address,
    miles,
    milesText: formatMiles(miles),
    site,
    band: distanceBand(miles),
    within: withinSummary(ranked.map((r) => r.miles), excludedCancelledMiles(result.lat, result.lon, sites)),
  };
}
