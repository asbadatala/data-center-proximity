import type { DataCenter } from "@/lib/domain";
import { formatMiles, placeName } from "@/lib/format";
import StatusBadge from "./StatusBadge";

type Props = { dc: DataCenter; milesFromHome: number | null; onBack: () => void };

export default function DataCenterDetail({ dc, milesFromHome, onBack }: Props) {
  return (
    <article aria-labelledby="dc-name" className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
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
        <p className="rounded-lg bg-neutral-100 px-3 py-2 text-sm">
          <span className="font-semibold">{formatMiles(milesFromHome)}</span> in a straight line from the address you
          searched.
        </p>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-neutral-500">Operator</dt>
        <dd>{dc.operator || "Not stated in source"}</dd>
        <dt className="text-neutral-500">Location</dt>
        <dd>{placeName(dc) || "Not stated in source"}</dd>
        {dc.capacityMw !== null && (
          <>
            <dt className="text-neutral-500">Capacity</dt>
            <dd>{dc.capacityMw.toLocaleString()} MW</dd>
          </>
        )}
        <dt className="text-neutral-500">Map point</dt>
        <dd>
          {dc.precision === "exact"
            ? "Site location"
            : "Approximate (a city or county center), so distances to this site can be off by miles"}
        </dd>
        <dt className="text-neutral-500">Source</dt>
        <dd className="space-y-1">
          {dc.profileUrl ? (
            <a
              href={dc.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-blue-700 underline"
            >
              SueDataCenters.org registry record
            </a>
          ) : (
            <span>SueDataCenters.org registry</span>
          )}
          <span className="block text-neutral-500">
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
    </article>
  );
}
