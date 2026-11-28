"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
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
  type UseRow,
  type UseStatus,
} from "@/lib/stream-assessments";
import { DialogClose } from "./CloseButton";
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

function Section({ title, info, children }: { title: string; info?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-1">
        <h3 className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">{title}</h3>
        {info}
      </div>
      {children}
    </section>
  );
}

/**
 * An info icon whose note opens on hover, keyboard focus, or a tap, since a phone has no hover. Escape closes the
 * note before it closes the dialog. The note describes the button even while hidden, so a screen reader hears it.
 */
function InfoTip({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        onPointerEnter={(e) => e.pointerType !== "touch" && setOpen(true)}
        onPointerLeave={(e) => e.pointerType !== "touch" && setOpen(false)}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className="-m-2 inline-flex size-8 items-center justify-center rounded-full text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100"
      >
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
        </svg>
      </button>
      <span
        id={id}
        role="tooltip"
        hidden={!open}
        className="absolute top-full left-0 z-10 mt-2 w-56 rounded-md bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-neutral-50 shadow-md dark:bg-neutral-100 dark:text-neutral-900"
      >
        {children}
      </span>
    </span>
  );
}

const heading = (c: Cycle) => `${c.cycle}${c.status === "awaiting" ? " (awaiting EPA approval)" : " (EPA-approved)"}`;

const NO_DATA_PREVIEW = 2;

function lowerFirst(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/** "a, b, and c" for a sentence. One or two names stay short. */
function nameList(labels: string[]): string {
  const names = labels.map(lowerFirst);
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

/** The first two names, then "+N more", once a longer list would run on. */
function previewList(labels: string[]): string {
  if (labels.length <= NO_DATA_PREVIEW) return labels.join(", ");
  return `${labels.slice(0, NO_DATA_PREVIEW).join(", ")}, +${labels.length - NO_DATA_PREVIEW} more`;
}

type QuietGroup = { status: "I" | "X"; labels: string[] };

function quietGroups(rows: UseRow[]): QuietGroup[] {
  return (["I", "X"] as const)
    .map((status) => ({ status, labels: rows.filter((r) => r.latest === status).map((r) => usageLabel(r.use)) }))
    .filter((g) => g.labels.length > 0);
}

function quietSummary(groups: QuietGroup[]): string {
  return groups.map((g) => `${STATUS_LABELS[g.status]}: ${previewList(g.labels)}`).join(". ");
}

/** When nothing was scored, one sentence instead of a row of empty badges. */
function quietSentence(groups: QuietGroup[]): string {
  return groups.map((g) => `${g.status === "I" ? "Not enough data for" : "Not assessed for"} ${nameList(g.labels)}.`).join(" ");
}

function QuietUses({ groups }: { groups: QuietGroup[] }) {
  const summary = quietSummary(groups);
  const expandable = groups.some((g) => g.labels.length > NO_DATA_PREVIEW);
  if (!expandable) return <p className={`text-xs ${MUTED}`}>{summary}</p>;
  return (
    <details className={`group text-xs ${MUTED}`}>
      <summary className="flex cursor-pointer list-none items-start gap-1.5 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
        <svg aria-hidden viewBox="0 0 16 16" className="mt-0.5 size-3 shrink-0 group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 4l4 4-4 4" />
        </svg>
        <span className="min-w-0">{summary}</span>
      </summary>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        {groups.flatMap((g) =>
          g.labels.map((label) => (
            <li key={`${g.status}-${label}`}>
              {label}
              {groups.length > 1 ? ` (${STATUS_LABELS[g.status]})` : ""}
            </li>
          )),
        )}
      </ul>
    </details>
  );
}

/** One year: scored uses first, each badge beside its name. Uses with no data collapse under the list. */
function SingleYearUses({ rows }: { rows: UseRow[] }) {
  const findings = [...rows.filter((r) => r.latest === "N"), ...rows.filter((r) => r.latest === "F")];
  const groups = quietGroups(rows);
  return (
    <>
      {findings.length > 0 && (
        <ul aria-label="Assessed uses" className="space-y-2 text-sm">
          {findings.map((r) => (
            <li key={r.use} className="leading-snug">
              <span className="mr-2 align-middle">{usageLabel(r.use)}</span>
              <span className="align-middle">
                <Status status={r.latest} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {findings.length === 0 && groups.length > 0 && <p className={`text-sm ${MUTED}`}>{quietSentence(groups)}</p>}
      {findings.length > 0 && groups.length > 0 && <QuietUses groups={groups} />}
    </>
  );
}

/** One published cycle has no year column, so the year and whether EPA approved it live in the caption. */
function usesCaption(cycles: Cycle[]): string {
  if (cycles.length === 1) {
    const c = cycles[0];
    const when = c.status === "awaiting" ? `${c.cycle} assessment awaiting EPA approval` : `EPA-approved ${c.cycle} assessment`;
    return `${when} · Category ${c.category}`;
  }
  return `EPA category ${cycles.map((c) => `${c.category} in ${c.cycle}`).join(", ")}.`;
}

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
          </div>
          <DialogClose onClose={onClose} className="-mt-2 -mr-2" />
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-7 md:pb-7">
        {milesFromHome !== null && (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            <span className="block text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-50">
              {formatMiles(milesFromHome)}
            </span>
            from the address you searched.
          </p>
        )}

        <div className="space-y-2">
          {before ? (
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
                      {r.changed && <span className="mt-0.5 block text-xs font-medium text-amber-900 dark:text-amber-200">Changed since {before.cycle}</span>}
                    </th>
                    <td className="border-t border-neutral-100 py-2.5 pr-1 pl-1 align-top dark:border-neutral-800">
                      <Status status={r.latest} />
                    </td>
                    <td className="border-t border-neutral-100 py-2.5 pr-1 pl-1 align-top dark:border-neutral-800">
                      <Status status={r.approved} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <SingleYearUses rows={rows} />
          )}
          <p className={`text-xs ${MUTED}`}>{usesCaption(cycles)}</p>
        </div>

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

        <Section title="Likely sources">
          <p className="text-sm">{sources.length ? sources.join(", ") : "Not published"}</p>
        </Section>

        <Section title="Cleanup plan (TMDL)" info={<InfoTip label="What is a TMDL?">A TMDL is the plan that limits how much pollution a stream can take in.</InfoTip>}>
          <TmdlBlock cycle={latest} />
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
    </div>
  );
}
