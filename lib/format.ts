export const DISTANCE_LABEL = "Distance";

export function distanceHeadline(milesText: string): string {
  return `${DISTANCE_LABEL}: ${milesText}`;
}

/**
 * Straight-line miles. An approximate origin (a ZIP centroid, or any other point that isn't a
 * street address) uses tenth-of-a-mile steps under 10 miles and whole miles after that.
 */
/** The popup headline: "781 miles away", "1 mile away", "0.88 miles away". Same rounding as {@link formatMiles}. */
export function milesAway(miles: number, approximate = false): string {
  const value = formatMiles(miles, approximate).replace(/ mi$/, "");
  return `${value} ${value === "1" ? "mile" : "miles"} away`;
}

export function formatMiles(miles: number, approximate = false): string {
  if (approximate) {
    if (miles < 0.05) return "0 mi";
    if (miles < 10) {
      // 0.15 * 10 is 1.4999… in binary, so round with a hair of slack before the tenth.
      const tenths = Math.round((miles + 1e-8) * 10) / 10;
      return tenths >= 10 ? "10 mi" : `${tenths} mi`;
    }
    return `${Math.round(miles)} mi`;
  }
  if (miles < 0.01) return "0 mi";
  if (miles < 1) return `${miles.toFixed(2)} mi`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

/** A ZIP-code search is the center of that ZIP area, not a building. */
export function isApproximateOrigin(address: string): boolean {
  return /^ZIP code \d{5}(?:-\d{4})?$/i.test(address.trim());
}

const DIRECTIONS = /^(N|S|E|W|NE|NW|SE|SW)$/;
const STATE_OR_ZIP = /^([A-Z]{2}|\d{5}(-\d{4})?)$/;

/** "1 HARRISON ST SE, LEESBURG, VA, 20175" → "1 Harrison St SE, Leesburg, VA 20175". Mixed-case input is left alone. */
export function formatAddress(raw: string): string {
  if (/[a-z]/.test(raw)) return raw;
  const titleCase = (part: string) =>
    part
      .split(" ")
      .map((w) => (DIRECTIONS.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()))
      .join(" ");
  return raw
    .split(/,\s*/)
    .map((part) => (STATE_OR_ZIP.test(part) ? part : titleCase(part)))
    .join(", ")
    .replace(/, (\d{5}(-\d{4})?)$/, " $1");
}

/**
 * "3 data centers within 1 mile, 7 within 3 miles" from the distances to the ranked sites.
 * `excludedCancelledMiles` is how far the cancelled sites left out of that ranking are.
 * An empty radius uses the longer wording only when one of those sites sits inside it.
 */
export function withinSummary(miles: readonly number[], excludedCancelledMiles: readonly number[] = []): string {
  const within = (r: number) => miles.filter((m) => m <= r).length;
  const droppedWithin = (r: number) => excludedCancelledMiles.some((m) => m <= r);
  const one = within(1);
  const three = within(3);
  const none = (n: 1 | 3) =>
    droppedWithin(n)
      ? `No operating or planned data centers within ${n} mile${n === 1 ? "" : "s"}`
      : n === 1
        ? "None within 1 mile"
        : "No data centers within 3 miles";
  if (three === 0) return none(3);
  const first = one === 0 ? none(1) : `${one} data center${one === 1 ? "" : "s"} within 1 mile`;
  return `${first}, ${three} within 3 miles`;
}

const DISTRICT = /^(?:district of columbia|d\.?c\.?)$/i;

function samePlace(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\./g, "");
  const left = norm(a);
  const right = norm(b);
  if (!left || !right) return false;
  return left === right || (DISTRICT.test(a.trim()) && DISTRICT.test(b.trim()));
}

// County equivalents that already name their kind: Alaska's boroughs, census areas and municipalities, Louisiana's parishes.
const NAMED_KIND = /\b(county|city|columbia|borough|census area|municipality|parish)\b/i;

/**
 * "Leesburg, Loudoun County, VA". "County" is added only to a bare name, so "North Slope Borough" stays as it is.
 * Drops a state that repeats the city, and "District of Columbia" when the state is already DC.
 */
export function placeName(d: { city: string; county: string; state: string }): string {
  const county = samePlace(d.county, d.state)
    ? ""
    : d.county && !NAMED_KIND.test(d.county)
      ? `${d.county} County`
      : d.county;
  const state = samePlace(d.city, d.state) ? "" : d.state;
  return [d.city, county, state].filter(Boolean).join(", ");
}

/** The Address row already has its label, so a leading "Location:" or "Address:" is dropped. Street suffixes stay as the source wrote them. */
export function formatSourceAddress(address: string): string {
  return address.replace(/^\s*(?:facility\s+)?(?:location|address)\s*:\s*/i, "").trim();
}

/** Title-case a fully capitalized word of four or more letters ("FAIRHOPE" → "Fairhope"). Mixed-case words and short codes stay put. */
export function formatMonitorName(name: string): string {
  return name.replace(/[\p{L}\p{N}']+/gu, (word) => {
    const letters = word.replace(/[^\p{L}]/gu, "");
    const shouted = letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
    if (!shouted) return word;
    return word.toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
  });
}

/** "2023-01-06" → "Jan 6, 2023". */
export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
