import { JURISDICTIONS, type DataCenter } from "@/lib/domain";
import { formatAddress, formatMiles, withinSummary } from "@/lib/format";
import type { GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import AirPermitLine from "./AirPermitLine";
import NearestMonitor from "./NearestMonitor";
import StatusBadge from "./StatusBadge";

type Props = {
  result: GeocodeResult;
  /** Every site shown on the map, closest first. */
  ranked: { site: DataCenter; miles: number }[];
  onOpen: (id: string) => void;
  onDismiss: () => void;
};

const coverageList = JURISDICTIONS.map((j) => j.name).join(", ").replace(/, ([^,]*)$/, " and $1");

const card =
  "pointer-events-auto relative rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.1),0_10px_30px_-8px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10";

function Dismiss({ onDismiss }: { onDismiss: () => void }) {
  return (
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Clear result"
      className="absolute top-1 right-1 inline-flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
    >
      <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

function Notice({ tone, onDismiss, children }: { tone: "warn" | "error"; onDismiss: () => void; children: React.ReactNode }) {
  const accent = tone === "warn" ? "bg-amber-500" : "bg-red-500";
  return (
    <div role="status" className={`${card} flex gap-3 py-3.5 pr-12 pl-4 text-sm`}>
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${accent}`} />
      <div>{children}</div>
      <Dismiss onDismiss={onDismiss} />
    </div>
  );
}

/** The floating answer under the search bar: distance to the nearest site, which opens that site's details. */
export default function ResultCard({ result, ranked, onOpen, onDismiss }: Props) {
  if (result.status === "invalid" || result.status === "unavailable") {
    return (
      <Notice tone="error" onDismiss={onDismiss}>
        {result.message}
      </Notice>
    );
  }
  if (result.status === "no_match") {
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
        The Census geocoder couldn&apos;t find that address. Check the street number and spelling, and add the city or
        ZIP code.
      </Notice>
    );
  }
  if (!result.inCoverage) {
    const subject = result.address === LOCATION_LABEL ? "Your location is " : "This address is ";
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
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
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
        No data centers match your filters. Turn on more statuses to see distances.
      </Notice>
    );
  }
  const [value, unit] = formatMiles(first.miles).split(" ");
  return (
    <section aria-labelledby="result-heading" className={`${card} p-1.5`}>
      <h2 id="result-heading" className="truncate px-3 pt-1.5 pr-12 text-xs text-neutral-500 dark:text-neutral-400">
        {formatAddress(result.address)}
      </h2>
      <button
        type="button"
        onClick={() => onOpen(first.site.id)}
        className="group flex w-full items-center gap-3 rounded-[1.1rem] px-3 py-1.5 text-left transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-800"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-semibold tracking-tight tabular-nums">
              {value} <span className="text-lg font-normal tracking-normal text-neutral-500 dark:text-neutral-400">{unit}</span>
            </span>
            <span className="text-sm text-neutral-500 dark:text-neutral-400">to the nearest data center</span>
          </span>
          <span className="mt-1 block truncate font-medium">{first.site.name}</span>
          <span className="block">
            <StatusBadge dc={first.site} />
          </span>
          <AirPermitLine dc={first.site} className="block truncate text-sm text-neutral-600 dark:text-neutral-300" />
        </span>
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="size-5 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
      </button>
      <div className="space-y-1.5 px-3 pt-0.5 pb-2">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{withinSummary(ranked.map((r) => r.miles))}</p>
        {first.site.precision !== "exact" && (
          <p className="flex items-start gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            <svg aria-hidden viewBox="0 0 16 16" className="mt-px size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="8" cy="8" r="6.5" />
              <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
            </svg>
            This site&apos;s location is approximate, so the distance may be off by miles.
          </p>
        )}
        <NearestMonitor lat={result.lat} lon={result.lon} live={result.address !== LOCATION_LABEL} />
      </div>
      <Dismiss onDismiss={onDismiss} />
    </section>
  );
}
