import { STATUS_COLORS, STATUS_LABELS, type DataCenter } from "@/lib/domain";
import { formatMiles } from "@/lib/format";

type Props = {
  /** Already in display order; `miles` is null when there is no searched point. */
  rows: { site: DataCenter; miles: number | null }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export default function SiteList({ rows, selectedId, onSelect }: Props) {
  const byDistance = rows[0]?.miles != null;
  return (
    <section aria-labelledby="sites-heading" className="space-y-1">
      <h2 id="sites-heading" className="text-sm font-semibold">
        {byDistance ? "Nearby data centers" : "All data centers"}{" "}
        <span className="font-normal text-neutral-500 dark:text-neutral-400">{rows.length}</span>
      </h2>
      <ul className="-mx-2">
        {rows.map(({ site, miles }) => (
          <li key={site.id}>
            <button
              type="button"
              aria-current={site.id === selectedId || undefined}
              onClick={() => onSelect(site.id)}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left text-sm transition-colors hover:bg-neutral-100 motion-reduce:transition-none aria-[current]:bg-blue-50 dark:hover:bg-neutral-800 dark:aria-[current]:bg-blue-950/50"
            >
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLORS[site.status] }} />
              <span className="min-w-0 flex-1 truncate">
                {site.name}
                <span className="sr-only">, {STATUS_LABELS[site.status]}</span>
              </span>
              {miles !== null && (
                <span className="shrink-0 tabular-nums text-neutral-500 dark:text-neutral-400">{formatMiles(miles)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
