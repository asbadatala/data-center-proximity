import Link from "next/link";
import airPermitsJson from "@/data/air-permits.json";
import type { DataCenter } from "@/lib/domain";
import {
  airPermitDetail,
  airPermitStatus,
  complianceSentence,
  generatorClaim,
  generatorSentence,
  OUTSIDE_PERMIT_COVERAGE,
  plainPermitMatch,
  type AirPermitsDataset,
  type AirRecord,
} from "@/lib/environment";
import { formatDate } from "@/lib/format";

const airPermits = airPermitsJson as AirPermitsDataset;
const muted = "text-neutral-500 dark:text-neutral-400";
const linkClass = "inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300";

function AirFacility({ record }: { record: AirRecord }) {
  const { permit, echo } = record;
  const generators = permit?.generators ? generatorSentence(permit.generators) : null;
  const caveat = record.confidence === "likely" ? plainPermitMatch(record.reason, permit?.facility ?? null) : null;
  const title = caveat ? null : permit ? `Permit filed under ${permit.facility}.` : (echo?.name ?? null);
  return (
    <li className="space-y-1 py-3 first:pt-0">
      {title && <p className="font-medium">{title}</p>}
      {permit ? (
        <>
          <p>
            Virginia air permit {permit.registration}
            {permit.issued && `, issued ${formatDate(permit.issued)}`}.
          </p>
          <p>
            <span className="font-medium">Backup generators. </span>
            {generatorClaim(generators, caveat)}
          </p>
          {permit.generators?.otherEquipment && <p>The permit also lists other equipment, such as turbines or fuel cells.</p>}
        </>
      ) : (
        <p>
          No state air permit found for this facility.
          {caveat && ` Possible match, not confirmed: ${caveat}.`}
        </p>
      )}
      {echo ? <p>{complianceSentence(echo)}</p> : <p>No matching EPA air facility record found.</p>}
      <p className="flex flex-wrap gap-x-4">
        {permit?.pdfUrl && (
          <a href={permit.pdfUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Permit PDF
          </a>
        )}
        {echo && (
          <a href={echo.reportUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
            EPA facility report
          </a>
        )}
      </p>
    </li>
  );
}

export default function EnvironmentalContext({ dc }: { dc: Pick<DataCenter, "id" | "status"> }) {
  const records = airPermits.sites[dc.id];
  return (
    <section aria-labelledby="env-heading" className="space-y-3 border-t border-neutral-200 pt-4 text-sm dark:border-neutral-800">
      <h3 id="env-heading" className="font-semibold">
        Environmental context
      </h3>
      {records === undefined ? (
        <p>{OUTSIDE_PERMIT_COVERAGE}</p>
      ) : records.length === 0 ? (
        <p>{airPermitDetail(airPermitStatus(dc.status, records))}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {records.map((r) => (
            <AirFacility key={r.permit?.registration ?? r.echo!.reportUrl} record={r} />
          ))}
        </ul>
      )}
      {records !== undefined && (
        <p className={`text-xs ${muted}`}>
          Air permits from Virginia DEQ, as of {formatDate(airPermits.deq.retrieved)}. Compliance from EPA ECHO, as of{" "}
          {formatDate(airPermits.echo.retrieved)}.
        </p>
      )}
      <p className={`text-xs ${muted}`}>
        <Link href="/methodology#environmental-context" className="text-blue-700 underline dark:text-blue-300">
          How these are matched
        </Link>
      </p>
    </section>
  );
}
