"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { aqiRequestUrl, formatObserved, pollutantLabel, readAqiResponse, type AqiReading } from "@/lib/airnow";
import {
  MONITOR_NEARBY_MILES,
  MONITOR_REGIONAL_MILES,
  nearestMonitors,
  POLLUTANTS,
  readMonitorsDataset,
  trendSummary,
  type AirMonitorsDataset,
  type MonitorReading,
  type Pollutant,
} from "@/lib/environment";
import { formatMiles, formatMonitorName } from "@/lib/format";
import { AIR_MONITORS_DATA_VERSION } from "@/lib/dataset-version";
import { ApproxMark } from "./DistanceLabel";
import TrendChart from "./TrendChart";

const MONITORS_URL = `/data/air-monitors.json?v=${encodeURIComponent(AIR_MONITORS_DATA_VERSION)}`;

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

/**
 * The current AirNow reading for a point: undefined while it loads (and when live lookups are off), null once the
 * lookup is done without a reading, so the card can say there isn't one rather than leave a silent gap.
 */
function useLiveAqi(lat: number, lon: number, enabled: boolean): AqiReading | null | undefined {
  const url = enabled ? aqiRequestUrl(lat, lon) : null;
  const [loaded, setLoaded] = useState<{ url: string; reading: AqiReading | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => setLoaded({ url, reading: readAqiResponse(json) }))
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ url, reading: null });
      });
    return () => controller.abort();
  }, [url]);
  return loaded?.url === url ? loaded.reading : undefined;
}

const row = "flex items-baseline justify-between gap-3";
const sub = "mt-0.5 text-xs text-neutral-500 dark:text-neutral-400";
const muted = "text-neutral-500 dark:text-neutral-400";

/** One pollutant: the year's average against its annual limit, then the worst days or hours against the short-term limit, the trend, and where it was measured. */
function Reading({
  p,
  r,
  year,
  trendFrom,
  monitorName,
  miles,
  approximate,
}: {
  p: Pollutant;
  r: MonitorReading;
  year: number | undefined;
  trendFrom: number | undefined;
  monitorName: string;
  miles: number;
  approximate: boolean;
}) {
  const { label, unit, standard, peakStandard, peakLabel } = POLLUTANTS[p];
  const trend = r.trend && trendFrom !== undefined ? trendSummary(r.trend, trendFrom) : null;
  return (
    <li data-testid={`reading-${p}`}>
      <h4 className="font-semibold">{label}</h4>
      <div className={`${row} mt-1`} data-testid={`mean-${p}`}>
        <span className={muted}>{year} average</span>
        <span className="tabular-nums">
          <span className="font-semibold">{r.mean.toFixed(1)}</span> {unit}
          <span className={muted}> · Healthy limit {standard}</span>
        </span>
      </div>
      {r.peak !== undefined && (
        <div className={`${row} mt-0.5`} data-testid={`peak-${p}`}>
          <span className={muted}>{peakLabel === "worst days" ? "Worst days" : "Worst hours"}</span>
          <span className="tabular-nums">
            <span className={r.peak > peakStandard ? "font-semibold text-amber-800 dark:text-amber-300" : ""}>{r.peak.toFixed(1)}</span> {unit}
            <span className={muted}> · Healthy limit {peakStandard}</span>
          </span>
        </div>
      )}
      {trend && r.trend && trendFrom !== undefined && (
        <div className="mt-2" data-testid={`trend-${p}`}>
          {/* The chart's accessible name carries the summary a screen reader would otherwise miss. */}
          <TrendChart values={r.trend} from={trendFrom} limit={standard} unit={unit} label={`${label} yearly average`} summary={trend} />
        </div>
      )}
      <p className={sub}>
        {formatMonitorName(monitorName)} · {approximate && <ApproxMark className="mr-0.5" />}
        {formatMiles(miles, approximate)}
        {miles > MONITOR_REGIONAL_MILES && " · Regional reading, not local"}
      </p>
    </li>
  );
}

/**
 * Air quality near a point, one row per pollutant: the year's average and its limit, the worst days or hours and
 * their short-term limit, a five-year trend, and where it was measured. When AirNow has a current reading, that leads.
 * A pollutant with no monitor in range says so rather than disappearing. `live` is off for a device location, which
 * the app promises never leaves the browser; the live lookup goes through our server. Sources and caveats are in
 * the info note beside the section's heading, not here.
 */
export default function NearestMonitor({
  lat,
  lon,
  live: allowLive = true,
  approximate = false,
}: {
  lat: number;
  lon: number;
  live?: boolean;
  /** The point is a ZIP centroid, an approximate site pin or another rough origin, so the monitor distance is too. */
  approximate?: boolean;
}) {
  const live = useLiveAqi(lat, lon, allowLive);
  const airMonitors = useMonitors();
  const lines = useMemo(() => (airMonitors ? nearestMonitors(lat, lon, airMonitors.monitors) : []), [airMonitors, lat, lon]);
  if (!airMonitors && !live) return null;
  const year = airMonitors?.year;
  // One row per pollutant, each naming the monitor that measured it.
  const readings = lines.flatMap(({ monitor, miles, pollutants }) => pollutants.map((p) => ({ p, monitor, miles })));
  const missing = airMonitors ? (Object.keys(POLLUTANTS) as Pollutant[]).filter((p) => !readings.some((r) => r.p === p)) : [];
  return (
    <ul data-testid="nearest-monitor" className="space-y-3 text-sm text-neutral-800 dark:text-neutral-100">
      {live && (
        <li data-testid="live-aqi">
          <div className={row}>
            <span className="font-medium">Current AQI</span>
            <span className="tabular-nums">
              <span className="font-semibold">{live.aqi}</span> · {live.category}
            </span>
          </div>
          <p className={sub}>
            Mainly {pollutantLabel(live.pollutant)} · {formatMonitorName(live.siteName)} monitor
            {live.reportingArea && ` (${live.reportingArea})`} · Observed{" "}
            {formatObserved(live.observedAt)}
          </p>
        </li>
      )}
      {live === null && (
        <li data-testid="no-live-aqi" className={row}>
          <span className="font-medium">Current AQI</span>
          <span className={muted}>No current reading nearby</span>
        </li>
      )}
      {readings.map(({ p, monitor, miles }) => (
        <Reading
          key={p}
          p={p}
          r={monitor.readings[p]!}
          year={year}
          trendFrom={airMonitors?.trendFrom}
          monitorName={monitor.name}
          miles={miles}
          approximate={approximate}
        />
      ))}
      {missing.map((p) => (
        <li key={p} data-testid={`no-monitor-${p}`}>
          <h4 className="font-semibold">{POLLUTANTS[p].label}</h4>
          <p className={`mt-1 ${muted}`}>No monitor within {MONITOR_NEARBY_MILES} mi</p>
        </li>
      ))}
    </ul>
  );
}

/** Where the readings come from and what they can't say, for the info note beside each "Air quality near …" heading. */
export function AirQualityNote() {
  return (
    <>
      Yearly readings from EPA monitors. Current AQI is from EPA AirNow: preliminary, and maybe miles away.
      &ldquo;Worst&rdquo; rows catch short bursts, like backup generators, that an average hides. Being near a data
      center doesn&apos;t mean it caused these readings.{" "}
      <Link href="/methodology#air-monitors" className="underline">
        About these readings
      </Link>
    </>
  );
}
