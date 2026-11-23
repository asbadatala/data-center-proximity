import type { DataCenter } from "@/lib/domain";
import { formatMiles, placeName } from "@/lib/format";
import EnvironmentalContext from "./EnvironmentalContext";
import StatusBadge from "./StatusBadge";

type Props = { dc: DataCenter; milesFromHome: number | null; onBack: () => void };

export default function DataCenterDetail({ dc, milesFromHome, onBack }: Props) {
  return (
    <article aria-labelledby="dc-name" className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/50"
      >
        <span aria-hidden>←</span> Back
      </button>
      <div>
        <h2 id="dc-name" className="text-lg font-semibold leading-snug">
          {dc.name}
        </h2>
        <div className="mt-1">
          <StatusBadge dc={dc} />
        </div>
      </div>

      {milesFromHome !== null && (
        <p className="rounded-2xl bg-neutral-100 px-4 py-3 text-sm dark:bg-neutral-900">
          <span className="font-semibold">{formatMiles(milesFromHome)}</span> in a straight line from the address you
          searched.
        </p>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-neutral-500 dark:text-neutral-400">Operator</dt>
        <dd>{dc.operator || "Not stated in source"}</dd>
        <dt className="text-neutral-500 dark:text-neutral-400">Location</dt>
        <dd>{placeName(dc) || "Not stated in source"}</dd>
        {dc.capacityMw !== null && (
          <>
            <dt className="text-neutral-500 dark:text-neutral-400">Capacity</dt>
            <dd>{dc.capacityMw.toLocaleString()} MW</dd>
          </>
        )}
        <dt className="text-neutral-500 dark:text-neutral-400">Map point</dt>
        <dd>
          {dc.precision === "exact"
            ? "Site location"
            : "Approximate (a city or county center), so distances to this site can be off by miles"}
        </dd>
        <dt className="text-neutral-500 dark:text-neutral-400">Source</dt>
        <dd className="space-y-1">
          {dc.profileUrl ? (
            <a
              href={dc.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300"
            >
              SueDataCenters.org registry record
            </a>
          ) : (
            <span>SueDataCenters.org registry</span>
          )}
          <span className="block text-neutral-500 dark:text-neutral-400">
            {[
              dc.sourceConfidence && `Confidence: ${dc.sourceConfidence}`,
              dc.sourceCount !== null && `${dc.sourceCount} cited source${dc.sourceCount === 1 ? "" : "s"}`,
              dc.recordUpdated && `updated ${dc.recordUpdated}`,
            ]
              .filter(Boolean)
              .join(", ")}
          </span>
        </dd>
      </dl>
      <EnvironmentalContext dc={dc} />
    </article>
  );
}
