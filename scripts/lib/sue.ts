import { parse } from "csv-parse/sync";
import {
  DATA_CENTER_STATUSES,
  RECEPTIONS,
  type CoordinatePrecision,
  type DataCenter,
  type DataCenterStatus,
  type Reception,
} from "../../lib/domain";

export const SUE_CSV_URL = "https://suedatacenters.org/data-centers.csv";

export type Rejection = { line: number; id: string; reason: string };

type Bbox = { minLat: number; maxLat: number; minLon: number; maxLon: number };

// The five covered jurisdictions span roughly 38.47..39.33 N and
// 77.04..77.96 W. Sites are kept if they fall within about 10 miles of that
// box, so a home near a county line still sees a closer site across it.
export const DATA_CENTER_BBOX: Bbox = {
  minLat: 38.32,
  maxLat: 39.48,
  minLon: -78.15,
  maxLon: -76.85,
};

const REQUIRED_COLUMNS = ["id", "name", "status", "latitude", "longitude", "state"];

function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function isStatus(v: string): v is DataCenterStatus {
  return (DATA_CENTER_STATUSES as readonly string[]).includes(v);
}

function isReception(v: string): v is Reception {
  return (RECEPTIONS as readonly string[]).includes(v);
}

export function parseSueCsv(text: string): { rows: DataCenter[]; rejected: Rejection[] } {
  const rejected: Rejection[] = [];
  const records = parse(text, {
    bom: true,
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    skip_records_with_error: true,
    on_skip: (err) => {
      rejected.push({ line: -1, id: "", reason: `unparseable row: ${err?.message}` });
    },
  }) as Record<string, string>[];

  if (records.length > 0) {
    const missing = REQUIRED_COLUMNS.filter((c) => !(c in records[0]));
    if (missing.length) throw new Error(`Sue CSV is missing columns: ${missing.join(", ")}`);
  }

  const rows: DataCenter[] = [];
  records.forEach((r, i) => {
    const line = i + 2;
    const id = (r.id ?? "").trim();
    const reject = (reason: string) => rejected.push({ line, id, reason });

    if (!id) return reject("missing id");
    const name = (r.name ?? "").trim();
    if (!name) return reject("missing name");

    const status = (r.status ?? "").trim();
    if (!isStatus(status)) return reject(`unknown status "${status}"`);

    const facilityType = (r.facility_type ?? "").trim() || "data_center";
    if (facilityType !== "data_center" && facilityType !== "crypto_mining") {
      return reject(`unknown facility_type "${facilityType}"`);
    }

    const lat = parseNumber(r.latitude);
    const lon = parseNumber(r.longitude);
    if (lat === null || lon === null) return reject("missing coordinates");
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return reject("coordinates out of range");

    const receptionRaw = (r.community_reception ?? "").trim();
    const precisionRaw = (r.coordinate_precision ?? "").trim();
    const precision: CoordinatePrecision =
      precisionRaw === "exact" || precisionRaw === "approximate" ? precisionRaw : "unknown";

    rows.push({
      id,
      name,
      operator: (r.operator ?? "").trim(),
      status,
      reception: isReception(receptionRaw) ? receptionRaw : null,
      facilityType,
      city: (r.city ?? "").trim(),
      county: (r.county ?? "").trim(),
      state: (r.state ?? "").trim(),
      lat,
      lon,
      precision,
      capacityMw: parseNumber(r.capacity_mw_planned) ?? parseNumber(r.capacity_mw_operational),
      sourceConfidence: (r.source_confidence ?? "").trim(),
      sourceCount: parseNumber(r.source_count),
      recordUpdated: (r.record_updated ?? "").trim(),
      profileUrl: (r.profile_url ?? "").trim(),
    });
  });

  return { rows, rejected };
}

export function withinBbox(dc: { lat: number; lon: number }, box: Bbox = DATA_CENTER_BBOX): boolean {
  return dc.lat >= box.minLat && dc.lat <= box.maxLat && dc.lon >= box.minLon && dc.lon <= box.maxLon;
}
