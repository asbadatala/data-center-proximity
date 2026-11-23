import type { JurisdictionId } from "../../lib/domain";
import type { GeneratorGroup, GeneratorSummary } from "../../lib/environment";

export const DEQ_PAGE_URL =
  "https://www.deq.virginia.gov/news-info/shortcuts/permits/air/issued-air-permits-for-data-centers";

export type DeqRow = {
  facility: string;
  /** As printed, e.g. "74342-2": registration number, then permit revision. */
  registration: string;
  issued: string | null;
  program: string;
  locality: string;
  jurisdiction: JurisdictionId | null;
  pdfUrl: string | null;
};

const LOCALITIES: Record<string, JurisdictionId> = {
  "loudoun co.": "loudoun",
  "fairfax co.": "fairfax",
  "prince william co.": "prince_william",
  "manassas city": "manassas",
  "manassas park city": "manassas_park",
};

const ENTITIES: Record<string, string> = { amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">" };

export function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** "03/26-2026" (sic) and "03/26/2026" → "2026-03-26". */
function isoDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\D(\d{1,2})\D(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

/** Rows of the DEQ "Issued air permits for data centers" table, statewide. */
export function parseDeqTable(html: string): DeqRow[] {
  const body = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1];
  if (!body) throw new Error("DEQ page: permit table not found");
  const rows: DeqRow[] = [];
  for (const [, tr] of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 5) continue;
    const [facility, registration, issued, program, locality] = cells.map(cellText);
    rows.push({
      facility,
      registration: registration.replace(/\s+/g, ""),
      issued: isoDate(issued),
      program: program.replace(/Article (\d+)\s*-?\s*/, "Article $1 - "),
      locality,
      jurisdiction: LOCALITIES[locality.toLowerCase()] ?? null,
      pdfUrl: cells[1].match(/href="([^"]+)"/)?.[1] ?? null,
    });
  }
  return rows;
}

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function wordNumber(text: string): number | null {
  const m = text.toLowerCase().match(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\b|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/);
  if (!m) return null;
  if (m[3]) return NUMBER_WORDS.indexOf(m[3]);
  return TENS.indexOf(m[1]) * 10 + (m[2] ? NUMBER_WORDS.indexOf(m[2]) : 0);
}

const CAPACITY = /(?<!\()\b(\d{1,3}(?:,\s?\d{3})+|\d+)(\.\d+)?\s*(ekW|kWe|kW|MWe|MW)\b/g;
const GENERATOR = /gen-?\s?sets?\b|generators?(?:\s+sets?)?\b/gi;

export type GeneratorParse = { generators: GeneratorSummary } | { unreadable: string };

/**
 * Generator counts and rated capacity from the equipment table of a DEQ air permit's text.
 * Gives up, with a reason, when the table can't be read reliably (missing, laid out in
 * columns, or internally inconsistent), so callers show nothing rather than a guess.
 * Each row's first listed rating is used (standby before prime, and the rating a unit is
 * de-rated to).
 */
export function parseGenerators(text: string): GeneratorParse {
  const start = text.search(/Equipment List|Equipment to be constructed/i);
  if (start < 0) return { unreadable: "no equipment table" };
  const rest = text.slice(start);
  const end = rest.search(/Specifications included in the|PROCESS\s*REQUI|Equipment\s+Exempt|\n\*+\s?\S/i);
  if (end < 0) return { unreadable: "equipment table has no clear end" };
  const table = rest.slice(0, end);

  // Unlabeled rows count as emergency only when the whole permit is about emergency units.
  const allEmergency = /emergency/i.test(text) && !/non-?\s?emergency|black\s*start/i.test(text);
  const groups = { emergency: { count: 0, kw: 0 }, nonEmergency: { count: 0, kw: 0 }, other: { count: 0, kw: 0 } };
  let otherEquipment = false;
  let prevEnd = 0;
  let prev: { group: GeneratorGroup; count: number; kw: number } | null = null;

  for (const m of table.matchAll(CAPACITY)) {
    const window = table.slice(prevEnd, m.index);
    prevEnd = m.index + m[0].length;
    const kw = Number(m[1].replace(/[,\s]/g, "") + (m[2] ?? "")) * (m[3].startsWith("M") ? 1000 : 1);

    if (prev && /de-?\s?rated\s+to\s*$/i.test(window)) {
      prev.group.kw += (kw - prev.kw) * prev.count;
      prev.kw = kw;
      continue;
    }
    if (/\bremoved\b/i.test(window)) return { unreadable: "table mentions removed units" };

    const unparenthesized = window.replace(/\([^)]*[a-z][^)]*\)/gi, " ");
    const phrases = unparenthesized.match(GENERATOR)?.length ?? 0;
    if (phrases === 0) {
      if (/turbine|fuel cell|boiler/i.test(window)) {
        otherEquipment = true;
        prev = null;
      } else if (/engine/i.test(window)) {
        return { unreadable: `engine rated ${m[0]} not described as a generator` };
      }
      // Otherwise a second rating for the same row (prime, or an alternate model).
      continue;
    }
    if (phrases > 1) return { unreadable: `rows run together before ${m[0]}` };

    // "(52)", or "34 – MTU ..." at the start of a description.
    const digits = [...window.matchAll(/\((\d{1,3})\)|(?:^|\n)\s*(\d{1,3})\s?[-–]\s+[A-Z]/g)].map((c) => Number(c[1] ?? c[2]));
    const counts = [...new Set(digits)];
    if (counts.length > 1) return { unreadable: `several counts before ${m[0]}` };
    const word = wordNumber(unparenthesized);
    if (counts.length === 1 && word !== null && word !== counts[0]) {
      return { unreadable: `count in words (${word}) differs from count in digits (${counts[0]})` };
    }
    const count = counts[0] ?? word ?? 1;

    // Reference numbers like "EG-10 through EG-49", "NVA10_01 through NVA10_28" or
    // "22 through 45 and 51 through 70" must add up to the row's count, unless the row
    // also lists single units ("L19 through L21, L29, and L38").
    const inRanges = [...window.matchAll(/(\d+)\W*\s+(?:through|thru)\s+(?:[a-z]+\d*_)?[a-z-]*\s?(\d+)/gi)].reduce(
      (sum, r) => sum + Number(r[2]) - Number(r[1]) + 1,
      0,
    );
    const listsSingles = /,\s+(?:and\s+)?(?:[a-z][\w-]*\d[\w-]*|\d{1,3}\b)/i.test(window);
    if (inRanges > count || (inRanges && inRanges < count && !listsSingles)) {
      return { unreadable: `reference ranges cover ${inRanges} units but the row says ${count}` };
    }
    if (kw < 20 || kw > 5000) return { unreadable: `implausible unit rating ${m[0]}` };

    const group = /non-?\s?emergency|black\s*start/i.test(window)
      ? /black\s*start/i.test(window)
        ? groups.other
        : groups.nonEmergency
      : /emergency/i.test(window) || allEmergency
        ? groups.emergency
        : groups.other;
    group.count += count;
    group.kw += count * kw;
    prev = { group, count, kw };
  }

  const total = groups.emergency.count + groups.nonEmergency.count + groups.other.count;
  if (total === 0) return { unreadable: "no generators with a rating found" };
  return { generators: { ...groups, otherEquipment } };
}

/** Registration number without the revision: "74342-2" → "74342". */
export const registrationBase = (registration: string) => registration.split("-")[0].trim();
const revision = (registration: string) => Number(registration.split("-")[1] ?? 0);

/** The most recently issued permit for each registration number. */
export function latestPermits(rows: DeqRow[]): DeqRow[] {
  const byBase = new Map<string, DeqRow>();
  for (const r of rows) {
    const prev = byBase.get(registrationBase(r.registration));
    const newer =
      !prev ||
      (r.issued ?? "") > (prev.issued ?? "") ||
      (r.issued === prev.issued && revision(r.registration) > revision(prev.registration));
    if (newer) byBase.set(registrationBase(r.registration), r);
  }
  return [...byBase.values()];
}
