/** Short name for the straight-line distance. A tag, not a rating. */
export const DISTANCE_METRIC = "DTDC";

/** Spoken expansion of DTDC. The capitals are part of the name. */
export const DISTANCE_EXPANSION = "Distance To Data Center";

/** The label on a result: the expansion, then the acronym. */
export const DISTANCE_LABEL = `${DISTANCE_EXPANSION} (${DISTANCE_METRIC})`;

/** "Distance To Data Center: 1.2 mi". The number is only a distance. */
export function distanceHeadline(milesText: string): string {
  return `${DISTANCE_EXPANSION}: ${milesText}`;
}

/**
 * Straight-line miles. An approximate origin (a ZIP centroid, or any other point that isn't a
 * street address) uses tenth-of-a-mile steps under 10 miles and whole miles after that.
 */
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

/** "3 data centers within 1 mile, 7 within 3 miles" from the sorted or unsorted distances to each site. */
export function withinSummary(miles: readonly number[]): string {
  const within = (r: number) => miles.filter((m) => m <= r).length;
  const one = within(1);
  const three = within(3);
  if (three === 0) return "No data centers within 3 miles";
  const first = one === 0 ? "None within 1 mile" : `${one} data center${one === 1 ? "" : "s"} within 1 mile`;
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

/** "Leesburg, Loudoun County, VA". Drops a state that repeats the city, and "District of Columbia" when the state is already DC. */
export function placeName(d: { city: string; county: string; state: string }): string {
  const county = samePlace(d.county, d.state)
    ? ""
    : d.county && !/county|city|columbia/i.test(d.county)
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
