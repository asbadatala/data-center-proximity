"use client";

import { useState, type ReactNode, type Ref } from "react";
import { DISTANCE_BAND_COLORS, DISTANCE_BAND_LABELS } from "@/lib/domain";

const SHORT_LABELS = ["<¼", "¼–½", "½–1", "1–3", "3–5", "5+"];

type Props = {
  bands: ReadonlySet<number>;
  counts: number[] | null;
  /** What each parcel is, e.g. "homes". */
  noun: string;
  onToggle: (band: number) => void;
  /** More map key entries under the bands. */
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
};

/** Floating distance legend; each band is a toggle button, and its count shows on hover, focus or tap. */
export default function DistanceLegend({ bands, counts, noun, onToggle, children, ref }: Props) {
  const [hint, setHint] = useState<number | null>(null);
  const caption =
    hint === null
      ? "Miles to nearest data center · tap to filter"
      : `${DISTANCE_BAND_LABELS[hint]}: ${counts ? counts[hint].toLocaleString() : "…"} ${noun}${bands.has(hint) ? "" : " (hidden)"}`;
  const last = DISTANCE_BAND_LABELS.length - 1;
  return (
    <div
      ref={ref}
      data-map-overlay
      className="absolute right-[68px] bottom-14 left-3 z-10 space-y-1.5 rounded-2xl bg-white/95 px-2 pt-1.5 pb-0.5 shadow-lg ring-1 ring-black/5 backdrop-blur md:right-auto md:bottom-14 md:left-4 md:w-100 dark:bg-neutral-900/90 dark:ring-white/10"
    >
      <div
        role="group"
        aria-label={`${noun[0].toUpperCase()}${noun.slice(1)} by distance to the nearest data center. Each band can be shown or hidden.`}
      >
        <p aria-hidden className="truncate px-1 text-xs font-medium text-neutral-700 dark:text-neutral-200">
          {caption}
        </p>
        <div className="flex">
          {DISTANCE_BAND_LABELS.map((label, i) => {
            const on = bands.has(i);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                aria-label={counts ? `${label}, ${counts[i].toLocaleString()} ${noun}` : label}
                onClick={() => {
                  onToggle(i);
                  setHint(i);
                }}
                onPointerEnter={() => setHint(i)}
                onPointerLeave={() => setHint(null)}
                onFocus={() => setHint(i)}
                onBlur={() => setHint(null)}
                className="flex min-h-11 flex-1 flex-col items-stretch justify-center gap-1 rounded-md focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <span
                  aria-hidden
                  className={`h-2.5 transition-opacity motion-reduce:transition-none ${i === 0 ? "rounded-l-full" : ""} ${i === last ? "rounded-r-full" : ""}`}
                  style={{ background: DISTANCE_BAND_COLORS[i], opacity: on ? 1 : 0.18 }}
                />
                <span
                  aria-hidden
                  className={`text-center text-[11px] tabular-nums ${on ? "text-neutral-700 dark:text-neutral-200" : "text-neutral-400 line-through dark:text-neutral-500"}`}
                >
                  {SHORT_LABELS[i]}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {children && <div className="-mt-1 space-y-1.5 px-1 pb-1.5">{children}</div>}
    </div>
  );
}
