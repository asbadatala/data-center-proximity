import { previewFacts, showsApproxDistance, STATUS_LABELS, RECEPTION_LABELS, type SitePin } from "@/lib/domain";
import { formatMiles } from "@/lib/format";
import AirPermitLine from "./AirPermitLine";
import { ApproxMark } from "./DistanceLabel";
import PrecisionNote from "./PrecisionNote";
import { useSiteDetail } from "./use-site-detail";

type Props = { sites: SitePin[]; milesFrom: (site: SitePin) => number | null; onOpen: (id: string) => void };

/** Operator, status, reception and capacity. Status shows at once; the rest fills in as the record loads. */
function FactLine({ site }: { site: SitePin }) {
  const detail = useSiteDetail(site);
  const facts =
    detail.status === "ok"
      ? previewFacts(detail.dc)
      : detail.status === "error"
        ? "Details not loaded"
        : [STATUS_LABELS[site.status], site.reception ? RECEPTION_LABELS[site.reception] : null].filter(Boolean).join(" · ");
  return (
    <p data-testid="preview-facts" className="mt-1 text-sm leading-snug text-neutral-600 dark:text-neutral-300">
      {facts || "\u00a0"}
    </p>
  );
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
            {miles !== null && (
              <p data-testid="preview-distance" className="text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-50">
                {showsApproxDistance(site.precision) && (
                  <ApproxMark className="mr-1 text-lg font-normal tracking-normal text-neutral-500 dark:text-neutral-400" />
                )}
                <span>{formatMiles(miles)}</span>
                <span className="sr-only"> from your search</span>
              </p>
            )}
            <p className={`${miles !== null ? "mt-0.5" : ""} leading-snug font-semibold text-balance`}>{site.name}</p>
            <FactLine site={site} />
            <PrecisionNote precision={site.precision} className="mt-1.5" />
            <AirPermitLine dc={site} className="mt-1 block text-sm text-neutral-600 dark:text-neutral-300" />
            <button
              type="button"
              onClick={() => onOpen(site.id)}
              className="mt-1 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-blue-300"
            >
              Details<span className="sr-only"> about {site.name}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
