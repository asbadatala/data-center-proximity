import type { DataCenter } from "./domain";
import { distanceBand, nearest } from "./geo";
import { formatAddress, formatMiles, withinSummary } from "./format";
import type { GeocodeResult } from "./geocode";

export type OgHeadline =
  | { kind: "site" }
  | { kind: "outside"; address: string }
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
  if (!result.inCoverage) return { kind: "outside", address };
  const ranked = nearest(result.lat, result.lon, sites, sites.length);
  if (!ranked.length) return { kind: "site" };
  const { site, miles } = ranked[0];
  return {
    kind: "nearest",
    address,
    miles,
    milesText: formatMiles(miles),
    site,
    band: distanceBand(miles),
    within: withinSummary(ranked.map((r) => r.miles)),
  };
}
