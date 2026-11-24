"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  JumpToOptions,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  Popup as MapLibrePopup,
  PointLike,
} from "maplibre-gl";
import {
  COVERAGE_BOUNDS,
  DISTANCE_BAND_COLORS,
  PIN_COLOR,
  STATUS_LABELS,
  type DataCenter,
} from "@/lib/domain";
import { PARCELS_ENABLED } from "@/lib/features";
import { boundsOf, fitPadding, type Covered } from "@/lib/camera";
import type { StreamProperties } from "@/lib/environment";
import { milesToLines } from "@/lib/geo";
import type { BandedParcel } from "@/lib/parcel-bands";
import type { StreamAssessment, StreamAssessments } from "@/lib/stream-assessments";
import StreamDetail from "./StreamDetail";
import { streamPopupContent } from "./stream-popup";

const LIGHT_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const DARK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
// Half the width of the tap box around a touch.
const TAP_SLOP_PX = 22;
const FOCUS_SETTLE_MS = 1500;
// Time to move the pointer from a pin onto its preview before the preview closes.
const HOVER_GRACE_MS = 250;
const PIN = ".dc-pin";
const PREVIEW = ".dc-preview";
const POPUP_HALF_WIDTH = 160;
const STREAMS_URL = "/data/impaired-streams.geojson";
const ASSESSMENTS_URL = "/data/stream-assessments.json";
export const STREAM_COLORS = { light: "#0d9488", dark: "#2dd4bf" };
// Pins are drawn this many pixels across at full size, and shrink to PIN_MIN_SCALE when zoomed out.
const PIN_PX = 22;
const PIN_MIN_SCALE = 0.7;
const pinScale = ["interpolate", ["linear"], ["zoom"], 8, PIN_MIN_SCALE, 14, 1] as unknown as ExpressionSpecification;
// The pin's white halo, in pixels from its center, at each end of that zoom range.
const HALO_MIN = PIN_PX * 0.45 * PIN_MIN_SCALE;
const HALO_MAX = PIN_PX * 0.45;

/** The one pin every data center uses: a solid disc on a white halo, as an image at the screen's pixel density so the map draws it crisp. */
async function loadPinImage(): Promise<{ image: HTMLImageElement; pixelRatio: number }> {
  const pixelRatio = Math.max(1, window.devicePixelRatio);
  const size = Math.round(PIN_PX * pixelRatio);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#fff"/><circle cx="10" cy="10" r="7" fill="${PIN_COLOR}"/></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  return { image, pixelRatio };
}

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

let assessmentsRequest: Promise<StreamAssessments | null> | null = null;

/** The newest assessment of each stream. The popup falls back to the map service's data without it, so a failure is not an error. */
function loadAssessments(): Promise<StreamAssessments | null> {
  assessmentsRequest ??= fetch(ASSESSMENTS_URL)
    .then((res) => (res.ok ? (res.json() as Promise<StreamAssessments>) : null))
    .catch(() => null);
  return assessmentsRequest;
}

type StreamOpen = { props: StreamProperties; miles: number | null; assessment: StreamAssessment; org: string; asOf: string };

type LatLon = { lat: number; lon: number };
/** Points to frame together, zooming in no further than `maxZoom`. */
export type MapFocus = { points: LatLon[]; maxZoom: number; key: number };

type Props = {
  dataCenters: DataCenter[];
  selectedId: string | null;
  /** Clicking a single-site pin, or pressing Enter on it, opens that site. */
  onOpen: (id: string) => void;
  /** The card shown over a hovered, focused or tapped pin; several sites can share one point. */
  renderPreview: (sites: DataCenter[]) => ReactNode;
  focus: MapFocus | null;
  covered: Covered;
  home: LatLon | null;
  nearestSite: LatLon | null;
  parcels: BandedParcel[];
  visibleBands: readonly number[];
  showStreams: boolean;
  onStreamsError: () => void;
};

/** One pin per map point, so sites that share a point stay reachable. */
function groupByPoint(dcs: DataCenter[]): DataCenter[][] {
  const groups = new Map<string, DataCenter[]>();
  for (const d of dcs) {
    const key = `${d.lon},${d.lat}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.values()];
}

function pinLabel(sites: DataCenter[]): string {
  if (sites.length > 1) return `${sites.length} data centers: ${sites.map((s) => s.name).join(", ")}`;
  return `${sites[0].name}, ${STATUS_LABELS[sites[0].status]}`;
}

function dataCenterFeatures(dcs: DataCenter[], selectedId: string | null): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: dcs.map((d) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [d.lon, d.lat] },
      properties: {
        id: d.id,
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

// The theme script and toggle keep the "dark" class on <html> in step with the saved choice and the OS.
function subscribeToColorScheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/** Moves the map so an open popup sits clear of the floating UI. */
function panIntoFrame(map: MapLibreMap, popup: MapLibrePopup, covered: Covered) {
  const origin = map.getContainer().getBoundingClientRect();
  const frame = fitPadding({ width: origin.width, height: origin.height, covered });
  const box = popup.getElement().getBoundingClientRect();
  const overflow = (start: number, end: number, min: number, max: number) =>
    start < min ? start - min : end > max ? Math.min(end - max, start - min) : 0;
  const dx = overflow(box.left - origin.left, box.right - origin.left, frame.left, origin.width - frame.right);
  const dy = overflow(box.top - origin.top, box.bottom - origin.top, frame.top, origin.height - frame.bottom);
  if (dx || dy) map.panBy([dx, dy], { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300 });
}

/** Opens a popup above or below `lngLat`, whichever side of the visible map has more room, and away from its side edges. */
function openPopup(map: MapLibreMap, popup: MapLibrePopup, lngLat: [number, number], covered: Covered) {
  const { width, height } = map.getContainer().getBoundingClientRect();
  const frame = fitPadding({ width, height, covered });
  const { x, y } = map.project(lngLat);
  const vertical = y - frame.top > height - frame.bottom - y ? "bottom" : "top";
  const side = x < frame.left + POPUP_HALF_WIDTH ? "-left" : x > width - frame.right - POPUP_HALF_WIDTH ? "-right" : "";
  // Too narrow to sit beside the point, as on phones: center it and let panIntoFrame do the rest.
  const fits = width - frame.left - frame.right > POPUP_HALF_WIDTH * 2;
  popup.options.anchor = `${vertical}${fits ? side : ""}` as typeof popup.options.anchor;
  popup.setLngLat(lngLat).addTo(map);
}

type Preview = { key: string; sites: DataCenter[]; pan: boolean };

export default function MapView({
  dataCenters,
  selectedId,
  onOpen,
  renderPreview,
  focus,
  covered,
  home,
  nearestSite,
  parcels,
  visibleBands,
  showStreams,
  onStreamsError,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const cameraRef = useRef<JumpToOptions | null>(null);
  const onOpenRef = useRef(onOpen);
  const homeRef = useRef(home);
  const coveredRef = useRef(covered);
  const streamsRef = useRef<Streams | null>(null);
  const assessmentsRef = useRef<StreamAssessments | null>(null);
  const [streamDetail, setStreamDetail] = useState<StreamOpen | null>(null);
  const popupRef = useRef<MapLibrePopup | null>(null);
  const pinsRef = useRef(new Map<string, DataCenter[]>());
  const focusPreviewRef = useRef(false);
  const previewKeyRef = useRef("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewNode] = useState(() => document.createElement("div"));
  const [ready, setReady] = useState(false);
  const dark = useSyncExternalStore(subscribeToColorScheme, () => document.documentElement.classList.contains("dark"), () => false);
  // Open details replace the preview, and a filter change can remove the previewed pin.
  const shownPreview = preview && !selectedId && dataCenters.some((d) => d.id === preview.sites[0].id) ? preview : null;

  useEffect(() => {
    onOpenRef.current = onOpen;
    homeRef.current = home;
    coveredRef.current = covered;
  }, [onOpen, home, covered]);

  // Pins are buttons, so hover, focus, tap and Enter all work on them; one set of listeners serves every pin and the preview.
  useEffect(() => {
    const root = container.current!;
    let timer = 0;
    let pointerType = "mouse";
    const pinOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>(PIN) : null);
    const inPreview = (t: EventTarget | null) => t instanceof Element && t.closest(PREVIEW) !== null;
    const show = (pin: HTMLElement, pan: boolean) => {
      clearTimeout(timer);
      const key = pin.dataset.pin!;
      setPreview((p) => (p?.key === key ? p : { key, sites: pinsRef.current.get(key)!, pan }));
    };
    const hide = (delay = 0) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => setPreview(null), delay);
    };
    const nearestPin = (x: number, y: number) =>
      [...root.querySelectorAll<HTMLElement>(PIN)]
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { el, d: (r.left + r.width / 2 - x) ** 2 + (r.top + r.height / 2 - y) ** 2 };
        })
        .sort((a, b) => a.d - b.d)[0]?.el;

    const onPointerDown = (e: PointerEvent) => (pointerType = e.pointerType);
    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const pin = pinOf(e.target);
      if (pin) show(pin, false);
      else if (inPreview(e.target)) clearTimeout(timer);
    };
    const onPointerOut = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const leaving = pinOf(e.target) || inPreview(e.target);
      const entering = pinOf(e.relatedTarget) || inPreview(e.relatedTarget);
      if (leaving && !entering) hide(HOVER_GRACE_MS);
    };
    const onFocusIn = (e: FocusEvent) => {
      const pin = pinOf(e.target);
      if (pin) show(pin, true);
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!pinOf(e.relatedTarget) && !inPreview(e.relatedTarget)) hide();
    };
    const onClick = (e: MouseEvent) => {
      const target = pinOf(e.target);
      if (!target) return;
      const keyboard = e.detail === 0;
      // Touch targets overlap where pins crowd together, so a tap picks the pin closest to the finger.
      const pin = keyboard || pointerType === "mouse" ? target : (nearestPin(e.clientX, e.clientY) ?? target);
      const sites = pinsRef.current.get(pin.dataset.pin!)!;
      if ((keyboard || pointerType === "mouse") && sites.length === 1) return onOpenRef.current(sites[0].id);
      show(pin, true);
      if (!keyboard) return;
      // Focusing the pin already opened its preview, so move into it now; otherwise once it opens.
      const readMore = root.querySelector<HTMLElement>(`${PREVIEW} button`);
      if (readMore && previewKeyRef.current === pin.dataset.pin) readMore.focus();
      else focusPreviewRef.current = true;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !(pinOf(e.target) || inPreview(e.target))) return;
      if (inPreview(e.target)) root.querySelector<HTMLElement>(`[data-pin="${CSS.escape(previewKeyRef.current)}"]`)?.focus();
      hide();
    };
    // Focusing a pin past the edge scrolls the clipped map container, which would shift every pin off its dot.
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement;
      t.scrollTop = 0;
      t.scrollLeft = 0;
    };
    root.addEventListener("scroll", onScroll, true);
    root.addEventListener("pointerdown", onPointerDown, true);
    root.addEventListener("pointerover", onPointerOver);
    root.addEventListener("pointerout", onPointerOut);
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("scroll", onScroll, true);
      root.removeEventListener("pointerdown", onPointerDown, true);
      root.removeEventListener("pointerover", onPointerOver);
      root.removeEventListener("pointerout", onPointerOut);
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    Promise.all([import("maplibre-gl"), loadPinImage()]).then(([lib, pin]) => {
      const { AttributionControl, Map, NavigationControl, Popup, setWorkerUrl } = lib;
      if (cancelled || !container.current) return;
      libRef.current = lib;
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
      // On phones the credit shares the corner with the legend, so it starts collapsed.
      const narrow = !window.matchMedia("(min-width: 768px)").matches;
      map.addControl(new AttributionControl({ compact: true }), "bottom-right");
      map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");

      map.on("load", () => {
        if (!map) return;
        if (narrow) map.getContainer().querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
        if (PARCELS_ENABLED) {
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
        }
        map.addImage("pin", pin.image, { pixelRatio: pin.pixelRatio });
        map.addSource("data-centers", { type: "geojson", data: dataCenterFeatures([], null) });
        // Under the pins: a solid blue ring around the open site.
        const selected = ["get", "selected"] as unknown as ExpressionSpecification;
        const highlight = dark ? "#60a5fa" : "#2563eb";
        map.addLayer({
          id: "data-center-rings",
          type: "circle",
          source: "data-centers",
          filter: selected,
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, HALO_MIN + 3.5, 14, HALO_MAX + 3.5],
            "circle-color": highlight,
          },
        });
        map.addLayer({
          id: "data-centers",
          type: "symbol",
          source: "data-centers",
          layout: {
            "icon-image": "pin",
            "icon-size": pinScale,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "symbol-sort-key": ["case", selected, 1, 0],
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
          "data-center-rings",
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
          if ((e.originalEvent.target as Element).closest(`${PIN}, ${PREVIEW}`)) return;
          setPreview(null);
          popupRef.current?.remove();
          const { x, y } = e.point;
          const tapBox: [PointLike, PointLike] = [
            [x - TAP_SLOP_PX, y - TAP_SLOP_PX],
            [x + TAP_SLOP_PX, y + TAP_SLOP_PX],
          ];
          const visible = map!.getLayer("streams") && map!.getLayoutProperty("streams", "visibility") !== "none";
          const [stream] = visible ? map!.queryRenderedFeatures(tapBox, { layers: ["streams"] }) : [];
          if (!stream) return;
          const props = stream.properties as StreamProperties;
          const line = streamsRef.current?.features.find((f) => f.properties.id === props.id);
          const h = homeRef.current;
          const miles = h && line ? milesToLines(h.lat, h.lon, line.geometry.coordinates) : null;
          const all = assessmentsRef.current;
          const assessment = all?.units[props.id] ?? null;
          const popup = new Popup({ maxWidth: "280px" }).setDOMContent(
            streamPopupContent(
              props,
              miles,
              assessment,
              () => all && assessment && setStreamDetail({ props, miles, assessment, org: all.org, asOf: all.asOf }),
            ),
          );
          openPopup(map!, popup, [e.lngLat.lng, e.lngLat.lat], coveredRef.current);
          popupRef.current = popup;
          panIntoFrame(map!, popup, coveredRef.current);
        });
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
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib) return;
    const pins = new Map<string, DataCenter[]>();
    const markers: MapLibreMarker[] = groupByPoint(dataCenters).map((sites) => {
      const key = sites.map((s) => s.id).join(" ");
      pins.set(key, sites);
      const el = document.createElement("button");
      el.type = "button";
      el.className = "dc-pin";
      el.dataset.pin = key;
      el.setAttribute("aria-label", pinLabel(sites));
      return new lib.Marker({ element: el }).setLngLat([sites[0].lon, sites[0].lat]).addTo(map);
    });
    pinsRef.current = pins;
    return () => markers.forEach((m) => m.remove());
  }, [ready, dataCenters]);

  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || !shownPreview) return;
    const [site] = shownPreview.sites;
    previewKeyRef.current = shownPreview.key;
    const popup = new lib.Popup({
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      offset: 14,
      maxWidth: "300px",
      className: "dc-preview",
    }).setDOMContent(previewNode);
    openPopup(map, popup, [site.lon, site.lat], coveredRef.current);
    if (shownPreview.pan) panIntoFrame(map, popup, coveredRef.current);
    if (focusPreviewRef.current) previewNode.querySelector("button")?.focus();
    focusPreviewRef.current = false;
    return () => {
      popup.remove();
    };
  }, [ready, shownPreview, previewNode]);

  useEffect(() => {
    if (!ready || !PARCELS_ENABLED) return;
    (mapRef.current?.getSource("parcels") as GeoJSONSource | undefined)?.setData(parcelFeatures(parcels));
  }, [ready, parcels]);

  useEffect(() => {
    if (!ready || !PARCELS_ENABLED) return;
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
    loadAssessments().then((a) => (assessmentsRef.current = a));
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
            PARCELS_ENABLED ? "parcels" : "data-center-rings",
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
    // The answer card appears right after a new focus; re-aim once the floating UI settles,
    // but leave the map alone when it changes size later.
    if (Date.now() - focus.key > FOCUS_SETTLE_MS) return;
    const map = mapRef.current;
    if (!map) return;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    map.fitBounds(boundsOf(focus.points), {
      padding: fitPadding({ width, height, covered }),
      maxZoom: focus.maxZoom,
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 800,
    });
  }, [ready, focus, covered]);

  return (
    <>
      <div ref={container} className="h-full w-full" aria-label="Map of data centers" role="region" />
      {shownPreview && createPortal(renderPreview(shownPreview.sites), previewNode)}
      {streamDetail && (
        <StreamDetail
          id={streamDetail.props.id}
          name={streamDetail.props.name}
          org={streamDetail.org}
          asOf={streamDetail.asOf}
          assessment={streamDetail.assessment}
          milesFromHome={streamDetail.miles}
          onClose={() => setStreamDetail(null)}
        />
      )}
    </>
  );
}
