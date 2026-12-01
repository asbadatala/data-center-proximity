"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import type {
  GeoJSONSource,
  JumpToOptions,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  Popup as MapLibrePopup,
} from "maplibre-gl";
import { STATUS_LABELS, type SitePin } from "@/lib/domain";
import { boundsOf, fitPadding, initialCamera, insetShift, previewCovered, previewMaxHeight, MAX_BOUNDS, US_BOUNDS, type Covered } from "@/lib/camera";
import { DEFAULT_CONTEXT_STATE, readContextState, subscribeContextState } from "@/lib/context-state";
import { SATELLITE_ATTRIBUTION, SATELLITE_TILES, type MapBasemap } from "@/lib/map-layers";
import { applyStreamResult, beginStreamPopup, type StreamClick, type StreamPopupModel } from "@/lib/stream-popup-state";
import { fetchWaterbody } from "@/lib/waterbody-client";
import { addDataCenterLayers, LAYERS, pinHit, pinRadiusPaint, renderedPins, ringFilter, SOURCE, siteFeatures } from "./data-center-layers";
import { PopupFrame, popupCard, popupMeta, popupTitle } from "./MapPopup";
import StreamDetail from "./StreamDetail";
import StreamPopup from "./StreamPopup";
import { CONTEXT_CREDITS, classMeaning } from "@/lib/context-layers";
import MapLegend from "./MapLegend";
import { addPolygonLayer, addTransmissionLayer, contextHit, type ContextHit } from "./map/context-layers";
import { registerStreamsLayer, type StreamOpen } from "./map/streams-layer";
import { bindTooltip, type TooltipSide } from "./Tooltip";

const LIGHT_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const DARK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const SATELLITE_STYLE = {
  version: 8 as const,
  sources: {
    satellite: {
      type: "raster" as const,
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: SATELLITE_ATTRIBUTION,
    },
  },
  layers: [{ id: "satellite", type: "raster" as const, source: "satellite" }],
};
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";

const CONTROL_TIPS: { selector: string; label: string; side: TooltipSide }[] = [
  { selector: ".maplibregl-ctrl-zoom-in", label: "Zoom in", side: "left" },
  { selector: ".maplibregl-ctrl-zoom-out", label: "Zoom out", side: "left" },
];

/** Tooltips for the map library's own icon buttons, including ones it adds later (a popup's close). */
function bindControlTips(root: HTMLElement) {
  const cleanups: (() => void)[] = [];
  const seen = new WeakSet<HTMLButtonElement>();
  const scan = () => {
    for (const { selector, label, side } of CONTROL_TIPS) {
      root.querySelectorAll<HTMLButtonElement>(selector).forEach((button) => {
        if (seen.has(button)) return;
        seen.add(button);
        cleanups.push(bindTooltip(button, label, side));
      });
    }
  };
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(root, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    for (const cleanup of cleanups) cleanup();
  };
}
// Past this many on-screen points, dots stay on the canvas and taps use a padding box. A button per site would cover the country.
const BUTTON_CAP = 80;
const FOCUS_SETTLE_MS = 1500;
// Time to move the pointer from a pin onto its preview before the preview closes.
const HOVER_GRACE_MS = 250;
const PIN = ".dc-pin";
const PREVIEW = ".dc-preview";
const POPUP_HALF_WIDTH = 160;
// The address card is a top sheet below this width (Tailwind's `md`), and a second card won't fit beside it.
const NARROW_MAP = "(max-width: 767px)";
const VIEWPORT_PAD = 8;
// Covers hide the edge shadows until the list actually scrolls. Colors match the popup surface.
const PREVIEW_SCROLL = `
.dc-preview [data-testid="pin-preview"] {
  background-color: #fff8f1;
  background-image:
    linear-gradient(#fff8f1 30%, rgba(255, 248, 241, 0)),
    linear-gradient(rgba(255, 248, 241, 0), #fff8f1 70%),
    radial-gradient(farthest-side at 50% 0, rgba(28, 22, 18, 0.22), transparent),
    radial-gradient(farthest-side at 50% 100%, rgba(28, 22, 18, 0.22), transparent);
  background-position: center top, center bottom, center top, center bottom;
  background-repeat: no-repeat;
  background-size: 100% 24px, 100% 24px, 100% 12px, 100% 12px;
  background-attachment: local, local, scroll, scroll;
}
html.dark .dc-preview [data-testid="pin-preview"] {
  background-color: #1c1612;
  background-image:
    linear-gradient(#1c1612 30%, rgba(28, 22, 18, 0)),
    linear-gradient(rgba(28, 22, 18, 0), #1c1612 70%),
    radial-gradient(farthest-side at 50% 0, rgba(0, 0, 0, 0.55), transparent),
    radial-gradient(farthest-side at 50% 100%, rgba(0, 0, 0, 0.55), transparent);
}
`;

type LatLon = { lat: number; lon: number };
/** Points to frame together, zooming in no further than `maxZoom`. */
export type MapFocus = { points: LatLon[]; maxZoom: number; key: number };

type Props = {
  dataCenters: SitePin[];
  selectedId: string | null;
  /** Clicking a single-site pin, or pressing Enter on it, opens that site. */
  onOpen: (id: string) => void;
  /** The card shown over a hovered, focused or tapped pin; several sites can share one point. */
  renderPreview: (sites: SitePin[]) => ReactNode;
  focus: MapFocus | null;
  covered: Covered;
  home: LatLon | null;
  nearestSite: LatLon | null;
  basemap: MapBasemap;
  showSites: boolean;
  showStreams: boolean;
  /** The map's center, so address suggestions prefer places on screen. */
  onCenter?: (center: { lat: number; lon: number }) => void;
  /** The zoom after each move, so the Layers panel can say when streams need a closer view. */
  onZoom?: (zoom: number) => void;
};

function pinLabel(sites: SitePin[]): string {
  if (sites.length > 1) return `${sites.length} data centers: ${sites.map((s) => s.name).join(", ")}`;
  return `${sites[0].name}, ${STATUS_LABELS[sites[0].status]}`;
}

const HOME_PIN = "home-pin";
const HOME_PIN_RATIO = 2;

/**
 * A teardrop map pin with a white ring and a white center, drawn at twice its size for sharp edges. 24 by 32 points:
 * the bottom middle is the tip, which the layer anchors on the searched point.
 */
function homePinImage(fill: string): ImageData {
  const w = 24 * HOME_PIN_RATIO;
  const h = 32 * HOME_PIN_RATIO;
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.scale(HOME_PIN_RATIO, HOME_PIN_RATIO);
  const pin = () => {
    ctx.beginPath();
    ctx.moveTo(12, 31);
    ctx.bezierCurveTo(12, 31, 2, 19.5, 2, 12);
    ctx.arc(12, 12, 10, Math.PI, 0);
    ctx.bezierCurveTo(22, 19.5, 12, 31, 12, 31);
    ctx.closePath();
  };
  ctx.shadowColor = "rgba(0,0,0,0.3)";
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 0.5;
  pin();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.save();
  ctx.translate(12, 12);
  ctx.scale(0.84, 0.84);
  ctx.translate(-12, -12.6);
  pin();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(12, 11.5, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  return ctx.getImageData(0, 0, w, h);
}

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

// The theme script and toggle keep the "dark" class on <html>. Nothing saved stays light.
function subscribeToColorScheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function narrowMap(): boolean {
  return window.matchMedia(NARROW_MAP).matches;
}

/** The clearance a pin preview uses, so a phone popup stays above the layers button and zoom. */
function previewClearance(covered: Covered): Covered {
  return previewCovered(covered, narrowMap());
}

/** Moves the map so an open popup sits clear of the floating UI. True when the map actually moves. */
function panIntoFrame(map: MapLibreMap, popup: MapLibrePopup, covered: Covered) {
  const origin = map.getContainer().getBoundingClientRect();
  const frame = fitPadding({ width: origin.width, height: origin.height, covered });
  const box = popup.getElement().getBoundingClientRect();
  const overflow = (start: number, end: number, min: number, max: number) =>
    start < min ? start - min : end > max ? Math.min(end - max, start - min) : 0;
  const dx = overflow(box.left - origin.left, box.right - origin.left, frame.left, origin.width - frame.right);
  const dy = overflow(box.top - origin.top, box.bottom - origin.top, frame.top, origin.height - frame.bottom);
  if (!dx && !dy) return false;
  map.panBy([dx, dy], { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300 });
  return true;
}

/** Shifts a popup that still hangs off the viewport after its anchor flip. Adds to any shift already applied. */
function clampPopup(popup: MapLibrePopup) {
  const el = popup.getElement();
  if (!el) return;
  const box = el.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return;
  const shift = insetShift(box, {
    left: VIEWPORT_PAD,
    top: VIEWPORT_PAD,
    right: window.innerWidth - VIEWPORT_PAD,
    bottom: window.innerHeight - VIEWPORT_PAD,
  });
  if (!shift.x && !shift.y) return;
  const [px = 0, py = 0] = el.style.translate.split(" ").map((part) => parseFloat(part) || 0);
  el.style.translate = `${px + shift.x}px ${py + shift.y}px`;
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

type Preview = { key: string; sites: SitePin[]; pan: boolean };

export default function MapView({
  dataCenters,
  selectedId,
  onOpen,
  renderPreview,
  focus,
  covered,
  home,
  nearestSite,
  basemap,
  showSites,
  showStreams,
  onCenter,
  onZoom,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const cameraRef = useRef<JumpToOptions | null>(null);
  const onOpenRef = useRef(onOpen);
  const onCenterRef = useRef(onCenter);
  const onZoomRef = useRef(onZoom);
  const homeRef = useRef(home);
  const coveredRef = useRef(covered);
  const [streamDetail, setStreamDetail] = useState<StreamOpen | null>(null);
  const [contextPopup, setContextPopup] = useState<ContextHit | null>(null);
  // Saved apart from the other layers so the first page load never reads it; this chunk loads after the page.
  const { area, transmission: showTransmission } = useSyncExternalStore(subscribeContextState, readContextState, () => DEFAULT_CONTEXT_STATE);
  const [contextNode] = useState(() => document.createElement("div"));
  const streamClaimedRef = useRef(false);
  const [streamPopup, setStreamPopup] = useState<StreamPopupModel | null>(null);
  const streamToken = useRef(0);
  const [streamNode] = useState(() => document.createElement("div"));
  const onStreamRef = useRef<(click: StreamClick | null) => void>(() => {});
  const onStreamHoverRef = useRef<(hover: StreamClick | null) => void>(() => {});
  // Called when the stream's Details close: with a mouse the popup goes back to a hover preview.
  const onStreamDetailClosedRef = useRef<() => void>(() => {});
  // True while the mouse owns the stream popup: it closes when the mouse leaves the line and the popup, like a pin's
  // preview, and opening it doesn't pan. A tap, or Details, keeps it until it's closed.
  const streamHoverRef = useRef(false);
  // A device that hovers. There a click previews like a hover; on touch a tap pins the popup open.
  const canHover = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const streamMapPopup = useRef<MapLibrePopup | null>(null);
  const pinsRef = useRef(new Map<string, SitePin[]>());
  const byIdRef = useRef(new Map<string, SitePin>());
  const markersRef = useRef(new Map<string, MapLibreMarker>());
  const focusPreviewRef = useRef(false);
  const userMovedRef = useRef(false);
  // True while the opening-frame effect moves the map, so that jump does not count as the reader panning.
  const framingRef = useRef(false);
  const fittedFocusRef = useRef<number | null>(null);
  const previewKeyRef = useRef("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewNode] = useState(() => document.createElement("div"));
  const [ready, setReady] = useState(false);
  const [sitesShown, setSitesShown] = useState(showSites);
  if (sitesShown !== showSites) {
    setSitesShown(showSites);
    if (!showSites) setPreview(null);
  }
  const dark = useSyncExternalStore(subscribeToColorScheme, () => document.documentElement.classList.contains("dark"), () => false);
  // Open details replace the preview, and a filter change can remove the previewed pin.
  const shownPreview = showSites && preview && !selectedId && dataCenters.some((d) => d.id === preview.sites[0].id) ? preview : null;

  useEffect(() => {
    onOpenRef.current = onOpen;
    onCenterRef.current = onCenter;
    onZoomRef.current = onZoom;
    homeRef.current = home;
    coveredRef.current = covered;
  }, [onOpen, onCenter, onZoom, home, covered]);

  // The open popup, read by the hover handlers. They decide outside setState, because React may run an updater twice.
  const streamPopupRef = useRef<StreamPopupModel | null>(null);
  useEffect(() => {
    streamPopupRef.current = streamPopup;
  }, [streamPopup]);

  useEffect(() => {
    const root = container.current!;
    let hideTimer = 0;
    const cancelHide = () => clearTimeout(hideTimer);
    const hideSoon = () => {
      clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        if (streamHoverRef.current) setStreamPopup(null);
      }, HOVER_GRACE_MS);
    };
    const open = (click: StreamClick) => {
      const current = streamPopupRef.current;
      // The same stream stays as it is, so a hover then a click doesn't reload the card. A failed one retries.
      if (current?.click.props.id === click.props.id && current.phase !== "error") return;
      const next = beginStreamPopup(current, click, streamToken.current);
      streamToken.current = next.token;
      streamPopupRef.current = next;
      setStreamPopup(next);
    };
    onStreamRef.current = (click) => {
      cancelHide();
      // With a mouse, a click is the same preview as hovering: it goes when the mouse moves away, as a pin's does.
      streamHoverRef.current = click !== null && canHover();
      if (!click) {
        streamPopupRef.current = null;
        setStreamPopup(null);
        return;
      }
      open(click);
    };
    // Hover previews a stream the way it previews a pin. A popup opened by a click stays until it's closed.
    onStreamHoverRef.current = (hover) => {
      const current = streamPopupRef.current;
      if (current && !streamHoverRef.current) return;
      if (!hover) {
        if (current) hideSoon();
        return;
      }
      cancelHide();
      streamHoverRef.current = true;
      open(hover);
    };
    // The whole popup, padding included, counts as still pointing at the stream.
    const inPopup = (t: EventTarget | null) =>
      t instanceof Element && streamNode.isConnected && (t.closest(".maplibregl-popup")?.contains(streamNode) ?? false);
    // Details kept the popup open so focus could come back to it. Once they close, a mouse reader gets the preview
    // back: it stays while the pointer is on it or the line, and goes when the pointer is elsewhere, as before Details.
    onStreamDetailClosedRef.current = () => {
      if (!streamPopupRef.current || !canHover()) return;
      streamHoverRef.current = true;
      requestAnimationFrame(() => {
        if (!streamHoverRef.current) return;
        const pointed = root.querySelectorAll(":hover");
        const over = pointed.length ? pointed[pointed.length - 1] : null;
        if (!inPopup(over)) hideSoon();
      });
    };
    const onOver = (e: PointerEvent) => {
      if (inPopup(e.target)) cancelHide();
    };
    const onOut = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !streamHoverRef.current) return;
      // Back onto the line, the map's own hover takes over and keeps the popup.
      if (inPopup(e.target) && !inPopup(e.relatedTarget)) hideSoon();
    };
    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointerout", onOut);
    return () => {
      clearTimeout(hideTimer);
      root.removeEventListener("pointerover", onOver);
      root.removeEventListener("pointerout", onOut);
    };
  }, [streamNode]);

  // The lookup starts after the loading card is on screen. A newer tap, or a closed popup, drops the answer.
  useEffect(() => {
    if (!streamPopup || streamPopup.phase !== "loading") return;
    const token = streamPopup.token;
    const { org, id } = streamPopup.click.props;
    let cancel = false;
    fetchWaterbody(org, id).then(
      (found) => {
        if (!cancel) setStreamPopup((current) => applyStreamResult(current, token, { ok: true, found }));
      },
      () => {
        if (!cancel) setStreamPopup((current) => applyStreamResult(current, token, { ok: false }));
      },
    );
    return () => {
      cancel = true;
    };
  }, [streamPopup]);

  // Pins are buttons, so hover, focus, tap and Enter all work on them; one set of listeners serves every pin and the preview.
  useEffect(() => {
    const root = container.current!;
    let timer = 0;
    let pointerType = "mouse";
    const pinOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>(PIN) : null);
    const inPreview = (t: EventTarget | null) => t instanceof Element && t.closest(PREVIEW) !== null;
    // On a phone the address card already shows the nearest site, so a second card would cover it or fall off the screen.
    const addressCardCovers = (pin: HTMLElement) =>
      homeRef.current !== null && window.matchMedia(NARROW_MAP).matches && pinsRef.current.get(pin.dataset.pin!)?.length === 1;
    const show = (pin: HTMLElement, pan: boolean) => {
      if (addressCardCovers(pin)) return;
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
      // A click or tap shows the preview. Enter on a lone pin opens its details; a shared point lists every site first.
      // A phone with the address card open skips the preview and opens the sheet, so the two cards never stack.
      if ((keyboard || addressCardCovers(pin)) && sites.length === 1) return onOpenRef.current(sites[0].id);
      show(pin, true);
      if (!keyboard) return;
      // Focusing the pin already opened its preview, so move into it now; otherwise once it opens.
      const details = root.querySelector<HTMLElement>(`${PREVIEW} [data-testid="pin-preview"] button`);
      if (details && previewKeyRef.current === pin.dataset.pin) details.focus();
      else focusPreviewRef.current = true;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !(pinOf(e.target) || inPreview(e.target))) return;
      if (inPreview(e.target)) root.querySelector<HTMLElement>(`[data-pin="${CSS.escape(previewKeyRef.current)}"]`)?.focus();
      hide();
    };
    // Focusing a pin past the edge scrolls the clipped map container, which would shift every pin off its dot.
    // The site list inside a preview is a scroller too, and has to keep its position.
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t.closest(PREVIEW)) return;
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
    let unbindTips = () => {};
    const markers = markersRef.current;
    import("maplibre-gl").then((lib) => {
      const { Map, NavigationControl, setWorkerUrl } = lib;
      if (cancelled || !container.current) return;
      libRef.current = lib;
      setWorkerUrl(WORKER_URL);
      const box = container.current.getBoundingClientRect();
      // A phone fitted to the lower 48's width shows half the hemisphere. Frame the latitude instead.
      const opening = narrowMap() ? initialCamera({ width: box.width, height: box.height, covered: coveredRef.current }) : null;
      map = new Map({
        container: container.current,
        style: basemap === "satellite" ? SATELLITE_STYLE : dark ? DARK_STYLE_URL : LIGHT_STYLE_URL,
        ...(opening ? { center: opening.center, zoom: opening.zoom } : { bounds: US_BOUNDS }),
        maxBounds: MAX_BOUNDS,
        attributionControl: false,
      });
      map.on("movestart", () => {
        if (!framingRef.current) userMovedRef.current = true;
      });
      if (cameraRef.current) map.jumpTo(cameraRef.current);
      mapRef.current = map;
      // The e2e tests read the camera through this to check what a search frames.
      Object.assign(container.current, { maplibreMap: map });
      map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
      unbindTips = bindControlTips(container.current);
      const publishCenter = () => {
        if (!map) return;
        const c = map.getCenter();
        onCenterRef.current?.({ lat: c.lat, lon: c.lng });
        onZoomRef.current?.(map.getZoom());
      };
      map.on("moveend", publishCenter);

      map.on("load", () => {
        if (!map) return;
        publishCenter();
        addDataCenterLayers(map, basemap === "satellite");
        map.addSource("home", { type: "geojson", data: homeFeatures(null, null) });
        map.addLayer(
          {
            id: "home-line",
            type: "line",
            source: "home",
            filter: ["==", ["geometry-type"], "LineString"],
            paint: { "line-color": dark ? "#3e9a7c" : "#144a3c", "line-width": 2, "line-dasharray": [2, 2] },
          },
          LAYERS.rings,
        );
        // The searched place is a map pin, not a dot, so it can't be mistaken for a data center. Its tip is the point.
        if (!map.hasImage(HOME_PIN)) map.addImage(HOME_PIN, homePinImage(dark ? "#3e9a7c" : "#144a3c"), { pixelRatio: HOME_PIN_RATIO });
        map.addLayer({
          id: "home",
          type: "symbol",
          source: "home",
          filter: ["==", ["geometry-type"], "Point"],
          layout: {
            "icon-image": HOME_PIN,
            "icon-anchor": "bottom",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
        map.on("click", (e) => {
          if ((e.originalEvent.target as Element).closest(`${PIN}, ${PREVIEW}`)) return;
          const hit = pinHit(map!, byIdRef.current, e.point);
          if (hit) {
            // A phone popup is tall. Slide it into the gap under the search card so it does not cover the controls.
            setPreview({ key: hit.key, sites: hit.sites, pan: narrowMap() });
            setContextPopup(null);
            return;
          }
          setPreview(null);
          // Under a pin and a stream, a hazard area or a power line is the last thing a tap opens.
          const claimed = streamClaimedRef.current;
          streamClaimedRef.current = false;
          setContextPopup(claimed ? null : contextHit(map!, e.point, [e.lngLat.lng, e.lngLat.lat]));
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
      markers.forEach((m) => m.remove());
      markers.clear();
      unbindTips();
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, [dark, basemap]);

  // The search bar is measured after the map exists. Reframe until the map is aimed somewhere else.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || focus || cameraRef.current || userMovedRef.current) return;
    if (!narrowMap()) return;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const camera = initialCamera({ width, height, covered });
    if (!camera) return;
    framingRef.current = true;
    map.jumpTo({ center: camera.center, zoom: camera.zoom });
    framingRef.current = false;
  }, [ready, covered, focus]);

  // Buttons go only over the dots in a sparse view, for hover, focus and the keyboard. A country full of dots
  // is tapped through the map's padding box instead, so a phone never builds a button per site.
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib) return;
    byIdRef.current = new Map(dataCenters.map((d) => [d.id, d]));
    (map.getSource(SOURCE) as GeoJSONSource).setData(siteFeatures(dataCenters));
    const visibility = showSites ? "visible" : "none";
    for (const id of [LAYERS.pins, LAYERS.rings]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visibility);
    }
    const sync = () => {
      const pins = renderedPins(map, byIdRef.current);
      const markers = markersRef.current;
      const wanted = new Map<string, () => MapLibreMarker>();
      const groups = new Map<string, SitePin[]>();
      if (showSites && pins.length <= BUTTON_CAP) {
        for (const sites of pins) {
          const key = sites.map((s) => s.id).join(" ");
          groups.set(key, sites);
          wanted.set(key, () => {
            const el = document.createElement("button");
            el.type = "button";
            el.className = "dc-pin";
            el.dataset.pin = key;
            el.setAttribute("aria-label", pinLabel(sites));
            return new lib.Marker({ element: el }).setLngLat([sites[0].lon, sites[0].lat]);
          });
        }
      }
      for (const [key, marker] of markers) {
        if (wanted.has(key)) continue;
        marker.remove();
        markers.delete(key);
      }
      for (const [key, make] of wanted) if (!markers.has(key)) markers.set(key, make().addTo(map));
      pinsRef.current = groups;
    };
    if (!showSites) sync();
    map.on("idle", sync);
    // Liberty keeps loading tiles after the camera stops, so idle can lag a search. The buttons follow the camera,
    // including the frame after it stops, when the dots have been drawn at the new zoom.
    const onMoveEnd = () => {
      sync();
      requestAnimationFrame(sync);
    };
    map.on("moveend", onMoveEnd);
    // A source update can finish after the map has already gone idle, which would leave the new view without buttons.
    const onSource = (e: { dataType?: string; sourceId?: string }) => {
      if (e.dataType === "source" && e.sourceId === SOURCE && map.isSourceLoaded(SOURCE)) sync();
    };
    map.on("data", onSource);
    return () => {
      map.off("idle", sync);
      map.off("moveend", onMoveEnd);
      map.off("data", onSource);
    };
  }, [ready, dataCenters, showSites]);

  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    if (!map) return;
    map.setFilter(LAYERS.rings, ringFilter(selectedId));
    map.setPaintProperty(LAYERS.pins, "circle-radius", pinRadiusPaint(selectedId));
  }, [ready, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || !shownPreview) return;
    const [site] = shownPreview.sites;
    previewKeyRef.current = shownPreview.key;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    // A property on <html>, not on the preview node: that node is React state, and the card reads this.
    document.documentElement.style.setProperty(
      "--dc-preview-max",
      `${previewMaxHeight({ width, height, covered: coveredRef.current, narrow: narrowMap() })}px`,
    );
    const popup = new lib.Popup({
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      offset: 14,
      maxWidth: "300px",
      className: "dc-preview",
    }).setDOMContent(previewNode);
    const clearance = previewClearance(coveredRef.current);
    openPopup(map, popup, [site.lon, site.lat], clearance);
    const clamp = () => clampPopup(popup);
    let frame = 0;
    const onMoveEnd = () => {
      map.off("moveend", onMoveEnd);
      clamp();
    };
    if (shownPreview.pan && panIntoFrame(map, popup, clearance)) map.on("moveend", onMoveEnd);
    else frame = requestAnimationFrame(clamp);
    if (focusPreviewRef.current) previewNode.querySelector<HTMLElement>('[data-testid="pin-preview"] button')?.focus();
    focusPreviewRef.current = false;
    return () => {
      cancelAnimationFrame(frame);
      map.off("moveend", onMoveEnd);
      popup.remove();
    };
  }, [ready, shownPreview, previewNode]);

  useEffect(() => {
    if (!ready) return;
    (mapRef.current?.getSource("home") as GeoJSONSource | undefined)?.setData(homeFeatures(home, nearestSite));
  }, [ready, home, nearestSite]);

  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || !showStreams) return;
    return registerStreamsLayer(map, {
      dark,
      satellite: basemap === "satellite",
      claimsClick: (e) => pinHit(map, byIdRef.current, e.point) !== null,
      home: () => homeRef.current,
      onStream: (click) => {
        // The stream layer's click runs before the map's own, so it marks a stream tap for the context layers.
        if (click) streamClaimedRef.current = true;
        onStreamRef.current(click);
      },
      onHover: (hover) => onStreamHoverRef.current(hover),
    });
  }, [ready, showStreams, dark, basemap]);

  // Each context layer loads its tiles the first time it is turned on, and goes when it is turned off.
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || !area) return;
    let remove = () => {};
    let live = true;
    void addPolygonLayer(map, lib, area, dark).then((off) => (live ? (remove = off) : off()));
    return () => {
      live = false;
      remove();
      setContextPopup((p) => (p?.layer === area ? null : p));
    };
  }, [ready, area, dark]);

  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || !showTransmission) return;
    let remove = () => {};
    let live = true;
    void addTransmissionLayer(map, lib, dark, basemap === "satellite").then((off) => (live ? (remove = off) : off()));
    return () => {
      live = false;
      remove();
      setContextPopup((p) => (p?.layer === "transmission" ? null : p));
    };
  }, [ready, showTransmission, dark, basemap]);

  const contextAt = contextPopup?.lngLat;
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || !contextAt) return;
    const popup = new lib.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 8, maxWidth: "240px", className: "dc-preview" }).setDOMContent(contextNode);
    openPopup(map, popup, contextAt, coveredRef.current);
    const frame = requestAnimationFrame(() => clampPopup(popup));
    return () => {
      cancelAnimationFrame(frame);
      popup.remove();
    };
  }, [ready, contextAt, contextNode]);

  // The same coordinate array stays on the click while a lookup fills in, so the popup is not rebuilt when the card grows.
  const streamAt = streamPopup?.click.lngLat;
  const streamKey = streamPopup?.token;
  const streamPhase = streamPopup?.phase;

  // The card is in the document before paint, so the first frame after a tap already shows the stream.
  useLayoutEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib || streamKey === undefined || !streamAt) return;
    const popup = new lib.Popup({
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      offset: 14,
      maxWidth: "300px",
      className: "dc-preview",
    }).setDOMContent(streamNode);
    streamMapPopup.current = popup;
    openPopup(map, popup, streamAt, coveredRef.current);
    // A hover preview mustn't move the map out from under the mouse.
    if (!streamHoverRef.current) panIntoFrame(map, popup, coveredRef.current);
    const frame = requestAnimationFrame(() => clampPopup(popup));
    return () => {
      cancelAnimationFrame(frame);
      streamMapPopup.current = null;
      popup.remove();
    };
  }, [ready, streamKey, streamAt, streamNode]);

  useLayoutEffect(() => {
    const map = mapRef.current;
    const popup = streamMapPopup.current;
    if (!map || !popup || streamKey === undefined || !streamAt) return;
    openPopup(map, popup, streamAt, coveredRef.current);
    if (!streamHoverRef.current) panIntoFrame(map, popup, coveredRef.current);
    const frame = requestAnimationFrame(() => clampPopup(popup));
    return () => cancelAnimationFrame(frame);
  }, [streamPhase, streamKey, streamAt]);

  useEffect(() => {
    if (!ready || !focus) return;
    // The answer card appears right after a new focus; re-aim once the floating UI settles,
    // but leave the map alone when it changes size later. A slow style load still gets the first aim.
    const firstAim = fittedFocusRef.current !== focus.key;
    if (!firstAim && Date.now() - focus.key > FOCUS_SETTLE_MS) return;
    fittedFocusRef.current = focus.key;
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
      <style>{PREVIEW_SCROLL}</style>
      <div ref={container} className="h-full w-full" aria-label="Map of data centers" role="region" />
      {shownPreview &&
        createPortal(
          <PopupFrame onClose={() => setPreview(null)}>{renderPreview(shownPreview.sites)}</PopupFrame>,
          previewNode,
        )}
      {(area || showTransmission) && (
        // The legend, then the layer credit on its own line, both above the corner credit so it never grows. One column,
        // so the two never overlap. It stops short of the zoom buttons (2.75rem wide, 0.625rem in).
        <div
          className={`pointer-events-none fixed left-2 z-10 flex max-w-[calc(100%-5.5rem)] flex-col items-start gap-1.5 ${basemap === "satellite" ? "bottom-[3.75rem]" : "bottom-12"}`}
        >
          <MapLegend area={area} transmission={showTransmission} />
          <Link
            href="/methodology#context-layers"
            data-map-overlay
            data-testid="layer-credit"
            className="pointer-events-auto rounded bg-white/85 px-1.5 py-0.5 text-[11px] leading-snug text-neutral-800 underline decoration-neutral-400 underline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-neutral-900/85 dark:text-neutral-100 dark:decoration-neutral-500"
          >
            {[area && CONTEXT_CREDITS[area], showTransmission && CONTEXT_CREDITS.transmission].filter(Boolean).join(" · ")}
          </Link>
        </div>
      )}
      {contextPopup &&
        createPortal(
          <PopupFrame onClose={() => setContextPopup(null)}>
            <div data-testid="context-popup" className={`${popupCard} pr-10`}>
              <p className={popupTitle}>{contextPopup.label}</p>
              {classMeaning(contextPopup.layer, contextPopup.label) && (
                <p className="mt-0.5 text-sm text-neutral-800 dark:text-neutral-100">{classMeaning(contextPopup.layer, contextPopup.label)}</p>
              )}
              <p className={`mt-0.5 ${popupMeta}`}>{contextPopup.place}</p>
            </div>
          </PopupFrame>,
          contextNode,
        )}
      {streamPopup &&
        createPortal(
          <PopupFrame onClose={() => onStreamRef.current(null)}>
            <StreamPopup
              model={streamPopup}
              onDetails={() => {
                const found = streamPopup.found;
                if (streamPopup.phase !== "ready" || found?.status !== "ok") return;
                // Details came from this popup, so it stays to take focus back when they close.
                streamHoverRef.current = false;
                setStreamDetail({
                  props: streamPopup.click.props,
                  miles: streamPopup.click.miles,
                  inside: streamPopup.click.inside,
                  assessment: found.assessment,
                  org: found.org,
                  asOf: found.asOf,
                });
              }}
              onRetry={() => onStreamRef.current(streamPopup.click)}
            />
          </PopupFrame>,
          streamNode,
        )}
      {streamDetail && (
        <StreamDetail
          id={streamDetail.props.id}
          name={streamDetail.props.name}
          org={streamDetail.org}
          asOf={streamDetail.asOf}
          assessment={streamDetail.assessment}
          milesFromHome={streamDetail.miles}
          inside={streamDetail.inside}
          onClose={() => {
            setStreamDetail(null);
            onStreamDetailClosedRef.current();
          }}
        />
      )}
    </>
  );
}
