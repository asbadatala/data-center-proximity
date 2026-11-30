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

/** The registry's `coordinate_precision` values. Only "exact" is a site's own location. */
export const COORDINATE_PRECISIONS = ["exact", "address", "approximate", "representative_multi_site"] as const;
export type CoordinatePrecision = (typeof COORDINATE_PRECISIONS)[number];

/**
 * What the map point is, under the site's Location. The registry marks a point approximate without saying how rough
 * it is, so neither does this.
 */
const POINT_NOTES: Record<CoordinatePrecision, string> = {
  exact: "Map point is the exact site",
  approximate: "Map point is approximate",
  address: "Map point is from a street address",
  representative_multi_site: "Map point is shared by several sites",
};

export function pointNote(precision: CoordinatePrecision): string {
  return POINT_NOTES[precision];
}

/** City-level and multi-site points get a ≈ before the distance. Exact and street-address points show the number alone. */
export function showsApproxDistance(precision: CoordinatePrecision): boolean {
  return precision === "approximate" || precision === "representative_multi_site";
}

/** "Operating" or "Proposed · Contested". A label, not a sentence, so it has no trailing period. */
export function statusSentence(dc: Pick<DataCenter, "status" | "reception">): string {
  const status = STATUS_LABELS[dc.status];
  return dc.reception ? `${status} · ${RECEPTION_LABELS[dc.reception]}` : status;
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

/** One dataset that lists a site: its name, its id there, and the page for that record. */
export type SiteSource = { name: string; id: string; url: string };

/** How a merged source placed its point: on the parcel, a surveyed point, an OSM building outline, a street address, or a county center. */
export const POINT_BASES = ["parcel", "exact", "rooftop", "street", "county"] as const;
export type PointBasis = (typeof POINT_BASES)[number];

const BASIS_LABELS: Record<PointBasis, string> = {
  parcel: "Parcel",
  exact: "Exact point",
  rooftop: "Building outline",
  street: "Street address",
  county: "County center",
};

const PRECISION_LABELS: Record<CoordinatePrecision, string> = {
  exact: "Exact point",
  address: "Street address",
  approximate: "Approximate",
  representative_multi_site: "Shared point",
};

/** "Parcel · Data Centers Near Me": how precise the map point is, and which source placed it. */
export function precisionLine(dc: Pick<DataCenter, "precision" | "pointFrom" | "locationSource" | "checkedBy">): string {
  if (dc.pointFrom) return `${BASIS_LABELS[dc.pointFrom.basis]} · ${dc.pointFrom.source}`;
  return `${PRECISION_LABELS[dc.precision]} · ${dc.locationSource ? "Census geocoder" : dc.checkedBy ?? "SueDataCenters.org"}`;
}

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
  /** Every dataset that lists this site. The build writes at least one. Omitted from the map pins file. */
  sources?: SiteSource[];
  /** Set when an override file placed or checked this pin by hand: "Permit" or "Checked by hand". */
  checkedBy?: string;
  /** Set when a merged source moved the pin, or placed a site that only it lists. */
  pointFrom?: { basis: PointBasis; source: string; id: string };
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
