"use client";

import Link from "next/link";
import { useId, useRef } from "react";
import { CANCELLED_PIN, DENIED_PIN } from "@/components/data-center-layers";
import { PIN_COLOR } from "@/lib/domain";
import { SITE_NAME } from "@/lib/site";
import { SATELLITE_ATTRIBUTION, type MapBasemap } from "@/lib/map-layers";
import { floatingPanel } from "./FiltersMenu";
import { iconButton } from "./SearchForm";
import ThemeToggle from "./ThemeToggle";
import Tooltip from "./Tooltip";

const linkClass = "text-blue-700 underline underline-offset-2 dark:text-blue-300";

/** Settings, in the search bar, plus the short credit in the map corner that opens the same sheet. */
export default function AppMenu({ siteCount, basemap }: { siteCount: number | null; basemap: MapBasemap }) {
  const credit =
    basemap === "satellite" ? `${SITE_NAME} · © ${SATELLITE_ATTRIBUTION}` : `${SITE_NAME} · © OpenStreetMap · Sue registry`;
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const creditsRef = useRef<HTMLElement>(null);
  const openAtCredits = useRef(false);
  const showCredits = () => {
    openAtCredits.current = true;
    requestAnimationFrame(() => creditsRef.current?.scrollIntoView({ block: "start" }));
  };
  return (
    <>
      <Tooltip label="Settings">
        <button type="button" popoverTarget={panelId} aria-label="Settings" className={iconButton}>
          <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
          </svg>
        </button>
      </Tooltip>
      <button
        type="button"
        popoverTarget={panelId}
        data-map-overlay
        onClick={showCredits}
        className={
          basemap === "satellite"
            ? "pointer-events-auto fixed bottom-2 left-2 z-10 block max-w-[calc(100%-5.5rem)] min-h-11 rounded-lg bg-white/95 px-2 py-1.5 text-left text-[11px] leading-snug text-neutral-800 underline decoration-neutral-400 underline-offset-2 shadow-md ring-1 ring-black/5 focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-neutral-900/95 dark:text-neutral-100 dark:ring-white/10"
            : "pointer-events-auto fixed bottom-1 left-2 z-10 inline-flex min-h-11 items-end pb-1 text-[11px] leading-none text-neutral-800 underline decoration-neutral-400 underline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-neutral-100 dark:decoration-neutral-500"
        }
      >
        {credit}
      </button>
      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        aria-label="Settings"
        className={floatingPanel}
        onToggle={() => {
          if (openAtCredits.current) creditsRef.current?.scrollIntoView({ block: "start" });
          openAtCredits.current = false;
        }}
      >
        <div className="space-y-3 p-2 text-sm">
          <h2 className="text-base leading-snug font-semibold">Settings</h2>
          <ThemeToggle />
          <h3 className="text-base leading-snug font-semibold">How far is this home from a data center?</h3>
          <p className="text-neutral-600 dark:text-neutral-300">
            Search any US street address, or use your location, to see how far it is from the nearest of{" "}
            {siteCount === null ? "the" : siteCount.toLocaleString("en-US")} tracked data centers in the country.
            Hover or tap a dot for a summary. Sites that share a point are listed together.
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Straight-line distances to each site&apos;s map point, not driving distance. Most sites are listed only at
            city or county level, so their distances are approximate and labeled that way. Those sites are hollow dots.
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-neutral-600 dark:text-neutral-300">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full border border-white" style={{ background: PIN_COLOR }} />
              Street or exact
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full border-[1.5px] bg-white dark:bg-neutral-900" style={{ borderColor: PIN_COLOR }} />
              Approximate
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full border border-white" style={{ background: DENIED_PIN }} />
              Denied (under appeal)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: CANCELLED_PIN, opacity: 0.55 }} />
              Cancelled or withdrawn
            </span>
          </p>
          <section ref={creditsRef} aria-labelledby={`${panelId}-credits`} className="space-y-1.5 scroll-mt-2">
            <h3 id={`${panelId}-credits`} className="font-semibold">
              Sources and credits
            </h3>
            <ul className="space-y-1.5 text-xs text-neutral-600 dark:text-neutral-300">
              <li>
                Data centers:{" "}
                <a href="https://suedatacenters.org/data-centers/data" target="_blank" rel="noopener" className={linkClass}>
                  SueDataCenters.org
                </a>{" "}
                (CC BY 4.0)
              </li>
              <li>
                Address suggestions:{" "}
                <a href="https://photon.komoot.io" target="_blank" rel="noopener" className={linkClass}>
                  Photon
                </a>
                , ©{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" className={linkClass}>
                  OpenStreetMap
                </a>
              </li>
              <li>
                Satellite imagery: {SATELLITE_ATTRIBUTION}.{" "}
                <a href="https://www.esri.com/en-us/legal/terms/data-attributions" target="_blank" rel="noopener" className={linkClass}>
                  Esri data attributions
                </a>
              </li>
              <li>
                Base map:{" "}
                <a href="https://openfreemap.org" target="_blank" rel="noopener" className={linkClass}>
                  OpenFreeMap
                </a>
                , ©{" "}
                <a href="https://openmaptiles.org" target="_blank" rel="noopener" className={linkClass}>
                  OpenMapTiles
                </a>
                , ©{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" className={linkClass}>
                  OpenStreetMap contributors
                </a>
              </li>
              <li>Air quality: EPA AirNow and the EPA Air Quality System</li>
              <li>
                Impaired streams: EPA{" "}
                <a href="https://www.epa.gov/waterdata/attains" target="_blank" rel="noopener" className={linkClass}>
                  ATTAINS
                </a>
              </li>
            </ul>
          </section>
          <Link
            href="/methodology"
            onClick={() => panelRef.current?.hidePopover()}
            className="inline-flex min-h-11 items-center font-medium text-blue-700 underline dark:text-blue-300"
          >
            Methodology and sources
          </Link>
        </div>
      </div>
    </>
  );
}
