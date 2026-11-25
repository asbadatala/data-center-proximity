import type { CoordinatePrecision, DataCenterStatus, Reception } from "./domain";
import type { AskOrigin } from "./apply-query";
import type { MapQuery, QueryChip } from "./map-query";

export type AskSite = {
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
  miles: number | null;
};

export type AskOk = {
  status: "ok";
  query: MapQuery;
  origin: AskOrigin | null;
  chips: QueryChip[];
  sites: AskSite[];
  total: number;
  radiusUsesApproximatePoints: boolean;
  omittedUnknownCapacity: boolean;
};

export type AskResult =
  | AskOk
  | { status: "clarify"; message: string }
  | { status: "fallback" }
  | { status: "invalid"; message: string }
  | { status: "rate_limited"; message: string };
