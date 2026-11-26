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

export function formatMiles(miles: number): string {
  if (miles < 0.01) return "0 mi";
  if (miles < 1) return `${miles.toFixed(2)} mi`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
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

export function placeName(d: { city: string; county: string; state: string }): string {
  const county = d.county && !/county|city|columbia/i.test(d.county) ? `${d.county} County` : d.county;
  return [d.city, county, d.state].filter(Boolean).join(", ");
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
