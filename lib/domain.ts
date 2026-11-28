export const DATA_CENTER_STATUSES = [
  "operational",
  "under_construction",
  "permitted",
  "proposed",
  "denied_under_appeal",
  "cancelled",
] as const;
export type DataCenterStatus = (typeof DATA_CENTER_STATUSES)[number];

export const STATUS_LABELS: Record<DataCenterStatus, string> = {
  operational: "Operating",
  under_construction: "Under construction",
  permitted: "Permitted",
  proposed: "Proposed",
  denied_under_appeal: "Denied (under appeal)",
  cancelled: "Cancelled or withdrawn",
};

// Every data center marker uses this one orange-red, on either base map. It is 3.37:1 against the
// OpenFreeMap liberty land (#f8f4f0), which clears the 3:1 bar for a non-text mark, and it sits far
// from the teal impaired-stream line. Status shows only in text.
export const PIN_COLOR = "#E4572E";

// Community reception is a separate column in the source. "Contested",
// "opposed" and "litigation" are reception values, not statuses.
export const RECEPTIONS = ["supported", "mixed", "contested", "opposed", "litigation"] as const;
export type Reception = (typeof RECEPTIONS)[number];

export const RECEPTION_LABELS: Record<Reception, string> = {
  supported: "Supported",
  mixed: "Mixed reception",
  contested: "Contested",
  opposed: "Opposed",
  litigation: "In litigation",
};

export function isDisputed(reception: Reception | null): boolean {
  return reception === "contested" || reception === "opposed" || reception === "litigation";
}

/** The registry's `coordinate_precision` values. Only "exact" is a site's own location. */
export const COORDINATE_PRECISIONS = ["exact", "address", "approximate", "representative_multi_site"] as const;
export type CoordinatePrecision = (typeof COORDINATE_PRECISIONS)[number];

const PRECISION_NOTES: Record<Exclude<CoordinatePrecision, "exact">, string> = {
  approximate: "This data center is listed at city or county level",
  address: "This data center was placed from a street address",
  representative_multi_site: "This point stands for several data centers",
};

/** Why a distance to this site is approximate, or null when the site's map point is its own location. */
export function precisionNote(precision: CoordinatePrecision): string | null {
  return precision === "exact" ? null : PRECISION_NOTES[precision];
}

/** City-level and multi-site points get a ≈ before the distance. Exact and street-address points show the number alone. */
export function showsApproxDistance(precision: CoordinatePrecision): boolean {
  return precision === "approximate" || precision === "representative_multi_site";
}

/** The end of "in a straight line from the address you searched". A street address is a specific point, not an approximate one. */
export function distanceEnding(precision: CoordinatePrecision): string {
  return showsApproxDistance(precision) ? ", to an approximate location." : ".";
}

/** How far that approximate point can be from the building. Address placements are much closer than a city center. */
export function precisionDistanceSentence(precision: CoordinatePrecision): string | null {
  if (precision === "exact") return null;
  if (precision === "address") return "Usually within a few hundred feet of the building.";
  return "Distances to it can be off by miles.";
}

/** The distance line. It names the address you searched, and calls the data center approximate only when the pin is rough. */
export function distanceFromSearchSentence(precision: CoordinatePrecision): string {
  if (showsApproxDistance(precision)) {
    return "in a straight line from the address you searched to this data center's approximate location.";
  }
  return "in a straight line from the address you searched.";
}

/** "Operating" or "Proposed · Contested". A label, not a sentence, so it has no trailing period. */
export function statusSentence(dc: Pick<DataCenter, "status" | "reception">): string {
  const status = STATUS_LABELS[dc.status];
  return dc.reception ? `${status} · ${RECEPTION_LABELS[dc.reception]}` : status;
}

/** "Exact site location." or the precision note plus how far that point can be from the building. */
export function pointSentence(precision: CoordinatePrecision): string {
  const note = precisionNote(precision);
  if (!note) return "Exact site location.";
  const distance = precisionDistanceSentence(precision);
  return distance ? `${note}. ${distance}` : note;
}

/** "144 MW", or "Not stated in source" when the registry leaves capacity blank. */
export function capacityText(mw: number | null): string {
  return mw === null ? "Not stated in source" : `${mw.toLocaleString("en-US")} MW`;
}

/** Operator, status, reception and capacity on one line, skipping anything the record doesn't have. */
export function previewFacts(dc: Pick<DataCenter, "operator" | "status" | "reception" | "capacityMw">): string {
  return [
    dc.operator || "Operator not stated",
    STATUS_LABELS[dc.status],
    dc.reception ? RECEPTION_LABELS[dc.reception] : null,
    dc.capacityMw !== null ? capacityText(dc.capacityMw) : null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

export const LOCATION_SOURCE_TYPES = ["operator", "permit", "zoning", "gis"] as const;
export type LocationSourceType = (typeof LOCATION_SOURCE_TYPES)[number];

/** Where an address-level pin came from. Kept on the full record, not on the map pin. */
export type LocationSource = {
  address: string;
  sourceType: LocationSourceType;
  sourceUrl: string;
  geocoder: "census";
};

export type DataCenter = {
  id: string;
  name: string;
  operator: string;
  status: DataCenterStatus;
  reception: Reception | null;
  facilityType: "data_center" | "crypto_mining";
  city: string;
  county: string;
  state: string;
  lat: number;
  lon: number;
  precision: CoordinatePrecision;
  /** Present when this pin was placed from a published street address. Omitted from the map pins file. */
  locationSource?: LocationSource;
  capacityMw: number | null;
  sourceConfidence: string;
  sourceCount: number | null;
  recordUpdated: string;
  profileUrl: string;
  /** Set when a status override replaced the registry status. The date is the day that source was current. */
  statusSource?: { url: string; date: string };
};

/** What the map, the search, and the pin popup need for every site. The rest of a DataCenter loads per state when a site is opened. */
export type SitePin = Pick<DataCenter, "id" | "name" | "operator" | "status" | "reception" | "state" | "precision" | "capacityMw" | "lat" | "lon">;

// Upper edges of the distance bands, in miles. Anything past the last edge
// falls in an open-ended "over 5 mi" band.
export const DISTANCE_BAND_EDGES_MI = [0.25, 0.5, 1, 3, 5] as const;
export type DistanceBandIndex = 0 | 1 | 2 | 3 | 4 | 5;
export const DISTANCE_BAND_COUNT = DISTANCE_BAND_EDGES_MI.length + 1;

export const DISTANCE_BAND_LABELS: readonly string[] = [
  "Under 0.25 mi",
  "0.25 to 0.5 mi",
  "0.5 to 1 mi",
  "1 to 3 mi",
  "3 to 5 mi",
  "Over 5 mi",
];

// One blue, darker for a shorter distance, so the bands stay distinct. Not a rating: nothing here means good or bad.
export const DISTANCE_BAND_COLORS: readonly string[] = [
  "#0f2744",
  "#1a4570",
  "#2f6294",
  "#4d82b3",
  "#78a6cc",
  "#a9c6df",
];

export const JURISDICTIONS = [
  { id: "loudoun", name: "Loudoun County", fips: "51107" },
  { id: "fairfax", name: "Fairfax County", fips: "51059" },
  { id: "prince_william", name: "Prince William County", fips: "51153" },
  { id: "manassas", name: "City of Manassas", fips: "51683" },
  { id: "manassas_park", name: "City of Manassas Park", fips: "51685" },
] as const;
export type JurisdictionId = (typeof JURISDICTIONS)[number]["id"];

// [[west, south], [east, north]] around the five Northern Virginia jurisdictions in JURISDICTIONS.
export const COVERAGE_BOUNDS: [[number, number], [number, number]] = [
  [-77.96, 38.47],
  [-77.04, 39.33],
];
