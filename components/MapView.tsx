"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { STATUS_COLORS, isDisputed, type DataCenter } from "@/lib/domain";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
const COVERAGE_BOUNDS: [[number, number], [number, number]] = [
  [-77.96, 38.47],
  [-77.04, 39.33],
];
// Half the width of the tap box around a touch, so markers get a 44px target.
const TAP_SLOP_PX = 22;

export type MapFocus = { lat: number; lon: number; zoom: number; key: number };

type Props = {
  dataCenters: DataCenter[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  focus: MapFocus | null;
  bottomInset: number;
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

export default function MapView({ dataCenters, selectedId, onSelect, focus, bottomInset }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onSelectRef = useRef(onSelect);
  const bottomInsetRef = useRef(bottomInset);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    import("maplibre-gl").then(({ AttributionControl, Map, NavigationControl, setWorkerUrl }) => {
      if (cancelled || !container.current) return;
      setWorkerUrl(WORKER_URL);
      map = new Map({
        container: container.current,
        style: STYLE_URL,
        bounds: COVERAGE_BOUNDS,
        attributionControl: false,
      });
      mapRef.current = map;
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      // Top-left keeps the credit clear of the mobile bottom sheet.
      map.addControl(new AttributionControl({ compact: true }), "top-left");

      map.on("load", () => {
        if (!map) return;
        map.addSource("data-centers", { type: "geojson", data: dataCenterFeatures([], null) });
        map.addLayer({
          id: "data-centers",
          type: "circle",
          source: "data-centers",
          paint: {
            "circle-color": ["get", "color"],
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 6, 14, 11],
            "circle-stroke-color": ["case", ["get", "selected"], "#2563eb", ["get", "disputed"], "#111827", "#ffffff"],
            "circle-stroke-width": ["case", ["get", "selected"], 4, ["get", "disputed"], 3, 1.5],
          },
        });
        map.on("click", (e) => {
          const { x, y } = e.point;
          const hits = map!.queryRenderedFeatures(
            [
              [x - TAP_SLOP_PX, y - TAP_SLOP_PX],
              [x + TAP_SLOP_PX, y + TAP_SLOP_PX],
            ],
            { layers: ["data-centers"] },
          );
          if (hits.length === 0) return;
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
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    (mapRef.current?.getSource("data-centers") as GeoJSONSource | undefined)?.setData(
      dataCenterFeatures(dataCenters, selectedId),
    );
  }, [ready, dataCenters, selectedId]);

  useEffect(() => {
    bottomInsetRef.current = bottomInset;
  }, [bottomInset]);

  useEffect(() => {
    if (!ready || !focus) return;
    mapRef.current?.flyTo({
      center: [focus.lon, focus.lat],
      zoom: focus.zoom,
      padding: { top: 40, left: 40, right: 40, bottom: bottomInsetRef.current + 40 },
      duration: 800,
    });
  }, [ready, focus]);

  return <div ref={container} className="h-full w-full" aria-label="Map of data centers" role="region" />;
}
