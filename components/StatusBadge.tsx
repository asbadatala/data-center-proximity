import { RECEPTION_LABELS, STATUS_COLORS, STATUS_LABELS, type DataCenter } from "@/lib/domain";

/** "● Proposed · Contested": a status dot and label, with the community reception as secondary text. */
export default function StatusBadge({ dc }: { dc: Pick<DataCenter, "status" | "reception"> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-sm">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: STATUS_COLORS[dc.status] }} />
      {STATUS_LABELS[dc.status]}
      {dc.reception && (
        <span className="text-neutral-500 dark:text-neutral-400">
          <span aria-hidden>· </span>
          <span className="sr-only">, </span>
          {RECEPTION_LABELS[dc.reception]}
        </span>
      )}
    </span>
  );
}
