import type { DataCenterStatus } from "./domain";
import { formatDate } from "./format";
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

const UNREAD_GENERATORS = "The generator count couldn't be read reliably from the permit.";

/**
 * A likely-match reason in plain words. `filedUnder` is the permit holder's legal name.
 * The stored reason is left as the matcher wrote it.
 */
export function plainPermitMatch(reason: string, filedUnder: string | null): string {
  const miles = /mapped ([\d.]+) mi apart/.exec(reason)?.[1] ?? null;
  const distance = miles ? `${filedUnder ? "the permit address is" : "that record is"} ${miles} mi from this site` : null;
  const operator = /same operator \(/.test(reason);
  const code = /building code ([A-Za-z0-9]+)/.exec(reason)?.[1] ?? null;
  const word = /name word "([^"]+)"/.exec(reason)?.[1] ?? null;
  const only = /^the only (.+) site and the only \1 air facility in (.+)$/.exec(reason);
  const shared = /^shared name words (.+)$/.exec(reason);
  const intro = filedUnder ? `Permit filed under ${filedUnder}` : "This match";

  if (only) {
    const rest = `It is the only ${only[1]} site and the only ${only[1]} air facility in ${only[2]}`;
    return filedUnder ? `${intro}. ${rest}` : rest;
  }
  if (shared) return `${intro}, which shares the name words ${shared[1]}`;

  const which = [
    operator ? "has the same operator" : null,
    code ? `is for building ${code}` : null,
    word ? `shares the name “${word}”` : null,
  ].filter((part): part is string => Boolean(part));

  if (!filedUnder) {
    const bits = [...which, distance].filter(Boolean);
    return bits.length ? `${intro} ${bits.join(", and ")}` : reason;
  }
  if (which.length && distance) return `${intro}, which ${which.join(" and ")}, and ${distance}`;
  if (which.length) return `${intro}, which ${which.join(" and ")}`;
  if (distance) return `${intro}, and ${distance}`;
  return `${intro}. ${reason}`;
}

/** The generator claim, with a likely-match caveat on the same line when the match isn't confirmed. */
export function generatorClaim(sentence: string | null, likelyReason: string | null): string {
  const claim = sentence ?? UNREAD_GENERATORS;
  return likelyReason ? `${claim} Possible match, not confirmed: ${likelyReason}.` : claim;
}

/** What the sheet says for a site outside the jurisdictions whose permits were matched. */
export const OUTSIDE_PERMIT_COVERAGE = "Permit records weren't matched for sites outside Northern Virginia.";

/** EPA's five-year record and the last 12 quarters, in plain words. */
export function complianceSentence(
  echo: Pick<EchoSummary, "quartersInViolation" | "inspections" | "lastInspection" | "formalActions" | "penaltiesUsd">,
): string {
  const quarters =
    echo.quartersInViolation === 0
      ? "In compliance for the last 12 quarters."
      : `Out of compliance in ${echo.quartersInViolation.toLocaleString("en-US")} of the last 12 quarters.`;
  const latest = echo.lastInspection ? ` (latest ${formatDate(echo.lastInspection)})` : "";
  const inspections =
    echo.inspections === 0
      ? "No inspections in 5 years"
      : `${echo.inspections.toLocaleString("en-US")} inspection${echo.inspections === 1 ? "" : "s"} in 5 years${latest}`;
  const actions =
    echo.formalActions === 0
      ? "no enforcement actions"
      : `${echo.formalActions.toLocaleString("en-US")} enforcement action${echo.formalActions === 1 ? "" : "s"}`;
  const penalties = echo.penaltiesUsd === 0 ? "$0 penalties" : `$${echo.penaltiesUsd.toLocaleString("en-US")} in penalties`;
  return `${quarters} ${inspections}, ${actions}, ${penalties}.`;
}

export type NotBuiltStage = Exclude<DataCenterStatus, "operational">;

/** Where a site stands against Virginia's air permit list. Not finding a permit never claims none exists. */
export type AirPermitStatus =
  | { kind: "matched"; confidence: Confidence; registrations: string[] }
  | { kind: "not_built"; stage: NotBuiltStage }
  | { kind: "operating_unmatched" }
  | { kind: "not_checked" };

/** `records` is the site's entry in the air permits dataset: undefined outside the covered jurisdictions. */
export function airPermitStatus(site: DataCenterStatus, records: readonly AirRecord[] | undefined): AirPermitStatus {
  if (records === undefined) return { kind: "not_checked" };
  if (records.length > 0) {
    return {
      kind: "matched",
      confidence: records.some((r) => r.confidence === "exact") ? "exact" : "likely",
      registrations: [...new Set(records.flatMap((r) => (r.permit ? [r.permit.registration] : [])))],
    };
  }
  return site === "operational" ? { kind: "operating_unmatched" } : { kind: "not_built", stage: site };
}

const NOT_BUILT_LINES: Record<NotBuiltStage, string> = {
  proposed: "Planned, no air permit filed yet",
  permitted: "Planned, no air permit filed yet",
  under_construction: "No air permit filed yet",
  denied_under_appeal: "No air permit on file",
  cancelled: "No air permit on file",
};

/** The one-line status shown with a site; null when permits aren't checked for it. */
export function airPermitLine(status: AirPermitStatus): string | null {
  switch (status.kind) {
    case "matched": {
      if (!status.registrations.length) return "EPA air facility matched, no Virginia permit";
      const list = status.registrations.join(", ");
      return status.confidence === "exact" ? `Virginia air permit ${list}` : `Possible Virginia air permit match, ${list}`;
    }
    case "not_built":
      return NOT_BUILT_LINES[status.stage];
    case "operating_unmatched":
      return "No public air permit found under this operator";
    case "not_checked":
      return null;
  }
}

/** Why there is no permit to show, for the site's Environmental context. Null when there is one, or none was checked. */
export function airPermitDetail(status: AirPermitStatus): string | null {
  switch (status.kind) {
    case "not_built":
      return {
        proposed: "Air permits come later, so none is expected yet.",
        permitted: "Its backup generators may not be permitted yet.",
        under_construction: "A permit may not be issued yet, or may be filed under another name.",
        denied_under_appeal: "Virginia's list of data center air permits has no entry for it.",
        cancelled: "Virginia's list of data center air permits has no entry for it.",
      }[status.stage];
    case "operating_unmatched":
      return "A permit may exist under another name or outside Virginia's list of data center air permits. We only show a permit when we can tie it to this site.";
    default:
      return null;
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

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks a fetched air-monitors.json, dropping any monitor that isn't well formed. Null when it isn't the dataset. */
export function readMonitorsDataset(json: unknown): AirMonitorsDataset | null {
  if (!isObject(json) || !Array.isArray(json.monitors)) return null;
  if (typeof json.year !== "number" || typeof json.asOf !== "string" || typeof json.url !== "string") return null;
  const monitors: AirMonitor[] = [];
  for (const m of json.monitors) {
    if (!isObject(m) || !isObject(m.readings)) continue;
    if (typeof m.id !== "string" || typeof m.name !== "string") continue;
    if (typeof m.lat !== "number" || typeof m.lon !== "number" || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
    const readings: AirMonitor["readings"] = {};
    for (const p of ["pm25", "no2"] as const) {
      const r = m.readings[p];
      if (isObject(r) && typeof r.mean === "number" && Number.isFinite(r.mean) && typeof r.complete === "boolean") {
        readings[p] = { mean: r.mean, complete: r.complete };
      }
    }
    monitors.push({ id: m.id, name: m.name, lat: m.lat, lon: m.lon, readings });
  }
  return monitors.length ? { asOf: json.asOf, year: json.year, url: json.url, monitors } : null;
}

export const POLLUTANTS: Record<Pollutant, { label: string; unit: string; standard: number }> = {
  pm25: { label: "PM2.5", unit: "µg/m³", standard: 9 },
  no2: { label: "NO2", unit: "ppb", standard: 53 },
};

const POLLUTANT_KEYS = Object.keys(POLLUTANTS) as Pollutant[];

/** An annual monitor farther than this is not "nearby" for a searched address. */
export const MONITOR_NEARBY_MILES = 50;

/**
 * The nearest monitor with any reading, with all its readings, then the nearest monitor for
 * each pollutant that one doesn't measure. Monitors beyond {@link MONITOR_NEARBY_MILES} are left out.
 */
export function nearestMonitors(lat: number, lon: number, monitors: AirMonitor[]) {
  const ranked = monitors
    .map((monitor) => ({ monitor, miles: haversineMiles(lat, lon, monitor.lat, monitor.lon) }))
    .filter((r) => r.miles <= MONITOR_NEARBY_MILES)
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
  /** ATTAINS organization id of the state or tribe that reported it, used in report links. */
  org: string;
  /** EPA Integrated Report category, e.g. "5" or "4A". */
  category: string;
  /** EPA cause groups, comma-separated. */
  causes: string;
  cycle: number;
};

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
