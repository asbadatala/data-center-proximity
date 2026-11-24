"use client";

import { useEffect, useRef, useState } from "react";
import type { DataCenter } from "@/lib/domain";
import { formatMiles, placeName } from "@/lib/format";
import AirPermitLine from "./AirPermitLine";
import EnvironmentalContext from "./EnvironmentalContext";
import StatusBadge from "./StatusBadge";

type Props = { dc: DataCenter; milesFromHome: number | null; onClose: () => void };

// How far the phone sheet must be dragged down before letting go closes it.
const DISMISS_PX = 120;

/** All of a site's details: a centered modal from md up, a full-height bottom sheet below that. */
export default function DataCenterDetail({ dc, milesFromHome, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const hiding = useRef(false);
  const dragStart = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);

  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    hiding.current = false;
    dialog.showModal();
    // Also runs when navigation hides this route, so closing here must not clear the selection.
    return () => {
      hiding.current = true;
      dialog.close();
      const pin = document.querySelector<HTMLElement>(`[data-pin~="${CSS.escape(dc.id)}"]`);
      (opener?.isConnected && opener !== document.body ? opener : pin)?.focus({ preventScroll: true });
    };
  }, [dc.id]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dc-name"
      // A close queued by an earlier cleanup can arrive after the dialog has reopened.
      onClose={() => hiding.current || ref.current?.open || onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={dragY ? { translate: `0 ${dragY}px` } : undefined}
      className="detail-dialog fixed inset-x-0 top-auto bottom-0 m-0 flex h-[calc(100dvh-1.5rem)] max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-3xl bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-black/40 not-open:hidden md:inset-0 md:m-auto md:h-fit md:max-h-[min(86dvh,880px)] md:w-[min(92vw,680px)] md:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100"
    >
      <header
        className="shrink-0 touch-none border-b border-neutral-100 px-5 pt-2 pb-4 md:touch-auto md:px-7 md:pt-7 dark:border-neutral-800"
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
          dragStart.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => dragStart.current !== null && setDragY(Math.max(0, e.clientY - dragStart.current))}
        onPointerUp={() => {
          dragStart.current = null;
          if (dragY > DISMISS_PX) onClose();
          else setDragY(0);
        }}
        onPointerCancel={() => {
          dragStart.current = null;
          setDragY(0);
        }}
      >
        <span aria-hidden className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-neutral-300 md:hidden dark:bg-neutral-700" />
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="dc-name" className="text-xl leading-snug font-semibold text-balance md:text-2xl">
              {dc.name}
            </h2>
            <div className="mt-1.5">
              <StatusBadge dc={dc} />
            </div>
            <AirPermitLine dc={dc} className="mt-0.5 block text-sm text-neutral-600 dark:text-neutral-300" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-7 md:pb-7">
        {milesFromHome !== null && (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            <span className="block text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-50">
              {formatMiles(milesFromHome)}
            </span>
            in a straight line from the address you searched.
          </p>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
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
      </div>
    </dialog>
  );
}
