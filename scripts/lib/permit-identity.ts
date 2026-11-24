import { siteCodes } from "./air-match";

/** A street address a permit says its equipment is at, with the building label printed beside it. */
export type PermitAddress = { street: string; label: string | null };

export type PermitIdentity = {
  /** Where the permit says its equipment is: the "located at" block of the cover page. */
  addresses: PermitAddress[];
  /** Building codes printed in that block or beside the permit holder's name, such as "VA5" or "ACC10". */
  codes: Set<string>;
  /** The codes among them that are tied to a street address ("LC2 - 44621 Waxpool Road", "Building DC3"): one building each. */
  buildingCodes: Set<string>;
  /** City named beside the addresses, when there is one. */
  city: string | null;
};

const STREET_TYPE =
  "Drive|Dr|Road|Rd|Court|Ct|Circle|Cir|Place|Pl|Plaza|Parkway|Pkwy|Boulevard|Blvd|Way|Lane|Ln|Street|St|Avenue|Ave|Highway|Hwy|Pike|Terrace|Ter|Square|Sq|Loop|Run";

/** "9400, 9420, 9450, and 9540 Godwin Drive" → numbers and the street they share. */
const ADDRESS = new RegExp(
  `((?:\\d{2,6}[A-Z]?(?:\\s*(?:,|&|\\band\\b)\\s*)?)+)\\s+((?:[NSEW]\\.?\\s)?[A-Z][A-Za-z0-9.'-]*(?:\\s+[A-Za-z0-9.'-]+){0,3}?\\s+(?:${STREET_TYPE})\\b)`,
  "g",
);

/** The part of a permit that says who holds it and where its equipment is. */
function coverBlock(text: string): string {
  const head = text.slice(0, 12000);
  const authorized = head.search(/is authorized to/i);
  if (authorized >= 0) {
    // The holder's name, with any building code beside it, is printed just above.
    const rest = head.slice(Math.max(0, authorized - 400));
    const end = rest.search(/in accordance with the conditions|approved on/i);
    return rest.slice(0, end > 0 ? end : 1100);
  }
  const located = head.match(/located at[^.]{5,300}?(?=\sin accordance|\.\s|\n\n)/i);
  return located?.[0] ?? "";
}

const cleanStreet = (s: string) => s.replace(/\s+/g, " ").replace(/[.,;]+$/, "").trim();

/** Addresses, building codes and city from the cover page of a permit's text. Empty when the cover can't be read. */
export function permitIdentity(text: string): PermitIdentity {
  const block = coverBlock(text);
  // The holder's own mailing address comes before "located at"; only what follows is the site.
  const site = block.slice(Math.max(0, block.search(/located at/i)));
  const addresses: PermitAddress[] = [];
  for (const line of site.split(/\n/)) {
    for (const m of line.matchAll(ADDRESS)) {
      const label =
        line.match(/^\s*([A-Z][A-Za-z0-9]*(?:[ -]?\d+[A-Za-z]?)?)\s*[-–:]\s*\d/)?.[1] ??
        line.slice(m.index! + m[0].length).match(/^[^()]*\(([A-Z][A-Za-z0-9]*(?:[ -]?\d+[A-Za-z]?)?)\)/)?.[1] ??
        null;
      for (const n of m[1].match(/\d{2,6}[A-Z]?/g) ?? []) {
        addresses.push({ street: `${n} ${cleanStreet(m[2])}`, label });
      }
    }
  }
  const codes = new Set<string>();
  const buildingCodes = new Set<string>();
  // Codes in parentheses beside a holder's name, e.g. "Gazelle Ventures, LLC (ACC10)", may be one building of a campus.
  for (const m of block.matchAll(/\(([A-Z]{2,4}[ -]?\d{1,3}[A-Za-z]?)\)/g)) for (const c of siteCodes(m[1])) codes.add(c);
  for (const a of addresses) if (a.label) for (const c of siteCodes(a.label)) buildingCodes.add(c);
  // "Equinix, Building DC3" beside the address.
  for (const m of block.matchAll(/\bBuilding\s+([A-Z]{2,4}[ -]?\d{1,3}[A-Za-z]?)\b/g)) {
    for (const c of siteCodes(m[1])) buildingCodes.add(c);
  }
  for (const c of buildingCodes) codes.add(c);
  const city = site.match(/^[ \t]*(?:[\d,&]+[^\n,]*,[ \t]*)?([A-Z][A-Za-z.' ]{2,24}),[ \t]*(?:[A-Za-z ]+,[ \t]*)?(?:VA|Virginia)\b/m)?.[1]?.trim() ?? null;
  return { addresses: dedupe(addresses), codes, buildingCodes, city };
}

function dedupe(addresses: PermitAddress[]): PermitAddress[] {
  const seen = new Set<string>();
  return addresses.filter((a) => {
    const key = a.street.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
