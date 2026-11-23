export const DATA_CENTER_STATUSES = [
  "operational",
  "under_construction",
  "permitted",
  "proposed",
  "cancelled",
] as const;
export type DataCenterStatus = (typeof DATA_CENTER_STATUSES)[number];

export const STATUS_LABELS: Record<DataCenterStatus, string> = {
  operational: "Operating",
  under_construction: "Under construction",
  permitted: "Permitted",
  proposed: "Proposed",
  cancelled: "Cancelled or withdrawn",
};

export const STATUS_COLORS: Record<DataCenterStatus, string> = {
  operational: "#b91c1c",
  under_construction: "#ea580c",
  permitted: "#ca8a04",
  proposed: "#7c3aed",
  cancelled: "#6b7280",
};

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

export type CoordinatePrecision = "exact" | "approximate" | "unknown";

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
  capacityMw: number | null;
  sourceConfidence: string;
  sourceCount: number | null;
  recordUpdated: string;
  profileUrl: string;
};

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

export const DISTANCE_BAND_COLORS: readonly string[] = [
  "#7f1d1d",
  "#dc2626",
  "#f97316",
  "#facc15",
  "#84cc16",
  "#0ea5e9",
];

export const JURISDICTIONS = [
  { id: "loudoun", name: "Loudoun County", fips: "51107" },
  { id: "fairfax", name: "Fairfax County", fips: "51059" },
  { id: "prince_william", name: "Prince William County", fips: "51153" },
  { id: "manassas", name: "City of Manassas", fips: "51683" },
  { id: "manassas_park", name: "City of Manassas Park", fips: "51685" },
] as const;
export type JurisdictionId = (typeof JURISDICTIONS)[number]["id"];

export const COVERAGE_FIPS: ReadonlySet<string> = new Set(JURISDICTIONS.map((j) => j.fips));

// [[west, south], [east, north]] around the covered jurisdictions.
export const COVERAGE_BOUNDS: [[number, number], [number, number]] = [
  [-77.96, 38.47],
  [-77.04, 39.33],
];

export const HOUSING_TYPES = ["owner", "rental"] as const;
export type HousingType = (typeof HOUSING_TYPES)[number];

// Compact parcel row: [lon, lat, jurisdiction index, housing type index].
export type ParcelPoint = [number, number, number, number];

export type ParcelDataset = {
  generatedAt: string;
  jurisdictions: JurisdictionId[];
  housingTypes: HousingType[];
  points: ParcelPoint[];
};
