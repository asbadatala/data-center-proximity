import type { ExpressionSpecification, FilterSpecification, Map as MapLibreMap, PointLike } from "maplibre-gl";
import { PIN_COLOR, type SitePin } from "@/lib/domain";

export const SOURCE = "data-centers";
export const LAYERS = {
  rings: "data-center-rings",
  pins: "data-centers",
} as const;

// A finger can miss a 2px dot. Anything inside this box counts as a tap on that dot.
export const PIN_HIT_PX = 22;

const exact: ExpressionSpecification = ["==", ["get", "exact"], 1];

/** The map only needs each site's id, and whether its coordinate is exact, so approximate sites can draw as rings. */
export function siteFeatures(sites: readonly SitePin[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: sites.map((d) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [d.lon, d.lat] },
      properties: { id: d.id, exact: d.precision === "exact" ? 1 : 0 },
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
  return ["interpolate", ["linear"], ["zoom"], 3, bump(2.25), 4, bump(2.5), 8, bump(4), 12, bump(6.5)] as unknown as ExpressionSpecification;
}

// Below this zoom a 1.5px ring is smaller than the dot, so approximate sites are a solid mark instead.
const RING_ZOOM = 5.01;

/** Exact dots stay filled. Approximate dots are filled only while a ring would not read. */
function pinFill(): ExpressionSpecification {
  return ["step", ["zoom"], PIN_COLOR, RING_ZOOM, ["case", exact, PIN_COLOR, "#ffffff"]] as unknown as ExpressionSpecification;
}

/** Exact dots are solid. Approximate dots are lighter until the ring takes over. */
function pinOpacity(): ExpressionSpecification {
  return ["step", ["zoom"], ["case", exact, 1, 0.6], RING_ZOOM, 1] as unknown as ExpressionSpecification;
}

/** The exact site keeps its thin white edge. The approximate site's edge becomes the colored ring. */
function pinStrokeColor(): ExpressionSpecification {
  return ["step", ["zoom"], "#ffffff", RING_ZOOM, ["case", exact, "#ffffff", PIN_COLOR]] as unknown as ExpressionSpecification;
}

/** White stroke stays on the old 0.5-to-1.5px curve. The approximate ring is 1.5px once it can be seen. */
function pinStrokeWidth(): ExpressionSpecification {
  const white = (zoom: number) => 0.5 + ((zoom - 3) / 9) * 1;
  const width = (zoom: number) => ["case", exact, white(zoom), zoom < RING_ZOOM ? 0.5 : 1.5];
  return ["interpolate", ["linear"], ["zoom"], 3, width(3), 5, width(5), 6, width(6), 12, width(12)] as unknown as ExpressionSpecification;
}

/** Every site is its own dot at every zoom. Bottom to top: the open site's halo, then the dots. */
export function addDataCenterLayers(map: MapLibreMap) {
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
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 6, 8, 10, 12, 14],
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
      "circle-color": pinFill(),
      "circle-opacity": pinOpacity(),
      "circle-stroke-width": pinStrokeWidth(),
      "circle-stroke-color": pinStrokeColor(),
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
