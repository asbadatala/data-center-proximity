import { JURISDICTIONS, type DataCenter } from "@/lib/domain";
import { formatAddress, formatMiles, withinSummary } from "@/lib/format";
import type { GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import NearestMonitor from "./NearestMonitor";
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
        <p className="font-medium">{formatAddress(result.address)}</p>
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
  const [value, unit] = formatMiles(first.miles).split(" ");
  return (
    <section aria-labelledby="result-heading" className="border-b border-neutral-200 pb-4 dark:border-neutral-800">
      <h2 id="result-heading" className="truncate text-sm text-neutral-500 dark:text-neutral-400">
        {formatAddress(result.address)}
      </h2>
      <button
        type="button"
        onClick={() => onSelect(first.site.id)}
        className="-mx-2 mt-1 block w-[calc(100%+1rem)] rounded-xl px-2 py-2 text-left transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-900"
      >
        <span className="block text-4xl font-semibold tracking-tight tabular-nums">
          {value} <span className="text-xl font-normal tracking-normal text-neutral-500 dark:text-neutral-400">{unit}</span>
        </span>
        <span className="block text-sm text-neutral-500 dark:text-neutral-400">to the nearest data center</span>
        <span className="mt-3 block font-medium">{first.site.name}</span>
        <span className="mt-0.5 block">
          <StatusBadge dc={first.site} />
        </span>
      </button>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">{withinSummary(ranked.map((r) => r.miles))}</p>
      {first.site.precision !== "exact" && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          <svg aria-hidden viewBox="0 0 16 16" className="mt-px size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="8" cy="8" r="6.5" />
            <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
          </svg>
          This site&apos;s location is approximate, so the distance may be off by miles.
        </p>
      )}
      <NearestMonitor lat={result.lat} lon={result.lon} />
    </section>
  );
}
