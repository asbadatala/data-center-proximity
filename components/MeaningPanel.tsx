"use client";

import { useState } from "react";
import { MEANING_UNAVAILABLE, type MeaningResult } from "@/lib/meaning-result";

type Props = { lat: number; lon: number };

const button =
  "inline-flex min-h-11 w-full items-center justify-center rounded-full bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white";

/** The second question, after a location is resolved. One button. No text box. */
export default function MeaningPanel({ lat, lon }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<MeaningResult | null>(null);

  async function ask() {
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/meaning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat, lon }),
      });
      const body = (await res.json()) as MeaningResult;
      setResult(body && typeof body === "object" && "status" in body ? body : { status: "unavailable", message: MEANING_UNAVAILABLE });
    } catch {
      setResult({ status: "unavailable", message: MEANING_UNAVAILABLE });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="pointer-events-auto absolute inset-x-0 top-[calc(100%+0.5rem)] z-20">
      <button type="button" className={button} onClick={() => void ask()} disabled={loading}>
        {loading ? "Reading the record…" : "What does this mean for me?"}
      </button>
      {result?.status === "ok" && (
        <div className="mt-2 max-h-[40dvh] overflow-y-auto rounded-2xl bg-white p-4 text-sm shadow-lg ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10">
          <p>{result.summary}</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {result.takeaways.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-3 text-neutral-600 dark:text-neutral-300">Based on {result.basedOn.join(", ")}.</p>
          {result.approximateNote && <p className="mt-2 text-neutral-600 dark:text-neutral-300">{result.approximateNote}</p>}
          {result.missing.length > 0 && (
            <p className="mt-2 text-neutral-600 dark:text-neutral-300">Not in this summary: {result.missing.join(" ")}</p>
          )}
        </div>
      )}
      {result && result.status !== "ok" && (
        <p role="alert" className="mt-2 rounded-2xl bg-white px-4 py-3 text-sm shadow-lg ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10">
          {result.message}
        </p>
      )}
    </div>
  );
}
