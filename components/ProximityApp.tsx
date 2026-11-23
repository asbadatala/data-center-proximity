"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DATA_CENTER_STATUSES,
  DISTANCE_BAND_COUNT,
  isDisputed,
  type DataCenter,
  type DataCenterStatus,
  type HousingType,
  type ParcelPoint,
} from "@/lib/domain";
import type { GeocodeResult } from "@/lib/geocode";
import { haversineMiles, nearest } from "@/lib/geo";
import { locationResult } from "@/lib/locate";
import { bandParcels, countByBand, parseParcelDataset } from "@/lib/parcel-bands";
import DataCenterDetail from "./DataCenterDetail";
import FiltersMenu from "./FiltersMenu";
import DistanceLegend from "./DistanceLegend";
import HousingToggle, { HOUSING_OPTIONS } from "./HousingToggle";
import type { MapFocus } from "./MapView";
import ResultCard from "./ResultCard";
import SearchForm from "./SearchForm";
import SiteList from "./SiteList";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-neutral-100" />,
});

const PARCELS_URL = "/data/parcels.json";
const ALL_BANDS = Array.from({ length: DISTANCE_BAND_COUNT }, (_, i) => i);

// Zoom at which roughly `miles` fits in half the width of a phone screen.
const STATUS_ORDER = Object.fromEntries(DATA_CENTER_STATUSES.map((s, i) => [s, i])) as Record<DataCenterStatus, number>;

function zoomForMiles(miles: number): number {
  return Math.min(14, Math.max(9, Math.log2(8000 / Math.max(miles, 0.1))));
}

export default function ProximityApp({ dataCenters }: { dataCenters: DataCenter[] }) {
  const [statuses, setStatuses] = useState<Set<DataCenterStatus>>(() => new Set(DATA_CENTER_STATUSES));
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [geocode, setGeocode] = useState<GeocodeResult | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [bottomInset, setBottomInset] = useState(0);
  const [parcelPoints, setParcelPoints] = useState<ParcelPoint[] | null>(null);
  const [parcelError, setParcelError] = useState<string | null>(null);
  const [housing, setHousing] = useState<HousingType>("owner");
  const [bands, setBands] = useState<Set<number>>(() => new Set(ALL_BANDS));
  const panelRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(
    () => dataCenters.filter((d) => statuses.has(d.status) && (!disputedOnly || isDisputed(d.reception))),
    [dataCenters, statuses, disputedOnly],
  );

  const counts = useMemo(() => {
    const c = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
    for (const d of dataCenters) c[d.status]++;
    return c;
  }, [dataCenters]);
  const disputedCount = useMemo(() => dataCenters.filter((d) => isDisputed(d.reception)).length, [dataCenters]);

  const home = useMemo(
    () => (geocode?.status === "ok" && geocode.inCoverage ? { lat: geocode.lat, lon: geocode.lon } : null),
    [geocode],
  );
  const ranked = useMemo(() => (home ? nearest(home.lat, home.lon, visible, visible.length) : []), [home, visible]);
  const listRows = useMemo(
    () =>
      home
        ? ranked
        : [...visible]
            .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name))
            .map((site) => ({ site, miles: null })),
    [home, ranked, visible],
  );
  const bandedParcels = useMemo(
    () => (parcelPoints ? bandParcels(parcelPoints, housing, visible) : []),
    [parcelPoints, housing, visible],
  );
  const bandCounts = useMemo(() => (parcelPoints ? countByBand(bandedParcels) : null), [parcelPoints, bandedParcels]);
  const visibleBands = useMemo(() => ALL_BANDS.filter((b) => bands.has(b)), [bands]);
  const housingOption = HOUSING_OPTIONS.find((o) => o.value === housing)!;
  const selected = selectedId ? (dataCenters.find((d) => d.id === selectedId) ?? null) : null;

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const update = () => setBottomInset(desktop.matches ? 0 : panel.offsetHeight);
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    desktop.addEventListener("change", update);
    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", update);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(PARCELS_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setParcelPoints(parseParcelDataset(json).points);
      })
      .catch(() => {
        if (!cancelled) setParcelError("Couldn't load the homes layer. Data center markers and search still work.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [selectedId, geocode]);

  function toggleStatus(s: DataCenterStatus) {
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }

  function toggleBand(b: number) {
    setBands((prev) => {
      const next = new Set(prev);
      if (next.has(b)) next.delete(b);
      else next.add(b);
      return next;
    });
  }

  function select(id: string, fly: boolean) {
    setSelectedId(id);
    setExpanded(true);
    const dc = dataCenters.find((d) => d.id === id);
    if (fly && dc) setFocus({ lat: dc.lat, lon: dc.lon, zoom: 13, key: Date.now() });
  }

  function onSearchResult(result: GeocodeResult) {
    setGeocode(result);
    setSelectedId(null);
    setExpanded(true);
    if (result.status === "ok" && result.inCoverage) {
      const closest = nearest(result.lat, result.lon, visible, 1)[0];
      setFocus({ lat: result.lat, lon: result.lon, zoom: closest ? zoomForMiles(closest.miles) : 12, key: Date.now() });
    }
  }

  return (
    <div className="relative h-dvh w-full overflow-hidden md:flex">
      <aside
        ref={panelRef}
        className={`absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl bg-white shadow-[0_-4px_24px_rgba(0,0,0,0.18)] transition-[height] duration-200 md:static md:h-full md:w-[400px] md:shrink-0 md:rounded-none md:border-r md:border-neutral-200 md:shadow-none ${
          expanded ? "h-[62dvh]" : "h-44"
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          aria-label={expanded ? "Show less" : "Show more"}
          className="flex h-11 w-full shrink-0 items-center justify-center md:hidden"
        >
          <span aria-hidden className="h-1.5 w-12 rounded-full bg-neutral-300" />
        </button>
        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-6 md:pt-5">
          <header className="space-y-3">
            <h1 className="text-base font-semibold leading-tight md:text-lg">
              How far is this home from a data center?
            </h1>
            <SearchForm
              onResult={onSearchResult}
              onLocate={(lat, lon) => onSearchResult(locationResult(lat, lon, parcelPoints))}
            />
          </header>

          {selected ? (
            <DataCenterDetail
              dc={selected}
              milesFromHome={home ? haversineMiles(home.lat, home.lon, selected.lat, selected.lon) : null}
              onBack={() => setSelectedId(null)}
            />
          ) : (
            <>
              {geocode ? (
                <ResultCard result={geocode} ranked={ranked} onSelect={(id) => select(id, true)} />
              ) : (
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  Search a Northern Virginia address, or use your location, to see how far it is from the nearest of{" "}
                  {dataCenters.length} operating and planned data centers.
                </p>
              )}
              <div className="space-y-2">
                <div className="relative flex flex-wrap items-stretch gap-2">
                  <HousingToggle housing={housing} onChange={setHousing} />
                  <FiltersMenu
                    selected={statuses}
                    counts={counts}
                    disputedOnly={disputedOnly}
                    disputedCount={disputedCount}
                    onToggle={toggleStatus}
                    onDisputedOnlyChange={setDisputedOnly}
                    onReset={() => {
                      setStatuses(new Set(DATA_CENTER_STATUSES));
                      setDisputedOnly(false);
                    }}
                  />
                </div>
                {parcelError ? (
                  <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                    {parcelError}
                  </p>
                ) : (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {bandCounts === null
                      ? "Loading homes…"
                      : `The map shows a sample of ${bandCounts.reduce((a, b) => a + b, 0).toLocaleString()} ${housingOption.hint}, colored by distance to the nearest data center shown.`}
                  </p>
                )}
              </div>
              <SiteList rows={listRows} selectedId={selectedId} onSelect={(id) => select(id, true)} />
              <p className="text-xs text-neutral-600">
                Straight-line distances to each site&apos;s center point. Many sites have only approximate locations.{" "}
                <Link href="/methodology" className="inline-flex min-h-11 items-center text-sm text-blue-700 underline">
                  Methodology and sources
                </Link>
              </p>
            </>
          )}
        </div>
      </aside>

      <main className="absolute inset-0 md:relative md:flex-1">
        <MapView
          dataCenters={visible}
          selectedId={selectedId}
          onSelect={(id) => select(id, false)}
          focus={focus}
          bottomInset={bottomInset}
          home={home}
          nearestSite={ranked[0]?.site ?? null}
          parcels={bandedParcels}
          visibleBands={visibleBands}
        />
        {!parcelError && (
          <DistanceLegend bands={bands} counts={bandCounts} noun={housingOption.noun} onToggle={toggleBand} />
        )}
      </main>
    </div>
  );
}
