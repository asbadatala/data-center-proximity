/**
 * Merges other open datasets into the Sue registry. Pure: the same inputs give the same output, in any record order.
 *
 * Sue is the base. Sources are merged in priority order, and each source is matched against the sites as they stood
 * before that source ran, so one source's records don't steer each other.
 *
 * Same site: same state and county, and either within 500 m, or within 3 km with a fuzzy name or operator match.
 * An approximate pin is not on its site, so for one of those the 500 m rule also needs a name or operator match, and
 * two different named operators within 500 m are neighbors, not one site.
 * A site whose pin is approximate (often a county center) also matches a name in its county at any distance, when it
 * is the only such site. Anything else within 3 km, a name match past 3 km, more than one far candidate, or the same
 * operator as an approximate pin in the county is written to the review list and not merged.
 *
 * The most precise point wins: parcel or exact, then a building outline, then a street address, then a county center.
 * A tie keeps the point the site already has. Sites in `locked` (checked by hand in an override file) never move.
 * A merge never changes a status; status overrides run after this.
 *
 * A record with no point (Data Centers Near Me withholds Cleanview's coordinates) is never placed. It can only add
 * itself to the source list of the one site in its county whose name matches.
 */
import {
  type CoordinatePrecision,
  type DataCenter,
  type DataCenterStatus,
  type PointBasis,
  type SiteSource,
} from "../../lib/domain";
import { haversineMiles } from "../../lib/geo";
import { inStateBbox } from "./site-display";

export const SAME_SITE_M = 500;
export const NAME_MATCH_M = 3000;
const METERS_PER_MILE = 1609.344;

export type SourceKey = "dcnm" | "epoch" | "osm";

export const SOURCE_NAMES: Record<SourceKey, string> = {
  dcnm: "Data Centers Near Me",
  epoch: "Epoch AI",
  osm: "OpenStreetMap",
};
export const SUE_SOURCE_NAME = "SueDataCenters.org";

export type SourceRecord = {
  source: SourceKey;
  id: string;
  url: string;
  name: string;
  operator: string;
  city: string;
  county: string;
  /** Empty when the source doesn't say (OpenStreetMap). Then any state's sites are candidates. */
  state: string;
  /** Null when the source withholds or lacks a point. Such a record is never placed. */
  point: { lat: number; lon: number } | null;
  basis: PointBasis;
  status: DataCenterStatus | null;
  capacityMw: number | null;
  updated: string;
  /** Whether an unmatched record becomes a new site. */
  canAdd: boolean;
};

export type ReviewEntry = {
  source: SourceKey;
  sourceId: string;
  name: string;
  candidateId: string;
  candidateName: string;
  meters: number;
  /** near_new_site: two records from one source, both added, within 500 m without the same name. Both stay. */
  reason: "near_without_name" | "name_beyond_3km" | "several_far_names" | "operator_with_approximate_pin" | "near_new_site";
};

export type SourceStats = {
  records: number;
  matched: number;
  upgraded: number;
  upgradedFromApproximate: number;
  capacityFilled: number;
  added: number;
  review: number;
  withoutPointMatched: number;
  withoutPointSkipped: number;
  unmatchedNotAdded: number;
  outsideState: number;
  /** New records folded into another new record from the same source. */
  mergedWithinSource: number;
};

const BASIS_RANK: Record<PointBasis, number> = { parcel: 4, exact: 4, rooftop: 3, street: 2, county: 1 };
const PRECISION_RANK: Record<CoordinatePrecision, number> = {
  exact: 4,
  address: 2,
  approximate: 1,
  representative_multi_site: 1,
};
const BASIS_PRECISION: Record<PointBasis, CoordinatePrecision> = {
  parcel: "exact",
  exact: "exact",
  rooftop: "exact",
  street: "address",
  county: "approximate",
};

/** Map a source's status words onto ours. Planned work keeps the registry's two words for it. */
export function mapStatus(raw: string | null | undefined): DataCenterStatus | null {
  switch ((raw ?? "").trim().toLowerCase()) {
    case "operating":
    case "operational":
      return "operational";
    case "under_construction":
    case "under construction":
      return "under_construction";
    case "permitted":
      return "permitted";
    case "proposed":
    case "planned":
      return "proposed";
    case "withdrawn":
    case "rejected":
    case "cancelled":
      return "cancelled";
    default:
      return null;
  }
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** "Loudoun County", "loudoun", "Chesapeake (independent city)" and "Chesapeake city" each compare equal. */
export function normalizeCounty(county: string): string {
  return fold(county)
    .replace(/\(independent city\)/g, " ")
    .replace(/\b(city and borough of|municipality of|city and borough|county|parish|borough|census area|municipality|city|planning region)\b/g, " ")
    .replace(/\bsaint\b/g, "st")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const STOP = new Set(
  "data center centers centre datacenter datacenters campus the inc llc lp co corp corporation company dc facility site project of and at".split(" "),
);

function tokens(s: string, drop: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set<string>();
  for (const w of fold(s.replace(/#\w+/g, " ")).split(/[^a-z0-9]+/)) {
    if (w.length > 1 && !STOP.has(w) && !drop.has(w)) out.add(w);
  }
  return out;
}

function overlaps(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size) >= 0.5;
}

type Comparable = { name: string; operator: string; city: string; county: string; state: string };

// Words that name a kind of place or business rather than one site.
const GENERIC = new Set(
  [
    "technology tech park business industrial innovation digital cloud ai hyperscale edge north south east west new",
    "building phase services data infrastructure partners group holdings development properties state",
    // Street words: two addresses on different Main Streets share "street".
    "street st road rd avenue ave drive dr highway hwy boulevard blvd lane ln way parkway pkwy route court ct place pl",
    // State names: "Utah" says nothing about which Utah site.
    "alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois",
    "indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri",
    "montana nebraska nevada hampshire jersey mexico york carolina dakota ohio oklahoma oregon pennsylvania rhode",
    "island tennessee texas utah vermont virginia washington wisconsin wyoming columbia puerto rico guam",
  ]
    .join(" ")
    .split(" "),
);

/**
 * Names match on their distinctive words. Place words, the operators' own words and generic words are dropped
 * first, so "AWS Laveen" doesn't match "AWS Mesa" and "Mesa Gateway" doesn't match "Mesa Data Center".
 */
export function nameMatch(a: Comparable, b: Comparable): boolean {
  const drop = new Set([
    ...tokens(`${a.city} ${a.county} ${b.city} ${b.county} ${a.operator} ${b.operator}`),
    ...GENERIC,
    fold(a.state),
    fold(b.state),
  ]);
  return overlaps(tokens(a.name, drop), tokens(b.name, drop));
}

/**
 * Stricter than {@link nameMatch}: every distinctive word of the shorter name is in the longer one, numbers included,
 * so "IAD-500" is in "IAD-500/501" but "ATL1" isn't "ATL3" and "Cayuga Data" isn't "Cayuga Compute". Only place
 * words and the operators' words are dropped: one source's own campus words ("Load", "Phase") still count.
 */
export function sameName(a: Comparable, b: Comparable): boolean {
  const drop = new Set([...tokens(`${a.city} ${a.county} ${b.city} ${b.county} ${a.operator} ${b.operator}`), fold(a.state), fold(b.state)]);
  const x = tokens(a.name, drop);
  const y = tokens(b.name, drop);
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  // One plain word ("Cayuga", "Massena") names a town or a company, not a site; a code like "iad" with "500" does.
  const distinctive = small.size >= 2 || [...small].some((w) => /\d/.test(w));
  return distinctive && [...small].every((w) => big.has(w));
}

export function operatorMatch(a: Comparable, b: Comparable): boolean {
  return overlaps(tokens(a.operator), tokens(b.operator));
}

const meters = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  haversineMiles(a.lat, a.lon, b.lat, b.lon) * METERS_PER_MILE;

function siteRank(site: DataCenter): number {
  return site.pointFrom ? BASIS_RANK[site.pointFrom.basis] : PRECISION_RANK[site.precision];
}

/** Same state, and the same county when both name one. Connecticut's planning regions don't line up with its counties. */
function countyRelation(record: SourceRecord, site: DataCenter): "same" | "unknown" | "different" {
  if (record.state && record.state !== site.state) return "different";
  const a = normalizeCounty(record.county);
  const b = normalizeCounty(site.county);
  if (!a || !b || site.state === "CT" || !record.state) return "unknown";
  return a === b ? "same" : "different";
}

/** sameCounty: both sides name the same county. The far-name rule trusts nothing less. */
type Candidate = { site: DataCenter; m: number; named: boolean; operator: boolean; otherOperator: boolean; sameCounty: boolean };
type Decision =
  | { kind: "match"; site: DataCenter; m: number }
  | { kind: "review"; entry: Omit<ReviewEntry, "source" | "sourceId" | "name"> }
  | { kind: "new" }
  | { kind: "none" };

// Plain code-point order everywhere, not localeCompare, so the output doesn't depend on the machine's locale.
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byCandidate = (a: Candidate, b: Candidate) => a.m - b.m || cmp(a.site.id, b.site.id);

function decide(record: SourceRecord, candidates: Candidate[], forcedInto: string | undefined): Decision {
  if (forcedInto) {
    const hit = candidates.find((c) => c.site.id === forcedInto);
    if (hit) return { kind: "match", site: hit.site, m: hit.m };
  }
  if (!record.point) {
    const named = candidates.filter((c) => c.named);
    return named.length === 1 ? { kind: "match", site: named[0].site, m: NaN } : { kind: "none" };
  }
  const strong = candidates
    // An approximate pin isn't on the site, so being near it says nothing: it needs a name or operator too.
    // Two operators that both name themselves and share no word are neighbors on one campus, not one site.
    .filter((c) => (c.m <= SAME_SITE_M && siteRank(c.site) > 1 && !c.otherOperator) || (c.m <= NAME_MATCH_M && (c.named || c.operator)))
    .sort((a, b) => Number(b.named || b.operator) - Number(a.named || a.operator) || byCandidate(a, b));
  if (strong.length) return { kind: "match", site: strong[0].site, m: strong[0].m };

  const far = candidates.filter((c) => c.named && c.m > NAME_MATCH_M).sort(byCandidate);
  const farApprox = far.filter((c) => c.sameCounty && siteRank(c.site) === 1);
  if (farApprox.length === 1 && far.length === 1) return { kind: "match", site: farApprox[0].site, m: farApprox[0].m };
  const review = (c: Candidate, reason: ReviewEntry["reason"]): Decision => ({
    kind: "review",
    entry: { candidateId: c.site.id, candidateName: c.site.name, meters: Math.round(c.m), reason },
  });
  if (far.length > 1) return review(far[0], "several_far_names");
  if (far.length === 1) return review(far[0], "name_beyond_3km");
  const near = candidates.filter((c) => c.m <= NAME_MATCH_M).sort(byCandidate);
  if (near.length) return review(near[0], "near_without_name");
  // The same operator with only a rough pin in the county may be this site or another one: a person decides.
  const sameOperator = candidates.filter((c) => c.operator && c.sameCounty && siteRank(c.site) === 1).sort(byCandidate);
  if (sameOperator.length) return review(sameOperator[0], "operator_with_approximate_pin");
  return { kind: "new" };
}

/** About 5.5 km of latitude per cell, so a 3 km search reads at most the 3×3 cells around a point. */
const CELL_DEG = 0.05;
const cellKey = (lat: number, lon: number) => `${Math.floor(lat / CELL_DEG)},${Math.floor(lon / CELL_DEG)}`;

function candidatesFor(record: SourceRecord, grid: Map<string, DataCenter[]>, byState: Map<string, DataCenter[]>): Candidate[] {
  const pool = new Map<string, DataCenter>();
  if (record.point) {
    const r = Math.floor(record.point.lat / CELL_DEG);
    const c = Math.floor(record.point.lon / CELL_DEG);
    const lonCells = Math.ceil(1 / Math.max(0.2, Math.cos((record.point.lat * Math.PI) / 180)));
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -lonCells; dc <= lonCells; dc++) for (const s of grid.get(`${r + dr},${c + dc}`) ?? []) pool.set(s.id, s);
  }
  // Name matches past 3 km are only looked for inside the record's own state.
  for (const s of record.state ? (byState.get(record.state) ?? []) : []) pool.set(s.id, s);
  const out: Candidate[] = [];
  for (const site of pool.values()) {
    const relation = countyRelation(record, site);
    if (relation === "different") continue;
    const m = record.point ? meters(record.point, site) : Infinity;
    const named = nameMatch(record, site);
    // Past 3 km only a name in the same county is of interest.
    const operator = operatorMatch(record, site);
    if (m > NAME_MATCH_M && !((named || operator) && (relation === "same" || !record.point))) continue;
    if (!record.point && relation !== "same") continue;
    const otherOperator = !operator && tokens(record.operator).size > 0 && tokens(site.operator).size > 0 && !/undisclosed|unknown/i.test(site.operator);
    out.push({ site, m, named, operator, otherOperator, sameCounty: relation === "same" });
  }
  return out;
}

function emptyStats(): SourceStats {
  return {
    records: 0,
    matched: 0,
    upgraded: 0,
    upgradedFromApproximate: 0,
    capacityFilled: 0,
    added: 0,
    review: 0,
    withoutPointMatched: 0,
    withoutPointSkipped: 0,
    unmatchedNotAdded: 0,
    outsideState: 0,
    mergedWithinSource: 0,
  };
}

const sourceEntry = (r: SourceRecord): SiteSource => ({ name: SOURCE_NAMES[r.source], id: r.id, url: r.url });

/** The Sue record as the first entry of every base site's source list. */
export function withSueSource(site: DataCenter): DataCenter {
  if (site.sources?.length) return site;
  return { ...site, sources: [{ name: SUE_SOURCE_NAME, id: site.id, url: site.profileUrl }] };
}

const recordOrder = (a: SourceRecord, b: SourceRecord) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const SOURCE_ORDER: readonly SourceKey[] = ["dcnm", "epoch", "osm"];

export function newSiteId(record: Pick<SourceRecord, "source" | "id">): string {
  return `${record.source}-${record.id.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

/**
 * New sites from one source, merged with each other: the same county, precise points within 500 m, and the same
 * name by {@link sameName}. Sites are
 * taken in id order and each is checked against the ones kept before it, so the result doesn't depend on record
 * order. The kept site takes the more precise point and lists every record.
 */
function dedupeAdded(
  added: DataCenter[],
  pass: readonly SourceRecord[],
  s: SourceStats,
  review: ReviewEntry[],
  overrideInto: ReadonlyMap<string, string>,
): DataCenter[] {
  const byId = new Map(pass.map((r) => [r.id, r]));
  const kept: DataCenter[] = [];
  for (const site of [...added].sort((a, b) => cmp(a.id, b.id))) {
    const record = byId.get(site.pointFrom!.id)!;
    const forced = overrideInto.get(`${record.source}\0${record.id}`);
    if (forced) {
      const into = kept.find((k) => k.id === forced);
      if (into) {
        const better = BASIS_RANK[record.basis] > siteRank(into);
        const i = kept.indexOf(into);
        kept[i] = {
          ...into,
          ...(better ? { lat: site.lat, lon: site.lon, precision: site.precision, pointFrom: site.pointFrom } : {}),
          capacityMw: into.capacityMw ?? site.capacityMw,
          sources: [...(into.sources ?? []), ...(site.sources ?? [])],
        };
        s.added--;
        s.mergedWithinSource++;
        continue;
      }
    }
    const candidates: Candidate[] = [];
    for (const other of kept) {
      if (countyRelation(record, other) === "different") continue;
      const m = meters(record.point!, other);
      if (m > NAME_MATCH_M) continue;
      const operator = operatorMatch(record, other);
      const otherOperator = !operator && tokens(record.operator).size > 0 && tokens(other.operator).size > 0;
      candidates.push({ site: other, m, named: nameMatch(record, other), operator, otherOperator, sameCounty: true });
    }
    // Records from one source sit on dense campuses (one parcel per building in Loudoun, one per hall in Dallas), so
    // nearness and a shared operator say nothing here. Only the same name, on precise points within 500 m, folds.
    // A county-center point is where the source didn't know the site, so two of them on one spot aren't the same site.
    const strong = candidates
      .filter((c) => c.m <= SAME_SITE_M && BASIS_RANK[record.basis] > 1 && siteRank(c.site) > 1 && !c.otherOperator && sameName(record, c.site))
      .sort(byCandidate);
    const into = strong[0]?.site;
    if (!into) {
      // Another new site close by, without the same name: a person decides whether it is the same campus.
      const near = candidates.filter((c) => c.m <= SAME_SITE_M && BASIS_RANK[record.basis] > 1 && siteRank(c.site) > 1).sort(byCandidate)[0];
      if (near) {
        review.push({ source: record.source, sourceId: record.id, name: record.name, candidateId: near.site.id, candidateName: near.site.name, meters: Math.round(near.m), reason: "near_new_site" });
        s.review++;
      }
      kept.push(site);
      continue;
    }
    const i = kept.indexOf(into);
    const better = BASIS_RANK[record.basis] > siteRank(into);
    kept[i] = {
      ...into,
      ...(better ? { lat: site.lat, lon: site.lon, precision: site.precision, pointFrom: site.pointFrom } : {}),
      capacityMw: into.capacityMw ?? site.capacityMw,
      sources: [...(into.sources ?? []), ...(site.sources ?? [])],
    };
    s.added--;
    s.mergedWithinSource++;
  }
  return kept;
}

export type MergeResult = {
  sites: DataCenter[];
  review: ReviewEntry[];
  stats: Partial<Record<SourceKey, SourceStats>>;
};

export function mergeSources(
  base: readonly DataCenter[],
  records: readonly SourceRecord[],
  locked: ReadonlySet<string>,
  overrideInto: ReadonlyMap<string, string> = new Map(),
): MergeResult {
  let sites = base.map(withSueSource);
  const review: ReviewEntry[] = [];
  const stats: MergeResult["stats"] = {};

  for (const key of SOURCE_ORDER) {
    const pass = records.filter((r) => r.source === key).sort(recordOrder);
    if (pass.length === 0) continue;
    const s = (stats[key] = emptyStats());
    s.records = pass.length;

    const grid = new Map<string, DataCenter[]>();
    const byState = new Map<string, DataCenter[]>();
    for (const site of sites) {
      const k = cellKey(site.lat, site.lon);
      grid.set(k, [...(grid.get(k) ?? []), site]);
      byState.set(site.state, [...(byState.get(site.state) ?? []), site]);
    }

    // Decide every record against the sites as they stood before this source, then apply.
    const matches = new Map<string, { record: SourceRecord; m: number }[]>();
    const added: DataCenter[] = [];
    for (const record of pass) {
      const decision = decide(record, candidatesFor(record, grid, byState), overrideInto.get(`${key}\0${record.id}`));
      if (decision.kind === "match") {
        matches.set(decision.site.id, [...(matches.get(decision.site.id) ?? []), { record, m: decision.m }]);
        if (record.point) s.matched++;
        else s.withoutPointMatched++;
      } else if (decision.kind === "review") {
        review.push({ source: key, sourceId: record.id, name: record.name, ...decision.entry });
        s.review++;
      } else if (!record.point) {
        s.withoutPointSkipped++;
      } else if (!record.canAdd || !record.status) {
        s.unmatchedNotAdded++;
      } else if (!inStateBbox(record.state, record.point.lat, record.point.lon)) {
        s.outsideState++;
      } else {
        added.push({
          id: newSiteId(record),
          name: record.name,
          operator: record.operator,
          status: record.status,
          reception: null,
          facilityType: "data_center",
          city: record.city,
          county: record.county,
          state: record.state,
          lat: record.point.lat,
          lon: record.point.lon,
          precision: BASIS_PRECISION[record.basis],
          capacityMw: record.capacityMw,
          sourceConfidence: "",
          sourceCount: null,
          recordUpdated: record.updated,
          profileUrl: record.url,
          sources: [sourceEntry(record)],
          pointFrom: { basis: record.basis, source: SOURCE_NAMES[key], id: record.id },
        });
        s.added++;
      }
    }

    sites = sites.map((site) => {
      const found = matches.get(site.id);
      if (!found) return site;
      let next: DataCenter = { ...site, sources: [...(site.sources ?? []), ...found.map((f) => sourceEntry(f.record))] };
      const capacity = found.find((f) => f.record.capacityMw !== null)?.record.capacityMw ?? null;
      if (next.capacityMw === null && capacity !== null) {
        next.capacityMw = capacity;
        s.capacityFilled++;
      }
      const placed = found
        .filter((f) => f.record.point)
        .sort((a, b) => BASIS_RANK[b.record.basis] - BASIS_RANK[a.record.basis] || a.m - b.m || recordOrder(a.record, b.record))[0];
      if (
        placed?.record.point &&
        !locked.has(site.id) &&
        BASIS_RANK[placed.record.basis] > siteRank(site) &&
        inStateBbox(site.state, placed.record.point.lat, placed.record.point.lon)
      ) {
        if (site.precision === "approximate") s.upgradedFromApproximate++;
        s.upgraded++;
        const { locationSource: _dropped, ...rest } = next;
        void _dropped;
        next = {
          ...rest,
          lat: placed.record.point.lat,
          lon: placed.record.point.lon,
          precision: BASIS_PRECISION[placed.record.basis],
          pointFrom: { basis: placed.record.basis, source: SOURCE_NAMES[key], id: placed.record.id },
        };
      }
      return next;
    });
    sites = [...sites, ...dedupeAdded(added, pass, s, review, overrideInto)];
  }

  sites.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  review.sort((a, b) => cmp(a.source, b.source) || cmp(a.sourceId, b.sourceId));
  return { sites, review, stats };
}
