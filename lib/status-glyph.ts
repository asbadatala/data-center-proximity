import { PIN_COLOR, type DataCenterStatus } from "./domain";

// Drawn on a 20-unit grid: a 7-unit disc inside a white halo out to 9 units.
const RING = `<circle cx="10" cy="10" r="6" fill="#fff" stroke="${PIN_COLOR}" stroke-width="2"`;

// Fill shows how far along a site is: proposed is a dashed outline, permitted a solid one, under construction half full, operating full.
const MARKS: Record<DataCenterStatus, string> = {
  operational: `<circle cx="10" cy="10" r="7" fill="${PIN_COLOR}"/>`,
  under_construction: `${RING}/><path d="M10 3a7 7 0 0 0 0 14z" fill="${PIN_COLOR}"/>`,
  permitted: `${RING}/>`,
  proposed: `${RING} pathLength="16" stroke-dasharray="1 1"/>`,
  cancelled: `${RING}/><path d="M7.6 7.6l4.8 4.8m0-4.8l-4.8 4.8" stroke="${PIN_COLOR}" stroke-width="1.75" stroke-linecap="round"/>`,
};

/** The pin for a site of this status, as SVG markup `size` pixels across. */
export function statusGlyphSvg(status: DataCenterStatus, size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#fff"/>${MARKS[status]}</svg>`;
}

export function statusGlyphUrl(status: DataCenterStatus, size: number): string {
  return `data:image/svg+xml,${encodeURIComponent(statusGlyphSvg(status, size))}`;
}
