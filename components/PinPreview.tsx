import type { SitePin } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import { DeepDataBadge } from "./AirPermitLine";
import PrecisionNote from "./PrecisionNote";
import StatusBadge from "./StatusBadge";
import { useSiteDetail } from "./use-site-detail";

type Props = { sites: SitePin[]; milesFrom: (site: SitePin) => number | null; onOpen: (id: string) => void };

/** The operator is in the state's detail file, which loads while the preview is open; the line keeps its height meanwhile. */
function Operator({ site }: { site: SitePin }) {
  const detail = useSiteDetail(site);
  const text = detail.status === "ok" ? detail.dc.operator || "Operator not stated" : detail.status === "error" ? "Operator not loaded" : "\u00a0";
  return <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{text}</p>;
}

/** The small card over a pin; a point shared by several sites lists each of them. */
export default function PinPreview({ sites, milesFrom, onOpen }: Props) {
  return (
    <div
      data-testid="pin-preview"
      style={{ maxHeight: "var(--dc-preview-max, min(60dvh, 28rem))" }}
      className="w-[min(17rem,calc(100vw-4rem))] divide-y divide-neutral-100 overflow-y-auto overscroll-contain dark:divide-neutral-800"
    >
      {sites.length > 1 && (
        <p className="pb-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">{sites.length} data centers at this point</p>
      )}
      {sites.map((site) => {
        const miles = milesFrom(site);
        return (
          <div key={site.id} className="py-2 first:pt-0 last:pb-0">
            <Operator site={site} />
            <p className="mt-0.5 leading-snug font-semibold text-balance">{site.name}</p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="flex items-center gap-2">
                <StatusBadge dc={site} />
                <DeepDataBadge id={site.id} />
              </span>
              {miles !== null && (
                <span className="text-sm text-neutral-600 tabular-nums dark:text-neutral-300">
                  {site.precision !== "exact" && <span className="sr-only">about </span>}
                  {formatMiles(miles)} from your search
                </span>
              )}
            </div>
            <PrecisionNote precision={site.precision} className="mt-1.5" />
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
