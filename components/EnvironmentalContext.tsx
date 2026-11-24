import Link from "next/link";
import airPermitsJson from "@/data/air-permits.json";
import { JURISDICTIONS, type DataCenter } from "@/lib/domain";
import { ENVIRONMENT_NOTE, generatorSentence, noPermitMessage, type AirPermitsDataset, type AirRecord } from "@/lib/environment";
import { formatDate } from "@/lib/format";

const airPermits = airPermitsJson as AirPermitsDataset;
const coverageList = JURISDICTIONS.map((j) => j.name).join(", ").replace(/, ([^,]*)$/, " and $1");
const muted = "text-neutral-500 dark:text-neutral-400";
const linkClass = "inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300";

/** ECHO's "80% Synthetic Minor Emissions" → "80% synthetic minor source". */
const permitClass = (classification: string) =>
  classification ? `${classification.replace(/\s*emissions$/i, "").toLowerCase()} source` : "class not listed";

function AirFacility({ record }: { record: AirRecord }) {
  const { permit, echo } = record;
  const generators = permit?.generators ? generatorSentence(permit.generators) : null;
  return (
    <li className="space-y-1 py-3 first:pt-0">
      <p className="font-medium">{permit?.facility ?? echo?.name}</p>
      {record.confidence === "likely" && (
        <p className={`flex items-start gap-1.5 text-xs ${muted}`}>
          <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500" />
          <span>Possible match, not confirmed: {record.reason}.</span>
        </p>
      )}
      {permit ? (
        <>
          <p>
            Virginia air permit {permit.registration}
            {permit.issued && `, issued ${formatDate(permit.issued)}`}.
          </p>
          <p>{generators ?? "The generator count couldn't be read reliably from the permit."}</p>
          {permit.generators?.otherEquipment && <p>The permit also lists other equipment, such as turbines or fuel cells.</p>}
        </>
      ) : (
        <p>No state air permit found for this facility.</p>
      )}
      {echo ? (
        <>
          <p>
            EPA: {echo.status.toLowerCase()}, {permitClass(echo.classification)}. Compliance now:{" "}
            {echo.complianceStatus.replace(/\bw\/in\b/i, "within")}. Quarters in violation: {echo.quartersInViolation} of
            the last 12.
          </p>
          <p>
            Last 5 years: {echo.inspections} inspection{echo.inspections === 1 ? "" : "s"}
            {echo.lastInspection && ` (latest ${formatDate(echo.lastInspection)})`}, {echo.formalActions} formal
            enforcement action{echo.formalActions === 1 ? "" : "s"}, ${echo.penaltiesUsd.toLocaleString("en-US")} in
            penalties.
          </p>
        </>
      ) : (
        <p>No matching EPA air facility record found.</p>
      )}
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

function NoPermit({ dc }: { dc: DataCenter }) {
  const { headline, detail } = noPermitMessage(dc.status);
  return (
    <div className="space-y-1">
      <p className="font-medium">{headline}</p>
      <p className={muted}>{detail}</p>
    </div>
  );
}

export default function EnvironmentalContext({ dc }: { dc: DataCenter }) {
  const records = airPermits.sites[dc.id];
  return (
    <section aria-labelledby="env-heading" className="space-y-3 border-t border-neutral-200 pt-4 text-sm dark:border-neutral-800">
      <h3 id="env-heading" className="font-semibold">
        Environmental context
      </h3>
      {records === undefined ? (
        <p>Air permits are checked only for sites in {coverageList}.</p>
      ) : records.length === 0 ? (
        <NoPermit dc={dc} />
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {records.map((r) => (
            <AirFacility key={r.permit?.registration ?? r.echo!.reportUrl} record={r} />
          ))}
        </ul>
      )}
      <p className={`text-xs ${muted}`}>
        Air permits from Virginia DEQ, as of {formatDate(airPermits.deq.retrieved)}. Compliance from EPA ECHO, as of{" "}
        {formatDate(airPermits.echo.retrieved)}.
      </p>
      <p className={`text-xs ${muted}`}>
        {ENVIRONMENT_NOTE}{" "}
        <Link href="/methodology#environmental-context" className="text-blue-700 underline dark:text-blue-300">
          How these are matched
        </Link>
      </p>
    </section>
  );
}
