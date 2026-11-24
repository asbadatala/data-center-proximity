import { JURISDICTIONS, type DataCenter, type JurisdictionId } from "../../lib/domain";
import type { Confidence } from "../../lib/environment";
import { haversineMiles } from "../../lib/geo";
import { registrationBase, type DeqRow } from "./deq";
import { isDataCenterIndustry, type EchoRow } from "./echo";
import type { PermitIdentity } from "./permit-identity";

/** A DEQ permit registration and/or an ECHO air facility, joined when they're the same place. */
/** What a permit's cover page says about where it is, with the street addresses placed on the map where possible. */
export type PermitPlace = PermitIdentity & { points: { lat: number; lon: number; street: string }[] };

export type AirFacility = {
  names: string[];
  permit: DeqRow | null;
  echo: EchoRow | null;
  /** How the permit and ECHO record were joined. */
  joinedBy: "registration number" | "name" | "street address" | null;
  /** ECHO's coordinates, unless several facilities share them (a placeholder, not a location). */
  point: { lat: number; lon: number } | null;
  /** Where the permit itself says its equipment is. */
  place: PermitPlace | null;
};

/** "review" matches are plausible but not safe to show: the review report lists them for a person to decide. */
export type MatchConfidence = Confidence | "review";

export type SiteMatch = { facility: AirFacility; confidence: MatchConfidence; reason: string; miles: number | null };

const STREET_WORDS: Record<string, string> = {
  drive: "dr", road: "rd", court: "ct", circle: "cir", place: "pl", parkway: "pkwy", boulevard: "blvd", lane: "ln",
  street: "st", avenue: "ave", highway: "hwy", terrace: "ter", square: "sq",
};

/** "21955 Loudoun County Parkway" and "21955 LOUDOUN COUNTY PKWY." compare equal. */
export function streetKey(street: string): string {
  return street
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => STREET_WORDS[w] ?? w)
    .join(" ");
}

/** Every known point for a facility: ECHO's, and the permit's geocoded addresses. */
export const facilityPoints = (f: AirFacility) => [...(f.point ? [f.point] : []), ...(f.place?.points ?? [])];

const CORPORATE = new Set(["llc", "inc", "incorporated", "corp", "corporation", "co", "company", "lp", "ltd", "the", "c", "o"]);

/** Lowercase words with punctuation and corporate suffixes removed. */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !CORPORATE.has(w));
}

const sameName = (a: string, b: string) => nameWords(a).join(" ") === nameWords(b).join(" ");

/**
 * Joins DEQ permits to ECHO facilities. Virginia's newer ECHO source ids end in the DEQ
 * registration number; older ones don't, so those join on an identical name instead.
 * ECHO facilities without a DEQ permit are kept if ECHO files them under data processing.
 */
export function joinFacilities(
  permits: DeqRow[],
  echo: EchoRow[],
  places: Map<DeqRow, PermitPlace> = new Map(),
): AirFacility[] {
  const sharedCoords = new Map<string, Set<string>>();
  for (const e of echo) {
    const k = `${e.lat},${e.lon}`;
    sharedCoords.set(k, (sharedCoords.get(k) ?? new Set()).add(e.street));
  }
  const pointOf = (e: EchoRow) =>
    e.lat !== null && e.lon !== null && sharedCoords.get(`${e.lat},${e.lon}`)!.size === 1 ? { lat: e.lat, lon: e.lon } : null;

  const used = new Set<EchoRow>();
  const facilities: AirFacility[] = permits.map((p) => {
    const base = registrationBase(p.registration);
    let joinedBy: AirFacility["joinedBy"] = "registration number";
    let e = echo.find((r) => !used.has(r) && r.sourceId.endsWith(base) && r.sourceId.length - base.length >= 12);
    if (!e) {
      joinedBy = "name";
      e = echo.find((r) => !used.has(r) && sameName(r.name, p.facility));
    }
    if (!e) {
      // The same street address, when exactly one unclaimed ECHO facility is there: a campus has several.
      joinedBy = "street address";
      const streets = new Set((places.get(p)?.addresses ?? []).map((a) => streetKey(a.street)));
      const there = echo.filter((r) => !used.has(r) && streets.has(streetKey(r.street)));
      e = there.length === 1 ? there[0] : undefined;
    }
    if (e) used.add(e);
    return {
      names: e ? [p.facility, e.name] : [p.facility],
      permit: p,
      echo: e ?? null,
      joinedBy: e ? joinedBy : null,
      point: e ? pointOf(e) : null,
      place: places.get(p) ?? null,
    };
  });
  for (const e of echo) {
    if (used.has(e) || !isDataCenterIndustry(e)) continue;
    facilities.push({ names: [e.name], permit: null, echo: e, joinedBy: null, point: pointOf(e), place: null });
  }
  return facilities;
}

// Operators, and the names their permits are filed under. Kept short and well known;
// the match review report lists every match so the owner can audit them.
const BRANDS: [string, RegExp][] = [
  ["Amazon", /\bamazon\b|\bvadata\b|\baws\b/],
  ["Digital Realty", /\bdigital (realty|loudoun|western|filigree|third|carver)\b|\bdupont fabros\b/],
  ["Equinix", /\bequinix\b/],
  ["CyrusOne", /\bcyrus ?one\b/],
  ["NTT", /\bntt\b|\braging ?wire\b/],
  ["QTS", /\bqts\b/],
  ["Vantage", /\bvantage\b/],
  ["STACK", /\bstack infrastructure\b|\bsi nva/],
  ["CloudHQ", /\bcloud ?hq\b/],
  ["Iron Mountain", /\biron mountain\b/],
  ["Aligned", /\baligned\b/],
  ["Compass", /\bcompass\b/],
  ["Cologix", /\bcologix\b/],
  ["CoreSite", /\bcore ?site\b/],
  ["Microsoft", /\bmicrosoft\b/],
  ["Sabey", /\bsabey\b|\bintergate\b/],
  ["Lumen", /\blumen\b|\blevel 3\b|\bcenturylink\b/],
  ["Google", /\bgoogle\b/],
  ["PowerHouse", /\bpowerhouse\b/],
  ["Corscale", /\bcorscale\b|\bgcdc\b/],
];

export function brands(text: string): Set<string> {
  const t = nameWords(text).join(" ");
  return new Set(BRANDS.filter(([, re]) => re.test(t)).map(([b]) => b));
}

/**
 * Building codes in a name: "IAD-110/111" → iad110, iad111; "NVA01A" → nva1a, nva1;
 * "Microsoft (IAD01-02-03)" → iad1, iad2, iad3; "DC 14" → dc14.
 */
export function siteCodes(name: string): Set<string> {
  const out = new Set<string>();
  for (const m of name.toLowerCase().matchAll(/\b([a-z]{2,4})[ _-]?(\d{1,3})([a-z]?)((?:\s?[/-]\s?\d{1,3}[a-z]?)*)(?![\d])/g)) {
    const [, prefix, first, letter, more] = m;
    for (const n of [first + letter, ...(more.match(/\d{1,3}[a-z]?/g) ?? [])]) {
      const code = prefix + n.replace(/^0+(?=\d)/, "");
      out.add(code);
      out.add(code.replace(/[a-z]$/, ""));
    }
  }
  return out;
}

// Words too common in data center names to identify one: industry words, local place
// names, and operator names (which are compared separately).
const COMMON = new Set(
  (
    "data datacenter datacenters center centre centers campus services service technology technologies tech park " +
    "building buildings properties property investment ventures holdings partners group management information " +
    "systems network networks global infrastructure real estate trust reit owner development digital realty cloud " +
    "phase north south east west northern virginia va county loudoun fairfax prince william manassas park city " +
    "ashburn sterling gainesville bristow haymarket reston herndon chantilly leesburg vienna mclean dulles tysons " +
    "centreville arcola road drive drives parkway pkwy boulevard blvd court circle lane way highway hwy route " +
    "and of at for a an to inc llc hyperscale mw campuses facility facilities site expansion operations"
  ).split(" "),
);

function distinctiveWords(text: string, brandNames: Set<string>): Set<string> {
  const brandWords = new Set([...brandNames].flatMap((b) => nameWords(b)));
  return new Set(nameWords(text).filter((w) => w.length >= 4 && !/\d/.test(w) && !COMMON.has(w) && !brandWords.has(w)));
}

const intersect = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => b.has(x));

/** Same operator and both points known within this distance: likely the same site. */
export const NEAR_MILES = 0.25;
/** Farther apart than this, even by an approximate point: not the same site unless a building code says so. */
export const FAR_MILES = 3;
/** An operator's only site and only facility in a county can't be farther apart than this. */
const SOLE_MILES = 1;

/** Same operator and a point within this distance but over NEAR_MILES: worth a person's look, not showing. */
export const REVIEW_MILES = 0.5;

/**
 * Matches one registry site to air facilities.
 * - exact: same operator and a shared building code, e.g. "Aligned IAD-03" and "Aligned Data Centers IAD03".
 *   Codes come from the facility's names and from its permit's cover page. A code match more than
 *   FAR_MILES away (by every point) is only "review".
 * - likely: same operator and a shared distinctive name word; same operator with both points
 *   known and within NEAR_MILES; a shared building code with both points known and within NEAR_MILES;
 *   the operator's only registry site and only air facility in the same jurisdiction; or two shared
 *   distinctive name words with no operator named.
 * - review: the same operator, 0.25 to 0.5 mi apart, with nothing else in common. Never shown in the app.
 * Distance never confirms a match when the registry only has an approximate point, but it can rule one out.
 * A facility's points are ECHO's coordinates and its permit's geocoded addresses; the nearest one counts.
 * `sites` is every registry site being matched, to tell whether an operator has only one.
 */
export function matchSite(site: DataCenter, facilities: AirFacility[], sites: DataCenter[] = [site]): SiteMatch[] {
  const siteText = `${site.name} ${site.operator}`;
  const siteBrands = brands(siteText);
  const jurisdiction = siteJurisdiction(site);
  const siteCodeSet = siteCodes(site.name);
  const matches: SiteMatch[] = [];

  for (const f of facilities) {
    const facilityText = f.names.join(" ");
    const facilityBrands = brands(facilityText);
    const brand = intersect(siteBrands, facilityBrands)[0];
    const facilityCodes = new Set([...siteCodes(facilityText), ...(f.place?.codes ?? [])]);
    // Only codes tied to one building say what the permit is not for; a code beside the holder's name may be one of many.
    const buildingCodes = new Set([...siteCodes(facilityText), ...(f.place?.buildingCodes ?? [])]);
    const codes = intersect(siteCodeSet, facilityCodes);
    const words = intersect(
      distinctiveWords(siteText, new Set([...siteBrands, ...facilityBrands])),
      distinctiveWords(facilityText, new Set([...siteBrands, ...facilityBrands])),
    );
    const distances = facilityPoints(f).map((p) => haversineMiles(site.lat, site.lon, p.lat, p.lon));
    const miles = distances.length ? Math.min(...distances) : null;
    const bothPrecise = site.precision === "exact" && miles !== null;
    const far = miles !== null && miles > FAR_MILES;

    let confidence: MatchConfidence | null = null;
    let reason = "";
    if (brand && codes.length) {
      const code = codes.sort((a, b) => b.length - a.length)[0].toUpperCase();
      confidence = far ? "review" : "exact";
      reason = `same operator (${brand}) and building code ${code}` + (far ? `, but mapped ${miles!.toFixed(1)} mi apart` : "");
    } else if (far) {
      continue;
    } else if (site.precision === "exact" && siteCodeSet.size && buildingCodes.size && !codes.length) {
      // A permit for building DC3 is not the permit for the DC2 next door, however near.
      continue;
    } else if (codes.length && bothPrecise && miles! <= NEAR_MILES) {
      const code = codes.sort((a, b) => b.length - a.length)[0].toUpperCase();
      confidence = "likely";
      reason = `building code ${code}, mapped ${miles!.toFixed(2)} mi apart`;
    } else if (brand && words.length) {
      confidence = "likely";
      reason = `same operator (${brand}) and name word "${words[0]}"`;
    } else if (brand && bothPrecise && miles! <= NEAR_MILES) {
      confidence = "likely";
      reason = `same operator (${brand}), mapped ${miles!.toFixed(2)} mi apart`;
    } else if (
      brand &&
      jurisdiction &&
      facilityJurisdiction(f) === jurisdiction &&
      !(bothPrecise && miles! > SOLE_MILES) &&
      sites.filter((s) => siteJurisdiction(s) === jurisdiction && brands(`${s.name} ${s.operator}`).has(brand)).length === 1 &&
      facilities.filter((g) => facilityJurisdiction(g) === jurisdiction && brands(g.names.join(" ")).has(brand)).length === 1
    ) {
      confidence = "likely";
      reason = `the only ${brand} site and the only ${brand} air facility in ${jurisdictionName(jurisdiction)}`;
    } else if (!brand && words.length >= 2 && (siteBrands.size === 0 || facilityBrands.size === 0)) {
      confidence = "likely";
      reason = `shared name words "${words.join('", "')}"`;
    } else if (brand && bothPrecise && miles! <= REVIEW_MILES) {
      confidence = "review";
      reason = `same operator (${brand}), mapped ${miles!.toFixed(2)} mi apart`;
    }
    if (confidence) matches.push({ facility: f, confidence, reason, miles });
  }

  // Facilities worth a person's look are only listed when nothing better matched.
  const tier = (c: MatchConfidence) => (["exact", "likely", "review"] as const).indexOf(c);
  const best = Math.min(...matches.map((m) => tier(m.confidence)));
  return matches
    .filter((m) => tier(m.confidence) === best)
    .sort((a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity));
}

const jurisdictionName = (id: JurisdictionId) => JURISDICTIONS.find((j) => j.id === id)!.name;

const COUNTY_JURISDICTION: Record<string, JurisdictionId> = {
  loudoun: "loudoun",
  fairfax: "fairfax",
  "prince william": "prince_william",
  manassas: "manassas",
  "manassas park": "manassas_park",
};

/** The covered jurisdiction a registry site is in, or null outside the five DEQ permits are read for. */
export function siteJurisdiction(d: DataCenter): JurisdictionId | null {
  if (d.state !== "VA") return null;
  const county = d.county.toLowerCase().replace(/\s+county$/, "").trim();
  return COUNTY_JURISDICTION[county || d.city.toLowerCase()] ?? null;
}

function facilityJurisdiction(f: AirFacility): JurisdictionId | null {
  return f.permit?.jurisdiction ?? JURISDICTIONS.find((j) => j.fips === f.echo?.fips)?.id ?? null;
}
