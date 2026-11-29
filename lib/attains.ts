import type { StreamProperties } from "./environment";
import type { ApprovedCycle, Cause, Cycle, StreamAssessment, Tmdl, TmdlAction, UseStatus } from "./stream-assessments";
import { tileBounds, type Bounds } from "./stream-tiles";

// EPA ATTAINS assessed waters, through its public map service. The ATTAINS REST API needs a key; this doesn't.
export const ATTAINS_MAP_URL = "https://gispub.epa.gov/arcgis/rest/services/OW/ATTAINS_Assessment/MapServer";
export const ATTAINS_LINES_URL = `${ATTAINS_MAP_URL}/1`;
/**
 * States report each impaired water as a line (streams and rivers), an area (lakes, bays, estuaries) or a point
 * (a monitoring station). Florida and New Jersey report only areas and South Carolina only points, so the layer
 * draws all three.
 */
export const ATTAINS_LAYERS = { points: `${ATTAINS_MAP_URL}/0`, lines: ATTAINS_LINES_URL, areas: `${ATTAINS_MAP_URL}/2` } as const;
export type AttainsLayer = keyof typeof ATTAINS_LAYERS;

// EPA's cause groups, as columns whose value is "Cause" when the group impairs the water.
const CAUSES: Record<string, string> = {
  algal_growth: "algal growth",
  ammonia: "ammonia",
  biotoxins: "biotoxins",
  cause_unknown: "cause unknown",
  cause_unknown_fish_kills: "fish kills, cause unknown",
  cause_unknown_impaired_biota: "impaired aquatic life, cause unknown",
  chlorine: "chlorine",
  dioxins: "dioxins",
  fish_consumption_advisory: "fish consumption advisory",
  flow_alterations: "flow alterations",
  habitat_alterations: "habitat alterations",
  hydrologic_alteration: "hydrologic alteration",
  mercury: "mercury",
  metals_other_than_mercury: "metals other than mercury",
  noxious_aquatic_plants: "noxious aquatic plants",
  nuisance_exotic_species: "nuisance exotic species",
  nuisance_native_species: "nuisance native species",
  nutrients: "nutrients",
  oil_and_grease: "oil and grease",
  oxygen_depletion: "low oxygen",
  other_cause: "other cause",
  pathogens: "bacteria (pathogens)",
  pesticides: "pesticides",
  pfas: "PFAS",
  ph_acidity_caustic_conditions: "pH",
  polychlorinated_biphenyls_pcbs: "PCBs",
  radiation: "radiation",
  solids_chlorides_sulfates: "solids, chlorides or sulfates",
  sediment: "sediment",
  taste_color_and_odor: "taste, color or odor",
  temperature: "temperature",
  total_toxics: "toxics",
  toxic_inorganics: "toxic inorganics",
  toxic_organics: "toxic organics",
  trash: "trash",
  turbidity: "turbidity",
};

const FIELDS = ["assessmentunitidentifier", "assessmentunitname", "ircategory", "reportingcycle", "organizationid"];

const IMPAIRED = "(ircategory LIKE '4%' OR ircategory LIKE '5%')";

/** Category 4 and 5 (impaired) waters in one layer touching `bounds`, optionally in one state, simplified to `offset` degrees. */
export function attainsQueryUrl(
  [[west, south], [east, north]]: Bounds,
  { state, offset = 0.0005, layer = "lines" }: { state?: string; offset?: number; layer?: AttainsLayer } = {},
): string {
  return (
    `${ATTAINS_LAYERS[layer]}/query?` +
    new URLSearchParams({
      where: state ? `state = '${state}' AND ${IMPAIRED}` : IMPAIRED,
      geometry: [west, south, east, north].join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: [...FIELDS, ...Object.keys(CAUSES)].join(","),
      returnGeometry: "true",
      outSR: "4326",
      maxAllowableOffset: String(offset),
      geometryPrecision: "4",
      orderByFields: "assessmentunitidentifier",
      f: "json",
    })
  );
}

/** About 20 m: tiles are drawn from neighborhood level up, so they are simplified less than the static layer was. */
export const tileQueryUrl = (x: number, y: number, layer: AttainsLayer = "lines") =>
  attainsQueryUrl(tileBounds(x, y), { offset: 0.0002, layer });

type EsriGeometry = { paths?: number[][][]; rings?: number[][][]; points?: number[][] };

type EsriResponse = {
  error?: { message?: string };
  exceededTransferLimit?: boolean;
  features: { attributes: Record<string, string | null>; geometry: EsriGeometry | null }[];
};

/** Two drawings of one stream: this many of one path's points sit within {@link SAME_STREAM_DEG} of the other. */
const SAME_STREAM_SHARE = 0.9;
/** About 250 m. EPA republishes one assessment unit as several near-copies, and a stream crossing a tile edge comes back whole from each tile. */
const SAME_STREAM_DEG = 0.0025;

function pointSegDist(p: number[], a: number[], b: number[]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** True when `path` is another drawing of `kept`, not a separate branch of the same water. */
function sameStream(path: number[][], kept: number[][]): boolean {
  let near = 0;
  for (const p of path) {
    let best = Infinity;
    for (let i = 1; i < kept.length; i++) best = Math.min(best, pointSegDist(p, kept[i - 1], kept[i]));
    if (best <= SAME_STREAM_DEG) near++;
  }
  return near / path.length >= SAME_STREAM_SHARE;
}

/**
 * One path per distinct line. The longest drawing of a repeated segment is kept; a path that doesn't follow
 * one already kept is a real extra part of the water and stays.
 */
export function dedupePaths(paths: number[][][]): number[][][] {
  const kept: number[][][] = [];
  for (const path of paths.filter((p) => p.length > 1).sort((a, b) => b.length - a.length)) {
    if (!kept.some((k) => sameStream(path, k))) kept.push(path);
  }
  return kept;
}

type StreamFeature = GeoJSON.Feature<GeoJSON.MultiLineString, StreamProperties>;
/** A lake, bay or estuary, or a monitoring station: drawn as reported, without the line deduplication. */
export type WaterShapeFeature = GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.MultiPoint, StreamProperties>;
/** One impaired water as the map draws it. */
export type WaterFeature = StreamFeature | WaterShapeFeature;

/** One feature per assessment unit, with repeated drawings of the same segment removed. */
export function dedupeStreamFeatures(features: StreamFeature[]): StreamFeature[] {
  const byId = new Map<string, StreamFeature>();
  for (const f of features) {
    const prev = byId.get(f.properties.id);
    const coordinates = dedupePaths([...(prev?.geometry.coordinates ?? []), ...f.geometry.coordinates]);
    if (prev) prev.geometry.coordinates = coordinates;
    else byId.set(f.properties.id, { ...f, geometry: { type: "MultiLineString", coordinates } });
  }
  return [...byId.values()];
}

/**
 * Streams from many tiles, merged as each tile arrives: what {@link dedupeStreamFeatures} gives for all of them
 * at once, without redoing the whole set per tile. A stream crossing tile edges comes back as the same paths
 * from every tile, so a path already kept is skipped by value and only new paths get the near-copy check.
 */
export class StreamMerge {
  private units = new Map<string, { feature: StreamFeature; seen: Set<string> }>();
  private list: StreamFeature[] | null = null;

  add(features: readonly StreamFeature[]): void {
    for (const f of features) {
      const unit = this.units.get(f.properties.id);
      if (!unit) {
        // Each tile is already deduplicated on the server (toImpairedStreams), so a first sighting is kept as is.
        this.units.set(f.properties.id, {
          feature: { ...f, geometry: { type: "MultiLineString", coordinates: [...f.geometry.coordinates] } },
          seen: new Set(f.geometry.coordinates.map(pathKey)),
        });
        this.list = null;
        continue;
      }
      const fresh = f.geometry.coordinates.filter((p) => !unit.seen.has(pathKey(p)));
      if (!fresh.length) continue;
      for (const p of fresh) unit.seen.add(pathKey(p));
      unit.feature = { ...unit.feature, geometry: { type: "MultiLineString", coordinates: dedupePaths([...unit.feature.geometry.coordinates, ...fresh]) } };
      this.list = null;
    }
  }

  get(id: string): StreamFeature | undefined {
    return this.units.get(id)?.feature;
  }

  get features(): StreamFeature[] {
    return (this.list ??= [...this.units.values()].map((u) => u.feature));
  }
}

const pathKey = (path: number[][]) => path.join(";");

/**
 * One feature per assessment unit. The service repeats segments, sometimes identically and sometimes a few
 * hundred meters apart, so repeated drawings of one segment are kept once.
 */
export function toImpairedStreams(body: EsriResponse): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties> {
  checkResponse(body);
  const units = new Map<string, { props: StreamProperties; causes: Set<string>; paths: number[][][] }>();
  for (const { attributes: a, geometry } of body.features) {
    const id = a.assessmentunitidentifier ?? "";
    if (!id || !geometry?.paths?.length) continue;
    const unit = units.get(id) ?? { props: unitProps(id, a), causes: new Set<string>(), paths: [] };
    units.set(id, unit);
    addCauses(unit.causes, a);
    for (const path of geometry.paths) if (path.length > 1) unit.paths.push(path);
  }
  return {
    type: "FeatureCollection",
    features: dedupeStreamFeatures(
      [...units.values()].map(({ props, causes, paths }) => ({
        type: "Feature",
        properties: { ...props, causes: [...causes].join(", ") },
        geometry: { type: "MultiLineString", coordinates: paths },
      })),
    ),
  };
}

function checkResponse(body: EsriResponse) {
  if (body.error) throw new Error(`ATTAINS: ${body.error.message ?? "the map service returned an error"}`);
  if (body.exceededTransferLimit) throw new Error("ATTAINS: more features than one query returns");
}

const unitProps = (id: string, a: Record<string, string | null>): StreamProperties => ({
  id,
  name: (a.assessmentunitname ?? id).trim(),
  org: a.organizationid ?? "",
  category: a.ircategory ?? "",
  causes: "",
  cycle: Number(a.reportingcycle),
});

function addCauses(causes: Set<string>, a: Record<string, string | null>) {
  for (const [field, label] of Object.entries(CAUSES)) if (a[field] === "Cause") causes.add(label);
}

/**
 * Impaired lakes, bays and estuaries (polygons) or monitoring stations (points), one feature per assessment
 * unit. EPA draws a unit in several pieces, so the pieces are gathered; a piece repeated exactly is kept once.
 */
export function toImpairedShapes(body: EsriResponse, kind: "areas" | "points"): WaterShapeFeature[] {
  checkResponse(body);
  const units = new Map<string, { props: StreamProperties; causes: Set<string>; parts: Map<string, number[][][] | number[]> }>();
  for (const { attributes: a, geometry } of body.features) {
    const id = a.assessmentunitidentifier ?? "";
    const parts: (number[][][] | number[])[] =
      kind === "areas" ? (geometry?.rings?.length ? [geometry.rings.filter((r) => r.length > 3)] : []) : (geometry?.points ?? []);
    if (!id || !parts.length || (kind === "areas" && !(parts[0] as number[][][]).length)) continue;
    const unit = units.get(id) ?? { props: unitProps(id, a), causes: new Set<string>(), parts: new Map() };
    units.set(id, unit);
    addCauses(unit.causes, a);
    for (const part of parts) unit.parts.set(JSON.stringify(part), part);
  }
  return [...units.values()].map(({ props, causes, parts }) => ({
    type: "Feature",
    properties: { ...props, causes: [...causes].join(", ") },
    geometry:
      kind === "areas"
        ? { type: "MultiPolygon", coordinates: [...parts.values()] as number[][][][] }
        : { type: "MultiPoint", coordinates: [...parts.values()] as number[][] },
  }));
}

/**
 * Every impaired water in a tile: the deduplicated stream lines, then areas and points. A unit EPA publishes in
 * more than one layer keeps each shape, so a river drawn as both a line and a polygon shows both.
 */
export function toImpairedWaters(bodies: Record<AttainsLayer, EsriResponse>): GeoJSON.FeatureCollection<GeoJSON.Geometry, StreamProperties> {
  return {
    type: "FeatureCollection",
    features: [
      ...toImpairedStreams(bodies.lines).features,
      ...toImpairedShapes(bodies.areas, "areas"),
      ...toImpairedShapes(bodies.points, "points"),
    ],
  };
}

// ---------------------------------------------------------------------------------------------------------
// REST API

/**
 * The ATTAINS REST API, which unlike the map service above carries the states' newest cycle even
 * before EPA approves it. It needs a free api.data.gov key, which is sent as a header so it never appears in
 * a URL, a cache entry, a log or an error message.
 */
export const ATTAINS_API = "https://api.epa.gov/attains";
export const EPA_APPROVED = "EPA Final Action";

/** Fetches a URL and returns its parsed JSON. */
export type Api = (url: string) => Promise<unknown>;

export const assessmentsUrl = (org: string, ids: string[], cycle?: number) =>
  `${ATTAINS_API}/assessments?` +
  new URLSearchParams({ organizationId: org, assessmentUnitIdentifier: ids.join(","), ...(cycle ? { reportingCycle: String(cycle) } : {}) });

export const actionsUrl = (org: string, ids: string[]) =>
  `${ATTAINS_API}/actions?` + new URLSearchParams({ organizationId: org, actionIdentifier: ids.join(",") });

// ---------------------------------------------------------------------------------------------------------
// Response shapes (only what is read)

type RawUse = {
  useName: string;
  useAttainmentCode: string;
  assessmentMetadata?: { assessmentActivity?: { assessmentDate?: string | null } | null } | null;
};
type RawParameter = {
  parameterStatusName: string;
  parameterName: string;
  associatedUses?: { associatedUseName: string }[];
  associatedActions?: { associatedActionIdentifier: string }[];
  impairedWatersInformation?: {
    listingInformation?: {
      cycleFirstListedText?: string | null;
      cycleScheduledForTMDLText?: string | null;
      CWA303dPriorityRankingText?: string | null;
    } | null;
  } | null;
};
type RawAssessment = {
  assessmentUnitIdentifier: string;
  epaIRCategory?: string | null;
  overallStatus?: string | null;
  useAttainments?: RawUse[];
  parameters?: RawParameter[];
  probableSources?: { sourceName: string }[];
};
export type AssessmentsBody = {
  items?: { reportingCycleText: string; reportStatusCode: string; assessments?: RawAssessment[] }[];
};
export type ActionsBody = {
  items?: {
    actions?: {
      actionIdentifier: string;
      actionName?: string | null;
      actionTypeCode?: string;
      completionDate?: string | null;
    }[];
  }[];
};

// ---------------------------------------------------------------------------------------------------------
// Parsing

const OVERALL: Record<string, UseStatus> = {
  "Fully Supporting": "F",
  "Not Supporting": "N",
  "Insufficient Information": "I",
  "Not Assessed": "X",
};
const STATUS_CODES = new Set<string>(["F", "N", "I", "X"]);
const useStatus = (code: string): UseStatus => (STATUS_CODES.has(code) ? (code as UseStatus) : "X");
const PRIORITIES = ["High", "Medium", "Low"] as const;
const year = (text: string | null | undefined) => (/^\d{4}$/.test(text ?? "") ? Number(text) : null);

/** Cleanup plans (TMDLs) by action id. Other action types are left out. */
export function parseActions(body: ActionsBody): Map<string, TmdlAction> {
  const out = new Map<string, TmdlAction>();
  for (const item of body.items ?? []) {
    for (const a of item.actions ?? []) {
      if (a.actionTypeCode !== "TMDL") continue;
      out.set(a.actionIdentifier, {
        id: a.actionIdentifier,
        name: a.actionName?.trim() || null,
        year: year(a.completionDate?.slice(0, 4)),
      });
    }
  }
  return out;
}

/** Ids of every action linked to a cause in these assessments, for one actions request. */
export function actionIds(body: AssessmentsBody): string[] {
  const ids = new Set<string>();
  for (const item of body.items ?? [])
    for (const a of item.assessments ?? [])
      for (const p of a.parameters ?? []) for (const x of p.associatedActions ?? []) ids.add(x.associatedActionIdentifier);
  return [...ids];
}

function toCycle(a: RawAssessment, cycle: number, approved: boolean, actions: Map<string, TmdlAction>): Cycle {
  const causes: Cause[] = [];
  const found = new Map<string, TmdlAction>();
  let scheduled: number | null = null;
  let priority: Tmdl["priority"] = null;
  for (const p of a.parameters ?? []) {
    if (p.parameterStatusName !== "Cause") continue;
    const listing = p.impairedWatersInformation?.listingInformation;
    causes.push({
      name: p.parameterName,
      uses: [...new Set((p.associatedUses ?? []).map((u) => u.associatedUseName))],
      since: year(listing?.cycleFirstListedText),
    });
    const due = year(listing?.cycleScheduledForTMDLText);
    if (due !== null && (scheduled === null || due < scheduled)) scheduled = due;
    const rank = PRIORITIES.find((x) => x === listing?.CWA303dPriorityRankingText);
    if (rank && (!priority || PRIORITIES.indexOf(rank) < PRIORITIES.indexOf(priority))) priority = rank;
    for (const x of p.associatedActions ?? []) {
      const action = actions.get(x.associatedActionIdentifier);
      if (action) found.set(action.id, action);
    }
  }
  const dates = (a.useAttainments ?? []).map((u) => u.assessmentMetadata?.assessmentActivity?.assessmentDate ?? "").filter(Boolean);
  const base = {
    cycle,
    assessed: dates.sort().at(-1) ?? null,
    overall: OVERALL[a.overallStatus ?? ""] ?? "X",
    category: a.epaIRCategory ?? "",
    uses: (a.useAttainments ?? []).map((u) => ({ use: u.useName, status: useStatus(u.useAttainmentCode) })),
    causes,
    tmdl: { actions: [...found.values()], scheduled, priority },
    sources: [...new Set((a.probableSources ?? []).map((s) => s.sourceName))],
  };
  return approved ? { ...base, status: "approved" } : { ...base, status: "awaiting" };
}

/** Every assessment unit in a response, as the cycle that response is for. */
export function parseAssessments(body: AssessmentsBody, actions = new Map<string, TmdlAction>()): Map<string, Cycle> {
  const out = new Map<string, Cycle>();
  for (const item of body.items ?? []) {
    const cycle = Number(item.reportingCycleText);
    if (!Number.isInteger(cycle)) continue;
    for (const a of item.assessments ?? [])
      out.set(a.assessmentUnitIdentifier, toCycle(a, cycle, item.reportStatusCode === EPA_APPROVED, actions));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Fetching

const chunk = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** States report every two years, so the cycle before the newest is two years back. */
const CYCLE_STEP = 2;
const MAX_CYCLES_BACK = 3;
export const ASSESSMENT_BATCH = 25;
const ACTION_BATCH = 50;

/**
 * The newest cycle and the newest EPA-approved cycle for each assessment unit. Cycles after the newest are
 * asked for in turn only for units whose newest cycle isn't approved.
 */
export async function fetchStreamAssessments(
  org: string,
  ids: string[],
  api: Api,
): Promise<Record<string, StreamAssessment>> {
  const batches = chunk(ids, ASSESSMENT_BATCH);
  const bodies: AssessmentsBody[] = [];
  const get = async (url: string) => {
    const body = (await api(url)) as AssessmentsBody;
    bodies.push(body);
    return body;
  };

  const latestRefs = new Map<string, { cycle: number; approved: boolean; body: AssessmentsBody }>();
  for (const batch of batches) {
    const body = await get(assessmentsUrl(org, batch));
    for (const item of body.items ?? [])
      for (const a of item.assessments ?? [])
        latestRefs.set(a.assessmentUnitIdentifier, {
          cycle: Number(item.reportingCycleText),
          approved: item.reportStatusCode === EPA_APPROVED,
          body,
        });
  }

  const approvedBodies = new Map<string, AssessmentsBody>();
  const newest = Math.max(...[...latestRefs.values()].map((r) => r.cycle));
  let pending = ids.filter((id) => latestRefs.has(id) && !latestRefs.get(id)!.approved);
  for (let back = 1; back <= MAX_CYCLES_BACK && pending.length; back++) {
    const cycle = newest - CYCLE_STEP * back;
    const still: string[] = [];
    for (const batch of chunk(pending, ASSESSMENT_BATCH)) {
      const body = await get(assessmentsUrl(org, batch, cycle));
      const hit = new Set<string>();
      for (const item of body.items ?? [])
        if (item.reportStatusCode === EPA_APPROVED)
          for (const a of item.assessments ?? []) {
            approvedBodies.set(a.assessmentUnitIdentifier, body);
            hit.add(a.assessmentUnitIdentifier);
          }
      still.push(...batch.filter((id) => !hit.has(id)));
    }
    pending = still;
  }

  const actions = new Map<string, TmdlAction>();
  for (const batch of chunk([...new Set(bodies.flatMap(actionIds))], ACTION_BATCH))
    for (const [id, a] of parseActions((await api(actionsUrl(org, batch))) as ActionsBody)) actions.set(id, a);

  const out: Record<string, StreamAssessment> = {};
  for (const id of ids) {
    const ref = latestRefs.get(id);
    if (!ref) continue;
    const latest = parseAssessments(ref.body, actions).get(id)!;
    if (latest.status === "approved") {
      out[id] = { latest };
      continue;
    }
    const body = approvedBodies.get(id);
    const approved = body ? (parseAssessments(body, actions).get(id) as ApprovedCycle) : null;
    out[id] = { latest, approved };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// On demand: one tile of streams, one assessment unit

const TIMEOUT_MS = 8000;

/** GETs `url`, or POSTs `form` to it: a long `IN (...)` list would be past the service's URL limit. */
async function mapServiceJson(url: string, fetchImpl: typeof fetch, form?: URLSearchParams): Promise<unknown> {
  const init: RequestInit = { signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (form) Object.assign(init, { method: "POST", body: form, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const res = await fetchImpl(url, init);
  if (!res.ok) throw new Error(`ATTAINS map service HTTP ${res.status}`);
  return res.json();
}

/** How many distinct impaired assessment units EPA's line layer holds: the same filter the layer draws. */
export function impairedCountUrl(): string {
  return (
    `${ATTAINS_LINES_URL}/query?` +
    new URLSearchParams({
      where: IMPAIRED,
      returnDistinctValues: "true",
      returnCountOnly: "true",
      returnGeometry: "false",
      outFields: "assessmentunitidentifier",
      f: "json",
    })
  );
}

/** EPA's map service returns at most this many rows a page. */
const ID_PAGE = 10000;
/** Ids per `IN (...)` lookup: well inside the service's query length. */
const ID_BATCH = 2000;

/** One page of distinct impaired unit ids in an area or point layer. */
export function impairedIdsUrl(layer: "areas" | "points", offset: number): string {
  return (
    `${ATTAINS_LAYERS[layer]}/query?` +
    new URLSearchParams({
      where: IMPAIRED,
      returnDistinctValues: "true",
      returnGeometry: "false",
      outFields: "assessmentunitidentifier",
      orderByFields: "assessmentunitidentifier",
      resultOffset: String(offset),
      resultRecordCount: String(ID_PAGE),
      f: "json",
    })
  );
}

/** The form, POSTed to the line layer's query, that counts how many of `ids` that layer also holds as impaired. */
export function impairedLineOverlapForm(ids: readonly string[]): URLSearchParams {
  const list = ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(",");
  return new URLSearchParams({
    where: `${IMPAIRED} AND assessmentunitidentifier IN (${list})`,
    returnDistinctValues: "true",
    returnCountOnly: "true",
    returnGeometry: "false",
    outFields: "assessmentunitidentifier",
    f: "json",
  });
}

const countOf = (body: unknown): number => {
  const count = (body as { count?: unknown }).count;
  if (typeof count !== "number" || !Number.isFinite(count)) throw new Error("ATTAINS: no count in response");
  return count;
};

async function impairedIds(layer: "areas" | "points", fetchImpl: typeof fetch): Promise<string[]> {
  const ids: string[] = [];
  for (let offset = 0; ; offset += ID_PAGE) {
    const body = (await mapServiceJson(impairedIdsUrl(layer, offset), fetchImpl)) as EsriResponse;
    if (body.error) throw new Error(`ATTAINS: ${body.error.message ?? "the map service returned an error"}`);
    for (const f of body.features ?? []) if (f.attributes.assessmentunitidentifier) ids.push(f.attributes.assessmentunitidentifier);
    if (!body.exceededTransferLimit && (body.features?.length ?? 0) < ID_PAGE) return ids;
  }
}

/**
 * Distinct impaired waters across EPA's line, area and point layers. A unit in more than one layer is counted once:
 * the area and point ids are listed, and those the line layer also holds are subtracted.
 */
export async function fetchImpairedCount(fetchImpl: typeof fetch = fetch): Promise<number> {
  const [lines, areas, points] = await Promise.all([
    mapServiceJson(impairedCountUrl(), fetchImpl).then(countOf),
    impairedIds("areas", fetchImpl),
    impairedIds("points", fetchImpl),
  ]);
  const others = [...new Set([...areas, ...points])].sort();
  const batches: string[][] = [];
  for (let i = 0; i < others.length; i += ID_BATCH) batches.push(others.slice(i, i + ID_BATCH));
  const shared = await Promise.all(batches.map((b) => mapServiceJson(`${ATTAINS_LINES_URL}/query`, fetchImpl, impairedLineOverlapForm(b)).then(countOf)));
  return lines + others.length - shared.reduce((a, b) => a + b, 0);
}

/** The impaired waters in web-map tile x, y at {@link TILE_ZOOM}: lines, areas and points. Rejects when any layer fails. */
export async function fetchStreamTile(x: number, y: number, fetchImpl: typeof fetch = fetch) {
  const [lines, areas, points] = await Promise.all(
    (["lines", "areas", "points"] as const).map((layer) => mapServiceJson(tileQueryUrl(x, y, layer), fetchImpl) as Promise<EsriResponse>),
  );
  return toImpairedWaters({ lines, areas, points });
}

/** An {@link Api} for a web request: one attempt with a timeout, and the key scrubbed from any error. */
export function requestApi(key: string, fetchImpl: typeof fetch = fetch): Api {
  return async (url) => {
    try {
      const res = await fetchImpl(url, { headers: { "X-Api-Key": key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      throw new Error(`ATTAINS API request failed (${String((err as Error)?.message ?? err).replaceAll(key, "[key]")})`);
    }
  };
}

// The map service's use columns, as the use names the ATTAINS API uses.
const MAP_USES: Record<string, string> = {
  ecological_use: "Aquatic Life",
  recreation_use: "Recreation",
  fishconsumption_use: "Fish Consumption",
  drinkingwater_use: "Public Water Supply",
  cultural_use: "Cultural",
  other_use: "Other",
};

/** One assessment unit's map service attributes: all that is known when the ATTAINS API is unavailable. */
export function unitQueryUrl(org: string, id: string, layer: AttainsLayer = "lines"): string {
  const quote = (v: string) => `'${v.replaceAll("'", "''")}'`;
  return (
    `${ATTAINS_LAYERS[layer]}/query?` +
    new URLSearchParams({
      where: `organizationid = ${quote(org)} AND assessmentunitidentifier = ${quote(id)}`,
      outFields: ["reportingcycle", "ircategory", "overallstatus", ...Object.keys(MAP_USES), ...Object.keys(CAUSES)].join(","),
      returnGeometry: "false",
      resultRecordCount: "1",
      f: "json",
    })
  );
}

/** The newest EPA-approved cycle as far as the map service goes: use statuses and cause groups, without dates, sources or cleanup plans. */
export function assessmentFromMapService(body: { features?: { attributes: Record<string, string | number | null> }[] }): ApprovedCycle | null {
  const a = body.features?.[0]?.attributes;
  if (!a) return null;
  const uses = Object.entries(MAP_USES).flatMap(([field, use]) => {
    const status = OVERALL[String(a[field])];
    return status ? [{ use, status }] : [];
  });
  const causes = Object.entries(CAUSES).filter(([field]) => a[field] === "Cause").map(([, name]) => ({ name, uses: [], since: null }));
  return {
    status: "approved",
    cycle: Number(a.reportingcycle),
    assessed: null,
    overall: OVERALL[String(a.overallstatus)] ?? "X",
    category: String(a.ircategory ?? ""),
    uses,
    causes,
    tmdl: { actions: [], scheduled: null, priority: null },
    sources: [],
  };
}

export type Waterbody =
  | { status: "ok"; source: "rest" | "map-service"; asOf: string; org: string; assessment: StreamAssessment }
  | { status: "unavailable" };

/**
 * The newest and newest EPA-approved assessment of one unit. Without an API key, or when the ATTAINS API fails, the
 * map service's approved cycle stands in; it only fails to answer when EPA is down altogether.
 */
export async function lookupWaterbody(org: string, id: string, key: string | undefined, fetchImpl: typeof fetch = fetch): Promise<Waterbody> {
  const asOf = new Date().toISOString().slice(0, 10);
  if (key) {
    try {
      const assessment = (await fetchStreamAssessments(org, [id], requestApi(key, fetchImpl)))[id];
      if (assessment) return { status: "ok", source: "rest", asOf, org, assessment };
    } catch (err) {
      console.error("waterbody: ATTAINS API failed;", (err as Error).message);
    }
  }
  try {
    // Most units are lines; a lake or bay is only in the area layer and a monitoring station only in the point layer.
    for (const layer of ["lines", "areas", "points"] as const) {
      const body = await mapServiceJson(unitQueryUrl(org, id, layer), fetchImpl);
      const cycle = assessmentFromMapService(body as Parameters<typeof assessmentFromMapService>[0]);
      if (cycle) return { status: "ok", source: "map-service", asOf, org, assessment: { latest: cycle } };
    }
  } catch (err) {
    console.error("waterbody: map service failed;", (err as Error).message);
  }
  return { status: "unavailable" };
}
