"use client";

import Link from "next/link";
import { useId, useState } from "react";
import airMonitorsJson from "@/data/air-monitors.json";
import { ENVIRONMENT_NOTE, nearestMonitors, POLLUTANTS, type AirMonitorsDataset } from "@/lib/environment";
import { formatMiles } from "@/lib/format";

const airMonitors = airMonitorsJson as AirMonitorsDataset;

/**
 * A collapsed "Air quality nearby" row with the nearest reading; expanded, "Nearest air monitor: Lee District Park,
 * 1.8 mi · 2025 PM2.5 avg 6.2 µg/m³ (federal limit 9)" and the source.
 */
export default function NearestMonitor({ lat, lon }: { lat: number; lon: number }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const lines = nearestMonitors(lat, lon, airMonitors.monitors);
  if (!lines.length) return null;
  const { monitor, miles, pollutants } = lines[0];
  const { label, unit } = POLLUTANTS[pollutants[0]];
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
        className="flex min-h-11 w-full items-center gap-2 text-left"
      >
        <span className="shrink-0 font-medium text-neutral-700 dark:text-neutral-200">Air quality nearby</span>{" "}
        <span className="min-w-0 flex-1 truncate tabular-nums">
          {label} {monitor.readings[pollutants[0]]!.mean.toFixed(1)} {unit} · {formatMiles(miles)}
        </span>
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div id={detailsId} hidden={!open} className="space-y-1 pb-1">
        {lines.map(({ monitor, miles, pollutants }, i) => (
          <p key={monitor.id}>
            {i === 0 ? "Nearest air monitor" : `Nearest ${POLLUTANTS[pollutants[0]].label} monitor`}: {monitor.name},{" "}
            {formatMiles(miles)} · {airMonitors.year}{" "}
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
          Source: EPA Air Quality System, {airMonitors.year} annual means. {ENVIRONMENT_NOTE}{" "}
          <Link href="/methodology#air-monitors" className="text-blue-700 underline dark:text-blue-300">
            About these readings
          </Link>
        </p>
      </div>
    </div>
  );
}
