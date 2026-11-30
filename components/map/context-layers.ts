import type { ExpressionSpecification, Map as MapLibreMap, MapGeoJSONFeature, PointLike } from "maplibre-gl";
import {
  CONTEXT_CREDITS,
  CONTEXT_FILES,
  LINE_WIDTHS,
  POLYGON_OPACITY,
  TRANSMISSION_CLASSES,
  lineColor,
  polygonClasses,
  type ContextLayerId,
} from "@/lib/context-layers";

/** What a tap on a context layer shows: the class label, the place, and for a line its owner. No number, no sentence. */
export type ContextHit = { layer: ContextLayerId; label: string; place: string; lngLat: [number, number] };

const FILL: Record<"hazard" | "water", string> = { hazard: "context-hazard", water: "context-water" };
const LINE = "context-transmission";
const TAP_SLOP_PX = 8;

let protocolAdded = false;

/** The pmtiles protocol, registered the first time any context layer turns on. The library loads with it, not before. */
async function ensureProtocol(lib: typeof import("maplibre-gl")) {
  if (protocolAdded) return;
  const { Protocol } = await import("pmtiles");
  if (protocolAdded) return;
  lib.addProtocol("pmtiles", new Protocol({ metadata: false }).tile);
  protocolAdded = true;
}

/**
 * Where a context layer goes: under the stream lines, the search line and the pins, so everything the app draws stays
 * on top. A shaded area also goes under the transmission lines, whichever was turned on first.
 */
function beforeId(map: MapLibreMap, layer: "area" | "lines"): string | undefined {
  const above = layer === "area" ? [LINE, "streams-areas-fill", "home-line", "data-center-rings"] : ["streams-areas-fill", "home-line", "data-center-rings"];
  for (const id of above) if (map.getLayer(id)) return id;
  return undefined;
}

function sourceSpec(layer: ContextLayerId) {
  return {
    type: "vector" as const,
    url: `pmtiles://${location.origin}${CONTEXT_FILES[layer]}`,
    attribution: CONTEXT_CREDITS[layer],
  };
}

function matchColor(key: string, pairs: { label: string; color: string }[], fallback: string): ExpressionSpecification {
  return ["match", ["get", key], ...pairs.flatMap((p) => [p.label, p.color]), fallback] as unknown as ExpressionSpecification;
}

/**
 * Adds one polygon layer (hazard risk or water stress) and returns the function that removes it. Its tiles load from
 * public/ the first time it is shown, by HTTP range request.
 */
export async function addPolygonLayer(
  map: MapLibreMap,
  lib: typeof import("maplibre-gl"),
  layer: "hazard" | "water",
  dark: boolean,
): Promise<() => void> {
  await ensureProtocol(lib);
  const id = FILL[layer];
  const key = layer === "hazard" ? "rating" : "label";
  if (!map.getSource(id)) map.addSource(id, sourceSpec(layer));
  const classes = polygonClasses(layer, dark);
  if (!map.getLayer(id)) {
    map.addLayer(
      {
        id,
        type: "fill",
        source: id,
        "source-layer": layer,
        paint: {
          "fill-color": matchColor(key, classes, classes[classes.length - 1].color),
          "fill-opacity": POLYGON_OPACITY,
          "fill-outline-color": dark ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.45)",
        },
      },
      beforeId(map, "area"),
    );
  }
  return () => {
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
  };
}

/** Adds the transmission lines over whichever polygon layer is on. */
export async function addTransmissionLayer(
  map: MapLibreMap,
  lib: typeof import("maplibre-gl"),
  dark: boolean,
  satellite: boolean,
): Promise<() => void> {
  await ensureProtocol(lib);
  if (!map.getSource(LINE)) map.addSource(LINE, sourceSpec("transmission"));
  const width = (scale: number): ExpressionSpecification =>
    ["match", ["get", "cls"], ...TRANSMISSION_CLASSES.flatMap((c) => [c.cls, LINE_WIDTHS[c.cls] * scale]), scale] as unknown as ExpressionSpecification;
  if (!map.getLayer(LINE)) {
    map.addLayer(
      {
        id: LINE,
        type: "line",
        source: LINE,
        "source-layer": "transmission",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": lineColor(dark, satellite),
          "line-opacity": 0.85,
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, width(0.5), 10, width(1)] as unknown as ExpressionSpecification,
        },
      },
      beforeId(map, "lines"),
    );
  }
  return () => {
    if (map.getLayer(LINE)) map.removeLayer(LINE);
    if (map.getSource(LINE)) map.removeSource(LINE);
  };
}

/** The line or polygon under a tap: a line first, since it is drawn on top and is the harder target. */
export function contextHit(map: MapLibreMap, point: { x: number; y: number }, lngLat: [number, number]): ContextHit | null {
  const box: [PointLike, PointLike] = [
    [point.x - TAP_SLOP_PX, point.y - TAP_SLOP_PX],
    [point.x + TAP_SLOP_PX, point.y + TAP_SLOP_PX],
  ];
  const at = (layers: string[], where: PointLike | [PointLike, PointLike]): MapGeoJSONFeature | undefined =>
    layers.some((id) => map.getLayer(id)) ? map.queryRenderedFeatures(where, { layers: layers.filter((id) => map.getLayer(id)) })[0] : undefined;
  const line = at([LINE], box);
  if (line) {
    const p = line.properties as { kv?: number; cls?: string; owner?: string };
    return {
      layer: "transmission",
      label: p.cls === "DC" ? `DC, ${p.kv} kV` : `${p.kv} kV`,
      place: p.owner || "Owner not stated",
      lngLat,
    };
  }
  const area = at([FILL.hazard, FILL.water], [point.x, point.y]);
  if (!area) return null;
  const p = area.properties as { rating?: string; name?: string; label?: string; state?: string };
  if (area.layer.id === FILL.hazard) return { layer: "hazard", label: String(p.rating), place: String(p.name), lngLat };
  return { layer: "water", label: String(p.label), place: `Basin in ${p.state}`, lngLat };
}
