import type { DataCenter } from "@/lib/domain";
import StatusBadge from "./StatusBadge";

type Props = { sites: DataCenter[]; onSelect: (id: string) => void };

export default function SiteList({ sites, onSelect }: Props) {
  const sorted = [...sites].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-semibold">
        Browse all {sites.length} sites shown
        <span aria-hidden className="text-neutral-400 transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <ul className="divide-y divide-neutral-100">
        {sorted.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onSelect(d.id)}
              className="block min-h-11 w-full py-2 text-left hover:bg-neutral-50"
            >
              <span className="block text-sm">{d.name}</span>
              <span className="block text-xs text-neutral-500">{d.operator}</span>
              <StatusBadge dc={d} />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
