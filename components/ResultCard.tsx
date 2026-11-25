import { capacityText, showsApproxDistance, STATUS_LABELS, type SitePin } from "@/lib/domain";
import { formatAddress, formatMiles, withinSummary } from "@/lib/format";
import { NO_MATCH_MESSAGE, type GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import AirPermitLine from "./AirPermitLine";
import { ApproxMark, DistanceLabel } from "./DistanceLabel";
import NearestMonitor from "./NearestMonitor";
import PrecisionNote from "./PrecisionNote";
import StatusBadge from "./StatusBadge";
import { useSiteDetail } from "./use-site-detail";

type Props = {
  result: GeocodeResult;
  /** Every site shown on the map, closest first; null while the sites load. */
  ranked: { site: SitePin; miles: number }[] | null;
  onOpen: (id: string) => void;
  onDismiss: () => void;
};

// The nearest site is the answer; the next few show whether it stands alone.
const NEXT_COUNT = 4;

const isApproximate = (site: SitePin) => site.precision !== "exact";

/** The nearest site's capacity, once its record has loaded and the registry states one. */
function NearestCapacity({ site }: { site: SitePin }) {
  const detail = useSiteDetail(site);
  if (detail.status !== "ok" || detail.dc.capacityMw === null) return null;
  return (
    <span data-testid="nearest-capacity" className="shrink-0 text-sm text-neutral-600 tabular-nums dark:text-neutral-300">
      {capacityText(detail.dc.capacityMw)}
    </span>
  );
}

function Chevron() {
  return (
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
  );
}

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
        {NO_MATCH_MESSAGE}
      </Notice>
    );
  }
  if (!ranked) {
    return (
      <section aria-label="Search result" aria-busy className={`${card} px-4 py-3.5 pr-12 text-sm`}>
        <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{formatAddress(result.address)}</p>
        <p className="mt-1">Finding the nearest data centers…</p>
        <Dismiss onDismiss={onDismiss} />
      </section>
    );
  }

  const [first, ...rest] = ranked;
  if (!first) {
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
        No data centers match your filters. Turn on more statuses to see distances.
      </Notice>
    );
  }
  const milesText = formatMiles(first.miles);
  const [value, unit] = milesText.split(" ");
  const next = rest.slice(0, NEXT_COUNT);
  const approximate = showsApproxDistance(first.site.precision);
  return (
    <section aria-labelledby="result-heading" className={`${card} p-1.5`}>
      <h2
        id="result-heading"
        className="max-md:sr-only md:truncate md:px-3 md:pt-1.5 md:pr-12 md:text-xs md:text-neutral-500 md:dark:text-neutral-400"
      >
        {formatAddress(result.address)}
      </h2>
      <button
        type="button"
        onClick={() => onOpen(first.site.id)}
        className="group flex w-full items-center gap-3 rounded-[1.1rem] px-3 py-1.5 text-left transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-800"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <DistanceLabel className="block w-full pr-12 text-xs font-semibold tracking-wide text-neutral-500 md:inline md:w-auto md:pr-0 dark:text-neutral-400" />
            <span className="flex w-full items-baseline text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums md:w-auto dark:text-neutral-50">
              {approximate && <ApproxMark className="mr-1 font-normal text-neutral-500 dark:text-neutral-400" />}
              <span>
                {value} <span className="text-lg font-normal tracking-normal text-neutral-500 dark:text-neutral-400">{unit}</span>
              </span>
            </span>
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-x-2 md:flex-col md:items-start md:gap-y-0">
            <span className="flex min-w-0 items-center gap-x-2 md:w-full">
              <span className="min-w-0 truncate font-medium">{first.site.name}</span>
              <NearestCapacity site={first.site} />
            </span>
            <span className="shrink-0">
              <StatusBadge dc={first.site} />
            </span>
          </span>
          <AirPermitLine dc={first.site} className="hidden truncate text-sm text-neutral-600 md:block dark:text-neutral-300" />
        </span>
        <Chevron />
      </button>
      <div className="space-y-1.5 px-3 pt-0.5 pb-1">
        <PrecisionNote precision={first.site.precision} compact />
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{withinSummary(ranked.map((r) => r.miles))}</p>
      </div>
      {next.length > 0 && (
        <div className="hidden border-t border-neutral-100 pt-1 md:block dark:border-neutral-800">
          <h3 className="px-3 pt-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">Next closest</h3>
          <ol>
            {next.map(({ site, miles }) => (
              <li key={site.id}>
                <button
                  type="button"
                  onClick={() => onOpen(site.id)}
                  className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-1 text-left transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-800"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{site.name}</span>
                    <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
                      {STATUS_LABELS[site.status]}
                      {isApproximate(site) && " · Approximate location"}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm text-neutral-700 tabular-nums dark:text-neutral-200">
                    {showsApproxDistance(site.precision) && (
                      <ApproxMark className="mr-0.5 font-normal text-neutral-500 dark:text-neutral-400" />
                    )}
                    {formatMiles(miles)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      {/* The site sheet has permits, not this address's monitor, so phones open it from here. */}
      <div className="px-3 pb-1">
        <input id="result-air-quality" type="checkbox" className="peer sr-only md:hidden" />
        <label
          htmlFor="result-air-quality"
          data-testid="air-quality-toggle"
          className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl text-neutral-400 peer-checked:[&_svg]:rotate-180 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600 md:hidden dark:text-neutral-500"
        >
          <span className="sr-only">Show air quality nearby</span>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="size-5 transition-transform motion-reduce:transition-none"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </label>
        <div className="max-md:hidden max-md:peer-checked:block">
          <NearestMonitor lat={result.lat} lon={result.lon} live={result.address !== LOCATION_LABEL} />
        </div>
      </div>
      <Dismiss onDismiss={onDismiss} />
    </section>
  );
}
