"use client";

import { useState } from "react";
import { showsApproxDistance, type SitePin } from "@/lib/domain";
import { formatAddress, formatMiles, isApproximateOrigin } from "@/lib/format";
import { NO_MATCH_MESSAGE, type GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import { ApproxMark } from "./DistanceLabel";
import InfoTip from "./InfoTip";
import NearestMonitor, { AirQualityNote } from "./NearestMonitor";

type Props = {
  result: GeocodeResult;
  /** Every site shown on the map, closest first; null while the sites load. */
  ranked: { site: SitePin; miles: number }[] | null;
  onOpen: (id: string) => void;
  onDismiss: () => void;
};

type Found = Extract<GeocodeResult, { status: "ok" }>;

/** Shrinks to the room left in the search column and scrolls inside, so an opened air section never runs off screen. */
const card =
  "pointer-events-auto relative flex min-h-0 shrink flex-col overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.1),0_10px_30px_-8px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10";

function Dismiss({ onDismiss }: { onDismiss: () => void }) {
  return (
    <button
        type="button"
        onClick={onDismiss}
        aria-label="Clear result"
        className="absolute top-1 right-1 z-10 inline-flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
  );
}

/** A message in place of the answer. `tone` stays for callers; the text carries it, with no colored dot. */
function Notice({ onDismiss, children }: { tone: "warn" | "error"; onDismiss: () => void; children: React.ReactNode }) {
  return (
    <div role="status" className={`${card} py-3.5 pr-12 pl-4 text-sm`}>
      <div>{children}</div>
      <Dismiss onDismiss={onDismiss} />
    </div>
  );
}

const NEAREST_COUNT = 5;

/** One line of the list: the site's name, how far it is, and a chevron that says it opens that site's details. */
function SiteRow({ site, miles, onOpen, originApproximate }: { site: SitePin; miles: number; onOpen: (id: string) => void; originApproximate: boolean }) {
  const approximate = originApproximate || showsApproxDistance(site.precision);
  return (
    <button
      type="button"
      onClick={() => onOpen(site.id)}
      className="group flex min-h-11 w-full items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3 text-left transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-blue-600 motion-reduce:transition-none dark:hover:bg-neutral-800"
    >
      <span data-testid="result-name" className="min-w-0 flex-1 line-clamp-2 text-sm">
        {site.name}
      </span>
      <span className="shrink-0 text-sm font-medium text-neutral-900 tabular-nums dark:text-neutral-50">
        {approximate && <ApproxMark className="mr-0.5 font-normal text-neutral-500 dark:text-neutral-400" />}
        {formatMiles(miles, originApproximate)}
      </span>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="size-4 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none dark:text-neutral-500"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </button>
  );
}

/** Air quality at the searched point, folded away until asked for; the lookup waits until it's opened. */
function AirQuality({ result, approximate }: { result: Found; approximate: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      data-testid="air-quality"
      className="group relative mt-1 pt-px before:absolute before:inset-x-1.5 before:top-0 before:border-t before:border-neutral-100 before:content-[''] dark:before:border-neutral-800"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      {/* Same insets and chevron column as the site rows above, so the chevrons line up. It points down, not right:
          this row opens in place rather than opening a page, and it flips when open. */}
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3 text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 flex-1 items-center gap-2">
          {/* Named for the point it measures from, so it can't be mistaken for a site's own air quality. */}
          <span>Air quality near {result.address === LOCATION_LABEL ? "your location" : "this address"}</span>
          <InfoTip label="About air quality readings">
            <AirQualityNote />
          </InfoTip>
        </span>
        <svg
          aria-hidden
          data-testid="air-quality-chevron"
          viewBox="0 0 24 24"
          className="size-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-180 motion-reduce:transition-none dark:text-neutral-500"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      {open && (
        <div className="px-3 pt-1 pb-2">
          <NearestMonitor lat={result.lat} lon={result.lon} live={result.address !== LOCATION_LABEL} approximate={approximate} />
        </div>
      )}
    </details>
  );
}

/** The answer's place while a search is running: what was searched, and placeholder rows where the list will be. */
export function SearchingCard({ address }: { address: string }) {
  return (
    <section aria-label="Searching" aria-busy data-testid="searching-card" className={`${card} p-1.5`}>
      <p className="flex min-h-11 items-center px-3 text-sm">
        <span className="min-w-0 flex-1 truncate">
          Searching{address.trim() ? <> for <span className="font-semibold">{address.trim()}</span></> : ""}…
        </span>
      </p>
      <div aria-hidden className="space-y-3 px-3 pt-1 pb-3">
        {[80, 65, 72].map((w) => (
          <div key={w} className="flex items-center gap-3">
            <div className="h-3 animate-pulse rounded-full bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-700" style={{ width: `${w}%` }} />
            <div className="ml-auto h-3 w-10 animate-pulse rounded-full bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-700" />
          </div>
        ))}
      </div>
    </section>
  );
}

/** The floating answer under the search bar: the nearest data centers, closest first. Each opens its own details. */
export default function ResultCard({ result, ranked, onOpen, onDismiss }: Props) {
  if (result.status === "invalid" || result.status === "unavailable") {
    return (
      <Notice tone="error" onDismiss={onDismiss}>
        {result.message}
      </Notice>
    );
  }
  if (result.status === "no_match") {
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
        {NO_MATCH_MESSAGE}
      </Notice>
    );
  }
  if (!ranked) {
    return (
      <section aria-busy className={`${card} px-4 py-3.5 pr-12 text-sm`}>
        <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{formatAddress(result.address)}</p>
        <p className="mt-1">Finding the nearest data centers…</p>
        <Dismiss onDismiss={onDismiss} />
      </section>
    );
  }
  if (!ranked[0]) {
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
        No data centers match your filters. Turn on more statuses to see distances.
      </Notice>
    );
  }
  const originApproximate = isApproximateOrigin(result.address);
  const nearest = ranked.slice(0, NEAREST_COUNT);
  return (
    <div className={card}>
      {/* The address and the close button stay put; the sites and air quality scroll beneath them. */}
      <section aria-labelledby="result-heading" className="flex min-h-0 flex-col">
        <h2 id="result-heading" className="m-1.5 mb-0 flex min-h-11 shrink-0 items-center px-3 pr-12 text-sm font-semibold">
          <span className="min-w-0 flex-1 truncate">{formatAddress(result.address)}</span>
        </h2>
        <div data-testid="result-scroll" className="min-h-0 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
          <ol aria-label="Nearest data centers">
            {nearest.map(({ site, miles }) => (
              <li key={site.id}>
                <SiteRow site={site} miles={miles} onOpen={onOpen} originApproximate={originApproximate} />
              </li>
            ))}
          </ol>
          <AirQuality result={result} approximate={originApproximate} />
        </div>
      </section>
      <Dismiss onDismiss={onDismiss} />
    </div>
  );
}
