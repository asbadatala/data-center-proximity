"use client";

import Link from "next/link";
import { useId, useRef } from "react";
import { floatingPanel } from "./FiltersMenu";
import { iconButton } from "./SearchForm";
import ThemeToggle from "./ThemeToggle";

/** The menu at the start of the search bar: what this tool is, its caveats, and the methodology. */
export default function AppMenu({ siteCount }: { siteCount: number }) {
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <button type="button" popoverTarget={panelId} aria-label="About this map" title="About this map" className={iconButton}>
        <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <div ref={panelRef} id={panelId} popover="auto" aria-label="About this map" className={floatingPanel}>
        <div className="space-y-3 p-2 text-sm">
          <h2 className="text-base leading-snug font-semibold">How far is this home from a data center?</h2>
          <p className="text-neutral-600 dark:text-neutral-300">
            Search a Northern Virginia address, or use your location, to see how far it is from the nearest of {siteCount}{" "}
            operating and planned data centers. Hover or tap a pin for a summary.
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Straight-line distances to each site&apos;s center point, not driving distance. Many sites have only
            approximate locations.
          </p>
          <ThemeToggle />
          {/* Navigation keeps this page alive in the background, so close the menu or it reopens on Back. */}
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
