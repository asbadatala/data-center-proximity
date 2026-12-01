"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_CONTEXT_STATE, readContextState, subscribeContextState, writeContextState } from "@/lib/context-state";
import { CONTEXT_HELP } from "@/lib/context-layers";
import InfoTip from "./InfoTip";

const row =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800";

/** Hazard risk, water stress and transmission lines, each with an info icon. Their legend is on the map, not here. */
export default function ContextLayerRows() {
  const layers = useSyncExternalStore(subscribeContextState, readContextState, () => DEFAULT_CONTEXT_STATE);
  const onChange = writeContextState;
  return (
    <>
      {/* Hazard risk and water stress are both shaded areas, so turning one on turns the other off. */}
      <ContextToggle
        label="Hazard risk (FEMA)"
        checked={layers.area === "hazard"}
        onChange={(on) => onChange({ area: on ? "hazard" : null })}
        swatch={<AreaSwatch />}
        help="hazard"
      />
      <ContextToggle
        label="Water stress (WRI)"
        checked={layers.area === "water"}
        onChange={(on) => onChange({ area: on ? "water" : null })}
        swatch={<AreaSwatch />}
        help="water"
      />
      <ContextToggle
        label="Transmission lines (345 kV+)"
        checked={layers.transmission}
        onChange={(on) => onChange({ transmission: on })}
        swatch={<span aria-hidden className="h-[2px] w-4 shrink-0 rounded-full bg-stone-600 dark:bg-stone-300" />}
        help="transmission"
      />
    </>
  );
}

/** A context layer's row: its checkbox and name, and an info icon that says what it shows and which end is worse. */
function ContextToggle({
  label,
  checked,
  onChange,
  swatch,
  help,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  swatch: ReactNode;
  help: keyof typeof CONTEXT_HELP;
}) {
  const h = CONTEXT_HELP[help];
  return (
    <>
      <label className={`${row} relative`}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-blue-600" />
        {swatch}
        <span className="inline-flex min-w-0 flex-1 items-center gap-1">
          {label}
          <InfoTip label={`About ${label}`} align="row">
            <span className="block">{h.what}</span>
            <span className="mt-1 block">{h.why}</span>
            <span className="mt-1 block opacity-80">{h.source}</span>{" "}
            <Link href="/methodology#context-layers" className="underline">
              About this layer
            </Link>
          </InfoTip>
        </span>
      </label>
    </>
  );
}

function AreaSwatch() {
  return <span aria-hidden className="size-2.5 shrink-0 rounded-sm bg-[#3987e5] opacity-70" />;
}

