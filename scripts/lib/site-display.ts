/**
 * Display names and a state-bounds check, applied when the registry is built.
 *
 * Whitespace is collapsed. A parenthetical, or a comma-clause at the end of the name, is removed
 * when it is only a status phrase: proposed, cancelled, canceled, withdrawn, denied, planned,
 * permitted, operational, operating, under construction, announced, dropped, former, rezoning
 * denied, or rezoning withdrawn. The status badge already says that. A former use or a former
 * name stays, because it is not the badge: "(former Westinghouse plant)" and "(formerly ColoSpace)"
 * stay, and so does "(closed 2026)". A mixed parenthetical keeps the part that is not a status
 * phrase: "(proposed, County Route 9)" becomes "(County Route 9)", and "(proposed, former Sugar
 * Hill Golf Course)" keeps the former golf course.
 *
 * Two sites that still share a name get the city appended when the cities differ. When they do
 * not, the operator is appended. Both Red Oak campuses are in Red Oak, Texas, so the operator
 * is what distinguishes them.
 *
 * State boxes are the Census Bureau NAD83 cartographic extents from the 2017 1:500,000 boundary
 * files. Alaska's published box crosses the antimeridian, so the box here stops near 130°W and a
 * longitude of 170°E or more is still Alaska. A point more than 0.02° outside its tagged state's
 * box is a mismatch. That slack is about a mile, and it still catches a pin several miles into
 * the next state.
 */
import type { DataCenter } from "../../lib/domain";

const STATUS_CLAUSES = new Set([
  "proposed",
  "cancelled",
  "canceled",
  "withdrawn",
  "denied",
  "planned",
  "permitted",
  "operational",
  "operating",
  "under construction",
  "announced",
  "dropped",
  "former",
  "rezoning denied",
  "rezoning withdrawn",
]);

/** About a mile of slack, so a pin on a border river is not a mismatch. */
export const STATE_BBOX_PAD_DEG = 0.02;

type BBox = { minLat: number; maxLat: number; minLon: number; maxLon: number };

export const STATE_BBOX: Record<string, BBox> = {
  AK: { minLat: 51.214183, maxLat: 71.365162, minLon: -179.148909, maxLon: -129.99 },
  AL: { minLat: 30.223334, maxLat: 35.008028, minLon: -88.473227, maxLon: -84.88908 },
  AR: { minLat: 33.004106, maxLat: 36.4996, minLon: -94.617919, maxLon: -89.644395 },
  AS: { minLat: -14.548699, maxLat: -11.046934, minLon: -171.089874, maxLon: -168.1433 },
  AZ: { minLat: 31.332177, maxLat: 37.00426, minLon: -114.81651, maxLon: -109.045223 },
  CA: { minLat: 32.534156, maxLat: 42.009518, minLon: -124.409591, maxLon: -114.131211 },
  CO: { minLat: 36.992426, maxLat: 41.003444, minLon: -109.060253, maxLon: -102.041524 },
  CT: { minLat: 40.980144, maxLat: 42.050587, minLon: -73.727775, maxLon: -71.786994 },
  DC: { minLat: 38.791645, maxLat: 38.99511, minLon: -77.119759, maxLon: -76.909395 },
  DE: { minLat: 38.451013, maxLat: 39.839007, minLon: -75.788658, maxLon: -75.048939 },
  FL: { minLat: 24.523096, maxLat: 31.000888, minLon: -87.634938, maxLon: -80.031362 },
  GA: { minLat: 30.357851, maxLat: 35.000659, minLon: -85.605165, maxLon: -80.839729 },
  GU: { minLat: 13.234189, maxLat: 13.654383, minLon: 144.618068, maxLon: 144.956712 },
  HI: { minLat: 18.910361, maxLat: 28.402123, minLon: -178.334698, maxLon: -154.806773 },
  IA: { minLat: 40.375501, maxLat: 43.501196, minLon: -96.639704, maxLon: -90.140061 },
  ID: { minLat: 41.988057, maxLat: 49.001146, minLon: -117.243027, maxLon: -111.043564 },
  IL: { minLat: 36.970298, maxLat: 42.508481, minLon: -91.513079, maxLon: -87.494756 },
  IN: { minLat: 37.771742, maxLat: 41.760592, minLon: -88.09776, maxLon: -84.784579 },
  KS: { minLat: 36.993016, maxLat: 40.003162, minLon: -102.051744, maxLon: -94.588413 },
  KY: { minLat: 36.497129, maxLat: 39.147458, minLon: -89.571509, maxLon: -81.964971 },
  LA: { minLat: 28.928609, maxLat: 33.019457, minLon: -94.043147, maxLon: -88.817017 },
  MA: { minLat: 41.237964, maxLat: 42.886589, minLon: -73.508142, maxLon: -69.928393 },
  MD: { minLat: 37.911717, maxLat: 39.723043, minLon: -79.487651, maxLon: -75.048939 },
  ME: { minLat: 42.977764, maxLat: 47.459686, minLon: -71.083924, maxLon: -66.949895 },
  MI: { minLat: 41.696118, maxLat: 48.2388, minLon: -90.418136, maxLon: -82.413474 },
  MN: { minLat: 43.499356, maxLat: 49.384358, minLon: -97.239209, maxLon: -89.491739 },
  MO: { minLat: 35.995683, maxLat: 40.61364, minLon: -95.774704, maxLon: -89.098843 },
  MP: { minLat: 14.110472, maxLat: 20.553802, minLon: 144.886331, maxLon: 146.064818 },
  MS: { minLat: 30.173943, maxLat: 34.996052, minLon: -91.655009, maxLon: -88.097888 },
  MT: { minLat: 44.358221, maxLat: 49.00139, minLon: -116.050003, maxLon: -104.039138 },
  NC: { minLat: 33.842316, maxLat: 36.588117, minLon: -84.321869, maxLon: -75.460621 },
  ND: { minLat: 45.935054, maxLat: 49.000574, minLon: -104.0489, maxLon: -96.554507 },
  NE: { minLat: 39.999998, maxLat: 43.001708, minLon: -104.053514, maxLon: -95.30829 },
  NH: { minLat: 42.69699, maxLat: 45.305476, minLon: -72.557247, maxLon: -70.610621 },
  NJ: { minLat: 38.928519, maxLat: 41.357423, minLon: -75.559614, maxLon: -73.893979 },
  NM: { minLat: 31.332301, maxLat: 37.000232, minLon: -109.050173, maxLon: -103.001964 },
  NV: { minLat: 35.001857, maxLat: 42.002207, minLon: -120.005746, maxLon: -114.039648 },
  NY: { minLat: 40.496103, maxLat: 45.01585, minLon: -79.762152, maxLon: -71.856214 },
  OH: { minLat: 38.403202, maxLat: 41.977523, minLon: -84.820159, maxLon: -80.518693 },
  OK: { minLat: 33.615833, maxLat: 37.002206, minLon: -103.002565, maxLon: -94.430662 },
  OR: { minLat: 41.991794, maxLat: 46.292035, minLon: -124.566244, maxLon: -116.463504 },
  PA: { minLat: 39.7198, maxLat: 42.26986, minLon: -80.519891, maxLon: -74.689516 },
  PR: { minLat: 17.88328, maxLat: 18.515683, minLon: -67.945404, maxLon: -65.220703 },
  RI: { minLat: 41.146339, maxLat: 42.018798, minLon: -71.862772, maxLon: -71.12057 },
  SC: { minLat: 32.0346, maxLat: 35.215402, minLon: -83.35391, maxLon: -78.54203 },
  SD: { minLat: 42.479635, maxLat: 45.94545, minLon: -104.057698, maxLon: -96.436589 },
  TN: { minLat: 34.982972, maxLat: 36.678118, minLon: -90.310298, maxLon: -81.6469 },
  TX: { minLat: 25.837377, maxLat: 36.500704, minLon: -106.645646, maxLon: -93.508292 },
  UT: { minLat: 36.997968, maxLat: 42.001567, minLon: -114.052962, maxLon: -109.041058 },
  VA: { minLat: 36.540738, maxLat: 39.466012, minLon: -83.675395, maxLon: -75.242266 },
  VI: { minLat: 17.673976, maxLat: 18.412655, minLon: -65.085452, maxLon: -64.564907 },
  VT: { minLat: 42.726853, maxLat: 45.016659, minLon: -73.43774, maxLon: -71.464555 },
  WA: { minLat: 45.543541, maxLat: 49.002494, minLon: -124.763068, maxLon: -116.915989 },
  WI: { minLat: 42.491983, maxLat: 47.080621, minLon: -92.888114, maxLon: -86.805415 },
  WV: { minLat: 37.201483, maxLat: 40.638801, minLon: -82.644739, maxLon: -77.719519 },
  WY: { minLat: 40.994746, maxLat: 45.005904, minLon: -111.056888, maxLon: -104.05216 },
};

const isStatusClause = (clause: string) => STATUS_CLAUSES.has(clause.trim().toLowerCase());

const collapse = (name: string) => name.replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();

type ParenGroup = { start: number; end: number; inner: string };

function parenGroups(name: string): ParenGroup[] {
  const groups: ParenGroup[] = [];
  for (let i = 0; i < name.length; i++) {
    if (name[i] !== "(") continue;
    let depth = 1;
    let j = i + 1;
    while (j < name.length && depth > 0) {
      if (name[j] === "(") depth++;
      else if (name[j] === ")") depth--;
      j++;
    }
    if (depth !== 0) break;
    groups.push({ start: i, end: j, inner: name.slice(i + 1, j - 1) });
    i = j - 1;
  }
  return groups;
}

/** The name shown on the map, with repeated spaces and status-only tags removed. */
export function displayName(name: string): string {
  let out = collapse(name);
  const groups = parenGroups(out);
  for (let g = groups.length - 1; g >= 0; g--) {
    const { start, end, inner } = groups[g];
    const clauses = inner
      .split(",")
      .map((clause) => clause.trim())
      .filter(Boolean);
    if (clauses.length === 0) continue;
    const kept = clauses.filter((clause) => !isStatusClause(clause));
    if (kept.length === clauses.length) continue;
    out = out.slice(0, start) + (kept.length ? `(${kept.join(", ")})` : "") + out.slice(end);
  }
  out = out.replace(
    /,\s*(?:rezoning denied|rezoning withdrawn|cancelled|canceled|withdrawn|denied|proposed|planned|dropped)\s*$/i,
    "",
  );
  return collapse(out);
}

type Named = Pick<DataCenter, "id" | "name" | "city" | "operator" | "state">;

function qualifier(site: Named, group: readonly Named[]): string {
  const cities = group.map((other) => other.city.trim());
  const cityDistinguishes = cities.every((city) => city !== "" && cities.filter((other) => other === city).length === 1);
  if (cityDistinguishes) return site.city.trim();
  const operators = group.map((other) => other.operator.trim());
  const operatorDistinguishes = operators.every(
    (operator) => operator !== "" && operators.filter((other) => other === operator).length === 1,
  );
  if (operatorDistinguishes) return site.operator.trim();
  const parts = [site.city.trim(), site.operator.trim(), site.state].filter(Boolean);
  return parts.length ? parts.join(", ") : site.id;
}

/** Collapses names, strips status tags, and disambiguates whatever names still collide. */
export function applyDisplayNames<T extends Named>(sites: readonly T[]): T[] {
  const named = sites.map((site) => ({ ...site, name: displayName(site.name) }));
  const counts = new Map<string, number>();
  for (const site of named) counts.set(site.name, (counts.get(site.name) ?? 0) + 1);
  const qualified = named.map((site) => {
    if ((counts.get(site.name) ?? 0) < 2) return site;
    const group = named.filter((other) => other.name === site.name);
    return { ...site, name: `${site.name} (${qualifier(site, group)})` };
  });
  // Two records with the same name, city, operator and state are told apart by a number, in id order.
  const seen = new Map<string, number>();
  const again = new Map<string, number>();
  for (const site of qualified) again.set(site.name, (again.get(site.name) ?? 0) + 1);
  return qualified.map((site) => {
    if ((again.get(site.name) ?? 0) < 2) return site;
    const n = (seen.get(site.name) ?? 0) + 1;
    seen.set(site.name, n);
    return n === 1 ? site : { ...site, name: `${site.name} ${n}` };
  });
}

export function inStateBbox(state: string, lat: number, lon: number): boolean {
  const box = STATE_BBOX[state];
  if (!box) return false;
  const pad = STATE_BBOX_PAD_DEG;
  if (lat < box.minLat - pad || lat > box.maxLat + pad) return false;
  // The western Aleutians are east of 170°E. The rest of Alaska is west of 130°W.
  if (state === "AK" && lon >= 170) return true;
  return lon >= box.minLon - pad && lon <= box.maxLon + pad;
}

export type StateBboxMismatch = { id: string; name: string; state: string; lat: number; lon: number };

export function stateBboxMismatches(
  sites: readonly Pick<DataCenter, "id" | "name" | "state" | "lat" | "lon">[],
): StateBboxMismatch[] {
  return sites
    .filter((site) => !inStateBbox(site.state, site.lat, site.lon))
    .map((site) => ({ id: site.id, name: site.name, state: site.state, lat: site.lat, lon: site.lon }));
}

export function formatStateBboxMismatch(mismatch: StateBboxMismatch): string {
  return `${mismatch.id}: tagged ${mismatch.state} but ${mismatch.lat}, ${mismatch.lon} is outside that state's bounding box`;
}
