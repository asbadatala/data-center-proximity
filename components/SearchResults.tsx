import { JURISDICTIONS, type DataCenter } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import type { GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import StatusBadge from "./StatusBadge";

type Props = {
  result: GeocodeResult;
  nearest: { site: DataCenter; miles: number }[];
  visibleCount: number;
  onSelect: (id: string) => void;
};

const coverageList = JURISDICTIONS.map((j) => j.name).join(", ").replace(/, ([^,]*)$/, " and $1");

function Notice({ tone, children }: { tone: "warn" | "error"; children: React.ReactNode }) {
  const cls = tone === "warn" ? "border-amber-300 bg-amber-50" : "border-red-300 bg-red-50";
  return (
    <div role="status" className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export default function SearchResults({ result, nearest, visibleCount, onSelect }: Props) {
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

  const [first, ...rest] = nearest;
  return (
    <section aria-labelledby="results-heading" className="space-y-3">
      <h2 id="results-heading" className="text-sm text-neutral-600">
        {result.address}
      </h2>
      {!first ? (
        <Notice tone="warn">No data centers match your status filters. Turn on more statuses to see distances.</Notice>
      ) : (
        <>
          <button
            type="button"
            onClick={() => onSelect(first.site.id)}
            className="block w-full rounded-xl border border-neutral-200 p-3 text-left hover:border-neutral-400"
          >
            <span className="block text-sm text-neutral-600">Nearest data center</span>
            <span className="block text-3xl font-semibold tracking-tight">{formatMiles(first.miles)}</span>
            <span className="mt-1 block font-medium">{first.site.name}</span>
            <span className="mt-1 block">
              <StatusBadge dc={first.site} />
            </span>
            {first.site.precision !== "exact" && (
              <span className="mt-2 block text-xs text-amber-800">
                This site&apos;s location is approximate, so the distance may be off by miles.
              </span>
            )}
          </button>
          {rest.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Next closest</h3>
              <ul className="divide-y divide-neutral-100">
                {rest.map(({ site, miles }) => (
                  <li key={site.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(site.id)}
                      className="flex min-h-11 w-full items-center gap-3 py-2 text-left hover:bg-neutral-50"
                    >
                      <span className="w-16 shrink-0 font-semibold tabular-nums">{formatMiles(miles)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{site.name}</span>
                        <StatusBadge dc={site} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-neutral-500">
            Straight-line distance to each site&apos;s center point, among the {visibleCount} sites that match your status
            filters. Not driving distance.
          </p>
        </>
      )}
    </section>
  );
}
