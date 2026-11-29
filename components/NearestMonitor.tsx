"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { aqiRequestUrl, formatObserved, pollutantLabel, readAqiResponse, type AqiReading } from "@/lib/airnow";
import { ENVIRONMENT_NOTE, MONITOR_NEARBY_MILES, nearestMonitors, POLLUTANTS, readMonitorsDataset, type AirMonitorsDataset } from "@/lib/environment";
import { formatMiles, formatMonitorName } from "@/lib/format";
import { ApproxMark } from "./DistanceLabel";

const MONITORS_URL = "/data/air-monitors.json";

let monitorsRequest: Promise<AirMonitorsDataset | null> | null = null;

/** The annual monitor history, fetched once, the first time distance details open. A failure is retried on the next one. */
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
 * "Nearest air monitor: Lee District Park, 1.8 mi · 2025 PM2.5 avg 6.2 µg/m³ (federal limit 9)" and the source.
 * When AirNow has a current reading, that leads. `live` is off for a device location, which the app promises never
 * leaves the browser; the live lookup goes through our server.
 */
export default function NearestMonitor({
  lat,
  lon,
  live: allowLive = true,
  approximate = false,
  heading = true,
}: {
  lat: number;
  lon: number;
  live?: boolean;
  /** The searched point is a ZIP centroid or another approximate origin, so the monitor distance is too. */
  approximate?: boolean;
  /** Off when a disclosure around it already says "Air quality nearby". */
  heading?: boolean;
}) {
  const live = useLiveAqi(lat, lon, allowLive);
  const airMonitors = useMonitors();
  const lines = useMemo(() => (airMonitors ? nearestMonitors(lat, lon, airMonitors.monitors) : []), [airMonitors, lat, lon]);
  const first = lines[0];
  if (!live && !first) {
    if (!airMonitors) return null;
    return (
      <div
        className={`${heading ? "border-t border-neutral-100 pt-3 dark:border-neutral-800" : ""} text-xs leading-snug text-neutral-500 dark:text-neutral-400`}
        data-testid="nearest-monitor"
      >
        {heading && <h3 className="text-sm font-medium text-neutral-700 dark:text-neutral-200">Air quality nearby</h3>}
        <p className="mt-1">No monitor within {MONITOR_NEARBY_MILES} miles</p>
      </div>
    );
  }
  const year = airMonitors?.year;
  const sources = [live && "EPA AirNow (current AQI)", first && `EPA Air Quality System, ${year} annual means`]
    .filter(Boolean)
    .join(" and ");
  return (
    <div
      className={`${heading ? "border-t border-neutral-100 pt-3 dark:border-neutral-800" : ""} text-xs leading-snug text-neutral-500 dark:text-neutral-400`}
      data-testid="nearest-monitor"
    >
      {heading && <h3 className="text-sm font-medium text-neutral-700 dark:text-neutral-200">Air quality nearby</h3>}
      <div className="mt-1 space-y-1">
        {live && (
          <p data-testid="live-aqi">
            Current air quality: AQI {live.aqi} ({live.category}), mainly {pollutantLabel(live.pollutant)}, from the{" "}
            {formatMonitorName(live.siteName)} monitor ({live.reportingArea} reporting area), which can be miles from this address. Observed{" "}
            {formatObserved(live.observedAt)}. AirNow data is preliminary and may change after quality checks.
          </p>
        )}
        {lines.map(({ monitor, miles, pollutants }, i) => (
          <p key={monitor.id}>
            {i === 0 ? "Nearest air monitor" : `Nearest ${POLLUTANTS[pollutants[0]].label} monitor`}: {formatMonitorName(monitor.name)},{" "}
            {approximate && <ApproxMark className="mr-0.5" />}
            {formatMiles(miles, approximate)} · {year}{" "}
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
          Source: {sources}. {ENVIRONMENT_NOTE}{" "}
          <Link href="/methodology#air-monitors" className="text-blue-700 underline dark:text-blue-300">
            About these readings
          </Link>
        </p>
      </div>
    </div>
  );
}
