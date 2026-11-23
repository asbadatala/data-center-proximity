import Link from "next/link";
import airMonitorsJson from "@/data/air-monitors.json";
import { ENVIRONMENT_NOTE, nearestMonitors, POLLUTANTS, type AirMonitorsDataset } from "@/lib/environment";
import { formatMiles } from "@/lib/format";

const airMonitors = airMonitorsJson as AirMonitorsDataset;

/** "Nearest air monitor: Lee District Park, 1.8 mi · 2025 PM2.5 avg 6.2 µg/m³ (federal limit 9)". */
export default function NearestMonitor({ lat, lon }: { lat: number; lon: number }) {
  const lines = nearestMonitors(lat, lon, airMonitors.monitors);
  if (!lines.length) return null;
  return (
    <div className="mt-3 space-y-1 text-xs text-neutral-500 dark:text-neutral-400" data-testid="nearest-monitor">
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
  );
}
