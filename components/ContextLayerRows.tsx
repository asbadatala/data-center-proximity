"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_CONTEXT_STATE, readContextState, subscribeContextState, writeContextState } from "@/lib/context-state";
import ContextLegend from "./ContextLegend";
import InfoTip from "./InfoTip";

const row =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800";

/** Hazard risk, water stress and transmission lines, each with its info icon, and its legend while on. */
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
        info="FEMA National Risk Index v1.20 composite rating, by county. FEMA's labels. Public domain."
      >
        {layers.area === "hazard" && <ContextLegend layer="hazard" />}
      </ContextToggle>
      <ContextToggle
        label="Water stress (WRI)"
        checked={layers.area === "water"}
        onChange={(on) => onChange({ area: on ? "water" : null })}
        swatch={<AreaSwatch />}
        info="WRI Aqueduct 4.0 baseline water stress, by basin. WRI's labels. CC BY 4.0."
      >
        {layers.area === "water" && <ContextLegend layer="water" />}
      </ContextToggle>
      <ContextToggle
        label="Transmission lines (345 kV+)"
        checked={layers.transmission}
        onChange={(on) => onChange({ transmission: on })}
        swatch={<span aria-hidden className="h-[2px] w-4 shrink-0 rounded-full bg-stone-600 dark:bg-stone-300" />}
        info="HIFLD electric power transmission lines, 345 kV and up, February 2025 snapshot. Public domain."
      >
        {layers.transmission && <ContextLegend layer="transmission" />}
      </ContextToggle>
    </>
  );
}

/** A context layer's row: its checkbox and name, an info icon for its source, and its legend while on. */
function ContextToggle({
  label,
  checked,
  onChange,
  swatch,
  info,
  children,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  swatch: ReactNode;
  info: string;
  children?: ReactNode;
}) {
  return (
    <>
      <label className={`${row} relative`}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-blue-600" />
        {swatch}
        <span className="inline-flex min-w-0 flex-1 items-center gap-1">
          {label}
          <InfoTip label={`About ${label}`} align="row">
            {info}{" "}
            <Link href="/methodology#context-layers" className="underline">
              About this layer
            </Link>
          </InfoTip>
        </span>
      </label>
      {children}
    </>
  );
}

function AreaSwatch() {
  return <span aria-hidden className="size-2.5 shrink-0 rounded-sm bg-[#3987e5] opacity-70" />;
}

