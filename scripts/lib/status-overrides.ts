/**
 * Status corrections applied when the registry is rebuilt.
 *
 * The monthly refresh rewrites data-centers.json from the Sue CSV, so a one-off edit of that file
 * would be lost. This file records, by stable site id, a status Sue still publishes that a later
 * public decision changed. It stores the source and the date that source was current. It applies
 * only while the registry status is still the one the correction replaced. A different upstream
 * status is left alone and flagged, so a real registry change is not overwritten.
 */
import { readFile } from "node:fs/promises";
import { DATA_CENTER_STATUSES, type DataCenter, type DataCenterStatus } from "../../lib/domain";

const OVERRIDE_KEYS = ["status", "whenStatus", "sourceUrl", "date"] as const;

export type StatusOverride = {
  status: "denied_under_appeal";
  whenStatus: DataCenterStatus;
  sourceUrl: string;
  date: string;
};

export type StatusOverrides = Record<string, StatusOverride>;

export type StatusOverrideWarning = { id: string; reason: "missing" } | { id: string; reason: "upstream"; status: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isIsoDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

function fail(id: string, message: string): never {
  throw new Error(`status override ${id}: ${message}`);
}

function parseOne(id: string, value: unknown): StatusOverride {
  if (!id) fail("(blank)", "id is empty");
  if (!isRecord(value)) fail(id, "entry is not an object");
  for (const key of Object.keys(value)) {
    if (!OVERRIDE_KEYS.includes(key as (typeof OVERRIDE_KEYS)[number])) fail(id, `unexpected field ${JSON.stringify(key)}`);
  }
  if (value.status !== "denied_under_appeal") fail(id, `status must be "denied_under_appeal"`);
  if (typeof value.whenStatus !== "string" || !(DATA_CENTER_STATUSES as readonly string[]).includes(value.whenStatus)) {
    fail(id, "whenStatus is not a registry status");
  }
  const whenStatus = value.whenStatus as DataCenterStatus;
  if (whenStatus === value.status) fail(id, "whenStatus is the same as the correction");
  if (typeof value.sourceUrl !== "string" || !/^https:\/\//.test(value.sourceUrl)) fail(id, "sourceUrl is not an https URL");
  if (typeof value.date !== "string" || !isIsoDate(value.date)) fail(id, "date is not a calendar date");
  return { status: "denied_under_appeal", whenStatus, sourceUrl: value.sourceUrl, date: value.date };
}

/** Rejects a file that is not a map of site id to one status correction. */
export function parseStatusOverrides(value: unknown): StatusOverrides {
  if (!isRecord(value)) throw new Error("status overrides: file is not an object");
  const out: StatusOverrides = {};
  for (const [id, entry] of Object.entries(value)) out[id] = parseOne(id, entry);
  return out;
}

export async function loadStatusOverrides(file: string): Promise<StatusOverrides> {
  return parseStatusOverrides(JSON.parse(await readFile(file, "utf8")));
}

/**
 * Replaces the registry status when it is still the one named in the override. A site that already
 * has the corrected status keeps that status and refreshes the source when the URL or date differs.
 * Anything else is skipped.
 */
export function applyStatusOverrides(
  sites: readonly DataCenter[],
  overrides: StatusOverrides,
): { sites: DataCenter[]; warnings: StatusOverrideWarning[] } {
  const warnings: StatusOverrideWarning[] = [];
  const ids = new Set(sites.map((site) => site.id));
  for (const id of Object.keys(overrides)) {
    if (!ids.has(id)) warnings.push({ id, reason: "missing" });
  }
  const next = sites.map((site) => {
    const override = overrides[site.id];
    if (!override) return site;
    if (site.status === override.status) {
      if (site.statusSource?.url === override.sourceUrl && site.statusSource.date === override.date) return site;
      return { ...site, statusSource: { url: override.sourceUrl, date: override.date } };
    }
    if (site.status !== override.whenStatus) {
      warnings.push({ id: site.id, reason: "upstream", status: site.status });
      return site;
    }
    return { ...site, status: override.status, statusSource: { url: override.sourceUrl, date: override.date } };
  });
  return { sites: next, warnings };
}

export function formatStatusOverrideWarning(warning: StatusOverrideWarning): string {
  if (warning.reason === "missing") return `Status override ${warning.id}: site is gone from the registry`;
  return `Status override ${warning.id}: upstream status is ${warning.status}; left unchanged`;
}

/** Lines for the monthly refresh report. A correction that is in place says nothing. */
export function statusOverrideFlags(sites: readonly Pick<DataCenter, "id" | "status">[], overrides: StatusOverrides): string[] {
  const byId = new Map(sites.map((site) => [site.id, site]));
  const lines: string[] = [];
  for (const [id, override] of Object.entries(overrides)) {
    const site = byId.get(id);
    if (!site) lines.push(formatStatusOverrideWarning({ id, reason: "missing" }));
    else if (site.status !== override.status) lines.push(formatStatusOverrideWarning({ id, reason: "upstream", status: site.status }));
  }
  return lines;
}
