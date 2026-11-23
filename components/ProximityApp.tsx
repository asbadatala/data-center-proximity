"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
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
import { FIT_MAX_ZOOM } from "@/lib/camera";
import { haversineMiles, nearest } from "@/lib/geo";
import { locationResult } from "@/lib/locate";
import type { Snap } from "@/lib/sheet";
import { bandParcels, countByBand, parseParcelDataset } from "@/lib/parcel-bands";
import DataCenterDetail from "./DataCenterDetail";
import FiltersMenu from "./FiltersMenu";
import DistanceLegend from "./DistanceLegend";
import HousingToggle, { HOUSING_OPTIONS } from "./HousingToggle";
import type { MapFocus } from "./MapView";
import ResultCard from "./ResultCard";
import SearchForm from "./SearchForm";
import Sheet from "./Sheet";
import SiteList from "./SiteList";
import StreamsToggle from "./StreamsToggle";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-neutral-100 dark:bg-neutral-900" />,
});

const PARCELS_URL = "/data/parcels.json";
const ALL_BANDS = Array.from({ length: DISTANCE_BAND_COUNT }, (_, i) => i);

const STATUS_ORDER = Object.fromEntries(DATA_CENTER_STATUSES.map((s, i) => [s, i])) as Record<DataCenterStatus, number>;

export default function ProximityApp({ dataCenters }: { dataCenters: DataCenter[] }) {
  const [statuses, setStatuses] = useState<Set<DataCenterStatus>>(() => new Set(DATA_CENTER_STATUSES));
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [geocode, setGeocode] = useState<GeocodeResult | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [snap, setSnap] = useState<Snap>("half");
  const [bottomInset, setBottomInset] = useState(0);
  const [parcelPoints, setParcelPoints] = useState<ParcelPoint[] | null>(null);
  const [parcelError, setParcelError] = useState<string | null>(null);
  const [housing, setHousing] = useState<HousingType>("owner");
  const [bands, setBands] = useState<Set<number>>(() => new Set(ALL_BANDS));
  const [showStreams, setShowStreams] = useState(false);
  const [streamsError, setStreamsError] = useState(false);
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
    setSnap((s) => (s === "peek" ? "half" : s));
    const dc = dataCenters.find((d) => d.id === id);
    if (fly && dc) setFocus({ points: [dc], maxZoom: 13, key: Date.now() });
  }

  function onSearchResult(result: GeocodeResult) {
    setGeocode(result);
    setSelectedId(null);
    setSnap("half");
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
    <div className="relative h-dvh w-full overflow-hidden md:flex">
      <Sheet
        snap={snap}
        onSnapChange={setSnap}
        onInsetChange={setBottomInset}
        scrollRef={scrollRef}
        header={
          <header className="space-y-3">
            <h1 className="text-base font-semibold leading-tight md:text-lg">How far is this home from a data center?</h1>
            <SearchForm
              onResult={onSearchResult}
              onLocate={(lat, lon) => onSearchResult(locationResult(lat, lon, parcelPoints))}
            />
          </header>
        }
      >
        <div className="space-y-5">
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
                    onOpen={() => setSnap("full")}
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
              <StreamsToggle
                on={showStreams}
                error={streamsError}
                onChange={(on) => {
                  setShowStreams(on);
                  setStreamsError(false);
                  // Show the map behind a full-height sheet.
                  if (on) setSnap((s) => (s === "full" ? "half" : s));
                }}
              />
              <SiteList rows={listRows} selectedId={selectedId} onSelect={(id) => select(id, true)} />
            </>
          )}
          <footer className="border-t border-neutral-100 pt-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            Straight-line distances to each site&apos;s center point, not driving distance. Many sites have only approximate
            locations.{" "}
            <Link href="/methodology" className="inline-flex min-h-11 items-center text-sm text-blue-700 underline dark:text-blue-300">
              Methodology and sources
            </Link>
          </footer>
        </div>
      </Sheet>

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
          showStreams={showStreams}
          onStreamsError={onStreamsError}
        />
        {!parcelError && (
          <DistanceLegend bands={bands} counts={bandCounts} noun={housingOption.noun} onToggle={toggleBand} />
        )}
      </main>
    </div>
  );
}
