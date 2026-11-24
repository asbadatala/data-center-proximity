"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  DATA_CENTER_STATUSES,
  DISTANCE_BAND_COUNT,
  isDisputed,
  type DataCenterStatus,
  type HousingType,
  type ParcelPoint,
  type SitePin,
} from "@/lib/domain";
import { lookupAddress, type GeocodeResult } from "@/lib/geocode";
import { FIT_MAX_ZOOM, US_BOUNDS, type Covered } from "@/lib/camera";
import { haversineMiles, nearest } from "@/lib/geo";
import { PARCELS_ENABLED } from "@/lib/features";
import { locationResult } from "@/lib/locate";
import { bandParcels, countByBand, parseParcelDataset } from "@/lib/parcel-bands";
import { addressFromSearch, shareHref } from "@/lib/share";
import { resultFromSuggestion, type SuggestBias } from "@/lib/suggest";
import { loadPins } from "@/lib/sites";
import AppMenu from "./AppMenu";
import DataCenterDetail from "./DataCenterDetail";
import FiltersMenu from "./FiltersMenu";
import DistanceLegend from "./DistanceLegend";
import IntroCard from "./IntroCard";
import HousingToggle, { HOUSING_OPTIONS } from "./HousingToggle";
import type { MapFocus } from "./MapView";
import PinPreview from "./PinPreview";
import ResultCard from "./ResultCard";
import SearchForm from "./SearchForm";
import StreamsToggle, { StreamsNote } from "./StreamsToggle";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-neutral-100 dark:bg-neutral-900" />,
});

const PARCELS_URL = "/data/parcels.json";
const [[US_WEST, US_SOUTH], [US_EAST, US_NORTH]] = US_BOUNDS;
const INITIAL_CENTER: SuggestBias = { lat: (US_SOUTH + US_NORTH) / 2, lon: (US_WEST + US_EAST) / 2 };
const ALL_BANDS = Array.from({ length: DISTANCE_BAND_COUNT }, (_, i) => i);
const NOTHING_COVERED: Covered = { top: 0, bottom: 0, left: 0 };

export default function ProximityApp() {
  const [dataCenters, setDataCenters] = useState<SitePin[] | null>(null);
  const [sitesError, setSitesError] = useState(false);
  const [statuses, setStatuses] = useState<Set<DataCenterStatus>>(() => new Set(DATA_CENTER_STATUSES));
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [geocode, setGeocode] = useState<GeocodeResult | null>(null);
  const [address, setAddress] = useState("");
  const [searching, setSearching] = useState(false);
  // Until the address in the URL has been read there is nothing to say about a search, so the intro waits.
  const [urlRead, setUrlRead] = useState(false);
  const [introHidden, setIntroHidden] = useState(false);
  const searchSeq = useRef(0);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [covered, setCovered] = useState<Covered>(NOTHING_COVERED);
  const [parcelPoints, setParcelPoints] = useState<ParcelPoint[] | null>(null);
  const [parcelError, setParcelError] = useState<string | null>(null);
  const [housing, setHousing] = useState<HousingType>("owner");
  const [bands, setBands] = useState<Set<number>>(() => new Set(ALL_BANDS));
  const [mapCenter, setMapCenter] = useState<SuggestBias>(INITIAL_CENTER);
  const [deviceBias, setDeviceBias] = useState<SuggestBias | null>(null);
  const [showStreams, setShowStreams] = useState(false);
  const columnRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);

  const shown = useCallback(
    (d: SitePin) => statuses.has(d.status) && (!disputedOnly || isDisputed(d.reception)),
    [statuses, disputedOnly],
  );
  const visible = useMemo(() => dataCenters?.filter(shown) ?? [], [dataCenters, shown]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
    for (const d of dataCenters ?? []) c[d.status]++;
    return c;
  }, [dataCenters]);
  const disputedCount = useMemo(() => (dataCenters ?? []).filter((d) => isDisputed(d.reception)).length, [dataCenters]);

  const home = useMemo(() => (geocode?.status === "ok" ? { lat: geocode.lat, lon: geocode.lon } : null), [geocode]);
  // Null until the sites have loaded, so a result never says "no sites" while they are on their way.
  const ranked = useMemo(
    () => (home && dataCenters ? nearest(home.lat, home.lon, visible, visible.length) : null),
    [home, dataCenters, visible],
  );
  const bandedParcels = useMemo(
    () => (parcelPoints ? bandParcels(parcelPoints, housing, visible) : []),
    [parcelPoints, housing, visible],
  );
  const bandCounts = useMemo(() => (parcelPoints ? countByBand(bandedParcels) : null), [parcelPoints, bandedParcels]);
  const visibleBands = useMemo(() => ALL_BANDS.filter((b) => bands.has(b)), [bands]);
  const housingOption = HOUSING_OPTIONS.find((o) => o.value === housing)!;
  const opened = openId ? (dataCenters?.find((d) => d.id === openId) ?? null) : null;
  const milesFromHome = useCallback(
    (site: SitePin) => (home ? haversineMiles(home.lat, home.lon, site.lat, site.lon) : null),
    [home],
  );
  const renderPreview = useCallback(
    (sites: SitePin[]) => <PinPreview sites={sites} milesFrom={milesFromHome} onOpen={setOpenId} />,
    [milesFromHome],
  );

  useEffect(() => {
    let cancelled = false;
    loadPins().then(
      (pins) => !cancelled && setDataCenters(pins),
      () => !cancelled && setSitesError(true),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // A granted location ranks streets near the device. Asking only after "granted" never prompts.
  useEffect(() => {
    let cancelled = false;
    const query = navigator.permissions?.query?.bind(navigator.permissions);
    if (!query) return;
    query({ name: "geolocation" })
      .then((status) => {
        if (cancelled || status.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!cancelled) setDeviceBias({ lat: pos.coords.latitude, lon: pos.coords.longitude });
          },
          () => undefined,
          { maximumAge: 300_000, timeout: 2_000, enableHighAccuracy: false },
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!PARCELS_ENABLED) return;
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
    if (result.status !== "ok") return;
    const home = { lat: result.lat, lon: result.lon };
    const frame = (pins: SitePin[]) => {
      const closest = nearest(home.lat, home.lon, pins.filter(shown), 1)[0];
      setFocus({ points: closest ? [home, closest.site] : [home], maxZoom: closest ? FIT_MAX_ZOOM : 12, key: Date.now() });
    };
    // A shared link can be searched before the sites arrive; frame the pair once they do.
    loadPins().then(frame, () => frame([]));
  }

  /** Each result gets its own history entry, so Back returns to the one before it. */
  function pushUrl(result: GeocodeResult | null) {
    const href = shareHref(result);
    if (href !== `${location.pathname}${location.search}`) history.pushState(null, "", href);
  }

  /** Looks an address up and shows what it finds, unless a newer search or a cleared result got there first. */
  async function lookup(raw: string, { push }: { push: boolean }) {
    const seq = ++searchSeq.current;
    setSearching(true);
    const result = await lookupAddress(raw);
    if (seq !== searchSeq.current) return;
    setSearching(false);
    onSearchResult(result);
    if (push) pushUrl(result);
  }

  /** Shows a result that didn't come from a lookup (a device location, an error, or nothing). */
  function show(result: GeocodeResult | null) {
    searchSeq.current++;
    setSearching(false);
    if (result) onSearchResult(result);
    else setGeocode(null);
    pushUrl(result);
  }

  // The URL is the result's address: opening a link, reloading or going Back runs the same search again.
  const syncFromUrl = useEffectEvent(async () => {
    setUrlRead(true);
    const q = addressFromSearch(location.search);
    if (!q) {
      searchSeq.current++;
      setSearching(false);
      setGeocode(null);
      return;
    }
    setAddress(q);
    await lookup(q, { push: false });
  });
  useEffect(() => {
    queueMicrotask(() => void syncFromUrl());
    const onPopState = () => void syncFromUrl();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const onCenter = useCallback((center: SuggestBias) => {
    setMapCenter((prev) =>
      prev.lat.toFixed(2) === center.lat.toFixed(2) && prev.lon.toFixed(2) === center.lon.toFixed(2) ? prev : center,
    );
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
          address={address}
          onAddressChange={setAddress}
          onSubmit={() => void lookup(address, { push: true })}
          loading={searching}
          onResult={show}
          bias={deviceBias ?? mapCenter}
          onPick={(suggestion) => show(resultFromSuggestion(suggestion))}
          onLocate={(lat, lon) => {
            setAddress("");
            show(locationResult(lat, lon));
          }}
          start={<AppMenu siteCount={dataCenters?.length ?? null} />}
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
          {PARCELS_ENABLED && <HousingToggle housing={housing} onChange={setHousing} />}
          <StreamsToggle on={showStreams} onChange={setShowStreams} />
        </div>
        <div role="region" aria-label="Search result" className="contents">
          {!geocode && urlRead && !searching && !introHidden && (
            <IntroCard
              onHide={() => setIntroHidden(true)}
              onPick={(example) => {
                setAddress(example.address);
                void lookup(example.address, { push: true });
              }}
            />
          )}
          {geocode && (
            <ResultCard result={geocode} ranked={ranked} onOpen={setOpenId} onDismiss={() => show(null)} />
          )}
        </div>
        {sitesError && (
          <p
            role="alert"
            className="pointer-events-auto rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 shadow-md dark:bg-amber-950 dark:text-amber-100"
          >
            Couldn&apos;t load the data centers. Check your connection and reload the page.
          </p>
        )}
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
        nearestSite={ranked?.[0]?.site ?? null}
        parcels={bandedParcels}
        visibleBands={visibleBands}
        showStreams={showStreams}
        onCenter={onCenter}
      />
      {PARCELS_ENABLED && !parcelError && (
        <DistanceLegend ref={legendRef} bands={bands} counts={bandCounts} noun={housingOption.noun} onToggle={toggleBand}>
          {showStreams && <StreamsNote />}
        </DistanceLegend>
      )}
      {!PARCELS_ENABLED && showStreams && (
        <div
          ref={legendRef}
          data-map-overlay
          className="absolute right-[68px] bottom-14 left-3 z-10 rounded-2xl bg-white/95 p-3 shadow-lg ring-1 ring-black/5 backdrop-blur md:right-auto md:bottom-14 md:left-4 md:w-100 dark:bg-neutral-900/90 dark:ring-white/10"
        >
          <StreamsNote />
        </div>
      )}

      {opened && <DataCenterDetail site={opened} milesFromHome={milesFromHome(opened)} onClose={() => setOpenId(null)} />}
    </main>
  );
}
