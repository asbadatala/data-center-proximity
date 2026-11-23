import { RECEPTION_LABELS, STATUS_LABELS, type DataCenter } from "@/lib/domain";
import { StatusGlyph } from "./StatusGlyph";

/** "◌ Proposed · Contested": the status pin and label, with the community reception as secondary text. */
export default function StatusBadge({ dc }: { dc: Pick<DataCenter, "status" | "reception"> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-sm">
      <StatusGlyph status={dc.status} />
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
