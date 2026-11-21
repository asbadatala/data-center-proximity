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
          className={`rounded px-1.5 py-0.5 text-xs ${isDisputed(dc.reception) ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700"}`}
        >
          {RECEPTION_LABELS[dc.reception]}
        </span>
      )}
    </span>
  );
}
