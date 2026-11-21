"use client";

import { DISTANCE_BAND_COLORS, DISTANCE_BAND_LABELS, type HousingType } from "@/lib/domain";

type Props = {
  housing: HousingType;
  onHousingChange: (h: HousingType) => void;
  bands: ReadonlySet<number>;
  bandCounts: number[] | null;
  onToggleBand: (band: number) => void;
  loadError: string | null;
};

const HOUSING_OPTIONS: { value: HousingType; label: string; hint: string }[] = [
  { value: "owner", label: "Buying", hint: "single-family homes, townhouses and condos" },
  { value: "rental", label: "Renting", hint: "apartment buildings" },
];

export default function HomesFilter({ housing, onHousingChange, bands, bandCounts, onToggleBand, loadError }: Props) {
  const hint = HOUSING_OPTIONS.find((o) => o.value === housing)!.hint;
  const total = bandCounts?.reduce((a, b) => a + b, 0);
  return (
    <section aria-labelledby="homes-heading" className="space-y-3">
      <h2 id="homes-heading" className="text-sm font-semibold">
        Homes on the map
      </h2>
      <div role="group" aria-label="Show homes for" className="grid grid-cols-2 rounded-xl bg-neutral-100 p-1">
        {HOUSING_OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={housing === o.value}
            onClick={() => onHousingChange(o.value)}
            className={`min-h-11 rounded-lg text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600 ${
              housing === o.value ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {loadError ? (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {loadError}
        </p>
      ) : (
        <p className="text-xs text-neutral-600">
          {total === undefined
            ? "Loading homes…"
            : `A sample of ${total.toLocaleString()} ${hint}, colored by straight-line distance to the nearest data center shown.`}
        </p>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Distance to nearest data center</legend>
        <div className="flex flex-wrap gap-2">
          {DISTANCE_BAND_LABELS.map((label, i) => {
            const on = bands.has(i);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleBand(i)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  on ? "border-neutral-800 bg-neutral-900 text-white" : "border-neutral-300 bg-white text-neutral-500"
                }`}
              >
                <span
                  aria-hidden
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{
                    background: on ? DISTANCE_BAND_COLORS[i] : "transparent",
                    border: `2px solid ${DISTANCE_BAND_COLORS[i]}`,
                  }}
                />
                {label}
                {bandCounts && <span className={on ? "text-neutral-300" : "text-neutral-400"}>{bandCounts[i]}</span>}
              </button>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}
