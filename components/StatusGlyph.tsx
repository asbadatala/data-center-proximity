import { DATA_CENTER_STATUSES, type DataCenterStatus } from "@/lib/domain";
import { statusGlyphUrl } from "@/lib/status-glyph";

// Short enough for all five to fit on one line of a 390px-wide phone legend.
const KEY_LABELS: Record<DataCenterStatus, string> = {
  operational: "Active",
  under_construction: "Building",
  permitted: "Permitted",
  proposed: "Proposed",
  cancelled: "Dropped",
};

/** The map pin for a status, at text size; decorative, so pair it with the status label. */
export function StatusGlyph({ status, size = 14 }: { status: DataCenterStatus; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- a tiny inline SVG, not a photo
  return <img alt="" src={statusGlyphUrl(status, size)} width={size} height={size} className="shrink-0" />;
}

/** One-line key to the data center pins, for the map legend. */
export function DataCenterKey() {
  return (
    <div className="-mx-1 flex items-center gap-2 text-[11px] leading-3 text-neutral-700 dark:text-neutral-200">
      <p className="hidden shrink-0 font-medium md:block">Data centers</p>
      <ul aria-label="Data center pins" className="flex flex-1 flex-wrap justify-between gap-x-1">
        {DATA_CENTER_STATUSES.map((s) => (
          <li key={s} className="flex items-center gap-px whitespace-nowrap">
            <StatusGlyph status={s} size={12} />
            {KEY_LABELS[s]}
          </li>
        ))}
      </ul>
    </div>
  );
}
