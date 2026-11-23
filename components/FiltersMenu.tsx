"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DATA_CENTER_STATUSES, STATUS_COLORS, STATUS_LABELS, type DataCenterStatus } from "@/lib/domain";

type Props = {
  selected: ReadonlySet<DataCenterStatus>;
  counts: Record<DataCenterStatus, number>;
  disputedOnly: boolean;
  disputedCount: number;
  onToggle: (status: DataCenterStatus) => void;
  onDisputedOnlyChange: (value: boolean) => void;
  onReset: () => void;
  onOpen?: () => void;
};

const row =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-800";
const count = "tabular-nums text-neutral-500 dark:text-neutral-400";

/**
 * A Filters button and its checklist, rendered as siblings so the parent flex row decides placement:
 * the list wraps onto its own line on phones and floats as a popover from md up.
 */
export default function FiltersMenu({
  selected,
  counts,
  disputedOnly,
  disputedCount,
  onToggle,
  onDisputedOnlyChange,
  onReset,
  onOpen,
}: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const changed = DATA_CENTER_STATUSES.filter((s) => !selected.has(s)).length + (disputedOnly ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!buttonRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-medium shadow-sm transition-colors hover:bg-neutral-50 aria-expanded:border-neutral-400 motion-reduce:transition-none dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        Filters
        {changed > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-xs font-semibold text-white">
            {changed}
            <span className="sr-only"> changed</span>
          </span>
        )}
      </button>
      <div
        ref={panelRef}
        id={panelId}
        hidden={!open}
        className="basis-full rounded-2xl border border-neutral-200 bg-white p-2 md:absolute md:top-full md:right-0 md:z-20 md:mt-2 md:w-80 md:shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
      >
        <fieldset>
          <legend className="px-2 pt-1 pb-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Data center status
          </legend>
          {DATA_CENTER_STATUSES.map((s) => (
            <label key={s} className={row}>
              <input type="checkbox" checked={selected.has(s)} onChange={() => onToggle(s)} className="size-4 accent-blue-600" />
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLORS[s] }} />
              <span className="flex-1">{STATUS_LABELS[s]}</span>
              <span className={count}>{counts[s]}</span>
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
          <span className={count}>{disputedCount}</span>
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
