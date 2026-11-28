import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, PointLike } from "maplibre-gl";
import { StreamMerge } from "@/lib/attains";
import type { StreamProperties } from "@/lib/environment";
import { milesToLines } from "@/lib/geo";
import type { StreamAssessment } from "@/lib/stream-assessments";
import type { StreamClick } from "@/lib/stream-popup-state";
import { MIN_STREAMS_ZOOM, tilesIn } from "@/lib/stream-tiles";

const STREAM_COLORS = { light: "#0d9488", dark: "#2dd4bf" };

const ID = "streams";
// Half the width of the tap box around a touch.
const TAP_SLOP_PX = 22;
const MAX_REQUESTS = 6;
// Tiles kept in memory; the oldest go first.
const MAX_TILES = 400;
const EVICT_TO = 300;

type Stream = GeoJSON.Feature<GeoJSON.MultiLineString, StreamProperties>;
type LatLon = { lat: number; lon: number };

/** What the Details dialog shows. */
export type StreamOpen = { props: StreamProperties; miles: number | null; assessment: StreamAssessment; org: string; asOf: string };

type Options = {
  dark: boolean;
  /** Brighter line so the streams stay visible over imagery. */
  satellite?: boolean;
  /** A tap the map already handled, such as one on a data center dot. The stream popup closes. */
  claimsClick?: (e: MapMouseEvent) => boolean;
  home: () => LatLon | null;
  /** A stream tap, in the same turn as the click, or null when the popup should close. The card fills in later. */
  onStream: (click: StreamClick | null) => void;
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
 * Adds the impaired streams to `map`, loading each tile in view from /api/streams as the map moves, and returns
 * the function that takes it all away again. Below {@link MIN_STREAMS_ZOOM} nothing is drawn or loaded.
 */
export function registerStreamsLayer(map: MapLibreMap, opts: Options): () => void {
  const tiles = new Map<string, Stream[]>();
  const loading = new Set<string>();
  const failed = new Set<string>();
  let merged = new StreamMerge();
  let frame = 0;
  const abort = new AbortController();
  const hint = createHint(map);
  let stopped = false;

  map.addSource(ID, { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: "Impaired streams: EPA ATTAINS" });
  map.addLayer(
    {
      id: ID,
      type: "line",
      source: ID,
      minzoom: MIN_STREAMS_ZOOM,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": opts.satellite ? "#5eead4" : opts.dark ? STREAM_COLORS.dark : STREAM_COLORS.light,
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.5, 14, 4],
      },
    },
    map.getLayer("data-center-rings") ? "data-center-rings" : undefined,
  );

  async function load(key: string, x: number, y: number) {
    loading.add(key);
    try {
      const res = await fetch(`/api/streams?x=${x}&y=${y}`, { signal: abort.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const features = ((await res.json()) as GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties>).features;
      if (stopped) return;
      tiles.set(key, features);
      if (tiles.size > MAX_TILES) evict();
      else merged.add(features);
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
    for (const features of tiles.values()) merged.add(features);
  }

  // Tiles that land together are drawn in one frame: each setData re-tiles the whole source in the worker.
  function scheduleDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      (map.getSource(ID) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: merged.features });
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
    hint.show(wanted.some((t) => failed.has(t.key)) ? "Streams unavailable right now. Move the map to try again." : null);
  }

  const onMove = () => {
    failed.clear();
    refresh();
  };

  function onClick(e: MapMouseEvent) {
    // A button pin handles its own tap.
    if ((e.originalEvent.target as Element).closest("button")) return;
    // A canvas dot, or a tap on empty map: the stream popup goes away.
    if (opts.claimsClick?.(e)) {
      opts.onStream(null);
      return;
    }
    const { x, y } = e.point;
    const box: [PointLike, PointLike] = [[x - TAP_SLOP_PX, y - TAP_SLOP_PX], [x + TAP_SLOP_PX, y + TAP_SLOP_PX]];
    const [hit] = map.queryRenderedFeatures(box, { layers: [ID] });
    if (!hit) {
      opts.onStream(null);
      return;
    }
    const props = hit.properties as StreamProperties;
    const h = opts.home();
    const miles = h ? milesToLines(h.lat, h.lon, merged.get(props.id)?.geometry.coordinates ?? []) : null;
    opts.onStream({ props, miles, lngLat: [e.lngLat.lng, e.lngLat.lat] });
  }

  const pointer = () => (map.getCanvas().style.cursor = "pointer");
  const arrow = () => (map.getCanvas().style.cursor = "");
  map.on("moveend", onMove);
  map.on("click", onClick);
  map.on("mouseenter", ID, pointer);
  map.on("mouseleave", ID, arrow);
  refresh();

  return () => {
    stopped = true;
    abort.abort();
    cancelAnimationFrame(frame);
    opts.onStream(null);
    hint.remove();
    map.off("moveend", onMove);
    map.off("click", onClick);
    map.off("mouseenter", ID, pointer);
    map.off("mouseleave", ID, arrow);
    if (map.getLayer(ID)) map.removeLayer(ID);
    if (map.getSource(ID)) map.removeSource(ID);
  };
}
