import { RECEPTION_LABELS, STATUS_COLORS, STATUS_LABELS, isDisputed, type DataCenter } from "@/lib/domain";

export default function StatusBadge({ dc }: { dc: Pick<DataCenter, "status" | "reception"> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLORS[dc.status] }} />
        {STATUS_LABELS[dc.status]}
      </span>
      {dc.reception && (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            isDisputed(dc.reception)
              ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
              : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
          }`}
        >
          {RECEPTION_LABELS[dc.reception]}
        </span>
      )}
    </span>
  );
}
