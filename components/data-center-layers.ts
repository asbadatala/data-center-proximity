import type { ExpressionSpecification, FilterSpecification, Map as MapLibreMap, PointLike } from "maplibre-gl";
import { PIN_COLOR, showsApproxDistance, type SitePin } from "@/lib/domain";

/** Cancelled and withdrawn sites. Muted against the orange of a site that is still in play. */
export const CANCELLED_PIN = "#78716c";

/** A denial that is still in court. Violet, not the orange of a live proposal and not the gray of a withdrawal. */
export const DENIED_PIN = "#7C3AED";

export const SOURCE = "data-centers";
export const LAYERS = {
  rings: "data-center-rings",
  pins: "data-centers",
} as const;

// A finger can miss a 2px dot. Anything inside this box counts as a tap on that dot.
export const PIN_HIT_PX = 22;

const solid: ExpressionSpecification = ["==", ["get", "solid"], 1];

/** The map only needs each site's id, and whether the point is specific, so a city-level site can draw as a ring. */
export function siteFeatures(sites: readonly SitePin[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: sites.map((d) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [d.lon, d.lat] },
      properties: { id: d.id, solid: showsApproxDistance(d.precision) ? 0 : 1, status: d.status },
    })),
  };
}

/** Rings the open site; nothing when none is open. */
export function ringFilter(selectedId: string | null): FilterSpecification {
  return ["==", ["get", "id"], selectedId ?? ""];
}

/**
 * One zoom curve. A zoom expression has to be the whole property, so the selected site is a larger stop
 * inside it rather than a second curve.
 */
export function pinRadiusPaint(selectedId: string | null): ExpressionSpecification {
  const bump = (radius: number) => ["case", ["==", ["get", "id"], selectedId ?? ""], radius + 2, radius];
  // About a third larger than they were, so a dot is easy to find and to tap at every zoom.
  return ["interpolate", ["linear"], ["zoom"], 3, bump(3), 4, bump(3.4), 8, bump(5.25), 12, bump(8.5)] as unknown as ExpressionSpecification;
}

// Below this zoom a 1.5px ring is smaller than the dot, so approximate sites are a solid mark instead.
const RING_ZOOM = 5.01;
// Imagery has no consistent light background, so hollow dots and white edges need a dark fill and edge.
const INK = "#1c1917";

const cancelled: ExpressionSpecification = ["==", ["get", "status"], "cancelled"];
const denied: ExpressionSpecification = ["==", ["get", "status"], "denied_under_appeal"];

// A "zoom" expression has to be the whole property. The cancelled check goes inside each stop.
function pinFill(satellite: boolean): ExpressionSpecification {
  const hollow = satellite ? INK : "#ffffff";
  const mark = (color: string | ExpressionSpecification) => ["case", cancelled, CANCELLED_PIN, denied, DENIED_PIN, color];
  return ["step", ["zoom"], mark(PIN_COLOR), RING_ZOOM, mark(["case", solid, PIN_COLOR, hollow])] as unknown as ExpressionSpecification;
}

function pinOpacity(satellite: boolean): ExpressionSpecification {
  const faded = satellite ? 0.75 : 0.5;
  const faint = satellite ? 1 : 0.6;
  const fade = (opacity: number | ExpressionSpecification) => ["case", cancelled, faded, opacity];
  return ["step", ["zoom"], fade(["case", solid, 1, faint]), RING_ZOOM, fade(1)] as unknown as ExpressionSpecification;
}

function pinStrokeColor(satellite: boolean): ExpressionSpecification {
  const edge = satellite ? INK : "#ffffff";
  const ring = ["case", denied, DENIED_PIN, PIN_COLOR] as ExpressionSpecification;
  const ink = (color: string | ExpressionSpecification) => ["case", cancelled, CANCELLED_PIN, color];
  return ["step", ["zoom"], ink(edge), RING_ZOOM, ink(["case", solid, edge, ring])] as unknown as ExpressionSpecification;
}

/** Fill, opacity and stroke for every dot. A cancelled site is the same shape in gray, drawn lighter. */
export function pinCirclePaint(satellite: boolean): {
  "circle-color": ExpressionSpecification;
  "circle-opacity": ExpressionSpecification;
  "circle-stroke-color": ExpressionSpecification;
} {
  return {
    "circle-color": pinFill(satellite),
    "circle-opacity": pinOpacity(satellite),
    "circle-stroke-color": pinStrokeColor(satellite),
  };
}

function pinStrokeWidth(satellite: boolean): ExpressionSpecification {
  const edge = (zoom: number) => (satellite ? 1.25 : 0.5) + ((zoom - 3) / 9) * (satellite ? 1.25 : 1);
  const thin = satellite ? 1.25 : 0.5;
  const ring = satellite ? 2 : 1.5;
  const width = (zoom: number) => ["case", solid, edge(zoom), zoom < RING_ZOOM ? thin : ring];
  return ["interpolate", ["linear"], ["zoom"], 3, width(3), 5, width(5), 6, width(6), 12, width(12)] as unknown as ExpressionSpecification;
}

/** Every site is its own dot at every zoom. Bottom to top: the open site's halo, then the dots. */
export function addDataCenterLayers(map: MapLibreMap, satellite: boolean) {
  map.addSource(SOURCE, {
    type: "geojson",
    data: siteFeatures([]),
    attribution: '<a href="https://suedatacenters.org/data-centers/data" target="_blank" rel="noopener">Data centers: SueDataCenters.org (CC BY 4.0)</a>',
  });
  map.addLayer({
    id: LAYERS.rings,
    type: "circle",
    source: SOURCE,
    filter: ringFilter(null),
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 7.5, 8, 12, 12, 17],
      "circle-color": PIN_COLOR,
      "circle-opacity": 0.28,
      "circle-blur": 0.2,
    },
  });
  map.addLayer({
    id: LAYERS.pins,
    type: "circle",
    source: SOURCE,
    paint: {
      "circle-radius": pinRadiusPaint(null),
      ...pinCirclePaint(satellite),
      "circle-stroke-width": pinStrokeWidth(satellite),
    },
  });
}

/**
 * The sites a tap landed on. Several sites can share one coordinate; those all come back together, and a tap
 * that merely lands near two different places returns only the closer place.
 */
export function pinHit(
  map: MapLibreMap,
  byId: ReadonlyMap<string, SitePin>,
  point: { x: number; y: number },
  slop = PIN_HIT_PX,
): { key: string; sites: SitePin[] } | null {
  const box: [PointLike, PointLike] = [
    [point.x - slop, point.y - slop],
    [point.x + slop, point.y + slop],
  ];
  const groups = new Map<string, SitePin[]>();
  for (const f of map.queryRenderedFeatures(box, { layers: [LAYERS.pins] })) {
    if (f.geometry.type !== "Point") continue;
    const site = byId.get(String(f.properties.id));
    if (!site) continue;
    const key = `${site.lon},${site.lat}`;
    const group = groups.get(key) ?? [];
    if (!group.some((s) => s.id === site.id)) group.push(site);
    groups.set(key, group);
  }
  let best: { sites: SitePin[]; d: number } | null = null;
  for (const sites of groups.values()) {
    const p = map.project([sites[0].lon, sites[0].lat]);
    const d = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
    if (!best || d < best.d) best = { sites, d };
  }
  if (!best) return null;
  const sites = best.sites.sort((a, b) => a.id.localeCompare(b.id));
  return { key: sites.map((s) => s.id).join(" "), sites };
}

/**
 * Points drawn in view, grouped where sites share a coordinate. Callers turn these into buttons only when the
 * view is sparse; a country full of dots is hit with {@link pinHit} instead.
 */
export function renderedPins(map: MapLibreMap, byId: ReadonlyMap<string, SitePin>): SitePin[][] {
  const groups = new Map<string, SitePin[]>();
  // A point near a tile edge is drawn in both tiles, so the same site can come back twice.
  for (const f of map.queryRenderedFeatures({ layers: [LAYERS.pins] })) {
    const site = byId.get(String(f.properties.id));
    if (!site) continue;
    const key = `${site.lon},${site.lat}`;
    const group = groups.get(key) ?? [];
    if (!group.some((s) => s.id === site.id)) group.push(site);
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => g.sort((a, b) => a.id.localeCompare(b.id)));
}
