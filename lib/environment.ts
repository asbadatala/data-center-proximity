import type { DataCenterStatus } from "./domain";
import { haversineMiles } from "./geo";

export const ENVIRONMENT_NOTE =
  "Being near a data center doesn't mean it caused any of these readings. Many sources affect air and water. Not legal advice.";

export type Confidence = "exact" | "likely";

export type GeneratorGroup = { count: number; kw: number };
export type GeneratorSummary = {
  emergency: GeneratorGroup;
  nonEmergency: GeneratorGroup;
  /** Black-start units, and units the table doesn't label when the permit also covers non-emergency ones. */
  other: GeneratorGroup;
  /** The table also lists capacity for something that isn't a generator, such as a turbine. */
  otherEquipment: boolean;
};

export type AirPermit = {
  facility: string;
  registration: string;
  issued: string | null;
  program: string;
  pdfUrl: string | null;
  /** Null when the permit PDF couldn't be read reliably. */
  generators: GeneratorSummary | null;
};

export type EchoSummary = {
  name: string;
  reportUrl: string;
  status: string;
  classification: string;
  complianceStatus: string;
  /** Out of the last 12 quarters. */
  quartersInViolation: number;
  /** ECHO counts inspections, formal actions and penalties over five years. */
  inspections: number;
  lastInspection: string | null;
  formalActions: number;
  penaltiesUsd: number;
};

export type AirRecord = {
  confidence: Confidence;
  /** Why this facility was matched to the site, for the methodology and the review report. */
  reason: string;
  permit: AirPermit | null;
  echo: EchoSummary | null;
};

export type AirPermitsDataset = {
  asOf: string;
  deq: { url: string; retrieved: string; via: string; permits: number; pdfsRead: number };
  echo: { url: string; retrieved: string; facilities: number };
  /** Every registry site in the covered jurisdictions; an empty list means nothing matched. */
  sites: Record<string, AirRecord[]>;
};

export function formatMw(kw: number): string {
  return `${(kw / 1000).toLocaleString("en-US", { maximumFractionDigits: kw < 10000 ? 1 : 0 })} MW`;
}

const units = (g: GeneratorGroup, kind: string) =>
  `${g.count.toLocaleString("en-US")} ${kind}generator${g.count === 1 ? "" : "s"} (${formatMw(g.kw)})`;

/** "Permitted to run 50 emergency generators (146 MW)." Null when the permit lists none. */
export function generatorSentence(g: GeneratorSummary): string | null {
  const parts = [
    g.emergency.count > 0 && units(g.emergency, "emergency "),
    g.nonEmergency.count > 0 && units(g.nonEmergency, "non-emergency "),
  ].filter(Boolean);
  if (g.other.count > 0) parts.push(units(g.other, parts.length ? "other " : ""));
  if (!parts.length) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `Permitted to run ${list}.`;
}

/**
 * What to say about a covered site with no air permit match, by how far along the site is. Not finding
 * a permit never claims none exists: only a site that isn't built yet can say one isn't expected.
 */
export function noPermitMessage(status: DataCenterStatus): { headline: string; detail: string } {
  switch (status) {
    case "proposed":
      return {
        headline: "No air permit found; this site is proposed.",
        detail: "Air permits come later, so none is expected yet.",
      };
    case "cancelled":
      return {
        headline: "No air permit found; this project was cancelled or withdrawn.",
        detail: "Virginia's list of data center air permits has no entry for it.",
      };
    case "permitted":
      return {
        headline: "No air permit found; this site is approved but not yet built.",
        detail: "Its backup generators may not be permitted yet.",
      };
    case "under_construction":
      return {
        headline: "No air permit found; this site is still under construction.",
        detail: "A permit may not be issued yet, or may be filed under another name.",
      };
    case "operational":
      return {
        headline: "No air permit matched to this site, although it is operating.",
        detail:
          "A permit may exist under another name or outside Virginia's list of data center air permits. We only show a permit when we can tie it to this site.",
      };
  }
}

export type Pollutant = "pm25" | "no2";
export type MonitorReading = { mean: number; /** EPA's completeness indicator: enough samples in every quarter. */ complete: boolean };
export type AirMonitor = {
  /** AQS site id, e.g. "51-107-1005". */
  id: string;
  name: string;
  lat: number;
  lon: number;
  readings: Partial<Record<Pollutant, MonitorReading>>;
};
export type AirMonitorsDataset = { asOf: string; year: number; url: string; monitors: AirMonitor[] };

export const POLLUTANTS: Record<Pollutant, { label: string; unit: string; standard: number }> = {
  pm25: { label: "PM2.5", unit: "µg/m³", standard: 9 },
  no2: { label: "NO2", unit: "ppb", standard: 53 },
};

const POLLUTANT_KEYS = Object.keys(POLLUTANTS) as Pollutant[];

/**
 * The nearest monitor with any reading, with all its readings, then the nearest monitor for
 * each pollutant that one doesn't measure.
 */
export function nearestMonitors(lat: number, lon: number, monitors: AirMonitor[]) {
  const ranked = monitors
    .map((monitor) => ({ monitor, miles: haversineMiles(lat, lon, monitor.lat, monitor.lon) }))
    .sort((a, b) => a.miles - b.miles);
  const first = ranked.find((r) => POLLUTANT_KEYS.some((p) => r.monitor.readings[p]));
  if (!first) return [];
  const out = [{ ...first, pollutants: POLLUTANT_KEYS.filter((p) => first.monitor.readings[p]) }];
  for (const p of POLLUTANT_KEYS) {
    if (out[0].pollutants.includes(p)) continue;
    const hit = ranked.find((r) => r.monitor.readings[p]);
    if (!hit) continue;
    const existing = out.find((o) => o.monitor === hit.monitor);
    if (existing) existing.pollutants.push(p);
    else out.push({ ...hit, pollutants: [p] });
  }
  return out;
}

export type StreamProperties = {
  /** EPA assessment unit id. */
  id: string;
  name: string;
  /** EPA Integrated Report category, e.g. "5" or "4A". */
  category: string;
  /** EPA cause groups, comma-separated. */
  causes: string;
  cycle: number;
  url: string;
};

export type ImpairedStreamsSource = { asOf: string; url: string; cycles: number[]; segments: number };

/** What each EPA Integrated Report category means, in plain words. */
export const IMPAIRED_CATEGORIES: Record<string, string> = {
  "4A": "impaired, cleanup plan (TMDL) approved",
  "4B": "impaired, other controls expected to fix it",
  "4C": "impaired by something other than a pollutant, such as flow or habitat",
  "5": "impaired, cleanup plan (TMDL) needed",
  "5A": "impaired, cleanup plan (TMDL) needed",
  "5R": "impaired, restoration plan under way",
  "5ALT": "impaired, alternative restoration plan under way",
};
