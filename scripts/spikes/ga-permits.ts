/**
 * Spike: Georgia EPD air permits for data centers, parsed into typed JSON.
 *
 *   npx tsx scripts/spikes/ga-permits.ts [--refresh] [--sample-out data/review/ga-permits-sample.json]
 *
 * Fetches the air.gaepd.org permit search for data center SIC codes, downloads each
 * facility's latest permit and narrative PDF, pulls generator counts, ratings and fuel
 * from their text, geocodes the permit address and proposes a Sue registry match.
 * Full output goes to .cache/spikes/ga-permits.json. Not wired into the app build.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { haversineMiles } from "../../lib/geo";
import type { DataCenter } from "../../lib/domain";
import { cachedBytes, cachedGet } from "../lib/fetch-cache";
import { geocodeAddress } from "../lib/geocode";
import { pdfText } from "../lib/pdf-text";
import { SUE_CSV_URL, parseSueCsv } from "../lib/sue";

const BASE = "https://air.gaepd.org";
/** 7374 computer processing, 7375 information retrieval, 7376 computer facilities management. */
const SIC_CODES = ["7374", "7375", "7376"];
/** Data centers filed under other SIC codes (AT&T 4813, Travelers 4911, Google 7389) only turn up by name. */
const NAME_QUERIES = ["data center", "Google"];

export type GaPermitRow = {
  airs: string;
  facilityName: string;
  permitNumber: string;
  sic: string;
  /** "S" synthetic minor, "V" Title V, "B"/"E" also seen; meanings beyond S and V not confirmed. */
  permitClass: string;
  issued: string;
  permitType: string;
  permitUrl: string;
  narrativeUrl: string | null;
  foundBy: string;
};

export type GeneratorGroup = { count: number | null; kw: number | null; fuel: string | null; text: string };

export type CountSignal = { count: number; from: "amendment-total" | "cover" | "narrative" | "equipment-list" | "source-ids" };

export type GaFacility = {
  airs: string;
  facilityName: string;
  latest: GaPermitRow;
  history: { permitNumber: string; issued: string; permitType: string }[];
  isAmendment: boolean;
  address: { text: string; city: string | null; zip: string | null; county: string | null } | null;
  /** A new permit's scope; for an amendment, the original permit's scope as the amendment restates it. */
  coverDescription: string | null;
  amendmentText: string | null;
  operatorHints: string[];
  generators: {
    count: number | null;
    countFrom: CountSignal["from"] | null;
    /** Every independent count found; when they disagree the count needs a person. */
    signals: CountSignal[];
    agree: boolean;
    groups: GeneratorGroup[];
    /** Sum of count × kW over groups, only when every group has both and they add up to `count`. */
    totalKw: number | null;
    fuels: string[];
  };
  parseIssues: string[];
  point: { lat: number; lon: number; matched: string } | null;
  sueMatch: { id: string; name: string; confidence: "likely" | "possible"; reason: string; miles: number | null } | null;
  sueCandidates: string[];
};

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&#x2011;/g, "-")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\s+/g, " ")
    .trim();

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
function isoDate(d: string): string {
  const m = d.match(/^(\d{1,2})-([A-Z][a-z]{2})-(\d{4})$/);
  if (!m) throw new Error(`unexpected date ${d}`);
  return `${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

export function parseSearchPage(html: string, foundBy: string): { total: number; rows: GaPermitRow[] } {
  const total = Number(html.match(/Total:\s*(\d+)/)?.[1] ?? 0);
  const rows: GaPermitRow[] = [];
  for (const tr of html.match(/<tr>\s*<th scope="row"[\s\S]*?<\/tr>/g) ?? []) {
    const cell = (label: string) => tr.match(new RegExp(`data-label="${label}"[^>]*>([\\s\\S]*?)</t[hd]>`))?.[1] ?? "";
    const permitCell = cell("Permit");
    const permitNumber = decode(permitCell);
    const permitHref = permitCell.match(/href="([^"]+)"/)?.[1];
    if (!permitHref) continue;
    const narrativeHref = cell("Other Documents").match(/href="([^"]+)"[^>]*>\s*Narrative/)?.[1];
    rows.push({
      airs: decode(cell("Facility ID")),
      facilityName: decode(cell("Facility Name")),
      permitNumber,
      sic: permitNumber.slice(0, 4),
      permitClass: permitNumber.match(/^\d{4}-\d{3}-\d{4}-([A-Z])-/)?.[1] ?? "",
      issued: isoDate(decode(cell("Issuance Date"))),
      permitType: decode(cell("Permit Type")),
      permitUrl: BASE + permitHref,
      narrativeUrl: narrativeHref ? BASE + narrativeHref : null,
      foundBy,
    });
  }
  return { total, rows };
}

async function search(param: "Permit" | "Name", value: string): Promise<GaPermitRow[]> {
  const rows: GaPermitRow[] = [];
  for (let page = 1; ; page++) {
    const qs = new URLSearchParams({ [param]: value, Sort: "Name", ...(page > 1 ? { p: String(page) } : {}) });
    const { body } = await cachedGet(`${BASE}/Permits/Search?${qs}`, (b) => {
      if (!b.includes("Search Results") && !b.includes("No permits found")) throw new Error("not a results page");
    });
    const res = parseSearchPage(body, `${param}=${value}`);
    rows.push(...res.rows);
    if (res.rows.length === 0 || rows.length >= res.total) return rows;
  }
}

const NUMBER_WORDS: Record<string, number> = Object.fromEntries(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
    .split(" ")
    .map((w, i) => [w, i]),
);
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

function wordNumber(w: string): number | null {
  const parts = w.toLowerCase().split(/[-\s]+/);
  let n = 0;
  for (const p of parts) {
    if (p in NUMBER_WORDS) n += NUMBER_WORDS[p];
    else if (p in TENS) n += TENS[p];
    else if (p === "hundred") n = (n || 1) * 100;
    else if (p !== "and") return null;
  }
  return n;
}

const NUMWORD = `(?:(?:one|two|three|four|five|six|seven|eight|nine)[-\\s]+hundred(?:[-\\s]+(?:and[-\\s]+)?)?)?(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(?:one|two|three|four|five|six|seven|eight|nine))?|${Object.keys(NUMBER_WORDS).join("|")})`;
/** "sixty-six (66)", "[116]", "49", "ten". Digits followed by a unit are a rating, not a count. */
const COUNT = `(?<![\\w.,-]|\\b(?:Tier|No\\.|Group|Model|Building|Phase|Units?|Cat|C)\\s)(?:(?<word>${NUMWORD})\\s*)?(?:[\\(\\[]\\s*(?<bracket>\\d{1,4})\\s*[\\)\\]]|(?<digits>\\b\\d{1,4}\\b)(?![,.]?\\d|\\s*-?\\s*(?:kW|MW|kilowatt|megawatt|hours|hp|gallons|tpy|percent|ppm|MMBtu)))`;
const RATING = /(?<![\d,.])(\d+(?:,\d{3})*(?:\.\d+)?)\s*-?\s*(kWe?|ekW|kilowatts?|MW|megawatts?)\b/i;
/** Words between a count and "generators" that mean the number counts something else. */
const NOT_A_COUNT = /\b(hours?|per|tons?|tpy|percent|gallons|cfr|ppm|subpart|section|rule|days?|months?|years?|calendar|minutes?|appendix|page|condition)\b/i;

function fuelOf(text: string): string | null {
  if (/natural gas|\bNG\b/i.test(text)) return /diesel|dual|bi-?fuel/i.test(text) ? "dual" : "natural gas";
  if (/propane|LPG/i.test(text)) return "propane";
  if (/diesel|distillate|fuel oil|ULSD/i.test(text)) return "diesel";
  return null;
}

/** Generator groups stated in prose: "forty-eight [48] diesel fired Cat C175 emergency generators each rated at 3,000 kW". */
export function generatorGroups(text: string, { proseOnly = false } = {}): GeneratorGroup[] {
  const flat = text.replace(/\s+/g, " ").replace(/\bU\.S\./g, "US");
  // The text after "generators" is a lookahead so it can't swallow the next group ("... and one (1) 250-kW generator").
  const re = new RegExp(`${COUNT}\\s+(?<mid>(?:[^.;:\\[\\(]|(?<=\\d)\\.(?=\\d)){0,90}?)\\bgenerators?\\b(?=(?<post>(?:[^.;]|(?<=\\d)\\.(?=\\d)){0,50}))`, "gi");
  const groups: GeneratorGroup[] = [];
  for (const m of flat.matchAll(re)) {
    const g = m.groups!;
    // Table cells flattened to text put IDs, years and heat inputs before "generators"; only worded counts survive that.
    if (proseOnly && !g.word && !g.bracket) continue;
    const count = g.bracket ? Number(g.bracket) : g.digits ? Number(g.digits) : g.word ? wordNumber(g.word) : null;
    if (count === null || count === 0 || NOT_A_COUNT.test(g.mid)) continue;
    // "the emergency generators" with a year or ID before it, not a quantity.
    if (g.digits && !g.word && /^(19|20)\d\d$/.test(g.digits)) continue;
    const rating = (g.mid.match(RATING) ?? g.post.match(/^,?[^,]{0,25}?(?:rated at|of|each)\s*[^,]{0,10}?(\d[\d,.]*\s*-?\s*(?:kWe?|ekW|MW|kilowatts?|megawatts?))/i)?.[1]?.match(RATING)) ?? null;
    const kw = rating ? Number(rating[1].replace(/,/g, "")) * (/^m/i.test(rating[2]) ? 1000 : 1) : null;
    groups.push({ count, kw, fuel: fuelOf(g.mid), text: m[0].trim().slice(0, 200) });
  }
  return groups;
}

const GENERATOR_ID_PREFIXES = /^(EG|GN|GEN|G|DG|EGEN|HS|EHG|HG|EGN|GE|SG|EDG|CG|ESG|EGU)$/;

/** Distinct generator source IDs a permit's conditions name: "EG01-EG49", "GN01 through GN10", "EG-1 through EG-142". */
export function generatorSourceIds(text: string): Set<string> {
  const ids = new Set<string>();
  const flat = text.replace(/\s+/g, " ");
  const range = /\b([A-Z]{1,5})-?(\d{1,4})\s*(?:-|–|through|to)\s*(?:([A-Z]{1,5})-?\s?)?(\d{1,4})\b/g;
  for (const m of flat.matchAll(range)) {
    const [, prefix, a, prefix2, b] = m;
    if (!GENERATOR_ID_PREFIXES.test(prefix) || (prefix2 && prefix2 !== prefix)) continue;
    const lo = Number(a);
    const hi = Number(b);
    if (hi < lo || hi - lo > 600) continue;
    for (let i = lo; i <= hi; i++) ids.add(`${prefix}${i}`);
  }
  for (const m of flat.matchAll(/\bSource (?:IDs?|Codes?)[^)]{0,400}\)/gi)) {
    for (const id of m[0].matchAll(/\b([A-Z]{1,5})-?(\d{1,4})\b/g)) {
      if (GENERATOR_ID_PREFIXES.test(id[1])) ids.add(`${id[1]}${Number(id[2])}`);
    }
  }
  return ids;
}

const sumCounts = (gs: GeneratorGroup[]) => gs.reduce((s, g) => s + (g.count ?? 0), 0);

/**
 * The generators stated in the first sentence that states any. Narratives restate the same
 * equipment in later sentences (and in alternative operating scenarios), so summing every
 * sentence double counts. "a total of N" wins over the groups beside it.
 */
export function firstStatedGenerators(text: string): { count: number; groups: GeneratorGroup[] } | null {
  const flat = text.replace(/\s+/g, " ").replace(/\bU\.S\./g, "US");
  for (const sentence of flat.split(/(?<!\d)\.(?!\d)\s+/)) {
    const groups = generatorGroups(sentence);
    if (!groups.length) continue;
    const total = sentence.match(new RegExp(`(?:a total of|combined total of)\\s+${COUNT}\\s+(?:[^.;]{0,60}?)generators`, "i"))?.groups;
    const count = total ? (total.bracket ? Number(total.bracket) : total.digits ? Number(total.digits) : wordNumber(total.word!)) : null;
    if (count) return { count, groups: groups.filter((g) => g.count !== count) };
    // "321 diesel-fired emergency generators (316 critical emergency generators and 5 ancillary ...)".
    const max = groups.reduce((a, b) => ((b.count ?? 0) > (a.count ?? 0) ? b : a));
    if (groups.length > 1 && max.count === sumCounts(groups) - max.count!) {
      return { count: max.count!, groups: groups.filter((g) => g !== max) };
    }
    return { count: sumCounts(groups), groups };
  }
  return null;
}

function section(text: string, start: RegExp, end: RegExp): string | null {
  const i = text.search(start);
  if (i < 0) return null;
  const rest = text.slice(i);
  const j = rest.slice(20).search(end);
  return j < 0 ? rest.slice(0, 6000) : rest.slice(0, j + 20);
}

/** "1551 North River Road Douglasville, Georgia" → Douglasville; "4850 Stonewall Tel Road Union City, Georgia" → Union City. */
export function cityOf(address: string): string | null {
  const before = address.replace(/,?\s*Suite \w+/i, "").split(/,\s*Georgia/)[0];
  if (before === address) return null;
  if (before.includes(",")) return before.slice(before.lastIndexOf(",") + 1).trim().replace(/^(?:NE|NW|SE|SW)\s+/, "").trim() || null;
  const m = before.match(
    /^(.*\b(?:(?:Highway|Hwy) \d+(?: (?:West|East|North|South))?|Road|Rd|Drive|Dr|Parkway|Pkwy|Lane|Ln|Blvd|Boulevard|Street|St|Way|Avenue|Ave|Court|Ct|Trail|Place|Pl|NE|NW|SE|SW)\.?)\s+([A-Z][A-Za-z.' ]+)$/,
  );
  return m?.[2].trim() ?? null;
}

export function parsePermitCover(text: string) {
  const flat = text.replace(/\s+/g, " ");
  const isAmendment = /PERMIT AMENDMENT NO/i.test(flat.slice(0, 600));
  const addr =
    flat.match(/Facility (?:Address|Location):\s*(.{5,160}?)\s*(?:Mailing Address|Facility AIRS|AIRS|is issued|This Permit|\bThe\b|$)/)?.[1] ?? null;
  const zip = addr?.match(/\b(3\d{4})\b/)?.[1] ?? null;
  const city = addr ? cityOf(addr) : null;
  const county = addr?.match(/\(?([A-Z][A-Za-z]+(?:,? (?:and )?[A-Z][a-z]+)*) Count(?:y|ies)\)?/)?.[1] ?? null;
  // An amendment restates the original permit's scope, then the change.
  const description = isAmendment
    ? flat.match(/for the following:\s*(.*?)\s*is hereby amended/)?.[1]?.trim() ?? null
    : flat.match(/is issued a Permit for the following:\s*(.*?)(?:This Permit is (?:issued|conditioned)|Facility Location:|$)/)?.[1]?.trim() ?? null;
  const amendment = isAmendment ? flat.match(/is hereby amended as follows:\s*(.*?)\s*(?:Reason for Amendment|This Permit)/)?.[1]?.trim() ?? null : null;
  return { isAmendment, address: addr ? { text: addr, city, zip, county } : null, description, amendment };
}

/** "bringing the total to 54 generators". Not "for a total of 10 BOH generators", which can be one group's subtotal. */
export function amendedTotal(amendment: string): number | null {
  const g = amendment.match(new RegExp(`bringing the total(?: number of generators)?(?: at the facility)? to\\s+${COUNT}`, "i"))?.groups;
  if (!g) return null;
  return g.bracket ? Number(g.bracket) : g.digits ? Number(g.digits) : g.word ? wordNumber(g.word) : null;
}

const GA_BRANDS: [string, RegExp][] = [
  ["Amazon", /\bamazon\b|\baws\b/i],
  ["Microsoft", /\bmicrosoft\b/i],
  ["Google", /\bgoogle\b/i],
  ["QTS", /\bqts\b|quality investment properties/i],
  ["Switch", /\bswitch\b|\bthe keep\b/i],
  ["STACK", /\bstack\b|\bt5\b/i],
  ["T5", /\bt5\b/i],
  ["Equinix", /\bequinix\b/i],
  ["Aligned", /\baligned\b/i],
  ["Vantage", /\bvantage\b/i],
  ["EdgeConneX", /\bedge ?conne?x\b/i],
  ["Edged", /\bedged\b/i],
  ["DC BLOX", /\bdc ?blox\b|\bdcb atlanta\b/i],
  ["Flexential", /\bflexential\b/i],
  ["DataBank", /\bdatabank\b|\bdb data center\b/i],
  ["Serverfarm", /\bserverfarm\b/i],
  ["Northern Data", /\bnorthern data\b/i],
  ["Core Scientific", /\bcore scientific\b|\bcoreweave\b/i],
  ["CleanSpark", /\bcleanspark\b/i],
  ["CoreSite", /\bcore ?site\b/i],
  ["Digital Realty", /\bdigital realty\b/i],
  ["CyrusOne", /\bcyrus ?one\b/i],
  ["Meta", /\bmeta platforms\b|\bfacebook\b/i],
];
const brandsIn = (s: string) => GA_BRANDS.filter(([, re]) => re.test(s)).map(([b]) => b);

function normCounty(c: string) {
  return c.toLowerCase().replace(/\s*county$/, "").trim();
}

export function matchSue(f: Omit<GaFacility, "sueMatch" | "sueCandidates">, sites: DataCenter[]) {
  const counties = (f.address?.county ?? "").split(/,\s*|\s+and\s+/).map(normCounty).filter(Boolean);
  const inCounty = sites.filter((s) => counties.includes(normCounty(s.county)));
  const scored = inCounty.map((s) => {
    const siteBrands = brandsIn(`${s.name} ${s.operator}`);
    const brand = f.operatorHints.some((b) => siteBrands.includes(b));
    const miles = f.point ? haversineMiles(f.point.lat, f.point.lon, s.lat, s.lon) : null;
    const sameCity = !!f.address?.city && s.city.toLowerCase() === f.address.city.toLowerCase();
    return { s, brand, miles, sameCity };
  });
  const brandHits = scored.filter((x) => x.brand);
  const pick = (x: (typeof scored)[number], confidence: "likely" | "possible", why: string) => ({
    id: x.s.id,
    name: x.s.name,
    confidence,
    reason: `${why}; registry point is ${x.s.precision}${x.miles !== null ? `, ${x.miles.toFixed(2)} mi from the geocoded permit address` : ""}`,
    miles: x.miles === null ? null : Math.round(x.miles * 100) / 100,
  });
  let match: GaFacility["sueMatch"] = null;
  if (brandHits.length === 1) {
    const x = brandHits[0];
    const far = x.miles !== null && x.miles > (x.s.precision === "exact" ? 1 : 10);
    match = pick(x, far ? "possible" : "likely", `only ${f.operatorHints.join("/")} site in ${x.s.county} County${far ? ", but far apart" : ""}`);
  } else if (brandHits.length > 1) {
    const ranked = [...brandHits].sort((a, b) => Number(b.sameCity) - Number(a.sameCity) || (a.miles ?? 99) - (b.miles ?? 99));
    const best = ranked[0];
    const soleInCity = best.sameCity && ranked.filter((x) => x.sameCity).length === 1;
    const why = soleInCity ? `only same-operator site in ${best.s.city}` : `nearest of ${brandHits.length} same-operator sites in the county`;
    match = pick(best, soleInCity || (best.miles !== null && best.miles < 1) ? "likely" : "possible", why);
  } else {
    const near = scored.filter((x) => x.miles !== null && x.miles < 0.5);
    if (near.length === 1) match = pick(near[0], "possible", "no operator in common, but registry point within 0.5 mi");
  }
  return { match, candidates: inCounty.map((s) => s.id) };
}

async function readPdf(url: string): Promise<string | null> {
  const { bytes } = await cachedBytes(url, { immutable: true });
  try {
    return await pdfText(bytes);
  } catch {
    return null;
  }
}

async function main() {
  const rows: GaPermitRow[] = [];
  const seen = new Set<string>();
  const queries: ["Permit" | "Name", string][] = [...SIC_CODES.map((c) => ["Permit", c] as ["Permit", string]), ...NAME_QUERIES.map((n) => ["Name", n] as ["Name", string])];
  for (const [param, value] of queries) {
    for (const r of await search(param, value)) {
      if (seen.has(r.permitNumber)) continue;
      seen.add(r.permitNumber);
      rows.push(r);
    }
  }
  const byAirs = new Map<string, GaPermitRow[]>();
  for (const r of rows) byAirs.set(r.airs, [...(byAirs.get(r.airs) ?? []), r]);

  const { rows: sue } = parseSueCsv((await cachedGet(SUE_CSV_URL)).body);
  const gaSites = sue.filter((s) => s.state === "GA");

  const facilities: GaFacility[] = [];
  for (const [airs, permits] of [...byAirs].sort((a, b) => a[1][0].facilityName.localeCompare(b[1][0].facilityName))) {
    permits.sort((a, b) => b.issued.localeCompare(a.issued) || b.permitNumber.localeCompare(a.permitNumber));
    const latest = permits[0];
    const issues: string[] = [];
    const permitText = await readPdf(latest.permitUrl);
    const narrativeText = latest.narrativeUrl ? await readPdf(latest.narrativeUrl) : null;
    if (!permitText) issues.push("permit PDF has no text layer");
    if (latest.narrativeUrl && !narrativeText) issues.push("narrative PDF has no text layer");
    if (!latest.narrativeUrl) issues.push("no narrative published");
    const cover = permitText ? parsePermitCover(permitText) : { isAmendment: false, address: null, description: null, amendment: null };

    const signals: CountSignal[] = [];
    const amended = cover.amendment ? amendedTotal(cover.amendment) : null;
    if (amended) signals.push({ count: amended, from: "amendment-total" });
    const coverStated = cover.description ? firstStatedGenerators(cover.description) : null;
    const coverGroups = coverStated?.groups ?? [];
    if (coverStated) signals.push({ count: coverStated.count, from: "cover" });

    const equipment = narrativeText ? section(narrativeText, /(Updated )?Equipment List|Emission Units/i, /Emissions Summary|Facility-Wide Emissions|Regulatory Applicability/i) : null;
    const equipmentGroups = equipment ? generatorGroups(equipment, { proseOnly: true }) : [];
    if (equipmentGroups.length) signals.push({ count: sumCounts(equipmentGroups), from: "equipment-list" });

    const background = narrativeText ? section(narrativeText, /Background Information|Facility Description/i, /Purpose of Application|Updated Equipment List|Equipment List/i) : null;
    const backgroundStated = background ? firstStatedGenerators(background) : null;
    const backgroundGroups = backgroundStated?.groups ?? [];
    if (backgroundStated) signals.push({ count: backgroundStated.count, from: "narrative" });

    const ids = permitText ? generatorSourceIds(permitText) : new Set<string>();
    if (ids.size) signals.push({ count: ids.size, from: "source-ids" });

    // A new permit's cover and narrative describe the whole facility. An amendment's cover and
    // narrative describe the original permit or the change, so the IDs its conditions name are a better total.
    const order: CountSignal["from"][] = cover.isAmendment
      ? ["amendment-total", "source-ids", "cover", "equipment-list", "narrative"]
      : ["cover", "narrative", "source-ids", "equipment-list"];
    const preferred = order.map((from) => signals.find((s) => s.from === from)).find(Boolean);
    const agree = signals.filter((s) => s.count === preferred?.count).length >= 2;
    if (!signals.length) issues.push("no generator count found");
    else if (signals.length === 1) issues.push(`count from ${signals[0].from} only`);
    if (signals.some((s) => s.count !== preferred?.count)) {
      issues.push(`counts disagree: ${signals.map((s) => `${s.from} ${s.count}`).join(", ")}`);
    }

    // "Purpose of Application" often restates the count with the rating ("315 ... generators, each rated at 2.5 MW").
    const purpose = narrativeText ? section(narrativeText, /Purpose of Application/i, /Updated Equipment List|Equipment List|Emissions Summary/i) : null;
    const purposeStated = purpose ? firstStatedGenerators(purpose) : null;
    const purposeGroups = purposeStated && purposeStated.count === preferred?.count ? purposeStated.groups : [];

    const groupSources = [coverGroups, purposeGroups, backgroundGroups, equipmentGroups];
    const groups = groupSources.find((gs) => gs.some((g) => g.kw)) ?? groupSources.find((gs) => gs.length) ?? [];
    const complete = groups.length > 0 && groups.every((g) => g.count && g.kw) && sumCounts(groups) === preferred?.count;
    const totalKw = complete ? groups.reduce((s, g) => s + g.count! * g.kw!, 0) : null;
    if (!totalKw) issues.push("no complete count × kW breakdown");

    const fuelText = [cover.description, equipment, background].filter(Boolean).join(" ");
    const fuels = [...new Set([...groups.map((g) => g.fuel), fuelOf(fuelText)].filter((x): x is string => !!x))];

    const operatorHints = [...new Set([...brandsIn(latest.facilityName), ...brandsIn((narrativeText ?? "").slice(0, 3000))])];
    const addressForGeocode = cover.address ? cover.address.text.replace(/\(?[A-Za-z, ]+Count(?:y|ies)\)?/, "").replace(/Georgia/, "GA") : null;
    const point = addressForGeocode && /^\d/.test(addressForGeocode) ? await geocodeAddress(addressForGeocode) : null;
    if (!point) issues.push(addressForGeocode && /^\d/.test(addressForGeocode) ? "address did not geocode" : "no street number to geocode");

    const base = {
      airs,
      facilityName: latest.facilityName,
      latest,
      history: permits.slice(1).map((p) => ({ permitNumber: p.permitNumber, issued: p.issued, permitType: p.permitType })),
      isAmendment: cover.isAmendment,
      address: cover.address,
      coverDescription: cover.description,
      amendmentText: cover.amendment,
      operatorHints,
      generators: { count: preferred?.count ?? null, countFrom: preferred?.from ?? null, signals, agree, groups, totalKw, fuels },
      parseIssues: issues,
      point,
    };
    const { match, candidates } = matchSue(base, gaSites);
    facilities.push({ ...base, sueMatch: match, sueCandidates: candidates });
    console.log(`${airs} ${latest.facilityName}: ${preferred?.count ?? "?"} gens${totalKw ? `, ${totalKw} kW` : ""} → ${match ? `${match.id} (${match.confidence})` : "no match"}`);
  }

  const out = {
    source: `${BASE}/Permits`,
    queries: queries.map(([p, v]) => `${p}=${v}`),
    retrieved: new Date().toISOString().slice(0, 10),
    permitRows: rows.length,
    facilities: facilities.length,
    summary: {
      withCount: facilities.filter((f) => f.generators.count !== null).length,
      countsAgree: facilities.filter((f) => f.generators.agree).length,
      withTotalKw: facilities.filter((f) => f.generators.totalKw !== null).length,
      geocoded: facilities.filter((f) => f.point).length,
      sueLikely: facilities.filter((f) => f.sueMatch?.confidence === "likely").length,
      suePossible: facilities.filter((f) => f.sueMatch?.confidence === "possible").length,
      gaSueSites: gaSites.length,
    },
    data: facilities,
  };
  const file = path.join(process.cwd(), ".cache", "spikes", "ga-permits.json");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(out, null, 1) + "\n");
  console.log(JSON.stringify(out.summary));

  const sampleOut = process.argv[process.argv.indexOf("--sample-out") + 1];
  if (process.argv.includes("--sample-out") && sampleOut) {
    const step = Math.max(1, Math.floor(facilities.length / 10));
    const sample = facilities.filter((_, i) => i % step === 0).slice(0, 10);
    await writeFile(sampleOut, JSON.stringify({ ...out, note: `every ${step}th of ${facilities.length} facilities, by name`, data: sample }, null, 1) + "\n");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
