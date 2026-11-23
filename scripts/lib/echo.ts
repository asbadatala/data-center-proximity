// ECHO air facility search: https://echo.epa.gov/tools/web-services/facility-search-air
// Column ids come from air_rest_services.metadata.
const COLUMNS = {
  AIRName: 1,
  SourceID: 2,
  AIRStreet: 3,
  AIRCity: 4,
  RegistryID: 8,
  FacFIPSCode: 14,
  FacSICCodes: 21,
  AIRNAICS: 23,
  FacLat: 25,
  FacLong: 26,
  AIRStatus: 29,
  AIRClassification: 31,
  AIRComplStatus: 46,
  AIRQtrsWithViol: 50,
  AIREvalCnt: 54,
  AIRLastEvalDate: 56,
  AIRFeaCnt: 79,
  AIRLastFeaDate: 83,
  AIRPenalties: 86,
  AIRLastPenaltyDate: 87,
};

export const echoCountyUrl = (fips: string) =>
  "https://echodata.epa.gov/echo/air_rest_services.get_facility_info?" +
  new URLSearchParams({
    output: "JSON",
    p_st: "VA",
    p_fips: fips,
    qcolumns: Object.values(COLUMNS).join(","),
  });

export const echoReportUrl = (registryId: string) => `https://echo.epa.gov/detailed-facility-report?fid=${registryId}`;

export type EchoRow = {
  name: string;
  sourceId: string;
  street: string;
  city: string;
  registryId: string;
  fips: string;
  naics: string[];
  sics: string[];
  lat: number | null;
  lon: number | null;
  status: string;
  classification: string;
  complianceStatus: string;
  /** Quarters with a violation, out of the last 12 (three years). */
  quartersInViolation: number;
  /** ECHO counts these over the last five years. */
  inspections: number;
  lastInspection: string | null;
  formalActions: number;
  lastFormalAction: string | null;
  penaltiesUsd: number;
  lastPenalty: string | null;
};

type Raw = Partial<Record<keyof typeof COLUMNS, string | null>>;

const str = (v: string | null | undefined) => (v ?? "").trim();
const int = (v: string | null | undefined) => {
  const n = Number(str(v).replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const coord = (v: string | null | undefined) => (str(v) === "" ? null : Number(v));
/** "07/05/2022" → "2022-07-05". */
const date = (v: string | null | undefined) => {
  const m = str(v).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
};

/** Parses a get_facility_info response. Throws on ECHO errors (including throttling) so they aren't cached. */
export function parseEchoFacilities(body: string): EchoRow[] {
  const results = (JSON.parse(body) as { Results?: { Error?: { ErrorMessage?: string }; Facilities?: Raw[] } }).Results;
  if (!results) throw new Error("ECHO: no Results");
  if (results.Error) throw new Error(`ECHO: ${results.Error.ErrorMessage}`);
  if (!results.Facilities) throw new Error("ECHO: no Facilities (the query may have returned map clusters)");
  return results.Facilities.map((f) => ({
    name: str(f.AIRName),
    sourceId: str(f.SourceID),
    street: str(f.AIRStreet),
    city: str(f.AIRCity),
    registryId: str(f.RegistryID),
    fips: str(f.FacFIPSCode),
    naics: str(f.AIRNAICS).split(/\s+/).filter(Boolean),
    sics: str(f.FacSICCodes).split(/\s+/).filter(Boolean),
    lat: coord(f.FacLat),
    lon: coord(f.FacLong),
    status: str(f.AIRStatus),
    classification: str(f.AIRClassification),
    complianceStatus: str(f.AIRComplStatus),
    quartersInViolation: int(f.AIRQtrsWithViol),
    inspections: int(f.AIREvalCnt),
    lastInspection: date(f.AIRLastEvalDate),
    formalActions: int(f.AIRFeaCnt),
    lastFormalAction: date(f.AIRLastFeaDate),
    penaltiesUsd: int(f.AIRPenalties),
    lastPenalty: date(f.AIRLastPenaltyDate),
  }));
}

/** NAICS 518210 or SIC 7374: data processing and hosting. */
export const isDataCenterIndustry = (r: EchoRow) => r.naics.includes("518210") || r.sics.includes("7374");
