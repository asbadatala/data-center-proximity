import { showsApproxDistance, type CoordinatePrecision, type DataCenter, type DataCenterStatus } from "./domain";
import { haversineMiles } from "./geo";

/** How many of the closest sites the summary is allowed to name. */
export const NEAREST_LIMIT = 5;

export const COUNT_RADII_MI = [3, 10, 25] as const;

/**
 * "Under construction or proposed" in the counts. Permitted is included because it is
 * also a site that is not operating and not cancelled.
 */
export const PLANNED_STATUSES = ["under_construction", "permitted", "proposed"] as const satisfies readonly DataCenterStatus[];

const PRECISION_WORDS: Record<CoordinatePrecision, string> = {
  exact: "exact",
  address: "street address",
  approximate: "city or county center",
  representative_multi_site: "one point for several sites",
};

export type NearestSiteFact = {
  name: string;
  miles: number;
  status: DataCenterStatus;
  operator: string | null;
  capacityMw: number | null;
  /** Plain words for the pin, so the model does not have to know the registry's enum. */
  pin: (typeof PRECISION_WORDS)[CoordinatePrecision];
  /** True when the distance can be off by miles (city/county center, or one point for several sites). */
  rough: boolean;
};

export type RadiusCount = {
  withinMi: (typeof COUNT_RADII_MI)[number];
  operating: number;
  /** under_construction + permitted + proposed. */
  underConstructionOrProposed: number;
  cancelled: number;
};

export type SiteFacts = {
  nearest: NearestSiteFact[];
  counts: RadiusCount[];
  /** True when any of the nearest sites is a rough pin. */
  roughPins: boolean;
};

function round1(miles: number): number {
  return Math.round(miles * 10) / 10;
}

function planned(status: DataCenterStatus): boolean {
  return (PLANNED_STATUSES as readonly string[]).includes(status);
}

/**
 * Distances and counts for one point, from the registry alone. No network and no model.
 * Counts are inclusive: a site within 3 miles is also within 10 and within 25.
 */
export function siteFacts(sites: readonly DataCenter[], lat: number, lon: number): SiteFacts {
  const ranked = sites
    .map((site) => ({ site, miles: haversineMiles(lat, lon, site.lat, site.lon) }))
    .sort((a, b) => a.miles - b.miles || a.site.name.localeCompare(b.site.name) || a.site.id.localeCompare(b.site.id));

  const nearest = ranked.slice(0, NEAREST_LIMIT).map(({ site, miles }): NearestSiteFact => ({
    name: site.name,
    miles: round1(miles),
    status: site.status,
    operator: site.operator.trim() || null,
    capacityMw: site.capacityMw,
    pin: PRECISION_WORDS[site.precision],
    rough: showsApproxDistance(site.precision),
  }));

  const counts = COUNT_RADII_MI.map((withinMi): RadiusCount => {
    const inside = ranked.filter((row) => row.miles <= withinMi);
    return {
      withinMi,
      operating: inside.filter((row) => row.site.status === "operational").length,
      underConstructionOrProposed: inside.filter((row) => planned(row.site.status)).length,
      cancelled: inside.filter((row) => row.site.status === "cancelled").length,
    };
  });

  return { nearest, counts, roughPins: nearest.some((site) => site.rough) };
}
