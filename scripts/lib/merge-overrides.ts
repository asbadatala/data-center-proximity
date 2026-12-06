/**
 * Hand-approved merges that automatic rules send to review or keep as duplicate new sites.
 * Each entry folds one source record into an existing site id (Sue id or `dcnm-…` from an earlier record in the pass).
 */
import { readFile } from "node:fs/promises";
import { type SourceKey } from "./merge";

const SOURCE_KEYS: readonly SourceKey[] = ["dcnm", "epoch", "osm"];
const OVERRIDE_KEYS = ["source", "sourceId", "into"] as const;

export type MergeOverride = {
  source: SourceKey;
  sourceId: string;
  into: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function fail(index: number, message: string): never {
  throw new Error(`merge override [${index}]: ${message}`);
}

function parseOne(index: number, value: unknown): MergeOverride {
  if (!isRecord(value)) fail(index, "entry is not an object");
  for (const key of Object.keys(value)) {
    if (!OVERRIDE_KEYS.includes(key as (typeof OVERRIDE_KEYS)[number])) fail(index, `unexpected field ${JSON.stringify(key)}`);
  }
  if (typeof value.source !== "string" || !SOURCE_KEYS.includes(value.source as SourceKey)) fail(index, "source is not dcnm, epoch, or osm");
  if (typeof value.sourceId !== "string" || !value.sourceId) fail(index, "sourceId is empty");
  if (typeof value.into !== "string" || !value.into) fail(index, "into is empty");
  return { source: value.source as SourceKey, sourceId: value.sourceId, into: value.into };
}

/** Rejects a file that is not an array of merge instructions. */
export function parseMergeOverrides(value: unknown): MergeOverride[] {
  if (!Array.isArray(value)) throw new Error("merge overrides: file is not an array");
  const out: MergeOverride[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const entry = parseOne(i, value[i]);
    const key = `${entry.source}\0${entry.sourceId}`;
    if (seen.has(key)) fail(i, `duplicate source record ${entry.source}:${entry.sourceId}`);
    seen.add(key);
    out.push(entry);
  }
  return out;
}

export async function loadMergeOverrides(file: string): Promise<MergeOverride[]> {
  return parseMergeOverrides(JSON.parse(await readFile(file, "utf8")));
}

/** `source` + `sourceId` → site id to merge into. */
export function mergeOverrideIndex(overrides: readonly MergeOverride[]): Map<string, string> {
  return new Map(overrides.map((o) => [`${o.source}\0${o.sourceId}`, o.into]));
}