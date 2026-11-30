"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  DATA_CENTER_STATUSES,
  type DataCenterStatus,
  type SitePin,
} from "@/lib/domain";
import { lookupAddress, type GeocodeResult } from "@/lib/geocode";
import { FIT_MAX_ZOOM, US_BOUNDS, type Covered } from "@/lib/camera";
import { dropCancelledUnlessOnly, haversineMiles, nearest } from "@/lib/geo";
import { LOCATION_LABEL, locationResult } from "@/lib/locate";
import { MIN_STREAMS_ZOOM } from "@/lib/stream-tiles";
import { DEFAULT_MAP_LAYERS, readMapLayers, subscribeMapLayers, writeMapLayers, type MapLayers } from "@/lib/map-layers";
import { restoreShare, shareHref } from "@/lib/share";
import { SITE_NAME } from "@/lib/site";
import { resultFromSuggestion, type SuggestBias, type Suggestion } from "@/lib/suggest";
import { loadPins } from "@/lib/sites";
import MapCredit from "./MapCredit";
import DataCenterDetail from "./DataCenterDetail";
import LayersMenu from "./LayersMenu";
import type { MapFocus } from "./MapView";
import PinPreview from "./PinPreview";
import ResultCard, { SearchingCard } from "./ResultCard";
import SearchForm from "./SearchForm";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-neutral-100 dark:bg-neutral-900" />,
});

const [[US_WEST, US_SOUTH], [US_EAST, US_NORTH]] = US_BOUNDS;
const INITIAL_CENTER: SuggestBias = { lat: (US_SOUTH + US_NORTH) / 2, lon: (US_WEST + US_EAST) / 2 };
const NOTHING_COVERED: Covered = { top: 0, bottom: 0, left: 0 };

export default function ProximityApp() {
  const [dataCenters, setDataCenters] = useState<SitePin[] | null>(null);
  const [sitesError, setSitesError] = useState(false);
  const [statuses, setStatuses] = useState<Set<DataCenterStatus>>(() => new Set(DATA_CENTER_STATUSES));
  const [openId, setOpenId] = useState<string | null>(null);
  const [geocode, setGeocode] = useState<GeocodeResult | null>(null);
  const [address, setAddress] = useState("");
  // The text being looked up, or null when no lookup is running. The box can change meanwhile; this can't.
  const [searchingFor, setSearchingFor] = useState<string | null>(null);
  const searching = searchingFor !== null;
  const setSearching = (on: boolean, text = "") => setSearchingFor(on ? text : null);
  const searchSeq = useRef(0);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [covered, setCovered] = useState<Covered>(NOTHING_COVERED);
  const layers = useSyncExternalStore(subscribeMapLayers, readMapLayers, () => DEFAULT_MAP_LAYERS);
  const [mapCenter, setMapCenter] = useState<SuggestBias>(INITIAL_CENTER);
  // The map opens on the whole country, too far out for streams.
  const [streamsTooFar, setStreamsTooFar] = useState(true);
  const onZoom = useCallback((zoom: number) => setStreamsTooFar(zoom < MIN_STREAMS_ZOOM), []);
  const [deviceBias, setDeviceBias] = useState<SuggestBias | null>(null);
  const [autoLocate, setAutoLocate] = useState(false);
  const columnRef = useRef<HTMLDivElement>(null);

  const shown = useCallback(
    (d: SitePin) => statuses.has(d.status),
    [statuses],
  );
  const visible = useMemo(() => dataCenters?.filter(shown) ?? [], [dataCenters, shown]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
    for (const d of dataCenters ?? []) c[d.status]++;
    return c;
  }, [dataCenters]);

  const home = useMemo(() => (geocode?.status === "ok" ? { lat: geocode.lat, lon: geocode.lon } : null), [geocode]);
  const rankedPool = useMemo(() => dropCancelledUnlessOnly(visible), [visible]);
  // Null until the sites have loaded, so a result never says "no sites" while they are on their way.
  const ranked = useMemo(
    () => (home && dataCenters ? nearest(home.lat, home.lon, rankedPool, visible.length) : null),
    [home, dataCenters, rankedPool, visible.length],
  );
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

  // The search column covers the top of a phone screen; on desktop it runs down the left.
  useEffect(() => {
    const column = columnRef.current!;
    const desktop = window.matchMedia("(min-width: 768px)");
    const measure = () => {
      const c = column.getBoundingClientRect();
      const next = desktop.matches
        ? { top: 0, bottom: 0, left: Math.round(c.right) }
        : { top: Math.round(c.bottom), bottom: 0, left: 0 };
      setCovered((prev) => (prev.top === next.top && prev.bottom === next.bottom && prev.left === next.left ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    window.addEventListener("resize", measure);
    desktop.addEventListener("change", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      desktop.removeEventListener("change", measure);
    };
  }, []);

  function toggleStatus(s: DataCenterStatus) {
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }

  function onSearchResult(result: GeocodeResult) {
    // A pin focused earlier keeps its ring. A new search is about the distance line, not that other site.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.classList.contains("dc-pin")) focused.blur();
    setGeocode(result);
    if (result.status !== "ok") return;
    // The card under the box names the place, so the box goes back to its placeholder, ready for the next search.
    // A miss keeps what was typed, so it can be fixed.
    setAddress("");
    const home = { lat: result.lat, lon: result.lon };
    const frame = (pins: SitePin[]) => {
      const closest = nearest(home.lat, home.lon, dropCancelledUnlessOnly(pins.filter(shown)), 1)[0];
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
  async function lookup(raw: string, { push, fallback }: { push: boolean; fallback?: Suggestion | null }) {
    const seq = ++searchSeq.current;
    setSearching(true, raw);
    const result = await lookupAddress(raw);
    if (seq !== searchSeq.current) return;
    setSearching(false);
    const resolved = result.status === "no_match" && fallback ? resultFromSuggestion(fallback) : result;
    onSearchResult(resolved);
    if (push) pushUrl(resolved);
  }

  /** Shows a result that didn't come from a lookup (a device location, an error, or nothing). */
  function show(result: GeocodeResult | null) {
    searchSeq.current++;
    setSearching(false);
    if (result) onSearchResult(result);
    else {
      setGeocode(null);
      setAddress("");
    }
    pushUrl(result);
  }

  // The URL is the result: opening a link, reloading or going Back restores that same point.
  const syncFromUrl = useEffectEvent(async () => {
    const restored = restoreShare(location.search);
    if (restored.action === "clear") {
      searchSeq.current++;
      setSearching(false);
      setGeocode(null);
      setAddress("");
      return;
    }
    if (restored.action === "show") {
      searchSeq.current++;
      setSearching(false);
      onSearchResult(restored.result);
      return;
    }
    setAddress(restored.address);
    await lookup(restored.address, { push: false });
  });
  useEffect(() => {
    let cancel = false;
    queueMicrotask(() => {
      void (async () => {
        if (cancel) return;
        await syncFromUrl();
        // A shared place or a search in the URL restores as-is. Only a bare page asks for location.
        if (cancel || restoreShare(location.search).action !== "clear") return;
        setAutoLocate(true);
      })();
    });
    const onPopState = () => void syncFromUrl();
    window.addEventListener("popstate", onPopState);
    return () => {
      cancel = true;
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  const onCenter = useCallback((center: SuggestBias) => {
    setMapCenter((prev) =>
      prev.lat.toFixed(2) === center.lat.toFixed(2) && prev.lon.toFixed(2) === center.lon.toFixed(2) ? prev : center,
    );
  }, []);

  function setLayers(patch: Partial<MapLayers>) {
    writeMapLayers({ ...readMapLayers(), ...patch });
  }

  return (
    <main className="relative h-dvh w-full overflow-hidden">
      <h1 className="sr-only">{SITE_NAME}</h1>
      {/* On a phone the column stops above Map layers (bottom-28, 2.75rem tall) and Zoom, so a long card scrolls
          inside itself instead of covering them. From md up it runs down the left, clear of the controls. */}
      <div
        ref={columnRef}
        data-map-overlay
        className="pointer-events-none absolute inset-x-3 top-3 z-20 flex max-h-[calc(100dvh-11.25rem)] flex-col gap-2 md:top-4 md:right-auto md:left-4 md:max-h-[calc(100dvh-2rem)] md:w-[400px]"
      >
        <SearchForm
          address={address}
          onAddressChange={setAddress}
          onSubmit={(fallback) => void lookup(address, { push: true, fallback })}
          loading={searching}
          bias={deviceBias ?? mapCenter}
          onPick={(suggestion) => show(resultFromSuggestion(suggestion))}
          onLocate={(lat, lon) => {
            setAddress("");
            show(locationResult(lat, lon));
          }}
          usingLocation={geocode?.status === "ok" && geocode.address === LOCATION_LABEL}
          autoLocate={autoLocate}
          searchGeneration={() => searchSeq.current}
        />
        {/* While a new address is being typed, its suggestions are the only list on screen. The result comes back
            when the box is cleared or the search lands. A miss keeps its text and its notice, so the notice stays. */}
        <div role="region" aria-label="Search result" className="contents">
          {/* Without the sites there is nothing to rank: the alert below says so, instead of a "Finding…" that never ends. */}
          {searching && <SearchingCard address={searchingFor} />}
          {!searching && geocode && !(address.trim() !== "" && geocode.status === "ok") && !(sitesError && geocode.status === "ok") && (
            <ResultCard
              result={geocode}
              ranked={ranked}
              onOpen={setOpenId}
              onDismiss={() => show(null)}
            />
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
        basemap={layers.basemap}
        showSites={layers.sites}
        showStreams={layers.streams}
        onCenter={onCenter}
        onZoom={onZoom}
      />
      <MapCredit basemap={layers.basemap} />
      <LayersMenu
        layers={layers}
        onChange={setLayers}
        streamsTooFar={streamsTooFar}
        filters={{
          shown: visible.length,
          selected: statuses,
          counts,
          onToggle: toggleStatus,
        }}
      />

      {opened && <DataCenterDetail site={opened} milesFromHome={milesFromHome(opened)} onClose={() => setOpenId(null)} />}
    </main>
  );
}
