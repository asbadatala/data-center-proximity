"use client";

import { useId } from "react";
import { DATA_CENTER_STATUSES, STATUS_LABELS, type DataCenterStatus } from "@/lib/domain";
import { iconButton } from "./SearchForm";
import Tooltip from "./Tooltip";

type Props = {
  selected: ReadonlySet<DataCenterStatus>;
  counts: Record<DataCenterStatus, number>;
  disputedOnly: boolean;
  disputedCount: number;
  onToggle: (status: DataCenterStatus) => void;
  onDisputedOnlyChange: (value: boolean) => void;
  onReset: () => void;
};

const row =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-800";
const count = "tabular-nums text-neutral-500 dark:text-neutral-400";

/** Floating panel under the search bar from md up; below that, a sheet from the bottom of the screen. */
export const floatingPanel =
  "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[80dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border-0 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-neutral-900 shadow-2xl backdrop:bg-black/30 md:top-[76px] md:right-auto md:bottom-auto md:left-4 md:w-[400px] md:rounded-2xl md:p-2 md:ring-1 md:ring-black/5 md:backdrop:bg-transparent dark:bg-neutral-900 dark:text-neutral-100 md:dark:ring-white/10";

/** A Filters button for the search bar and its checklist popover. */
export default function FiltersMenu({ selected, counts, disputedOnly, disputedCount, onToggle, onDisputedOnlyChange, onReset }: Props) {
  const panelId = useId();
  const changed = DATA_CENTER_STATUSES.filter((s) => !selected.has(s)).length + (disputedOnly ? 1 : 0);

  return (
    <>
      <Tooltip label="Filters">
        <button type="button" popoverTarget={panelId} className={`${iconButton} relative`}>
          <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="8" cy="17" r="2" />
          </svg>
          <span className="sr-only">Filters</span>
          {changed > 0 && (
            <span className="absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-semibold text-white">
              {changed}
              <span className="sr-only"> changed</span>
            </span>
          )}
        </button>
      </Tooltip>
      <div id={panelId} popover="auto" aria-label="Filters" className={floatingPanel}>
        <div className="flex items-center justify-between pl-2 md:hidden">
          <p className="font-semibold">Filters</p>
          <Tooltip label="Done">
            <button type="button" popoverTarget={panelId} popoverTargetAction="hide" className={iconButton} aria-label="Done">
              <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </Tooltip>
        </div>
        <fieldset>
          <legend className="px-2 pt-1 pb-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">Data center status</legend>
          {DATA_CENTER_STATUSES.map((s) => (
            <label key={s} className={row}>
              <input type="checkbox" checked={selected.has(s)} onChange={() => onToggle(s)} className="size-4 accent-blue-600" />
              <span className="flex-1">{STATUS_LABELS[s]}</span>
              <span className={count}>{counts[s].toLocaleString("en-US")}</span>
            </label>
          ))}
        </fieldset>
        <div className="mx-2 my-1 border-t border-neutral-100 dark:border-neutral-800" />
        <label className={row}>
          <input
            type="checkbox"
            checked={disputedOnly}
            onChange={(e) => onDisputedOnlyChange(e.target.checked)}
            className="size-4 accent-blue-600"
          />
          <span aria-hidden className="size-2.5 shrink-0 rounded-full border-2 border-neutral-900 bg-white dark:border-neutral-100" />
          <span className="flex-1">Only contested, opposed or in litigation</span>
          <span className={count}>{disputedCount.toLocaleString("en-US")}</span>
        </label>
        {changed > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="mt-1 min-h-11 w-full rounded-lg text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/50"
          >
            Show all data centers
          </button>
        )}
      </div>
    </>
  );
}
