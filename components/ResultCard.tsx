"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { capacityText, pointSentence, showsApproxDistance, STATUS_LABELS, type SitePin } from "@/lib/domain";
import { formatAddress, formatMiles, isApproximateOrigin, withinSummary } from "@/lib/format";
import { NO_MATCH_MESSAGE, type GeocodeResult } from "@/lib/geocode";
import { LOCATION_LABEL } from "@/lib/locate";
import AirPermitLine from "./AirPermitLine";
import { ApproxMark, DistanceLabel } from "./DistanceLabel";
import NearestMonitor from "./NearestMonitor";
import StatusBadge from "./StatusBadge";
import { useSiteDetail } from "./use-site-detail";
import Tooltip from "./Tooltip";

type Props = {
  result: GeocodeResult;
  /** Every site shown on the map, closest first; null while the sites load. */
  ranked: { site: SitePin; miles: number }[] | null;
  onOpen: (id: string) => void;
  onDismiss: () => void;
};

type RankedSite = { site: SitePin; miles: number };
type Found = Extract<GeocodeResult, { status: "ok" }>;

// The nearest site is the answer; the next few show whether it stands alone.
const NEXT_COUNT = 4;

/** The nearest site's capacity, once its record has loaded and the registry states one. */
function NearestCapacity({ site }: { site: SitePin }) {
  const detail = useSiteDetail(site);
  if (detail.status !== "ok" || detail.dc.capacityMw === null) return null;
  return (
    <span data-testid="nearest-capacity" className="mt-0.5 block text-sm text-neutral-600 tabular-nums dark:text-neutral-300">
      {capacityText(detail.dc.capacityMw)}
    </span>
  );
}

function Chevron() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-5 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none dark:text-neutral-500"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

const card =
  "pointer-events-auto relative rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.1),0_10px_30px_-8px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10";

function Dismiss({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Tooltip label="Clear result" className="absolute top-1 right-1 z-10">
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Clear result"
        className="inline-flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </Tooltip>
  );
}

function Notice({ tone, onDismiss, children }: { tone: "warn" | "error"; onDismiss: () => void; children: React.ReactNode }) {
  const accent = tone === "warn" ? "bg-amber-500" : "bg-red-500";
  return (
    <div role="status" className={`${card} flex gap-3 py-3.5 pr-12 pl-4 text-sm`}>
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${accent}`} />
      <div>{children}</div>
      <Dismiss onDismiss={onDismiss} />
    </div>
  );
}

/** Keeps Tab inside the dialog. A modal dialog blocks the page, but Tab can still leave it for the browser's own controls. */
function wrapTab(e: KeyboardEvent<HTMLDialogElement>) {
  if (e.key !== "Tab") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
  const [first, last] = [items[0], items.at(-1)];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last?.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first?.focus();
  }
}

function SiteDistanceButton({
  site,
  miles,
  onOpen,
  hint,
  originApproximate = false,
}: {
  site: SitePin;
  miles: number;
  onOpen: (id: string) => void;
  hint?: boolean;
  originApproximate?: boolean;
}) {
  const approximate = originApproximate || showsApproxDistance(site.precision);
  return (
    <button
      type="button"
      onClick={() => onOpen(site.id)}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-1 text-left transition-colors hover:bg-neutral-100 motion-reduce:transition-none dark:hover:bg-neutral-800"
    >
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 text-sm font-medium">{site.name}</span>
        <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
          {STATUS_LABELS[site.status]}
          {hint && showsApproxDistance(site.precision) && " · Approximate location"}
        </span>
      </span>
      <span className="shrink-0 text-sm text-neutral-700 tabular-nums dark:text-neutral-200">
        {approximate && <ApproxMark className="mr-0.5 font-normal text-neutral-500 dark:text-neutral-400" />}
        {formatMiles(miles, originApproximate)}
      </span>
    </button>
  );
}

/** Distance details: a centered modal from md up, a bottom sheet below that. */
function ResultDetails({
  result,
  first,
  next,
  onOpen,
  onClose,
  originApproximate,
}: {
  result: Found;
  first: RankedSite;
  next: RankedSite[];
  onOpen: (id: string) => void;
  onClose: () => void;
  originApproximate: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const hiding = useRef(false);

  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    hiding.current = false;
    dialog.showModal();
    return () => {
      hiding.current = true;
      dialog.close();
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      id="result-details"
      aria-labelledby="result-details-title"
      onClose={() => hiding.current || ref.current?.open || onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={wrapTab}
      className="detail-dialog fixed inset-x-0 top-auto bottom-0 m-0 flex max-h-[min(calc(100dvh-1.5rem),40rem)] w-full max-w-none flex-col overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-black/40 not-open:hidden md:inset-0 md:m-auto md:h-fit md:max-h-[min(86dvh,880px)] md:w-[min(92vw,640px)] md:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100"
    >
      <header className="sticky top-0 z-10 border-b border-neutral-100 bg-white px-5 pt-4 pb-3 md:px-7 md:pt-6 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-start gap-3">
          <h2 id="result-details-title" className="min-w-0 flex-1 text-base leading-snug font-semibold text-balance md:text-lg">
            {formatAddress(result.address)}
          </h2>
          <Tooltip label="Close">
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
          </Tooltip>
        </div>
      </header>
      <div className="space-y-4 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-7 md:pb-7">
        <p data-testid="precision-note" className="text-sm text-neutral-600 dark:text-neutral-300">
          {pointSentence(first.site.precision)}
        </p>
        <div>
          <SiteDistanceButton site={first.site} miles={first.miles} onOpen={onOpen} originApproximate={originApproximate} />
          <AirPermitLine dc={first.site} className="block px-3 text-sm text-neutral-600 dark:text-neutral-300" />
        </div>
        {next.length > 0 && (
          <div>
            <h3 className="px-3 text-xs font-medium text-neutral-500 dark:text-neutral-400">Next closest</h3>
            <ol>
              {next.map(({ site, miles }) => (
                <li key={site.id}>
                  <SiteDistanceButton site={site} miles={miles} onOpen={onOpen} hint originApproximate={originApproximate} />
                </li>
              ))}
            </ol>
          </div>
        )}
        <NearestMonitor lat={result.lat} lon={result.lon} live={result.address !== LOCATION_LABEL} approximate={originApproximate} />
      </div>
    </dialog>
  );
}

/** The floating answer under the search bar: distance to the nearest site. The card opens the rest. */
export default function ResultCard({ result, ranked, onOpen, onDismiss }: Props) {
  const place = result.status === "ok" ? `${result.address}\n${result.lat}\n${result.lon}` : "";
  const [openPlace, setOpenPlace] = useState<string | null>(null);
  const detailsOpen = place !== "" && openPlace === place;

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
      <section aria-label="Search result" aria-busy className={`${card} px-4 py-3.5 pr-12 text-sm`}>
        <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{formatAddress(result.address)}</p>
        <p className="mt-1">Finding the nearest data centers…</p>
        <Dismiss onDismiss={onDismiss} />
      </section>
    );
  }

  const [first, ...rest] = ranked;
  if (!first) {
    return (
      <Notice tone="warn" onDismiss={onDismiss}>
        No data centers match your filters. Turn on more statuses to see distances.
      </Notice>
    );
  }
  const originApproximate = isApproximateOrigin(result.address);
  const milesText = formatMiles(first.miles, originApproximate);
  const [value, unit] = milesText.split(" ");
  const next = rest.slice(0, NEXT_COUNT);
  const approximate = originApproximate || showsApproxDistance(first.site.precision);
  const placeLabel = formatAddress(result.address);
  return (
    <div className={card}>
      <section aria-labelledby="result-heading" className="p-1.5" onClick={() => setOpenPlace(place)}>
        <h2 id="result-heading" className="flex h-11 items-center px-3 pr-14 text-xs text-neutral-500 dark:text-neutral-400">
          <span className="min-w-0 flex-1 truncate">{placeLabel}</span>
        </h2>
        <button
          type="button"
          aria-label="Show distance details"
          aria-haspopup="dialog"
          aria-expanded={detailsOpen}
          aria-controls="result-details"
          onClick={() => setOpenPlace(place)}
          className="group w-full cursor-pointer rounded-[1.1rem] px-3 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <DistanceLabel className="block w-full text-xs font-semibold tracking-wide text-neutral-500 md:inline md:w-auto dark:text-neutral-400" />
                <span className="flex w-full items-baseline text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums md:w-auto dark:text-neutral-50">
                  {approximate && <ApproxMark className="mr-1 font-normal text-neutral-500 dark:text-neutral-400" />}
                  <span>
                    {value}{" "}
                    <span className="text-lg font-normal tracking-normal text-neutral-500 dark:text-neutral-400">{unit}</span>
                  </span>
                </span>
              </span>
            </span>
            <span data-testid="result-details-arrow" className="inline-flex size-11 shrink-0 items-center justify-center">
              <Chevron />
            </span>
          </span>
          <span className="mt-1 block min-w-0">
            <span data-testid="result-name" className="line-clamp-2 font-medium">
              {first.site.name}
            </span>
            <span data-testid="result-capacity" className="block empty:hidden">
              <NearestCapacity site={first.site} />
            </span>
            <span className="mt-0.5 block">
              <StatusBadge dc={first.site} />
            </span>
          </span>
          <span className="mt-1 block text-sm text-neutral-600 dark:text-neutral-300">{withinSummary(ranked.map((r) => r.miles))}</span>
        </button>
      </section>
      <Dismiss onDismiss={onDismiss} />
      {detailsOpen &&
        createPortal(
          <ResultDetails
            result={result}
            first={first}
            next={next}
            onOpen={onOpen}
            onClose={() => setOpenPlace(null)}
            originApproximate={originApproximate}
          />,
          document.body,
        )}
    </div>
  );
}
