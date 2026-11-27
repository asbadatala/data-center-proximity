import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, Popup, PointLike } from "maplibre-gl";
import { dedupeStreamFeatures, type Waterbody } from "@/lib/attains";
import type { StreamProperties } from "@/lib/environment";
import { milesToLines } from "@/lib/geo";
import type { StreamAssessment } from "@/lib/stream-assessments";
import { MIN_STREAMS_ZOOM, tilesIn } from "@/lib/stream-tiles";
import { streamPopupContent } from "../stream-popup";

const STREAM_COLORS = { light: "#0d9488", dark: "#2dd4bf" };

const ID = "streams";
// Half the width of the tap box around a touch.
const TAP_SLOP_PX = 22;
const MAX_REQUESTS = 6;
// Tiles kept in memory; the oldest go first.
const MAX_TILES = 400;

type Stream = GeoJSON.Feature<GeoJSON.MultiLineString, StreamProperties>;
type LatLon = { lat: number; lon: number };

/** What the Read more dialog shows. */
export type StreamOpen = { props: StreamProperties; miles: number | null; assessment: StreamAssessment; org: string; asOf: string };

type Options = {
  dark: boolean;
  /** Brighter line so the streams stay visible over imagery. */
  satellite?: boolean;
  /** The maplibre-gl module, which MapView loads on demand. */
  Popup: typeof Popup;
  /** A tap the map already handled, such as one on a data center dot. The stream popup closes. */
  claimsClick?: (e: MapMouseEvent) => boolean;
  home: () => LatLon | null;
  /** Opens `popup` at the point, clear of the floating UI. Called again after the popup's content changes. */
  place: (popup: Popup, lngLat: [number, number]) => void;
  onDetail: (open: StreamOpen) => void;
};

const lookups = new Map<string, Promise<Waterbody>>();

/** One assessment unit's newest and newest EPA-approved assessment, from our own route. Rejects only when the request itself fails. */
function lookup(org: string, id: string): Promise<Waterbody> {
  const key = `${org}/${id}`;
  let request = lookups.get(key);
  if (!request) {
    request = fetch(`/api/waterbody?${new URLSearchParams({ org, id })}`).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<Waterbody>;
    });
    request.catch(() => lookups.delete(key));
    lookups.set(key, request);
  }
  return request;
}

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
  const abort = new AbortController();
  const hint = createHint(map);
  let popup: Popup | null = null;
  let stopped = false;
  // A lookup only opens the popup it started. A later tap, or a tap that closes one, bumps this.
  let popupEpoch = 0;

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
      tiles.set(key, ((await res.json()) as GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties>).features);
      if (tiles.size > MAX_TILES) tiles.delete(tiles.keys().next().value!);
      draw();
    } catch {
      if (!stopped) failed.add(key);
    } finally {
      loading.delete(key);
    }
    if (!stopped) refresh();
  }

  // A stream crossing a tile edge comes back whole from every tile, so the same unit is drawn once.
  function draw() {
    (map.getSource(ID) as GeoJSONSource).setData({ type: "FeatureCollection", features: dedupeStreamFeatures([...tiles.values()].flat()) });
  }

  function refresh() {
    if (map.getZoom() < MIN_STREAMS_ZOOM) return hint.show("Zoom in to see streams");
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

  const find = (id: string) => dedupeStreamFeatures([...tiles.values()].flat()).filter((f) => f.properties.id === id);

  function dismissPopup() {
    popupEpoch += 1;
    popup?.remove();
    popup = null;
  }

  /** One popup, already in its final form. The tile summary is only what we show when the lookup has no assessment. */
  function openStream(props: StreamProperties, miles: number | null, lngLat: [number, number], found: Waterbody | null) {
    const content =
      found?.status === "ok"
        ? streamPopupContent(props, miles, found.assessment, () =>
            opts.onDetail({ props, miles, assessment: found.assessment, org: found.org, asOf: found.asOf }),
          )
        : streamPopupContent(props, miles);
    popup?.remove();
    popup = new opts.Popup({ maxWidth: "280px" }).setDOMContent(content);
    opts.place(popup, lngLat);
  }

  function onClick(e: MapMouseEvent) {
    // A button pin handles its own tap.
    if ((e.originalEvent.target as Element).closest("button")) return;
    // A canvas dot, or a tap on empty map: the stream popup goes away.
    if (opts.claimsClick?.(e)) {
      dismissPopup();
      return;
    }
    const { x, y } = e.point;
    const box: [PointLike, PointLike] = [[x - TAP_SLOP_PX, y - TAP_SLOP_PX], [x + TAP_SLOP_PX, y + TAP_SLOP_PX]];
    const [hit] = map.queryRenderedFeatures(box, { layers: [ID] });
    if (!hit) {
      dismissPopup();
      return;
    }
    const props = hit.properties as StreamProperties;
    const h = opts.home();
    const miles = h ? milesToLines(h.lat, h.lon, find(props.id).flatMap((f) => f.geometry.coordinates)) : null;
    const lngLat: [number, number] = [e.lngLat.lng, e.lngLat.lat];

    const epoch = ++popupEpoch;
    popup?.remove();
    popup = null;
    // Wait for the lookup before painting. Opening the tile summary first, then swapping in Read more, flashes the long card.
    lookup(props.org, props.id)
      .then((found) => {
        if (stopped || epoch !== popupEpoch) return;
        openStream(props, miles, lngLat, found);
      })
      .catch(() => {
        if (stopped || epoch !== popupEpoch) return;
        openStream(props, miles, lngLat, null);
      });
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
    popup?.remove();
    hint.remove();
    map.off("moveend", onMove);
    map.off("click", onClick);
    map.off("mouseenter", ID, pointer);
    map.off("mouseleave", ID, arrow);
    if (map.getLayer(ID)) map.removeLayer(ID);
    if (map.getSource(ID)) map.removeSource(ID);
  };
}
