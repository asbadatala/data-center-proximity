"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { aqiRequestUrl, formatObserved, pollutantLabel, readAqiResponse, type AqiReading } from "@/lib/airnow";
import { ENVIRONMENT_NOTE, MONITOR_NEARBY_MILES, nearestMonitors, POLLUTANTS, readMonitorsDataset, type AirMonitorsDataset } from "@/lib/environment";
import { formatMiles } from "@/lib/format";

const MONITORS_URL = "/data/air-monitors.json";

let monitorsRequest: Promise<AirMonitorsDataset | null> | null = null;

/** The annual monitor history, fetched once, the first time a result is shown. A failure is retried on the next one. */
function loadMonitors(): Promise<AirMonitorsDataset | null> {
  monitorsRequest ??= fetch(MONITORS_URL)
    .then((res) => (res.ok ? res.json() : null))
    .then(readMonitorsDataset)
    .catch(() => null)
    .then((dataset) => {
      if (!dataset) monitorsRequest = null;
      return dataset;
    });
  return monitorsRequest;
}

function useMonitors(): AirMonitorsDataset | null {
  const [dataset, setDataset] = useState<AirMonitorsDataset | null>(null);
  useEffect(() => {
    let current = true;
    void loadMonitors().then((d) => current && setDataset(d));
    return () => {
      current = false;
    };
  }, []);
  return dataset;
}

/** The current AirNow reading for a point, or null while loading and whenever it isn't available. */
function useLiveAqi(lat: number, lon: number, enabled: boolean): AqiReading | null {
  const url = enabled ? aqiRequestUrl(lat, lon) : null;
  const [loaded, setLoaded] = useState<{ url: string; reading: AqiReading | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => setLoaded({ url, reading: readAqiResponse(json) }))
      .catch(() => {});
    return () => controller.abort();
  }, [url]);
  return loaded?.url === url ? loaded.reading : null;
}

/**
 * A collapsed "Air quality nearby" row with the nearest reading; expanded, "Nearest air monitor: Lee District Park,
 * 1.8 mi · 2025 PM2.5 avg 6.2 µg/m³ (federal limit 9)" and the source. When AirNow has a current reading the row
 * leads with it ("AQI 42 · Good") and the monitor's annual average moves to the details. `live` is off for a device
 * location, which the app promises never leaves the browser; the live lookup goes through our server.
 */
export default function NearestMonitor({ lat, lon, live: allowLive = true }: { lat: number; lon: number; live?: boolean }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const live = useLiveAqi(lat, lon, allowLive);
  const airMonitors = useMonitors();
  const lines = useMemo(() => (airMonitors ? nearestMonitors(lat, lon, airMonitors.monitors) : []), [airMonitors, lat, lon]);
  const first = lines[0];
  if (!live && !first) {
    if (!airMonitors) return null;
    return (
      <div
        className="border-t border-neutral-100 text-xs leading-snug text-neutral-500 dark:border-neutral-800 dark:text-neutral-400"
        data-testid="nearest-monitor"
      >
        <p className="flex min-h-11 items-center gap-x-2">
          <span className="shrink-0 font-medium text-neutral-700 dark:text-neutral-200">Air quality nearby</span>
          <span>No monitor within {MONITOR_NEARBY_MILES} miles</span>
        </p>
      </div>
    );
  }
  const year = airMonitors?.year;
  const sources = [live && "EPA AirNow (current AQI)", first && `EPA Air Quality System, ${year} annual means`]
    .filter(Boolean)
    .join(" and ");
  return (
    <div
      className="border-t border-neutral-100 text-xs leading-snug text-neutral-500 dark:border-neutral-800 dark:text-neutral-400"
      data-testid="nearest-monitor"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen(!open)}
        className={`min-h-11 w-full gap-x-2 text-left ${
          live ? "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center py-1" : "flex items-center"
        }`}
      >
        <span className="shrink-0 font-medium text-neutral-700 dark:text-neutral-200">Air quality nearby</span>{" "}
        {live ? (
          <>
            <span className="min-w-0 truncate tabular-nums" data-testid="live-aqi">
              AQI {live.aqi} · {live.category}
            </span>
            <span className="col-span-3 col-start-1 row-start-2 min-w-0" data-testid="live-note">
              {live.siteName} monitor · AirNow, preliminary data · {formatObserved(live.observedAt)}
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate tabular-nums">
            {POLLUTANTS[first.pollutants[0]].label} {year} avg{" "}
            {first.monitor.readings[first.pollutants[0]]!.mean.toFixed(1)} {POLLUTANTS[first.pollutants[0]].unit} ·{" "}
            {formatMiles(first.miles)}
          </span>
        )}
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""} ${
            live ? "col-start-3 row-start-1" : ""
          }`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div id={detailsId} hidden={!open} className="space-y-1 pb-1">
        {live && (
          <p>
            Current air quality: AQI {live.aqi} ({live.category}), mainly {pollutantLabel(live.pollutant)}, from the{" "}
            {live.siteName} monitor ({live.reportingArea} reporting area), which can be miles from this address.
            Observed {formatObserved(live.observedAt)}. AirNow data is preliminary and may change after quality
            checks.
          </p>
        )}
        {lines.map(({ monitor, miles, pollutants }, i) => (
          <p key={monitor.id}>
            {i === 0 ? "Nearest air monitor" : `Nearest ${POLLUTANTS[pollutants[0]].label} monitor`}: {monitor.name},{" "}
            {formatMiles(miles)} · {year}{" "}
            {pollutants
              .map((p) => {
                const { label, unit, standard } = POLLUTANTS[p];
                const r = monitor.readings[p]!;
                return `${label} avg ${r.mean.toFixed(1)} ${unit} (${r.complete ? "" : "incomplete year; "}federal limit ${standard})`;
              })
              .join(", ")}
          </p>
        ))}
        <p>
          Source: {sources}.{" "}
          {ENVIRONMENT_NOTE}{" "}
          <Link href="/methodology#air-monitors" className="text-blue-700 underline dark:text-blue-300">
            About these readings
          </Link>
        </p>
      </div>
    </div>
  );
}
