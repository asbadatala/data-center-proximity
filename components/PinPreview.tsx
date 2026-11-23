import type { DataCenter } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import StatusBadge from "./StatusBadge";

type Props = { sites: DataCenter[]; milesFrom: (site: DataCenter) => number | null; onOpen: (id: string) => void };

/** The small card over a pin; a point shared by several sites lists each of them. */
export default function PinPreview({ sites, milesFrom, onOpen }: Props) {
  return (
    <div data-testid="pin-preview" className="w-[min(17rem,calc(100vw-4rem))] divide-y divide-neutral-100 dark:divide-neutral-800">
      {sites.length > 1 && (
        <p className="pb-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">{sites.length} data centers at this point</p>
      )}
      {sites.map((site) => {
        const miles = milesFrom(site);
        return (
          <div key={site.id} className="py-2 first:pt-0 last:pb-0">
            <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{site.operator || "Operator not stated"}</p>
            <p className="mt-0.5 leading-snug font-semibold text-balance">{site.name}</p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <StatusBadge dc={site} />
              {miles !== null && (
                <span className="text-sm text-neutral-600 tabular-nums dark:text-neutral-300">{formatMiles(miles)} from your search</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onOpen(site.id)}
              className="mt-2.5 inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-full bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 motion-reduce:transition-none dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              Read more<span className="sr-only"> about {site.name}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
