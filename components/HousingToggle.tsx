"use client";

import type { HousingType } from "@/lib/domain";

type Props = { housing: HousingType; onChange: (h: HousingType) => void };

export const HOUSING_OPTIONS: { value: HousingType; label: string; noun: string; hint: string }[] = [
  { value: "owner", label: "Buying", noun: "homes", hint: "single-family homes, townhouses and condos" },
  { value: "rental", label: "Renting", noun: "apartment buildings", hint: "apartment buildings" },
];

export default function HousingToggle({ housing, onChange }: Props) {
  return (
    <div
      role="group"
      aria-label="Show homes for"
      className="grid min-w-44 flex-1 grid-cols-2 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800"
    >
      {HOUSING_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={housing === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-11 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 motion-reduce:transition-none ${
            housing === o.value
              ? "bg-white text-neutral-900 shadow-sm dark:bg-neutral-950 dark:text-neutral-100"
              : "text-neutral-600 dark:text-neutral-400"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
