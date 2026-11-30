"use client";

import { useSyncExternalStore } from "react";
import { LINE_WIDTHS, POLYGON_OPACITY, TRANSMISSION_CLASSES, lineColor, polygonClasses, type ContextLayerId } from "@/lib/context-layers";

// The theme script and toggle keep the "dark" class on <html>; the legend follows it like the map does.
function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const list =
  "mb-1 ml-[15px] grid gap-y-1 border-l border-neutral-200 py-1 pl-[34px] text-xs text-neutral-600 dark:border-neutral-700 dark:text-neutral-300";

const NAMES: Record<ContextLayerId, string> = {
  hazard: "Hazard risk classes",
  water: "Water stress classes",
  transmission: "Transmission line classes",
};

/** A context layer's class colors and labels, as the map draws them. Nothing else. */
export default function ContextLegend({ layer }: { layer: ContextLayerId }) {
  const dark = useSyncExternalStore(subscribeToTheme, () => document.documentElement.classList.contains("dark"), () => false);
  if (layer === "transmission") {
    return (
      <ul aria-label={NAMES[layer]} className={list}>
        {TRANSMISSION_CLASSES.map((c) => (
          <li key={c.cls} className="flex items-center gap-2">
            <span aria-hidden className="w-3 shrink-0 rounded-full" style={{ height: Math.max(1, LINE_WIDTHS[c.cls] * 1.25), background: lineColor(dark, false) }} />
            {c.label}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul aria-label={NAMES[layer]} className={list}>
      {polygonClasses(layer, dark).map((s) => (
        <li key={s.label} className="flex items-center gap-2">
          <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ background: s.color, opacity: Math.min(1, POLYGON_OPACITY + 0.3) }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}
