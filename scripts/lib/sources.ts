/**
 * Readers for the open datasets merged into the Sue registry (see merge.ts). Each turns one download into
 * SourceRecords. Parsing is pure; fetching goes through the raw cache like every other source.
 *
 * Not used, because their terms forbid copying or redistribution: datacentermap.com, dcmap.us,
 * aidatacentermap.org, Civitar and Cleanview. Data Centers Near Me withholds Cleanview's coordinates;
 * those records carry no point here, even though the download still has one under location.point.
 */
import { createHash } from "node:crypto";
import { formatMonitorName } from "../../lib/format";
import { censusUrl, parseCensusResponse } from "../../lib/geocode";
import type { PointBasis } from "../../lib/domain";
import { cachedGet, cachedGetOrStale } from "./fetch-cache";
import { mapStatus, type SourceRecord } from "./merge";

export const DCNM_URL = "https://datacentersnearme.org/downloads/data-bulk.json";
export const DCNM_PAGE = "https://datacentersnearme.org/data";
export const EPOCH_URL = "https://epoch.ai/data/data_centers/data_centers.csv";
export const EPOCH_PAGE = "https://epoch.ai/data/ai-data-centers";
export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
export const OSM_QUERY =
  '[out:json][timeout:180];area["ISO3166-1"="US"]->.us;(nwr["telecom"="data_center"](area.us);nwr["building"="data_center"](area.us););out center tags;';

/** Client wait must exceed the Overpass `[timeout:…]` above (was 120s client vs 180s server, which timed out CI). */
const OVERPASS_CLIENT_TIMEOUT_MS = 210_000;
const overpassCacheKey = `overpass:${createHash("sha1").update(OSM_QUERY).digest("hex")}`;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const DCNM_BASIS: Record<string, PointBasis> = { parcel: "parcel", exact: "exact", rooftop: "rooftop", street: "street", area: "county" };

// Any key that says something is withheld, wherever Data Centers Near Me puts it: coordinateWithheld today, and
// a renamed or moved flag ("withheld", "coordinatesWithheld", a top-level flag) tomorrow.
const WITHHELD_KEY = /withh[eo]ld/i;
const RESTRICTED_SOURCE = /cleanview/i;

/** Any withheld flag at all, on the record or its location. The point is dropped even when only the status is withheld. */
function flaggedWithheld(value: Json): boolean {
  return Object.entries(value).some(([k, v]) => WITHHELD_KEY.test(k) && v !== false && v !== null && v !== undefined);
}

/**
 * The point a Data Centers Near Me record may be published with, or null. Fails closed: a withheld flag on the
 * record or its location, a Cleanview coordinate source or basis, or a point with no lat and lng beside it all mean
 * no point.
 */
function dcnmPoint(project: Json): { lat: number; lon: number } | null {
  const location = isObj(project.location) ? project.location : null;
  if (!location || flaggedWithheld(project) || flaggedWithheld(location)) return null;
  if (RESTRICTED_SOURCE.test(str(location.coordinateSource)) || RESTRICTED_SOURCE.test(str(location.coordinateBasis))) return null;
  const lat = num(location.lat);
  const lon = num(location.lng);
  return lat === null || lon === null ? null : { lat, lon };
}

export function parseDcnm(json: unknown): SourceRecord[] {
  const projects = isObj(json) && Array.isArray(json.projects) ? json.projects : null;
  if (!projects) throw new Error("Data Centers Near Me: no projects array");
  const out: SourceRecord[] = [];
  for (const p of projects) {
    if (!isObj(p) || !str(p.slug) || !str(p.name) || !/^[A-Z]{2}$/.test(str(p.state))) continue;
    const location = isObj(p.location) ? p.location : {};
    const basis = DCNM_BASIS[str(location.precision)];
    if (!basis) continue;
    const capacity = isObj(p.capacity) ? (num(p.capacity.itMw) ?? num(p.capacity.totalMw)) : null;
    const named = Array.isArray(p.operatorsNamed) ? p.operatorsNamed.filter(isObj).map((o) => str(o.display)) : [];
    out.push({
      source: "dcnm",
      id: str(p.slug),
      url: `https://datacentersnearme.org/data-centers/${encodeURIComponent(str(p.slug))}`,
      name: str(p.name),
      operator: str(p.ownerDisplay) || named.find(Boolean) || "",
      // Some listings shout the city ("OMAHA").
      city: formatMonitorName(str(p.city)),
      county: str(p.county),
      state: str(p.state),
      point: dcnmPoint(p),
      basis,
      status: mapStatus(str(p.status)),
      capacityMw: capacity !== null && capacity > 0 ? capacity : null,
      updated: str(p.lastVerifiedAt).slice(0, 10),
      canAdd: true,
    });
  }
  return out;
}

/** The state is the two capitals before the ZIP at the end of a US address. */
const ADDRESS_STATE = /,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?\s*$/;

export type EpochRow = { name: string; owner: string; powerMw: number | null; address: string; state: string };

/** Epoch's US rows that give a street address. Its owner field carries confidence tags ("#confident"), which are dropped. */
export function parseEpochRows(rows: Record<string, string>[]): EpochRow[] {
  const out: EpochRow[] = [];
  for (const r of rows) {
    if (str(r.Country) !== "United States") continue;
    const address = str(r.Address);
    const state = ADDRESS_STATE.exec(address)?.[1];
    if (!state || !str(r.Name)) continue;
    const power = Number(r["Current power (MW)"]);
    out.push({
      name: str(r.Name),
      owner: str(r.Owner).replace(/#\w+/g, "").replace(/\s+/g, " ").trim(),
      powerMw: Number.isFinite(power) && power > 0 ? Math.round(power) : null,
      address,
      state,
    });
  }
  return out;
}

export function epochRecord(
  row: EpochRow,
  geocoded: { lat: number; lon: number; county: string } | null,
  updated: string,
): SourceRecord {
  return {
    source: "epoch",
    id: row.name,
    url: EPOCH_PAGE,
    name: row.name,
    operator: row.owner,
    city: "",
    county: geocoded?.county ?? "",
    state: row.state,
    point: geocoded ? { lat: geocoded.lat, lon: geocoded.lon } : null,
    basis: "street",
    status: null,
    capacityMw: row.powerMw,
    updated,
    // Epoch is used to sharpen pins and fill in capacity. Its timeline doesn't map onto a registry status.
    canAdd: false,
  };
}

/** Named OSM features only: an unnamed building can't be told apart from its neighbors. A way is its outline's center. */
export function parseOverpass(json: unknown): SourceRecord[] {
  const elements = isObj(json) && Array.isArray(json.elements) ? json.elements : null;
  if (!elements) throw new Error("Overpass: no elements array");
  const out: SourceRecord[] = [];
  for (const e of elements) {
    if (!isObj(e) || !isObj(e.tags)) continue;
    const type = str(e.type);
    const center = type === "node" ? e : isObj(e.center) ? e.center : null;
    const lat = center ? num(center.lat) : null;
    const lon = center ? num(center.lon) : null;
    const name = str(e.tags.name);
    if (!name || lat === null || lon === null || typeof e.id !== "number") continue;
    out.push({
      source: "osm",
      id: `${type}/${e.id}`,
      url: `https://www.openstreetmap.org/${type}/${e.id}`,
      name,
      operator: str(e.tags.operator),
      city: str(e.tags["addr:city"]),
      county: "",
      state: "",
      point: { lat, lon },
      basis: type === "node" ? "street" : "rooftop",
      status: null,
      capacityMw: null,
      updated: "",
      canAdd: false,
    });
  }
  return out;
}

const json = (body: string) => void JSON.parse(body);

export async function fetchDcnm() {
  const raw = await cachedGet(DCNM_URL, json);
  const parsed = JSON.parse(raw.body) as Json;
  return { records: parseDcnm(parsed), raw: parsed, fetchedAt: raw.fetchedAt.slice(0, 10) };
}

export async function fetchEpoch(parseCsv: (text: string) => Record<string, string>[]) {
  const raw = await cachedGet(EPOCH_URL, (body) => {
    if (!body.startsWith("Name,")) throw new Error("not the expected CSV");
  });
  const rows = parseEpochRows(parseCsv(raw.body));
  const records: SourceRecord[] = [];
  let geocoded = 0;
  for (const row of rows) {
    const res = await cachedGet(censusUrl(row.address), json, { immutable: true });
    const hit = parseCensusResponse(JSON.parse(res.body));
    const point = hit.status === "ok" ? { lat: hit.lat, lon: hit.lon, county: hit.countyName ?? "" } : null;
    if (point) geocoded++;
    records.push(epochRecord(row, point, raw.fetchedAt.slice(0, 10)));
  }
  return { records, rows: rows.length, geocoded, fetchedAt: raw.fetchedAt.slice(0, 10) };
}

/**
 * OpenStreetMap from Overpass. Overpass is often busy, so a failed fetch falls back to the last cached answer and
 * the build log says how old it is. With nothing cached the build fails: the pin upgrades OSM gives must not
 * disappear quietly.
 */
function validateOverpassBody(body: string) {
  const parsed = JSON.parse(body) as { elements?: unknown[] };
  if (!Array.isArray(parsed.elements) || parsed.elements.length === 0) throw new Error("Overpass returned no elements");
}

export async function fetchOsm(): Promise<{ records: SourceRecord[]; fetchedAt: string; stale: boolean }> {
  const raw = await cachedGetOrStale(OVERPASS_URL, validateOverpassBody, {
    cacheKey: overpassCacheKey,
    postBody: `data=${encodeURIComponent(OSM_QUERY)}`,
    timeoutMs: OVERPASS_CLIENT_TIMEOUT_MS,
  });
  if (raw.stale) {
    console.error(`OpenStreetMap: live Overpass fetch failed; using cached data from ${raw.fetchedAt.slice(0, 10)}`);
  }
  return { records: parseOverpass(JSON.parse(raw.body)), fetchedAt: raw.fetchedAt.slice(0, 10), stale: raw.stale };
}

/** A withheld point, rounded to the pins file's five decimals and hashed, so the guard file holds no coordinates. */
export function pointHash(lat: number, lon: number): string {
  const r = (n: number) => (Math.round(n * 1e5) / 1e5).toFixed(5);
  return createHash("sha256").update(`${r(lat)},${r(lon)}`).digest("hex").slice(0, 16);
}

/** Every [lon, lat] or {lat, lng}/{lat, lon} pair anywhere inside a value. */
function coordinatesIn(value: unknown, out: [number, number][] = []): [number, number][] {
  if (Array.isArray(value)) {
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") out.push([value[1], value[0]]);
    else for (const v of value) coordinatesIn(v, out);
  } else if (isObj(value)) {
    const lat = num(value.lat) ?? num(value.latitude);
    const lon = num(value.lng) ?? num(value.lon) ?? num(value.longitude);
    if (lat !== null && lon !== null) out.push([lat, lon]);
    for (const v of Object.values(value)) coordinatesIn(v, out);
  }
  return out;
}

/** True when a value says, by key or by text at any depth, that its coordinate is withheld or Cleanview's. */
function restrictedLocation(value: unknown): boolean {
  if (typeof value === "string") return RESTRICTED_SOURCE.test(value);
  if (Array.isArray(value)) return value.some(restrictedLocation);
  if (isObj(value)) return Object.entries(value).some(([k, v]) => (WITHHELD_KEY.test(k) && v === true) || restrictedLocation(v));
  return false;
}

/**
 * Hashes of every coordinate the download must not be redistributed with, for the guard file. It is written
 * independently of {@link dcnmPoint}: any coordinate block (a record's location, or any key holding a point) that
 * mentions Cleanview or a withheld flag, at any depth and under any key name, has every coordinate in it hashed.
 * A record that only cites Cleanview elsewhere (its status history, its source list) has a point from OSM, EPA or
 * county GIS, so that isn't a coordinate restriction. If records cite Cleanview but no coordinate block is caught,
 * the flag has moved somewhere this doesn't look, and the build stops rather than publish.
 */
export function withheldPointHashes(json: unknown): string[] {
  const projects = isObj(json) && Array.isArray(json.projects) ? json.projects : [];
  const out = new Set<string>();
  let caught = 0;
  let cites = 0;
  for (const p of projects) {
    if (!isObj(p)) continue;
    if (Array.isArray(p.sources) && p.sources.some((s) => isObj(s) && RESTRICTED_SOURCE.test(str(s.attribution)))) cites++;
    // Every block that holds coordinates: the location, and any other key whose value has a point in it.
    const blocks = Object.entries(p).filter(([k, v]) => k !== "sources" && (k === "location" || coordinatesIn(v).length > 0));
    const recordFlag = Object.entries(p).some(([k, v]) => WITHHELD_KEY.test(k) && /coord|point|location/i.test(k) && v === true);
    let hit = false;
    for (const [, block] of blocks) {
      if (!recordFlag && !restrictedLocation(block)) continue;
      hit = true;
      for (const [lat, lon] of coordinatesIn(block)) out.add(pointHash(lat, lon));
    }
    if (hit) caught++;
  }
  if (cites > 0 && caught === 0) {
    throw new Error("Data Centers Near Me: records cite Cleanview, but no coordinate is marked withheld. The flag has moved; stop and check.");
  }
  return [...out].sort();
}
