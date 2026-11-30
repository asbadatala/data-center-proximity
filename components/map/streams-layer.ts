import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, PointLike } from "maplibre-gl";
import { StreamMerge, type WaterFeature, type WaterShapeFeature } from "@/lib/attains";
import type { StreamProperties } from "@/lib/environment";
import { insideWater, milesToWater } from "@/lib/geo";
import type { StreamAssessment } from "@/lib/stream-assessments";
import type { StreamClick } from "@/lib/stream-popup-state";
import { MIN_STREAMS_ZOOM, tilesIn } from "@/lib/stream-tiles";

const STREAM_COLORS = { light: "#0d9488", dark: "#2dd4bf" };

const ID = "streams";
/** Lakes, bays and estuaries: a light fill with an outline, under the stream lines. */
const AREA_FILL = "streams-areas-fill";
const AREA_EDGE = "streams-areas-edge";
/** Monitoring stations, for states that report impaired water as points. */
const POINTS = "streams-points";
const LAYERS = [POINTS, ID, AREA_EDGE, AREA_FILL];
// Half the width of the tap box around a touch.
const TAP_SLOP_PX = 22;
// A mouse is precise, so hover only needs a few pixels either side of the line.
const HOVER_SLOP_PX = 6;
const MAX_REQUESTS = 6;
// Tiles kept in memory; the oldest go first.
const MAX_TILES = 400;
const EVICT_TO = 300;

type Stream = GeoJSON.Feature<GeoJSON.MultiLineString, StreamProperties>;
const isLine = (f: WaterFeature): f is Stream => f.geometry.type === "MultiLineString";
type LatLon = { lat: number; lon: number };

/** What the Details dialog shows. */
export type StreamOpen = {
  props: StreamProperties;
  miles: number | null;
  /** The searched point is inside this assessed area. */
  inside?: boolean;
  assessment: StreamAssessment;
  org: string;
  asOf: string;
};

type Options = {
  dark: boolean;
  /** Brighter line so the streams stay visible over imagery. */
  satellite?: boolean;
  /** A tap the map already handled, such as one on a data center dot. The stream popup closes. */
  claimsClick?: (e: MapMouseEvent) => boolean;
  home: () => LatLon | null;
  /** A stream tap, in the same turn as the click, or null when the popup should close. The card fills in later. */
  onStream: (click: StreamClick | null) => void;
  /** The stream under the mouse, or null when the mouse leaves it. Touch has no hover. */
  onHover?: (hover: StreamClick | null) => void;
};

function createHint(map: MapLibreMap) {
  const el = document.createElement("p");
  el.setAttribute("role", "status");
  el.hidden = true;
  el.className =
    "pointer-events-none absolute inset-x-0 bottom-1/3 z-10 mx-auto w-fit max-w-[80%] rounded-full bg-white/95 px-4 py-2 text-center text-sm font-medium text-neutral-800 shadow-md dark:bg-neutral-900/95 dark:text-neutral-100";
  map.getContainer().append(el);
  return {
    show(text: string | null) {
      el.textContent = text;
      el.hidden = text === null;
    },
    remove: () => el.remove(),
  };
}

/**
 * Adds the impaired waters (stream lines, lake and bay areas, monitoring points) to `map`, loading each tile in view from /api/streams as the map moves, and returns
 * the function that takes it all away again. Below {@link MIN_STREAMS_ZOOM} nothing is drawn or loaded.
 */
export function registerStreamsLayer(map: MapLibreMap, opts: Options): () => void {
  const tiles = new Map<string, WaterFeature[]>();
  const loading = new Set<string>();
  const failed = new Set<string>();
  let merged = new StreamMerge();
  let shapes = new Map<string, { feature: WaterShapeFeature; seen: Set<string> }>();
  let shapeList: WaterShapeFeature[] | null = null;
  let frame = 0;
  const abort = new AbortController();
  const hint = createHint(map);
  let stopped = false;

  const color = opts.satellite ? "#5eead4" : opts.dark ? STREAM_COLORS.dark : STREAM_COLORS.light;
  const before = map.getLayer("data-center-rings") ? "data-center-rings" : undefined;
  map.addSource(ID, { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: "Impaired waters: EPA ATTAINS" });
  map.addLayer(
    {
      id: AREA_FILL,
      type: "fill",
      source: ID,
      minzoom: MIN_STREAMS_ZOOM,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": color, "fill-opacity": opts.satellite ? 0.3 : 0.18 },
    },
    before,
  );
  map.addLayer(
    {
      id: AREA_EDGE,
      type: "line",
      source: ID,
      minzoom: MIN_STREAMS_ZOOM,
      filter: ["==", ["geometry-type"], "Polygon"],
      layout: { "line-join": "round" },
      paint: { "line-color": color, "line-width": 1.5 },
    },
    before,
  );
  map.addLayer(
    {
      id: ID,
      type: "line",
      source: ID,
      minzoom: MIN_STREAMS_ZOOM,
      filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": color,
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.5, 14, 4],
      },
    },
    before,
  );
  map.addLayer(
    {
      id: POINTS,
      type: "circle",
      source: ID,
      minzoom: MIN_STREAMS_ZOOM,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": color,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 7],
        "circle-stroke-color": opts.dark ? "#100e0c" : "#ffffff",
        "circle-stroke-width": 1.5,
      },
    },
    before,
  );

  /** A tile returns every piece of a lake that touches it, so pieces from neighbouring tiles are gathered by value. */
  function addShapes(features: readonly WaterFeature[]) {
    for (const f of features) {
      if (isLine(f)) continue;
      const parts = f.geometry.coordinates as unknown[];
      const unit = shapes.get(f.properties.id);
      if (!unit) {
        shapes.set(f.properties.id, { feature: f, seen: new Set(parts.map((p) => JSON.stringify(p))) });
        shapeList = null;
        continue;
      }
      const fresh = parts.filter((p) => !unit.seen.has(JSON.stringify(p)));
      if (!fresh.length) continue;
      for (const p of fresh) unit.seen.add(JSON.stringify(p));
      const geometry = { ...unit.feature.geometry, coordinates: [...unit.feature.geometry.coordinates, ...fresh] } as WaterShapeFeature["geometry"];
      unit.feature = { ...unit.feature, geometry };
      shapeList = null;
    }
  }

  function add(features: readonly WaterFeature[]) {
    merged.add(features.filter(isLine));
    addShapes(features);
  }

  async function load(key: string, x: number, y: number) {
    loading.add(key);
    try {
      const res = await fetch(`/api/streams?x=${x}&y=${y}`, { signal: abort.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const features = ((await res.json()) as GeoJSON.FeatureCollection<WaterFeature["geometry"], StreamProperties>).features as WaterFeature[];
      if (stopped) return;
      tiles.set(key, features);
      if (tiles.size > MAX_TILES) evict();
      else add(features);
      scheduleDraw();
    } catch {
      if (!stopped) failed.add(key);
    } finally {
      loading.delete(key);
    }
    if (!stopped) refresh();
  }

  // Drops the oldest quarter at once, so the merge is rebuilt once per hundred tiles rather than per tile.
  function evict() {
    for (const key of [...tiles.keys()].slice(0, tiles.size - EVICT_TO)) tiles.delete(key);
    merged = new StreamMerge();
    shapes = new Map();
    shapeList = null;
    for (const features of tiles.values()) add(features);
  }

  // Tiles that land together are drawn in one frame: each setData re-tiles the whole source in the worker.
  function scheduleDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      shapeList ??= [...shapes.values()].map((u) => u.feature);
      (map.getSource(ID) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [...shapeList, ...merged.features] });
    });
  }

  function refresh() {
    // Too far out to draw streams. The Layers panel says so, beside the toggle, rather than a banner over the map.
    if (map.getZoom() < MIN_STREAMS_ZOOM) return hint.show(null);
    const b = map.getBounds();
    const { lng, lat } = map.getCenter();
    const [cx, cy] = tilesIn([[lng, lat], [lng, lat]])[0];
    const wanted = tilesIn([[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]])
      .map(([x, y]) => ({ x, y, key: `${x}/${y}`, d: (x - cx) ** 2 + (y - cy) ** 2 }))
      .sort((a, b) => a.d - b.d);
    const todo = wanted.filter((t) => !tiles.has(t.key) && !loading.has(t.key) && !failed.has(t.key));
    for (const t of todo.slice(0, Math.max(0, MAX_REQUESTS - loading.size))) void load(t.key, t.x, t.y);
    hint.show(wanted.some((t) => failed.has(t.key)) ? "Impaired waters unavailable right now. Move the map to try again." : null);
  }

  const onMove = () => {
    failed.clear();
    refresh();
  };

  function streamAt(e: MapMouseEvent, slop: number): StreamClick | null {
    const { x, y } = e.point;
    const box: [PointLike, PointLike] = [[x - slop, y - slop], [x + slop, y + slop]];
    // Points and lines first: a stream that runs into a lake is the one under the finger, not the lake around it.
    const [hit] = [
      ...map.queryRenderedFeatures(box, { layers: [POINTS, ID] }),
      ...map.queryRenderedFeatures(e.point, { layers: [AREA_FILL, AREA_EDGE] }),
    ];
    if (!hit) return null;
    const props = hit.properties as StreamProperties;
    const h = opts.home();
    const water = merged.get(props.id) ?? shapes.get(props.id)?.feature;
    const miles = h && water ? milesToWater(h.lat, h.lon, water.geometry) : null;
    const inside = Boolean(h && water && insideWater(h.lat, h.lon, water.geometry));
    return { props, miles, inside, lngLat: [e.lngLat.lng, e.lngLat.lat] };
  }

  let hovered: string | null = null;
  // A tap sends compatibility mouse events too; only a device that can hover previews on hover.
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
  function onMouseMove(e: MapMouseEvent) {
    if (!canHover.matches) return;
    const target = e.originalEvent.target as Element;
    // Inside a popup the reader is reading it, not pointing at the map: keep whatever is open.
    if (target.closest(".maplibregl-popup")) return;
    // A drag moves the map under the pointer; it isn't a hover.
    if (e.originalEvent.buttons !== 0) return;
    // Over a pin or a site dot, the stream underneath isn't what the reader is pointing at.
    const over = target.closest("button") || opts.claimsClick?.(e) ? null : streamAt(e, HOVER_SLOP_PX);
    map.getCanvas().style.cursor = over ? "pointer" : "";
    // Every move over a line is reported, so coming back to it from its popup cancels the popup's close.
    const id = over?.props.id ?? null;
    if (id === null && hovered === null) return;
    hovered = id;
    opts.onHover?.(over);
  }
  function onMouseOut(e: MapMouseEvent) {
    // Moving from the line onto its popup leaves the canvas but not the stream.
    const to = (e.originalEvent as MouseEvent).relatedTarget;
    if (to instanceof Element && to.closest(".maplibregl-popup")) return;
    map.getCanvas().style.cursor = "";
    if (hovered === null) return;
    hovered = null;
    opts.onHover?.(null);
  }

  function onClick(e: MapMouseEvent) {
    // A button pin handles its own tap.
    if ((e.originalEvent.target as Element).closest("button")) return;
    // A canvas dot, or a tap on empty map: the stream popup goes away.
    if (opts.claimsClick?.(e)) {
      opts.onStream(null);
      return;
    }
    opts.onStream(streamAt(e, TAP_SLOP_PX));
  }

  map.on("moveend", onMove);
  map.on("click", onClick);
  map.on("mousemove", onMouseMove);
  map.on("mouseout", onMouseOut);
  refresh();

  return () => {
    stopped = true;
    abort.abort();
    cancelAnimationFrame(frame);
    opts.onStream(null);
    hint.remove();
    map.off("moveend", onMove);
    map.off("click", onClick);
    map.off("mousemove", onMouseMove);
    map.off("mouseout", onMouseOut);
    map.getCanvas().style.cursor = "";
    for (const layer of LAYERS) if (map.getLayer(layer)) map.removeLayer(layer);
    if (map.getSource(ID)) map.removeSource(ID);
  };
}
