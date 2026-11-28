"use client";

import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import Tooltip from "./Tooltip";
import { formatDate, formatMiles } from "@/lib/format";
import {
  STATUS_LABELS,
  approvedCycle,
  assessedDate,
  causeLabel,
  compareCauses,
  compareUses,
  headline,
  reportUrl,
  resolvedCauses,
  sourceLabels,
  tmdlSummary,
  usageLabel,
  type Cycle,
  type StreamAssessment,
  type UseStatus,
} from "@/lib/stream-assessments";
import { segmentLabel, setStreamPopupHidden } from "./stream-popup";

type Props = {
  id: string;
  name: string;
  org: string;
  asOf: string;
  assessment: StreamAssessment;
  milesFromHome: number | null;
  onClose: () => void;
};

const MUTED = "text-neutral-500 dark:text-neutral-400";

const STATUS_STYLES: Record<UseStatus, string> = {
  F: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  N: "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100",
  I: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200",
  X: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200",
};
// A shape beside the words, so the status never rests on color alone.
const STATUS_GLYPHS: Record<UseStatus, string> = { F: "M3 8.5l3 3 7-7", N: "M4 4l8 8M12 4l-8 8", I: "M4 8h8", X: "M4 8h8" };

function Status({ status }: { status: UseStatus | null }) {
  if (!status) return <span className={`text-xs ${MUTED}`}>Not listed</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-2xl px-2.5 py-1 text-xs leading-tight font-medium ${STATUS_STYLES[status]}`}>
      <svg aria-hidden viewBox="0 0 16 16" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={STATUS_GLYPHS[status]} />
      </svg>
      {STATUS_LABELS[status]}
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">{title}</h3>
      {children}
    </section>
  );
}

const heading = (c: Cycle) => `${c.cycle}${c.status === "awaiting" ? " (awaiting EPA approval)" : " (EPA-approved)"}`;

/** Keeps Tab inside the dialog: a modal dialog already blocks the page behind it, but Tab can still leave it for the browser's own controls. */
function wrapTab(e: KeyboardEvent<HTMLDialogElement>) {
  if (e.key !== "Tab") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
  const [first, last] = [items[0], items.at(-1)];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last?.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first?.focus();
  }
}

/** Everything EPA published on one impaired stream: the newest cycle beside the newest EPA-approved one. A modal from md up, a bottom sheet below that. */
export default function StreamDetail({ id, name, org, asOf, assessment, milesFromHome, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const hiding = useRef(false);
  const { latest } = assessment;
  const approved = approvedCycle(assessment);
  const before = latest === approved ? null : approved;
  const rows = compareUses(latest, before);
  const causes = compareCauses(latest, before);
  const gone = resolvedCauses(latest, before);
  const cycles = before ? [latest, before] : [latest];
  const sources = sourceLabels(latest);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    // Hide before paint, after remembering the Details button, so it can take focus again when this closes.
    setStreamPopupHidden(true);
    hiding.current = false;
    dialog.showModal();
    return () => {
      hiding.current = true;
      setStreamPopupHidden(false);
      dialog.close();
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, [id]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="stream-name"
      data-testid="stream-detail"
      onClose={() => hiding.current || ref.current?.open || onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={wrapTab}
      className="detail-dialog fixed inset-x-0 top-auto bottom-0 m-0 flex h-[min(calc(100dvh-1.5rem),44rem)] max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-3xl bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-black/40 not-open:hidden md:inset-0 md:m-auto md:h-fit md:max-h-[min(86dvh,880px)] md:w-[min(92vw,640px)] md:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100"
    >
      <header className="shrink-0 border-b border-neutral-100 px-5 pt-5 pb-4 md:px-7 md:pt-7 dark:border-neutral-800">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className={`text-xs font-medium ${MUTED}`}>Impaired stream</p>
            <h2 id="stream-name" className="mt-0.5 text-xl leading-snug font-semibold text-balance md:text-2xl">
              {name}
            </h2>
            <p className={`mt-0.5 text-xs ${MUTED}`}>{segmentLabel(id)}</p>
            <p className="mt-1.5 text-sm text-neutral-700 dark:text-neutral-200">{headline(latest)}</p>
            {latest.status === "awaiting" && (
              <p className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                Awaiting EPA approval
              </p>
            )}
          </div>
          <Tooltip label="Close">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mt-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </Tooltip>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-7 md:pb-7">
        {latest.status === "awaiting" && (
          <p className="text-sm text-neutral-700 dark:text-neutral-200">
            The state has submitted its {latest.cycle} assessment, but EPA hasn&apos;t approved it yet, so it could still change.
            {before ? ` The ${before.cycle} assessment is the newest EPA has approved.` : ""}
          </p>
        )}
        {milesFromHome !== null && (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            <span className="block text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-50">
              {formatMiles(milesFromHome)}
            </span>
            from the address you searched.
          </p>
        )}

        <Section title={before ? `What the water is used for, ${latest.cycle} and ${before.cycle}` : "What the water is used for"}>
          <table className="w-full table-fixed border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs">
                <th scope="col" className="w-[30%] px-2 pb-2 font-medium text-neutral-500 dark:text-neutral-400">
                  Use
                </th>
                {cycles.map((c) => (
                  <th key={c.cycle} scope="col" className="pr-1 pb-2 pl-1 font-medium text-neutral-500 dark:text-neutral-400">
                    {c.cycle}
                    <span className="block font-normal">{c.status === "awaiting" ? "Awaiting EPA" : "EPA-approved"}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.use} data-changed={r.changed || undefined} className={r.changed ? "bg-amber-50 dark:bg-amber-950/40" : ""}>
                  <th scope="row" className="border-t border-neutral-100 px-2 py-2.5 text-left align-top font-normal dark:border-neutral-800">
                    {usageLabel(r.use)}
                    {r.changed && <span className="mt-0.5 block text-xs font-medium text-amber-900 dark:text-amber-200">Changed since {before!.cycle}</span>}
                  </th>
                  <td className="border-t border-neutral-100 py-2.5 pr-1 pl-1 align-top dark:border-neutral-800">
                    <Status status={r.latest} />
                  </td>
                  {before && (
                    <td className="border-t border-neutral-100 py-2.5 pr-1 pl-1 align-top dark:border-neutral-800">
                      <Status status={r.approved} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`text-xs ${MUTED}`}>EPA category {cycles.map((c) => `${c.category} in ${c.cycle}`).join(", ")}.</p>
        </Section>

        <Section title="What is causing it">
          <ul className="space-y-2.5 text-sm">
            {causes.map((c) => (
              <li key={c.name}>
                <span className="font-medium">{causeLabel(c.name)}</span>
                {c.isNew && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100">New in {latest.cycle}</span>}
                <span className={`block ${MUTED}`}>
                  {[c.uses.length ? `Affects ${c.uses.map((u) => usageLabel(u).toLowerCase()).join(", ")}` : null, c.since ? `On the impaired list since ${c.since}` : null]
                    .filter(Boolean)
                    .join(". ")}
                </span>
              </li>
            ))}
            {causes.length === 0 && <li className={MUTED}>EPA lists no specific cause.</li>}
          </ul>
          {gone.length > 0 && (
            <p className={`text-xs ${MUTED}`}>No longer listed since {before!.cycle}: {gone.map((c) => causeLabel(c.name)).join(", ")}.</p>
          )}
        </Section>

        <Section title="Cleanup plan (TMDL)">
          <TmdlBlock cycle={latest} />
        </Section>

        <Section title="Likely sources">
          <p className="text-sm">{sources.length ? sources.join(", ") : "Not published"}</p>
        </Section>

        <Section title="EPA reports">
          <ul className="space-y-2 text-sm">
            {cycles.map((c) => {
              const date = assessedDate(c, formatDate);
              return (
                <li key={c.cycle}>
                  <a
                    href={reportUrl(org, id, c.cycle)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block py-1 text-blue-700 dark:text-blue-300"
                  >
                    <span className="underline">How&apos;s My Waterway report, {heading(c)}</span>
                    <span className={`mt-0.5 block text-xs font-normal ${MUTED}`}>{c.assessed ? `assessed ${date}` : date}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </Section>

        <p className={`text-xs ${MUTED}`}>Source: EPA ATTAINS, retrieved {formatDate(asOf)}.</p>
      </div>
    </dialog>
  );
}

function TmdlBlock({ cycle }: { cycle: Cycle }) {
  const { title, detail } = tmdlSummary(cycle);
  return (
    <div className="text-sm">
      <p className="font-medium">{title}</p>
      {detail.map((d) => (
        <p key={d} className={MUTED}>
          {d}
        </p>
      ))}
      <p className={`mt-1.5 text-xs ${MUTED}`}>A TMDL is the plan that limits how much pollution a stream can take in.</p>
    </div>
  );
}
