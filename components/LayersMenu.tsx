"use client";

import Link from "next/link";
import { useId } from "react";
import { PIN_COLOR } from "@/lib/domain";
import { ENVIRONMENT_NOTE } from "@/lib/environment";
import { type MapBasemap, type MapLayers } from "@/lib/map-layers";
import Tooltip from "./Tooltip";

type Props = {
  layers: MapLayers;
  onChange: (patch: Partial<MapLayers>) => void;
  /** The map is zoomed out past the point where streams are drawn. */
  streamsTooFar?: boolean;
};

const cluster = "pointer-events-none absolute right-2.5 bottom-28 z-10 flex items-center gap-2";

const trigger =
  "pointer-events-auto inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[#fff8f1] text-neutral-800 shadow-md ring-1 ring-black/5 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-[#2a221b] dark:text-neutral-100 dark:ring-white/10 dark:hover:bg-neutral-800";

const panel =
  "fixed inset-x-0 top-auto bottom-0 z-30 m-0 h-fit max-h-[70dvh] w-full overflow-y-auto rounded-t-3xl border-0 bg-[#fff8f1] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-neutral-900 shadow-2xl backdrop:bg-black/30 md:inset-auto md:right-3 md:bottom-44 md:h-auto md:w-72 md:rounded-2xl md:p-3 md:shadow-lg md:ring-1 md:ring-black/5 md:backdrop:bg-transparent dark:bg-neutral-900 dark:text-neutral-100 md:dark:ring-white/10";

const row =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800";

export default function LayersMenu({ layers, onChange, streamsTooFar = false }: Props) {
  const panelId = useId();
  return (
    <>
      <div className={cluster}>
        <Tooltip label="Map layers" side="left">
          <button type="button" popoverTarget={panelId} aria-label="Map layers" data-map-overlay className={trigger}>
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="7" width="12" height="12" rx="2" />
              <rect x="9" y="3" width="12" height="12" rx="2" />
            </svg>
          </button>
        </Tooltip>
      </div>
      <div id={panelId} popover="auto" aria-label="Map layers" className={panel}>
        <div className="mb-1 flex items-center justify-between pl-2 md:hidden">
          <p className="font-semibold">Map layers</p>
          <Tooltip label="Close layers">
            <button type="button" popoverTarget={panelId} popoverTargetAction="hide" className="inline-flex size-11 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800" aria-label="Close layers">
              <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </Tooltip>
        </div>
        <div role="radiogroup" aria-label="Map type" className="grid grid-cols-2 gap-2 p-1">
          {(["default", "satellite"] as const).map((value) => (
            <label
              key={value}
              className="relative flex min-h-11 cursor-pointer flex-col items-center gap-1 rounded-xl p-1.5 text-sm font-medium text-neutral-700 has-checked:bg-neutral-100 has-checked:text-neutral-950 dark:text-neutral-200 dark:has-checked:bg-neutral-800 dark:has-checked:text-white"
            >
              <input
                type="radio"
                name="map-type"
                checked={layers.basemap === value}
                onChange={() => onChange({ basemap: value })}
                className="absolute inset-0 cursor-pointer appearance-none rounded-xl focus-visible:outline-2 focus-visible:outline-blue-600"
              />
              <BasemapThumb value={value} />
              {value === "default" ? "Default" : "Satellite"}
            </label>
          ))}
        </div>
        <div className="mx-2 my-1 border-t border-neutral-100 dark:border-neutral-800" />
        <label className={row}>
          <input
            type="checkbox"
            checked={layers.sites}
            onChange={(e) => onChange({ sites: e.target.checked })}
            className="size-4 accent-blue-600"
          />
          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: PIN_COLOR }} />
          Data centers
        </label>
        <label className={row}>
          <input
            type="checkbox"
            checked={layers.streams}
            onChange={(e) => onChange({ streams: e.target.checked })}
            className="size-4 accent-blue-600"
          />
          <span aria-hidden className="h-[3px] w-4 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
          <span className="min-w-0">
            Impaired streams
            {layers.streams && streamsTooFar && (
              <span role="status" className="block text-xs text-neutral-500 dark:text-neutral-400">
                Zoom in closer to see them
              </span>
            )}
          </span>
        </label>
        {layers.streams && <StreamsNote />}
      </div>
    </>
  );
}

/** Liberty's land, water, park, and road, so the Default choice matches the light map. */
function BasemapThumb({ value }: { value: MapBasemap }) {
  if (value === "satellite") {
    return (
      <span aria-hidden className="h-8 w-full rounded-lg bg-[linear-gradient(160deg,#3d6b48,#8d7344_48%,#243044)] ring-1 ring-black/10 dark:ring-white/15" />
    );
  }
  return (
    <span aria-hidden className="relative h-8 w-full overflow-hidden rounded-lg bg-[#f8f4f0] ring-1 ring-black/10">
      <span className="absolute top-1 right-1.5 h-5 w-2 rounded-full bg-[#9ec9e0]" />
      <span className="absolute bottom-1 left-1 h-3 w-6 rounded-sm bg-[#c5ddb0]" />
      <span className="absolute top-1/2 right-1 left-1 h-[3px] -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_1px_#e6cfc0]" />
    </span>
  );
}

function StreamsNote() {
  return (
    <p className="px-2 pt-1 text-xs text-neutral-600 dark:text-neutral-300">
      Streams that states reported to EPA as impaired (EPA ATTAINS), shown at neighborhood level. Tap one for its causes.{" "}
      {ENVIRONMENT_NOTE}{" "}
      <Link href="/methodology#impaired-streams" className="text-blue-700 underline dark:text-blue-300">
        About this layer
      </Link>
    </p>
  );
}
