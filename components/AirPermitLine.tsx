import airPermitsJson from "@/data/air-permits.json";
import type { DataCenter } from "@/lib/domain";
import { airPermitLine, airPermitStatus, type AirPermitsDataset } from "@/lib/environment";

const airPermits = airPermitsJson as AirPermitsDataset;

/** True for the Northern Virginia sites whose state air permits and EPA compliance records were checked. */
export const hasDeepData = (id: string) => airPermits.sites[id] !== undefined;

/** Marks a site with permit and compliance records beyond the registry's own; nothing for the rest. */
export function DeepDataBadge({ id }: { id: string }) {
  if (!hasDeepData(id)) return null;
  return (
    <span
      title="Virginia air permits and EPA compliance records were checked for this site"
      className="inline-flex shrink-0 items-center rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] leading-4 font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
    >
      Deep data
    </span>
  );
}

/** A site's air permit status in one line, or nothing for sites outside the covered jurisdictions. */
export default function AirPermitLine({ dc, className = "" }: { dc: Pick<DataCenter, "id" | "status">; className?: string }) {
  const line = airPermitLine(airPermitStatus(dc.status, airPermits.sites[dc.id]));
  if (!line) return null;
  return (
    <span className={className} data-testid="air-permit-line">
      {line}
    </span>
  );
}
