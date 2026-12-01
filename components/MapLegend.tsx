"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import InfoTip from "./InfoTip";
import { CONTEXT_HELP, LINE_WIDTHS, POLYGON_OPACITY, TRANSMISSION_CLASSES, lineColor, polygonClasses, type ContextLayerId } from "@/lib/context-layers";

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/**
 * The key for whatever context layers are on, over the map so it can be read while looking at the colors, not only
 * inside Layers. A ramp from the low end to the high end, labelled with what each end means, then the classes. It can
 * be folded to its title.
 */
export default function MapLegend({ area, transmission }: { area: "hazard" | "water" | null; transmission: boolean }) {
  const dark = useSyncExternalStore(subscribeToTheme, () => document.documentElement.classList.contains("dark"), () => false);
  // A phone has little map to spare: the key starts as its title bar there, and a tap opens it.
  const [folded, setFolded] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  if (!area && !transmission) return null;
  return (
    <section
      aria-label="Map legend"
      data-testid="map-legend"
      data-map-overlay
      className="pointer-events-auto w-60 max-w-[calc(100vw-6rem)] rounded-2xl bg-white/95 p-3 text-xs text-neutral-700 shadow-md ring-1 ring-black/5 dark:bg-neutral-900/95 dark:text-neutral-200 dark:ring-white/10"
    >
      <button
        type="button"
        onClick={() => setFolded((f) => !f)}
        aria-expanded={!folded}
        className="-m-1 flex w-[calc(100%+0.5rem)] items-center gap-1 rounded-lg p-1 text-left text-sm font-semibold text-neutral-900 hover:bg-neutral-100 dark:text-neutral-50 dark:hover:bg-neutral-800"
      >
        <span className="flex-1">Legend</span>
        <svg aria-hidden viewBox="0 0 16 16" className={`size-3.5 shrink-0 transition-transform motion-reduce:transition-none ${folded ? "" : "rotate-180"}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6l4 4 4-4" />
        </svg>
        <span className="sr-only">{folded ? "Show legend" : "Hide legend"}</span>
      </button>
      {!folded && (
        <div className="mt-2 space-y-3 [&>[data-testid^=legend-]+[data-testid^=legend-]]:border-t [&>[data-testid^=legend-]+[data-testid^=legend-]]:border-neutral-100 [&>[data-testid^=legend-]+[data-testid^=legend-]]:pt-3 dark:[&>[data-testid^=legend-]+[data-testid^=legend-]]:border-neutral-800">
          {area && <AreaKey layer={area} dark={dark} />}
          {transmission && <LineKey dark={dark} />}
          <Link href="/methodology#context-layers" className="inline-block text-blue-700 underline dark:text-blue-300">
            About these layers
          </Link>
        </div>
      )}
    </section>
  );
}

/**
 * A layer's name, in the same weight and size as "Air quality near this address", with an info icon for which end is
 * worse and why it matters. The note sits over the legend, so it is never clipped by the map edge.
 */
function KeyTitle({ layer }: { layer: ContextLayerId }) {
  const help = CONTEXT_HELP[layer];
  return (
    <p className="relative flex items-center gap-2 text-sm font-medium text-neutral-900 dark:text-neutral-50">
      <span>{help.title}</span>
      <InfoTip label={`What ${help.title.toLowerCase()} means`} align="row">
        {help.why}
      </InfoTip>
    </p>
  );
}

function AreaKey({ layer, dark }: { layer: "hazard" | "water"; dark: boolean }) {
  const help = CONTEXT_HELP[layer];
  const classes = polygonClasses(layer, dark);
  // Highest first in the data; the bar reads low to high, left to right.
  const scale = classes.slice(0, 5).reverse();
  const outside = classes.slice(5);
  const alpha = Math.min(1, POLYGON_OPACITY + 0.3);
  return (
    <div data-testid={`legend-${layer}`}>
      <KeyTitle layer={layer} />
      <div aria-hidden className="mt-1.5 flex h-2.5 overflow-hidden rounded-full">
        {scale.map((s) => (
          <span key={s.label} className="flex-1" style={{ background: s.color, opacity: alpha }} />
        ))}
      </div>
      <p className="mt-1 flex justify-between gap-2 text-neutral-600 dark:text-neutral-300">
        <span>{help.scale!.low}</span>
        <span className="font-medium text-neutral-900 dark:text-neutral-50">{help.scale!.high}</span>
      </p>
      <ul aria-label={`${help.title} classes`} className="mt-2 grid gap-y-0.5">
        {classes.slice(0, 5).map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: s.color, opacity: alpha }} />
            {s.label}
          </li>
        ))}
        {outside.map((s) => (
          <li key={s.label} className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
            <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: s.color, opacity: alpha }} />
            {s.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function LineKey({ dark }: { dark: boolean }) {
  return (
    <div data-testid="legend-transmission">
      <KeyTitle layer="transmission" />
      <ul aria-label="Transmission line classes" className="mt-1.5 grid gap-y-0.5">
        {TRANSMISSION_CLASSES.map((c) => (
          <li key={c.cls} className="flex items-center gap-2">
            <span aria-hidden className="w-4 shrink-0 rounded-full" style={{ height: Math.max(1, LINE_WIDTHS[c.cls] * 1.5), background: lineColor(dark, false) }} />
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
