import { DISTANCE_BAND_COLORS, JURISDICTIONS, type DataCenter } from "@/lib/domain";
import { formatMiles, withinSummary } from "@/lib/format";
import { distanceBand } from "@/lib/geo";
import type { GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import StatusBadge from "./StatusBadge";

type Props = {
  result: GeocodeResult;
  /** Every site shown on the map, closest first. */
  ranked: { site: DataCenter; miles: number }[];
  onSelect: (id: string) => void;
};

const coverageList = JURISDICTIONS.map((j) => j.name).join(", ").replace(/, ([^,]*)$/, " and $1");

function Notice({ tone, children }: { tone: "warn" | "error"; children: React.ReactNode }) {
  const cls =
    tone === "warn"
      ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
      : "border-red-200 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100";
  return (
    <div role="status" className={`rounded-2xl border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export default function ResultCard({ result, ranked, onSelect }: Props) {
  if (result.status === "invalid") return <Notice tone="error">{result.message}</Notice>;
  if (result.status === "unavailable") return <Notice tone="error">{result.message}</Notice>;
  if (result.status === "no_match") {
    return (
      <Notice tone="warn">
        The Census geocoder couldn&apos;t find that address. Check the street number and spelling, and add the city or
        ZIP code.
      </Notice>
    );
  }
  if (!result.inCoverage) {
    const subject = result.address === LOCATION_LABEL ? "Your location is " : "This address is ";
    return (
      <Notice tone="warn">
        <p className="font-medium">{result.address}</p>
        <p className="mt-1">
          {result.countyName ? `This address is in ${result.countyName}, ` : subject}
          outside the area this tool covers. It covers {coverageList}.
        </p>
      </Notice>
    );
  }

  const first = ranked[0];
  if (!first) {
    return <Notice tone="warn">No data centers match your filters. Turn on more statuses to see distances.</Notice>;
  }
  return (
    <section
      aria-labelledby="result-heading"
      className="relative overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-1.5"
        style={{ background: DISTANCE_BAND_COLORS[distanceBand(first.miles)] }}
      />
      <h2 id="result-heading" className="truncate pt-4 pr-4 pl-5 text-xs text-neutral-500 dark:text-neutral-400">
        {result.address}
      </h2>
      <button
        type="button"
        onClick={() => onSelect(first.site.id)}
        className="block w-full pt-1 pr-4 pb-4 pl-5 text-left transition-colors hover:bg-neutral-50 motion-reduce:transition-none dark:hover:bg-neutral-800/60"
      >
        <span className="block text-5xl font-semibold tracking-tight tabular-nums">{formatMiles(first.miles)}</span>
        <span className="block text-sm text-neutral-600 dark:text-neutral-300">to the nearest data center</span>
        <span className="mt-3 block font-medium">{first.site.name}</span>
        <span className="mt-1 block">
          <StatusBadge dc={first.site} />
        </span>
        <span className="mt-3 block text-sm text-neutral-600 dark:text-neutral-300">
          {withinSummary(ranked.map((r) => r.miles))}
        </span>
      </button>
      {first.site.precision !== "exact" && (
        <p className="border-t border-neutral-100 py-2 pr-4 pl-5 text-xs text-amber-800 dark:border-neutral-800 dark:text-amber-300">
          This site&apos;s location is approximate, so the distance may be off by miles.
        </p>
      )}
    </section>
  );
}
