"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  JumpToOptions,
  Map as MapLibreMap,
  Popup as MapLibrePopup,
  PointLike,
} from "maplibre-gl";
import { COVERAGE_BOUNDS, DISTANCE_BAND_COLORS, STATUS_COLORS, isDisputed, type DataCenter } from "@/lib/domain";
import { boundsOf, fitPadding } from "@/lib/camera";
import type { StreamProperties } from "@/lib/environment";
import { milesToLines } from "@/lib/geo";
import type { BandedParcel } from "@/lib/parcel-bands";
import { streamPopupContent } from "./stream-popup";

const LIGHT_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const DARK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
// Half the width of the tap box around a touch, so markers get a 44px target.
const TAP_SLOP_PX = 22;
const FOCUS_SETTLE_MS = 1500;
const STREAMS_URL = "/data/impaired-streams.geojson";
export const STREAM_COLORS = { light: "#0d9488", dark: "#2dd4bf" };

type Streams = GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties>;
let streamsRequest: Promise<Streams> | null = null;

/** Our own static file, fetched once when the overlay is first turned on. */
function loadStreams(): Promise<Streams> {
  streamsRequest ??= fetch(STREAMS_URL).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<Streams>;
  });
  streamsRequest.catch(() => (streamsRequest = null));
  return streamsRequest;
}

type LatLon = { lat: number; lon: number };
/** Points to frame together, zooming in no further than `maxZoom`. */
export type MapFocus = { points: LatLon[]; maxZoom: number; key: number };

type Props = {
  dataCenters: DataCenter[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  focus: MapFocus | null;
  bottomInset: number;
  home: LatLon | null;
  nearestSite: LatLon | null;
  parcels: BandedParcel[];
  visibleBands: readonly number[];
  showStreams: boolean;
  onStreamsError: () => void;
};

function dataCenterFeatures(dcs: DataCenter[], selectedId: string | null): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: dcs.map((d) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [d.lon, d.lat] },
      properties: {
        id: d.id,
        color: STATUS_COLORS[d.status],
        disputed: isDisputed(d.reception),
        selected: d.id === selectedId,
      },
    })),
  };
}

function parcelFeatures(parcels: BandedParcel[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: parcels.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: { band: p.band },
    })),
  };
}

const bandColorExpression = [
  "match",
  ["get", "band"],
  ...DISTANCE_BAND_COLORS.flatMap((color, i) => [i, color]),
  "#9ca3af",
] as unknown as ExpressionSpecification;

function homeFeatures(home: LatLon | null, site: LatLon | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (home && site) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: [[home.lon, home.lat], [site.lon, site.lat]] },
      properties: {},
    });
  }
  if (home) features.push({ type: "Feature", geometry: { type: "Point", coordinates: [home.lon, home.lat] }, properties: {} });
  return { type: "FeatureCollection", features };
}

function subscribeToColorScheme(onChange: () => void) {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export default function MapView({
  dataCenters,
  selectedId,
  onSelect,
  focus,
  bottomInset,
  home,
  nearestSite,
  parcels,
  visibleBands,
  showStreams,
  onStreamsError,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const cameraRef = useRef<JumpToOptions | null>(null);
  const onSelectRef = useRef(onSelect);
  const homeRef = useRef(home);
  const bottomInsetRef = useRef(bottomInset);
  const streamsRef = useRef<Streams | null>(null);
  const popupRef = useRef<MapLibrePopup | null>(null);
  const [ready, setReady] = useState(false);
  const dark = useSyncExternalStore(subscribeToColorScheme, () => window.matchMedia(DARK_QUERY).matches, () => false);

  useEffect(() => {
    onSelectRef.current = onSelect;
    homeRef.current = home;
    bottomInsetRef.current = bottomInset;
  }, [onSelect, home, bottomInset]);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    import("maplibre-gl").then(({ AttributionControl, Map, NavigationControl, Popup, setWorkerUrl }) => {
      if (cancelled || !container.current) return;
      setWorkerUrl(WORKER_URL);
      map = new Map({
        container: container.current,
        style: dark ? DARK_STYLE_URL : LIGHT_STYLE_URL,
        bounds: COVERAGE_BOUNDS,
        attributionControl: false,
      });
      if (cameraRef.current) map.jumpTo(cameraRef.current);
      mapRef.current = map;
      // The e2e tests read the camera through this to check what a search frames.
      Object.assign(container.current, { maplibreMap: map });
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      // On phones the bottom is under the sheet and the distance legend spans the top,
      // so the credit sits under the zoom buttons and starts collapsed.
      const narrow = !window.matchMedia("(min-width: 768px)").matches;
      map.addControl(new AttributionControl({ compact: true }), narrow ? "top-right" : "bottom-right");

      map.on("load", () => {
        if (!map) return;
        if (narrow) map.getContainer().querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
        map.addSource("parcels", { type: "geojson", data: parcelFeatures([]) });
        map.addLayer({
          id: "parcels",
          type: "circle",
          source: "parcels",
          paint: {
            "circle-color": bandColorExpression,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 2.5, 14, 5],
            "circle-opacity": 0.85,
          },
        });
        map.addSource("data-centers", { type: "geojson", data: dataCenterFeatures([], null) });
        map.addLayer({
          id: "data-centers",
          type: "circle",
          source: "data-centers",
          paint: {
            "circle-color": ["get", "color"],
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 6, 14, 11],
            "circle-stroke-color": [
              "case",
              ["get", "selected"],
              dark ? "#60a5fa" : "#2563eb",
              ["get", "disputed"],
              dark ? "#f5f5f5" : "#111827",
              dark ? "#0a0a0a" : "#ffffff",
            ],
            "circle-stroke-width": ["case", ["get", "selected"], 4, ["get", "disputed"], 3, 1.5],
          },
        });
        map.addSource("home", { type: "geojson", data: homeFeatures(null, null) });
        map.addLayer(
          {
            id: "home-line",
            type: "line",
            source: "home",
            filter: ["==", ["geometry-type"], "LineString"],
            paint: { "line-color": dark ? "#60a5fa" : "#1d4ed8", "line-width": 2, "line-dasharray": [2, 2] },
          },
          "data-centers",
        );
        map.addLayer({
          id: "home",
          type: "circle",
          source: "home",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-color": dark ? "#3b82f6" : "#1d4ed8",
            "circle-radius": 8,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 3,
          },
        });
        map.on("click", (e) => {
          const { x, y } = e.point;
          const tapBox: [PointLike, PointLike] = [
            [x - TAP_SLOP_PX, y - TAP_SLOP_PX],
            [x + TAP_SLOP_PX, y + TAP_SLOP_PX],
          ];
          const hits = map!.queryRenderedFeatures(tapBox, { layers: ["data-centers"] });
          if (hits.length === 0) {
            popupRef.current?.remove();
            const visible = map!.getLayer("streams") && map!.getLayoutProperty("streams", "visibility") !== "none";
            const [stream] = visible ? map!.queryRenderedFeatures(tapBox, { layers: ["streams"] }) : [];
            if (!stream) return;
            const props = stream.properties as StreamProperties;
            const line = streamsRef.current?.features.find((f) => f.properties.id === props.id);
            const h = homeRef.current;
            const miles = h && line ? milesToLines(h.lat, h.lon, line.geometry.coordinates) : null;
            const { width, height } = map!.getContainer().getBoundingClientRect();
            const frame = fitPadding({
              desktop: window.matchMedia("(min-width: 768px)").matches,
              width,
              height,
              bottomInset: bottomInsetRef.current,
            });
            const roomAbove = y - frame.top;
            const roomBelow = height - frame.bottom - y;
            const popup = new Popup({ maxWidth: "280px", anchor: roomAbove > roomBelow ? "bottom" : "top" })
              .setLngLat(e.lngLat)
              .setDOMContent(streamPopupContent(props, miles))
              .addTo(map!);
            popupRef.current = popup;
            // The popup doesn't move itself clear of the legend, controls or sheet, so pan it into the open part of the map.
            const box = popup.getElement().getBoundingClientRect();
            const origin = map!.getContainer().getBoundingClientRect();
            const overflow = (start: number, end: number, min: number, max: number) =>
              start < min ? start - min : end > max ? Math.min(end - max, start - min) : 0;
            const dx = overflow(box.left - origin.left, box.right - origin.left, frame.left, width - frame.right);
            const dy = overflow(box.top - origin.top, box.bottom - origin.top, frame.top, height - frame.bottom);
            if (dx || dy) map!.panBy([dx, dy], { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300 });
            return;
          }
          const nearestHit = hits
            .map((f) => {
              const p = map!.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
              return { id: String(f.properties.id), d: (p.x - x) ** 2 + (p.y - y) ** 2 };
            })
            .sort((a, b) => a.d - b.d)[0];
          onSelectRef.current(nearestHit.id);
        });
        map.on("mouseenter", "data-centers", () => (map!.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", "data-centers", () => (map!.getCanvas().style.cursor = ""));
        setReady(true);
      });
    });
    // Cache Components hides this route with <Activity> on navigation: the map is destroyed here but
    // state survives, so `ready` must reset or the next map's load won't re-sync its sources, and the
    // next map starts from this camera so it still matches the preserved search and selection.
    // A color scheme change rebuilds the map the same way.
    return () => {
      cancelled = true;
      if (map) {
        cameraRef.current = {
          center: map.getCenter(),
          zoom: map.getZoom(),
          bearing: map.getBearing(),
          pitch: map.getPitch(),
          padding: map.getPadding(),
        };
      }
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, [dark]);

  useEffect(() => {
    if (!ready) return;
    (mapRef.current?.getSource("data-centers") as GeoJSONSource | undefined)?.setData(
      dataCenterFeatures(dataCenters, selectedId),
    );
  }, [ready, dataCenters, selectedId]);

  useEffect(() => {
    if (!ready) return;
    (mapRef.current?.getSource("parcels") as GeoJSONSource | undefined)?.setData(parcelFeatures(parcels));
  }, [ready, parcels]);

  useEffect(() => {
    if (!ready) return;
    mapRef.current?.setFilter("parcels", ["in", ["get", "band"], ["literal", [...visibleBands]]]);
  }, [ready, visibleBands]);

  useEffect(() => {
    if (!ready) return;
    (mapRef.current?.getSource("home") as GeoJSONSource | undefined)?.setData(homeFeatures(home, nearestSite));
  }, [ready, home, nearestSite]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (!showStreams) {
      popupRef.current?.remove();
      if (map.getLayer("streams")) map.setLayoutProperty("streams", "visibility", "none");
      return;
    }
    let cancelled = false;
    loadStreams()
      .then((streams) => {
        if (cancelled || map !== mapRef.current) return;
        streamsRef.current = streams;
        if (!map.getSource("streams")) {
          map.addSource("streams", { type: "geojson", data: streams, attribution: "Impaired streams: EPA ATTAINS" });
          map.addLayer(
            {
              id: "streams",
              type: "line",
              source: "streams",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": dark ? STREAM_COLORS.dark : STREAM_COLORS.light,
                "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.5, 14, 4],
              },
            },
            "parcels",
          );
          map.on("mouseenter", "streams", () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", "streams", () => (map.getCanvas().style.cursor = ""));
        }
        map.setLayoutProperty("streams", "visibility", "visible");
      })
      .catch(() => {
        if (!cancelled) onStreamsError();
      });
    return () => {
      cancelled = true;
    };
  }, [ready, showStreams, dark, onStreamsError]);

  useEffect(() => {
    if (!ready || !focus) return;
    // The sheet often expands right after a new focus; re-aim once its height settles,
    // but leave the map alone when the user resizes the sheet later.
    if (Date.now() - focus.key > FOCUS_SETTLE_MS) return;
    const map = mapRef.current;
    if (!map) return;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    map.fitBounds(boundsOf(focus.points), {
      padding: fitPadding({ desktop: window.matchMedia("(min-width: 768px)").matches, width, height, bottomInset }),
      maxZoom: focus.maxZoom,
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 800,
    });
  }, [ready, focus, bottomInset]);

  return <div ref={container} className="h-full w-full" aria-label="Map of data centers" role="region" />;
}
