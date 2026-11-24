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

const ENTITIES: Record<string, string> = {
  amp: "&",
  nbsp: " ",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
};

export function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === "#")
        return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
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
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

const NUMBER_WORD = [...NUMBER_WORDS.slice(1), ...TENS.slice(2), "hundred"].join("|");
const NUMBER_RUN = new RegExp(`\\b(?:(?:${NUMBER_WORD})[\\s-]+(?:and[\\s]+)?)*(?:${NUMBER_WORD})\\b`, "i");

/** The first spelled-out number in the text: "twenty four" → 24, "One hundred and thirty-one" → 131. */
function wordNumber(text: string): number | null {
  const run = text.match(NUMBER_RUN)?.[0];
  if (!run) return null;
  let total = 0;
  for (const word of run.toLowerCase().split(/[\s-]+/)) {
    if (word === "and") continue;
    if (word === "hundred") total = (total || 1) * 100;
    else total += NUMBER_WORDS.indexOf(word) >= 0 ? NUMBER_WORDS.indexOf(word) : TENS.indexOf(word) * 10;
  }
  return total;
}

const CAPACITY = /(?<!\()\b(\d{1,3}(?:,\s?\d{3})+|\d+)(\.\d+)?\s*(ekW|kWe|kW|MWe|MW)\b/g;
const GENERATOR = /gen-?\s?sets?\b|generators?(?:\s+sets?)?\b/gi;

/**
 * Where the equipment table's heading is. Permits also say "Equipment List" in their conditions
 * ("each engine in the Equipment List section"), so prefer the heading followed by column headers.
 */
function tableStart(text: string): number {
  const headings = [...text.matchAll(/Equipment List|Equipment to be constructed/gi)].map((m) => m.index);
  const withColumns = headings.find((i) => {
    const after = text.slice(i, i + 700);
    return /Description/i.test(after) && /Capacity/i.test(after);
  });
  return withColumns ?? headings[0] ?? -1;
}

/** A reference-number cell such as "Generator 1 and 4" or "Generator 20 through 24" is not a generator description. */
const GENERATOR_REFERENCE =
  /\bgenerators?(?=\s+(?:[A-Z]{1,4}-?)?\d{1,3}[A-Z]?\b(?![,.]\d)(?!\s*(?:bhp|hp|ekW|kWe?|MWe?|gal)))/gi;
/** Where a description of a new row begins: "Five (5)", "(41) MTU", or a spelled-out count before a name. */
const ROW_START = new RegExp(`\\(\\d{1,3}\\)\\s+[A-Z]|\\b(?:${NUMBER_WORD})\\s+(?:\\(\\d{1,3}\\)|[A-Z])`, "gi");
const NON_GENERATOR_ENGINE = /fire\s*pump|jockey pump|water pump/i;

/** Whether a description that names generators twice is still a single row: two phrases in one clause. */
function oneRow(description: string): boolean {
  const phrases = [...description.matchAll(GENERATOR)];
  if (phrases.length !== 2 || (description.match(ROW_START)?.length ?? 0) > 1) return false;
  const between = description.slice(phrases[0].index + phrases[0][0].length, phrases[1].index);
  return between.length < 120 && /\b(?:and|with)\b/i.test(between);
}

const SECTION_HEADING =
  /(?=\n(?:Other\s+Permitted\s+Equipment|Previously\s+Permitted\s+Equipment|Equipment\s+(?:Previously\s+)?Permitted|Equipment\s+permitted\s+prior|Equipment\s+(?:Being\s+|to\s+be\s+)?(?:Replaced|Removed))[^\n]*)/i;

/** Equipment the permit takes out of service doesn't count toward what a facility may run. */
const REMOVED_SECTION = /^\s*Equipment\s+(?:Being\s+|to\s+be\s+)?(?:Replaced|Removed)/i;

export type GeneratorParse = { generators: GeneratorSummary } | { unreadable: string };

/**
 * Generator counts and rated capacity from the equipment table of a DEQ air permit's text.
 * Gives up, with a reason, when the table can't be read reliably (missing, laid out in
 * columns, or internally inconsistent), so callers show nothing rather than a guess.
 * Each row's first listed rating is used (standby before prime, and the rating a unit is
 * de-rated to).
 */
function equipmentTables(text: string): string[] | { unreadable: string } {
  const start = tableStart(text);
  if (start < 0) return { unreadable: "no equipment table" };
  const rest = text.slice(start);
  let end = rest.search(/Specifications included in\b|PROCESS\s*REQUI|Equipment\s+Exempt/i);
  if (end < 0) {
    // Some permits end the table with a footnote and nothing after it, but then more tables can't be ruled out.
    end = rest.search(/\n\*+\s?\S/);
    if (end < 0 || SECTION_HEADING.test(rest.slice(end))) return { unreadable: "equipment table has no clear end" };
  }
  // New, previously permitted and other permitted equipment are separate tables, each of which
  // may be followed by a footnote ("*Caterpillar SCR system") that is not part of the table.
  return rest
    .slice(0, end)
    .split(SECTION_HEADING)
    .filter((section) => !REMOVED_SECTION.test(section))
    .map((section) => {
      const footnote = section.search(/\n\*+\s?\S|\nThe facility previously operated/);
      return footnote < 0 ? section : section.slice(0, footnote);
    });
}

/** Unlabeled rows count as emergency only when the whole permit is about emergency units. */
const isAllEmergency = (text: string) => /emergency/i.test(text) && !/non-?\s?emergency|black\s*start/i.test(text);

const groupOf = (description: string, allEmergency: boolean): "emergency" | "nonEmergency" | "other" =>
  /non-?\s?emergency|black\s*start/i.test(description)
    ? /black\s*start/i.test(description)
      ? "other"
      : "nonEmergency"
    : /emergency/i.test(description) || allEmergency
      ? "emergency"
      : "other";

/**
 * Generator counts and rated capacity from the equipment table of a DEQ air permit's text.
 * Gives up, with a reason, when the table can't be read reliably (missing, laid out in
 * columns, or internally inconsistent), so callers show nothing rather than a guess.
 * Each row's first listed rating is used (standby before prime, and the rating a unit is
 * de-rated to).
 */
export function parseGenerators(text: string): GeneratorParse {
  const tables = equipmentTables(text);
  if (!Array.isArray(tables)) return tables;

  const allEmergency = isAllEmergency(text);
  const groups = {
    emergency: { count: 0, kw: 0 },
    nonEmergency: { count: 0, kw: 0 },
    other: { count: 0, kw: 0 },
  };
  let otherEquipment = false;

  for (const table of tables) {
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

      const unparenthesized = window.replace(/\([^)]*[a-z][^)]*\)/gi, " ").replace(GENERATOR_REFERENCE, " ");
      const phrases = unparenthesized.match(GENERATOR)?.length ?? 0;
      if (phrases === 0) {
        if (/turbine|fuel cell|boiler/i.test(window)) {
          otherEquipment = true;
          prev = null;
        } else if (NON_GENERATOR_ENGINE.test(window)) {
          prev = null;
        } else if (/engine/i.test(window)) {
          return {
            unreadable: `engine rated ${m[0]} not described as a generator`,
          };
        }
        // Otherwise a second rating for the same row (prime, or an alternate model). A window that
        // starts a new row, or follows no row at all, is a description split from its rating instead.
        else if (!prev || unparenthesized.match(ROW_START)) {
          return {
            unreadable: `description separated from its rating before ${m[0]}`,
          };
        }
        continue;
      }
      // "Three engine generator sets, each with a model SR4B generator" is one row that names generators twice.
      if (phrases > 1 && !oneRow(unparenthesized)) return { unreadable: `rows run together before ${m[0]}` };

      // "(52)", or "34 – MTU ..." at the start of a description.
      const digits = [...window.matchAll(/\((\d{1,3})\)|(?:^|\n)\s*(\d{1,3})\s?[-–]\s+[A-Z]/g)].map((c) =>
        Number(c[1] ?? c[2]),
      );
      const counts = [...new Set(digits)];
      if (counts.length > 1) return { unreadable: `several counts before ${m[0]}` };
      const word = wordNumber(unparenthesized);
      if (counts.length === 1 && word !== null && word !== counts[0]) {
        return {
          unreadable: `count in words (${word}) differs from count in digits (${counts[0]})`,
        };
      }
      const count = counts[0] ?? word ?? 1;

      // Reference numbers like "EG-10 through EG-49", "NVA10_01 through NVA10_28" or
      // "22 through 45 and 51 through 70" must add up to the row's count, unless the row
      // also lists single units ("L19 through L21, L29, and L38").
      const inRanges = [
        ...window.matchAll(/(\d+)\W*\s+(?:through|thru)\s+(?:[a-z0-9]+[-_.])*[a-z]*\s?(\d+)(?![\w-])/gi),
      ].reduce((sum, r) => sum + Number(r[2]) - Number(r[1]) + 1, 0);
      const listsSingles = /,\s+(?:and\s+)?(?:[a-z][\w-]*\d[\w-]*|\d{1,3}\b)/i.test(window);
      if (inRanges > count || (inRanges && inRanges < count && !listsSingles)) {
        return {
          unreadable: `reference ranges cover ${inRanges} units but the row says ${count}`,
        };
      }
      if (kw < 20 || kw > 5000) return { unreadable: `implausible unit rating ${m[0]}` };

      const group = groups[groupOf(window, allEmergency)];
      group.count += count;
      group.kw += count * kw;
      prev = { group, count, kw };
    }
  }

  const total = groups.emergency.count + groups.nonEmergency.count + groups.other.count;
  if (total === 0) return { unreadable: "no generators with a rating found" };
  return { generators: { ...groups, otherEquipment } };
}

const ROW_LINE = /^[^\n]{0,40}?\((\d{1,3})\)\s*[A-Za-z]/;

/**
 * Generator counts from OCR text, which reads a printed table row by row, unlike the column-ordered
 * text layer of a scan. Every row must start with its count ("One (1) CAT 3516B | 2000 ekW"), and
 * rows that don't add up (no rating, a rating that disagrees with the engine's bhp, ratings with no
 * row of their own) make the whole table unreadable. OCR garbles digits, so nothing is guessed.
 */
export function parseGeneratorRows(text: string): GeneratorParse {
  const tables = equipmentTables(text);
  if (!Array.isArray(tables)) return tables;
  const allEmergency = isAllEmergency(text);
  const groups = { emergency: { count: 0, kw: 0 }, nonEmergency: { count: 0, kw: 0 }, other: { count: 0, kw: 0 } };

  for (const table of tables) {
    const rows: string[] = [];
    let preface = "";
    for (const line of table.split("\n")) {
      if (ROW_LINE.test(line)) rows.push(line);
      else if (rows.length) rows[rows.length - 1] += `\n${line}`;
      else preface += `\n${line}`;
    }
    if (preface.match(CAPACITY) || /\bbhp\b/i.test(preface)) return { unreadable: "OCR rating outside any row" };
    // Each engine lists its horsepower once, so a row with two belongs to a row whose start OCR garbled.
    if (rows.some((row) => (row.match(/\bbhp\b/gi)?.length ?? 0) > 1))
      return { unreadable: "OCR row holds several engines" };

    for (const row of rows) {
      const count = Number(row.match(ROW_LINE)![1]);
      const word = wordNumber(row.split("(")[0]);
      if (word !== null && word !== count)
        return { unreadable: `count in words (${word}) differs from digits (${count})` };
      if (/\bremoved\b/i.test(row)) return { unreadable: "table mentions removed units" };
      const capacity = row.match(CAPACITY);
      if (!(row.match(GENERATOR)?.length ?? 0)) {
        if (capacity) return { unreadable: `engine rated ${capacity[0]} not described as a generator` };
        continue;
      }
      const first = [...row.matchAll(CAPACITY)][0];
      if (!first) return { unreadable: "OCR row without a rating" };
      const kw = Number(first[1].replace(/[,\s]/g, "") + (first[2] ?? "")) * (first[3].startsWith("M") ? 1000 : 1);
      const bhp = Number(row.match(/\(?\s*(\d{1,2},?\d{3})\s*bhp/i)?.[1]?.replace(",", ""));
      if (!(kw >= 20 && kw <= 5000)) return { unreadable: `implausible unit rating ${first[0]}` };
      if (bhp && (bhp < kw * 1.2 || bhp > kw * 1.7))
        return { unreadable: `OCR rating ${first[0]} disagrees with ${bhp} bhp` };
      const group = groups[groupOf(row, allEmergency)];
      group.count += count;
      group.kw += count * kw;
    }
  }
  const total = groups.emergency.count + groups.nonEmergency.count + groups.other.count;
  if (total === 0) return { unreadable: "no generators with a rating found" };
  return { generators: { ...groups, otherEquipment: false } };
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
