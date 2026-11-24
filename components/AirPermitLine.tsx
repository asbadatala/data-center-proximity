import airPermitsJson from "@/data/air-permits.json";
import type { DataCenter } from "@/lib/domain";
import { airPermitLine, airPermitStatus, type AirPermitsDataset } from "@/lib/environment";

const airPermits = airPermitsJson as AirPermitsDataset;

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
