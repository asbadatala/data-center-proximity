"use client";

import { DATA_CENTER_STATUSES, STATUS_COLORS, STATUS_LABELS, type DataCenterStatus } from "@/lib/domain";

type Props = {
  selected: ReadonlySet<DataCenterStatus>;
  counts: Record<DataCenterStatus, number>;
  disputedOnly: boolean;
  disputedCount: number;
  onToggle: (status: DataCenterStatus) => void;
  onDisputedOnlyChange: (value: boolean) => void;
};

const chip =
  "inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-blue-600";

export default function StatusFilter({ selected, counts, disputedOnly, disputedCount, onToggle, onDisputedOnlyChange }: Props) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">Data center status</legend>
      <div className="flex flex-wrap gap-2">
        {DATA_CENTER_STATUSES.map((s) => {
          const on = selected.has(s);
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(s)}
              className={`${chip} ${on ? "border-neutral-800 bg-neutral-900 text-white" : "border-neutral-300 bg-white text-neutral-500"}`}
            >
              <span
                aria-hidden
                className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white"
                style={{ background: on ? STATUS_COLORS[s] : "transparent", borderColor: STATUS_COLORS[s], borderWidth: 2 }}
              />
              {STATUS_LABELS[s]}
              <span className={on ? "text-neutral-300" : "text-neutral-400"}>{counts[s]}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={disputedOnly}
          onClick={() => onDisputedOnlyChange(!disputedOnly)}
          className={`${chip} ${disputedOnly ? "border-neutral-800 bg-neutral-900 text-white" : "border-neutral-300 bg-white text-neutral-700"}`}
        >
          <span aria-hidden className="h-3 w-3 shrink-0 rounded-full border-[3px] border-neutral-900 bg-white" />
          Only contested, opposed or in litigation
          <span className={disputedOnly ? "text-neutral-300" : "text-neutral-400"}>{disputedCount}</span>
        </button>
      </div>
    </fieldset>
  );
}
