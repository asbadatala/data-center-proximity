"use client";

import type { HousingType } from "@/lib/domain";

type Props = { housing: HousingType; onChange: (h: HousingType) => void };

export const HOUSING_OPTIONS: { value: HousingType; label: string; noun: string; hint: string }[] = [
  { value: "owner", label: "Buying", noun: "homes", hint: "Single-family homes, townhouses and condos" },
  { value: "rental", label: "Renting", noun: "apartment buildings", hint: "Apartment buildings" },
];

export const chip =
  "pointer-events-auto rounded-full bg-white shadow-md ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10";

export default function HousingToggle({ housing, onChange }: Props) {
  return (
    <div role="group" aria-label="Show homes for" className={`${chip} flex shrink-0 p-0.5`}>
      {HOUSING_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={housing === o.value}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className="min-h-11 rounded-full px-4 text-sm font-medium text-neutral-600 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-neutral-900 aria-pressed:text-white motion-reduce:transition-none dark:text-neutral-300 dark:aria-pressed:bg-neutral-100 dark:aria-pressed:text-neutral-900"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
