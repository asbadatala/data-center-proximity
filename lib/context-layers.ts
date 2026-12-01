/**
 * The three optional context layers, as the map and the Layers control draw them. Class labels are the sources' own
 * words; the build (scripts/lib/context-layers.ts) fails on any label not listed here.
 */

export type ContextLayerId = "hazard" | "water" | "transmission";

/** FEMA National Risk Index composite rating, highest first. */
export const NRI_CLASSES = [
  "Very High",
  "Relatively High",
  "Relatively Moderate",
  "Relatively Low",
  "Very Low",
  "Insufficient Data",
  "Not Applicable",
] as const;

/** WRI Aqueduct 4.0 baseline water stress, by bws_cat, highest first. */
export const WRI_CLASSES: ReadonlyArray<{ cat: number; label: string }> = [
  { cat: 4, label: "Extremely High (>80%)" },
  { cat: 3, label: "High (40-80%)" },
  { cat: 2, label: "Medium - High (20-40%)" },
  { cat: 1, label: "Low - Medium (10-20%)" },
  { cat: 0, label: "Low (<10%)" },
  { cat: -1, label: "Arid and Low Water Use" },
  { cat: -9999, label: "No Data" },
];

/** HIFLD VOLT_CLASS values kept, lightest first, with the label the legend and popup use. */
export const TRANSMISSION_CLASSES = [
  { cls: "345", label: "345 kV" },
  { cls: "500", label: "500 kV" },
  { cls: "735 AND ABOVE", label: "735 kV and above" },
  { cls: "DC", label: "DC" },
] as const;

export const CONTEXT_FILES: Record<ContextLayerId, string> = {
  hazard: "/data/layers/hazard-risk.pmtiles",
  water: "/data/layers/water-stress.pmtiles",
  transmission: "/data/layers/transmission.pmtiles",
};

/** Credited on the map while the layer is on, and on /methodology. */
export const CONTEXT_CREDITS: Record<ContextLayerId, string> = {
  hazard: "FEMA NRI v1.20",
  water: "WRI Aqueduct 4.0 (CC BY 4.0)",
  transmission: "HIFLD lines, Feb 2025 snapshot",
};

/**
 * One sequential blue for both polygon layers, highest class first: darkest on a light map, lightest on a dark one,
 * so the strongest class stands out most from the base map. Each step is one hue with monotone lightness; the lowest
 * class may recede toward the map, as a choropleth's "near zero" does. Blue keeps clear of the orange-red pins and the
 * teal streams. The two classes outside the scale are stone grays.
 */
const RAMP = {
  light: ["#0d366b", "#1c5cab", "#3987e5", "#86b6ef", "#cde2fb"],
  dark: ["#cde2fb", "#86b6ef", "#3987e5", "#256abf", "#104281"],
};
const OUTSIDE = { light: ["#a8a29e", "#d6d3d1"], dark: ["#57534e", "#44403c"] };

export const POLYGON_OPACITY = 0.5;

export type Swatch = { label: string; color: string };

/** Legend rows and map colors, highest class first. */
export function polygonClasses(layer: "hazard" | "water", dark: boolean): Swatch[] {
  const ramp = RAMP[dark ? "dark" : "light"];
  const [first, second] = OUTSIDE[dark ? "dark" : "light"];
  if (layer === "hazard") {
    return [
      ...NRI_CLASSES.slice(0, 5).map((label, i) => ({ label, color: ramp[i] })),
      { label: "Insufficient Data", color: second },
      { label: "Not Applicable", color: first },
    ];
  }
  return [
    ...WRI_CLASSES.slice(0, 5).map((c, i) => ({ label: c.label, color: ramp[i] })),
    { label: "Arid and Low Water Use", color: first },
    { label: "No Data", color: second },
  ];
}

/** Thin, neutral, heavier for a higher class. Widths are at zoom 10; lower zooms scale them down. */
export const LINE_WIDTHS: Record<(typeof TRANSMISSION_CLASSES)[number]["cls"], number> = {
  "345": 1,
  "500": 1.6,
  "735 AND ABOVE": 2.4,
  DC: 1.6,
};

export function lineColor(dark: boolean, satellite: boolean): string {
  if (satellite) return "#f5f5f4";
  return dark ? "#d6d3d1" : "#57534e";
}

/**
 * Plain-language help for each context layer: what it shows, which end of the scale is worse, and what that has to do
 * with a data center. Shared by the on-map legend, the Layers info icon and the map popup, so the three agree.
 */
export const CONTEXT_HELP: Record<
  ContextLayerId,
  { title: string; what: string; scale: { low: string; high: string } | null; why: string; source: string }
> = {
  hazard: {
    title: "Natural hazard risk",
    what: "How likely a county is to suffer losses from natural hazards such as floods, hurricanes, wildfire and heat, compared with other US counties.",
    scale: { low: "Lower risk", high: "Higher risk" },
    why: "Darker is worse: more expected loss from floods, storms, wildfire and heat.",
    source: "FEMA National Risk Index v1.20, by county. Public domain.",
  },
  water: {
    title: "Water stress",
    what: "How much of an area's available water is already being used each year. The percentage is the share used.",
    scale: { low: "Plenty of water", high: "Little to spare" },
    why: "Darker is worse: more of the water is already used. Data centers that cool with water add to that.",
    source: "WRI Aqueduct 4.0 baseline water stress, by river basin. CC BY 4.0.",
  },
  transmission: {
    title: "High-voltage power lines",
    what: "Long-distance power lines carrying 345,000 volts (345 kV) or more. Thicker lines carry more power.",
    scale: null,
    why: "Not good or bad. Large data centers tend to locate near these lines, and can bring new ones.",
    source: "HIFLD electric power transmission lines, February 2025 snapshot. Public domain.",
  },
};

/** One line for the map popup: what this class means for someone living there, or null when there is nothing to add. */
export function classMeaning(layer: ContextLayerId, label: string): string | null {
  if (layer === "transmission") return "High-voltage line";
  const ranked = layer === "hazard" ? NRI_CLASSES.slice(0, 5) : WRI_CLASSES.slice(0, 5).map((c) => c.label);
  const i = ranked.indexOf(label as never);
  if (i < 0) return null;
  const word = layer === "hazard" ? "natural hazard risk" : "water stress";
  return ["Among the highest", "Higher than most", "Middle of the range", "Lower than most", "Among the lowest"][i] + ` ${word} in the US`;
}
