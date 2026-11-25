"use client";

import { useState, type ReactNode } from "react";
import { postAsk } from "@/lib/ask-client";
import type { AskOk } from "@/lib/ask-types";
import { DISTANCE_METRIC, formatMiles } from "@/lib/format";
import { withoutChip, type MapQuery } from "@/lib/map-query";
import type { CoordinatePrecision } from "@/lib/domain";
import { iconButton } from "./SearchForm";

type Props = {
  onApplied: (result: AskOk) => void;
  onClear: () => void;
  /** The model timed out or was unreachable, so the words go to address search. */
  onFallback: (question: string) => void;
  onOpen: (id: string) => void;
  start?: ReactNode;
  end?: ReactNode;
};

const card =
  "pointer-events-auto relative rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.1),0_10px_30px_-8px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10";

function Distance({ miles, precision }: { miles: number; precision: CoordinatePrecision }) {
  const approximate = precision !== "exact";
  return (
    <span className="shrink-0 text-sm text-neutral-700 tabular-nums dark:text-neutral-200">
      <abbr title="Distance to data center" className="mr-1 text-xs font-semibold tracking-wide text-neutral-500 no-underline dark:text-neutral-400">
        {DISTANCE_METRIC}
      </abbr>
      {approximate && (
        <span className="mr-0.5 font-normal text-neutral-500 dark:text-neutral-400">
          <span aria-hidden>≈</span>
          <span className="sr-only">about </span>
        </span>
      )}
      {formatMiles(miles)}
    </span>
  );
}

/** Ask mode: a question becomes filter chips and a list. Clearing a chip reapplies the filter without another model call. */
export default function AskForm({ onApplied, onClear, onFallback, onOpen, start, end }: Props) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<AskOk | null>(null);

  async function send(body: { question: string } | { query: MapQuery }, fallbackToAddress: boolean) {
    setLoading(true);
    setNotice(null);
    const next = await postAsk(body);
    setLoading(false);
    if (next.status === "fallback") {
      if (fallbackToAddress && "question" in body) onFallback(body.question);
      else setNotice("Couldn't update that filter. Try the question again.");
      return;
    }
    if (next.status === "ok") {
      setResult(next);
      onApplied(next);
      return;
    }
    setResult(null);
    onClear();
    setNotice(next.message);
  }

  function clear() {
    setResult(null);
    setNotice(null);
    onClear();
  }

  async function remove(id: string) {
    if (!result) return;
    const next = withoutChip(result.query, id);
    if (!next) {
      clear();
      return;
    }
    await send({ query: next }, false);
  }

  const heading =
    result == null ? null : result.total === result.sites.length ? `${result.total} ${result.total === 1 ? "site" : "sites"}` : `Showing ${result.sites.length} of ${result.total}`;

  return (
    <div className="pointer-events-auto flex flex-col gap-2">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (loading || !question.trim()) return;
          void send({ question }, true);
        }}
        className="flex h-13 items-center rounded-full bg-white px-1 shadow-[0_1px_2px_rgba(0,0,0,0.12),0_6px_20px_-4px_rgba(0,0,0,0.18)] ring-1 ring-black/5 focus-within:ring-2 focus-within:ring-blue-600/60 dark:bg-neutral-900 dark:ring-white/10"
      >
        {start}
        <label htmlFor="ask-question" className="sr-only">
          Ask the map
        </label>
        <input
          id="ask-question"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Ask about sites on the map"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-neutral-500 dark:placeholder:text-neutral-400"
        />
        <button type="submit" disabled={loading || !question.trim()} aria-label={loading ? "Asking…" : "Submit question"} className={iconButton}>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className={`size-5 ${loading ? "animate-pulse motion-reduce:animate-none" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
        </button>
        {end}
      </form>

      {notice && (
        <p role="status" className={`${card} px-4 py-3 pr-4 text-sm`}>
          {notice}
        </p>
      )}

      {result && (
        <section aria-label="Ask results" aria-busy={loading} className={`${card} p-2`}>
          <div className="flex items-start gap-2 px-1">
            <ul aria-label="Understood filter" className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {result.chips.map((chip) => (
                <li key={chip.id}>
                  <span className="inline-flex min-h-11 items-center gap-1 rounded-full bg-neutral-100 py-1 pr-1 pl-3 text-xs text-neutral-800 dark:bg-neutral-800 dark:text-neutral-100">
                    {chip.label}
                    <button
                      type="button"
                      onClick={() => void remove(chip.id)}
                      aria-label={`Remove ${chip.label}`}
                      className="inline-flex size-11 items-center justify-center rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-700"
                    >
                      <span aria-hidden>×</span>
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <button type="button" onClick={clear} className="shrink-0 px-2 py-1 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
              Clear
            </button>
          </div>
          <h2 className="px-2 pt-2 text-sm font-medium">{heading}</h2>
          {result.radiusUsesApproximatePoints && (
            <p className="px-2 pt-1 text-xs text-neutral-500 dark:text-neutral-400">
              The radius uses each site&apos;s listed point. A site marked about is a city or county center, so the facility can be farther than the distance or closer than a site left outside.
            </p>
          )}
          {result.omittedUnknownCapacity && (
            <p className="px-2 pt-1 text-xs text-neutral-500 dark:text-neutral-400">Sites with no capacity in the registry are left out of a megawatt filter.</p>
          )}
          {result.sites.length === 0 ? (
            <p className="px-2 py-3 text-sm">No sites match this filter.</p>
          ) : (
            <ol className="mt-1 max-h-[min(24rem,45dvh)] overflow-y-auto">
              {result.sites.map((site) => (
                <li key={site.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(site.id)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{site.name}</span>
                      <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
                        {site.operator}
                        {site.capacityMw != null ? ` · ${site.capacityMw} MW` : ""}
                      </span>
                    </span>
                    {site.miles != null && <Distance miles={site.miles} precision={site.precision} />}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}
