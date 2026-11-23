"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { FIT_MAX_ZOOM, type Covered } from "@/lib/camera";
import { haversineMiles, nearest } from "@/lib/geo";
import { locationResult } from "@/lib/locate";
import { bandParcels, countByBand, parseParcelDataset } from "@/lib/parcel-bands";
import AppMenu from "./AppMenu";
import DataCenterDetail from "./DataCenterDetail";
import FiltersMenu from "./FiltersMenu";
import DistanceLegend from "./DistanceLegend";
import HousingToggle, { HOUSING_OPTIONS } from "./HousingToggle";
import type { MapFocus } from "./MapView";
import PinPreview from "./PinPreview";
import ResultCard from "./ResultCard";
import SearchForm from "./SearchForm";
import { DataCenterKey } from "./StatusGlyph";
import StreamsToggle, { StreamsNote } from "./StreamsToggle";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-neutral-100 dark:bg-neutral-900" />,
});

const PARCELS_URL = "/data/parcels.json";
const ALL_BANDS = Array.from({ length: DISTANCE_BAND_COUNT }, (_, i) => i);
const NOTHING_COVERED: Covered = { top: 0, bottom: 0, left: 0 };

export default function ProximityApp({ dataCenters }: { dataCenters: DataCenter[] }) {
  const [statuses, setStatuses] = useState<Set<DataCenterStatus>>(() => new Set(DATA_CENTER_STATUSES));
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [geocode, setGeocode] = useState<GeocodeResult | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [covered, setCovered] = useState<Covered>(NOTHING_COVERED);
  const [parcelPoints, setParcelPoints] = useState<ParcelPoint[] | null>(null);
  const [parcelError, setParcelError] = useState<string | null>(null);
  const [housing, setHousing] = useState<HousingType>("owner");
  const [bands, setBands] = useState<Set<number>>(() => new Set(ALL_BANDS));
  const [showStreams, setShowStreams] = useState(false);
  const [streamsError, setStreamsError] = useState(false);
  const columnRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);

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
  const bandedParcels = useMemo(
    () => (parcelPoints ? bandParcels(parcelPoints, housing, visible) : []),
    [parcelPoints, housing, visible],
  );
  const bandCounts = useMemo(() => (parcelPoints ? countByBand(bandedParcels) : null), [parcelPoints, bandedParcels]);
  const visibleBands = useMemo(() => ALL_BANDS.filter((b) => bands.has(b)), [bands]);
  const housingOption = HOUSING_OPTIONS.find((o) => o.value === housing)!;
  const opened = openId ? (dataCenters.find((d) => d.id === openId) ?? null) : null;
  const milesFromHome = useCallback(
    (site: DataCenter) => (home ? haversineMiles(home.lat, home.lon, site.lat, site.lon) : null),
    [home],
  );
  const renderPreview = useCallback(
    (sites: DataCenter[]) => <PinPreview sites={sites} milesFrom={milesFromHome} onOpen={setOpenId} />,
    [milesFromHome],
  );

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

  // The search column covers the top of a phone screen and the legend its bottom; on desktop the column runs down the left.
  useEffect(() => {
    const column = columnRef.current!;
    const legend = legendRef.current;
    const desktop = window.matchMedia("(min-width: 768px)");
    const measure = () => {
      const c = column.getBoundingClientRect();
      const next = desktop.matches
        ? { top: 0, bottom: 0, left: Math.round(c.right) }
        : { top: Math.round(c.bottom), bottom: legend ? Math.round(window.innerHeight - legend.getBoundingClientRect().top) : 0, left: 0 };
      setCovered((prev) => (prev.top === next.top && prev.bottom === next.bottom && prev.left === next.left ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    if (legend) observer.observe(legend);
    window.addEventListener("resize", measure);
    desktop.addEventListener("change", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      desktop.removeEventListener("change", measure);
    };
  }, [parcelError]);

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

  function onSearchResult(result: GeocodeResult) {
    setGeocode(result);
    if (result.status === "ok" && result.inCoverage) {
      const closest = nearest(result.lat, result.lon, visible, 1)[0];
      const home = { lat: result.lat, lon: result.lon };
      setFocus({ points: closest ? [home, closest.site] : [home], maxZoom: closest ? FIT_MAX_ZOOM : 12, key: Date.now() });
    }
  }

  const onStreamsError = useCallback(() => {
    setShowStreams(false);
    setStreamsError(true);
  }, []);

  return (
    <main className="relative h-dvh w-full overflow-hidden">
      <h1 className="sr-only">How far is this home from a data center?</h1>
      <div
        ref={columnRef}
        data-map-overlay
        className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col gap-2 md:top-4 md:right-auto md:left-4 md:w-[400px]"
      >
        <SearchForm
          onResult={onSearchResult}
          onLocate={(lat, lon) => onSearchResult(locationResult(lat, lon, parcelPoints))}
          start={<AppMenu siteCount={dataCenters.length} />}
          end={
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
          }
        />
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] md:mx-0 md:px-0">
          <HousingToggle housing={housing} onChange={setHousing} />
          <StreamsToggle
            on={showStreams}
            onChange={(on) => {
              setShowStreams(on);
              setStreamsError(false);
            }}
          />
        </div>
        <div role="region" aria-label="Search result" className="contents">
          {geocode && (
            <ResultCard result={geocode} ranked={ranked} onOpen={setOpenId} onDismiss={() => setGeocode(null)} />
          )}
        </div>
        {parcelError && (
          <p
            role="alert"
            className="pointer-events-auto rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 shadow-md dark:bg-amber-950 dark:text-amber-100"
          >
            {parcelError}
          </p>
        )}
      </div>

      <MapView
        dataCenters={visible}
        selectedId={openId}
        onOpen={setOpenId}
        renderPreview={renderPreview}
        focus={focus}
        covered={covered}
        home={home}
        nearestSite={ranked[0]?.site ?? null}
        parcels={bandedParcels}
        visibleBands={visibleBands}
        showStreams={showStreams}
        onStreamsError={onStreamsError}
      />
      {!parcelError && (
        <DistanceLegend ref={legendRef} bands={bands} counts={bandCounts} noun={housingOption.noun} onToggle={toggleBand}>
          <DataCenterKey />
          {(showStreams || streamsError) && <StreamsNote on={showStreams} error={streamsError} />}
        </DistanceLegend>
      )}

      {opened && <DataCenterDetail dc={opened} milesFromHome={milesFromHome(opened)} onClose={() => setOpenId(null)} />}
    </main>
  );
}
