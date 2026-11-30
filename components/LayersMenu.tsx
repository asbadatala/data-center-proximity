"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { CANCELLED_PIN, DENIED_PIN } from "@/components/data-center-layers";
import { DATA_CENTER_STATUSES, PIN_COLOR, STATUS_LABELS, type DataCenterStatus } from "@/lib/domain";
import { type MapBasemap, type MapLayers } from "@/lib/map-layers";
import InfoTip from "./InfoTip";
import ThemeToggle from "./ThemeToggle";
import Tooltip from "./Tooltip";

// The context layer rows, their legends and their labels load with the open panel, not with the page.
const ContextLayerRows = dynamic(() => import("./ContextLayerRows"));

/** Which data centers are drawn, by status. */
export type SiteFilters = {
  /** Sites the filters keep, so the Data centers row can say how many are on the map. */
  shown: number;
  selected: ReadonlySet<DataCenterStatus>;
  counts: Record<DataCenterStatus, number>;
  onToggle: (status: DataCenterStatus) => void;
};

type Props = {
  layers: MapLayers;
  onChange: (patch: Partial<MapLayers>) => void;
  /** The status filters, shown under Data centers while that layer is on. */
  filters?: SiteFilters;
  /** The map is zoomed out past the point where streams are drawn. */
  streamsTooFar?: boolean;
};

const cluster = "pointer-events-none absolute right-2.5 bottom-28 z-10 flex items-center gap-2";

const trigger =
  "pointer-events-auto inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[#fff8f1] text-neutral-800 shadow-md ring-1 ring-black/5 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-[#2a221b] dark:text-neutral-100 dark:ring-white/10 dark:hover:bg-neutral-800";

const panel =
  "fixed inset-x-0 top-auto bottom-0 z-30 m-0 h-fit max-h-[70dvh] w-full overflow-y-auto rounded-t-3xl border-0 bg-[#fff8f1] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-neutral-900 shadow-2xl backdrop:bg-black/30 md:inset-auto md:right-3 md:bottom-44 md:h-auto md:max-h-[calc(100dvh-12rem)] md:w-80 md:rounded-2xl md:p-3 md:shadow-lg md:ring-1 md:ring-black/5 md:backdrop:bg-transparent dark:bg-neutral-900 dark:text-neutral-100 md:dark:ring-white/10";

const row =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800";
const count = "tabular-nums text-neutral-500 dark:text-neutral-400";

export default function LayersMenu({ layers, onChange, filters, streamsTooFar = false }: Props) {
  const panelId = useId();
  const statusesId = useId();
  // The status list is folded away until opened from the Data centers row.
  const [statusesOpen, setStatusesOpen] = useState(false);
  // The panel is a native popover; its toggle event keeps aria-expanded on the button in step for screen readers.
  const [panelOpen, setPanelOpen] = useState(false);
  const streamCount = useStreamCount();
  return (
    <>
      <div className={cluster}>
        <Tooltip label="Map layers" side="left">
          <button
            type="button"
            popoverTarget={panelId}
            aria-label="Map layers"
            aria-expanded={panelOpen}
            aria-controls={panelId}
            data-map-overlay
            className={trigger}
          >
            {/* Three flat squares stacked, seen at an angle: the usual map-layers mark, not two offset squares (copy). */}
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3 21 8l-9 5-9-5 9-5z" />
              <path d="m3 12 9 5 9-5" />
              <path d="m3 16 9 5 9-5" />
            </svg>
          </button>
        </Tooltip>
      </div>
      {/* A link out closes the panel first: the page is kept alive while hidden, and a panel left open there comes back
          open but blank, so the next tap on Layers would close it instead of opening it. */}
      <div
        id={panelId}
        popover="auto"
        aria-label="Map layers"
        className={panel}
        onToggle={(e) => setPanelOpen((e as unknown as { newState: string }).newState === "open")}
        onClick={(e) => {
          if ((e.target as Element).closest("a[href]")) (e.currentTarget as HTMLElement).hidePopover();
        }}
      >
        <div className="mb-1 flex items-center justify-between pl-2 md:hidden">
          <p className="font-semibold">Map layers</p>
          <button type="button" popoverTarget={panelId} popoverTargetAction="hide" className="inline-flex size-11 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800" aria-label="Close layers">
            <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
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
        {/* The chevron sits beside the name, so the count stays in the same right-hand column as the streams count. */}
        <div className="flex items-center">
          <label className={`${row} min-w-0`}>
            <input
              type="checkbox"
              checked={layers.sites}
              onChange={(e) => onChange({ sites: e.target.checked })}
              className="size-4 accent-blue-600"
            />
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: PIN_COLOR }} />
            <span>Data centers</span>
          </label>
          {layers.sites && filters && (
            <button
              type="button"
              aria-label="Data center statuses"
              aria-expanded={statusesOpen}
              aria-controls={statusesId}
              onClick={() => setStatusesOpen((open) => !open)}
              className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              <svg aria-hidden viewBox="0 0 16 16" className={`size-4 transition-transform motion-reduce:transition-none ${statusesOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 6l4 4 4-4" />
              </svg>
            </button>
          )}
          {filters && <span className={`${count} ml-auto px-2 text-sm`}>{filters.shown.toLocaleString("en-US")}</span>}
        </div>
        {layers.sites && filters && <StatusFilters id={statusesId} open={statusesOpen} filters={filters} />}
        <label className={`${row} relative`}>
          <input
            type="checkbox"
            checked={layers.streams}
            onChange={(e) => onChange({ streams: e.target.checked })}
            className="size-4 accent-blue-600"
          />
          <span aria-hidden className="h-[3px] w-4 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
          <span className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1">
              Impaired waters
              <InfoTip label="About impaired waters" align="row">
                Streams, rivers, lakes and bays that states reported to EPA as impaired. Being near a data center doesn&apos;t mean it
                caused any of these readings.{" "}
                <Link href="/methodology#impaired-waters" className="underline">
                  About this layer
                </Link>
              </InfoTip>
            </span>
            {layers.streams && streamsTooFar && (
              <span role="status" className="block text-xs text-neutral-500 dark:text-neutral-400">
                Zoom in closer to see them
              </span>
            )}
          </span>
          {streamCount !== null && <span className={count}>{streamCount.toLocaleString("en-US")}</span>}
        </label>
        {/* The three context layers load with the open panel, not with the page. */}
        {panelOpen && <ContextLayerRows />}
        <div className="mx-2 my-2 border-t border-neutral-100 dark:border-neutral-800" />
        <div className="px-1">
          <ThemeToggle />
        </div>
        <Link href="/methodology" className="mt-1 inline-flex min-h-11 items-center px-2 text-sm font-medium text-blue-700 underline dark:text-blue-300">
          About this map
        </Link>
      </div>
    </>
  );
}

// EPA's nationwide count changes once a reporting cycle, so one answer per page load is enough.
let streamCountRequest: Promise<number | null> | null = null;
function loadStreamCount(): Promise<number | null> {
  streamCountRequest ??= fetch("/api/streams/count")
    .then((res) => (res.ok ? (res.json() as Promise<{ count?: number }>) : null))
    .then((body) => (typeof body?.count === "number" ? body.count : null))
    .catch(() => null)
    .then((count) => {
      // A failed lookup is asked again the next time the panel renders.
      if (count === null) streamCountRequest = null;
      return count;
    });
  return streamCountRequest;
}

/** Impaired waters EPA lists nationwide, or null until known (and when EPA is down: no number, no error). */
function useStreamCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void loadStreamCount().then((n) => live && setCount(n));
    return () => {
      live = false;
    };
  }, []);
  return count;
}

/** The statuses to draw, indented under Data centers and folded away until opened from its row. */
function StatusFilters({ id, open, filters }: { id: string; open: boolean; filters: SiteFilters }) {
  const { selected, counts, onToggle } = filters;
  return (
    <div id={id} hidden={!open} className="mb-1 ml-[15px] border-l border-neutral-200 pl-[34px] dark:border-neutral-700">
      <fieldset>
        <legend className="sr-only">Data center status</legend>
        {DATA_CENTER_STATUSES.map((s) => (
          <label key={s} className={row}>
            <input type="checkbox" checked={selected.has(s)} onChange={() => onToggle(s)} className="size-4 accent-blue-600" />
            <StatusDot status={s} />
            <span className="flex-1">{STATUS_LABELS[s]}</span>
            <span className={count}>{counts[s].toLocaleString("en-US")}</span>
          </label>
        ))}
      </fieldset>
      <p className="flex items-center gap-2 px-2 pt-1 pb-2 text-xs text-neutral-500 dark:text-neutral-400">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full border-[1.5px] bg-white dark:bg-neutral-900" style={{ borderColor: PIN_COLOR }} />
        A hollow dot is an approximate location.
      </p>
    </div>
  );
}

/** The dot each status draws on the map, so the list doubles as the legend. */
function StatusDot({ status }: { status: DataCenterStatus }) {
  if (status === "cancelled") return <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: CANCELLED_PIN, opacity: 0.55 }} />;
  const color = status === "denied_under_appeal" ? DENIED_PIN : PIN_COLOR;
  return <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />;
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
