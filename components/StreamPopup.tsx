"use client";

import { IMPAIRED_CATEGORIES } from "@/lib/environment";
import { formatMiles } from "@/lib/format";
import { headline, reportUrl } from "@/lib/stream-assessments";
import type { StreamPopupModel } from "@/lib/stream-popup-state";
import { popupCard, popupDetails, popupMeta, popupTitle } from "./MapPopup";
import { segmentLabel } from "./stream-popup";

type Props = {
  model: StreamPopupModel;
  onDetails: () => void;
  onRetry: () => void;
};

/** The stream card. The shell around it, including the close button, is the same one the data-center popup uses. */
export default function StreamPopup({ model, onDetails, onRetry }: Props) {
  const { props, miles } = model.click;
  const found = model.found?.status === "ok" ? model.found : null;
  const assessment = model.phase === "ready" ? found?.assessment : null;
  return (
    <div data-testid="stream-popup" aria-busy={model.phase === "loading"} className={`${popupCard} pr-11 text-sm leading-snug`}>
      <p className={popupTitle}>{props.name}</p>
      <p className={`mt-1 ${popupMeta}`}>{segmentLabel(props.id)}</p>
      {model.phase === "loading" && (
        <>
          <p className="sr-only">Loading stream details</p>
          <div data-testid="stream-popup-loading" className="mt-2 space-y-2" aria-hidden>
            <div className="h-3 w-4/5 animate-pulse rounded-full bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-700" />
            <div className="h-3 w-3/5 animate-pulse rounded-full bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-700" />
          </div>
        </>
      )}
      {model.phase === "error" && (
        <>
          <p role="alert" className={`mt-1 ${popupMeta}`}>
            {"Couldn't load this stream."}
          </p>
          <button type="button" onClick={onRetry} className={popupDetails}>
            Try again
          </button>
        </>
      )}
      {assessment && (
        <>
          <p className={`mt-1 ${popupMeta}`}>{headline(assessment.latest)}</p>
          {assessment.latest.status === "awaiting" && (
            <p className="mt-1 w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              Awaiting EPA approval
            </p>
          )}
          {miles !== null && <p className={`mt-1 ${popupMeta}`}>{formatMiles(miles)} from the address you searched.</p>}
          <button type="button" onClick={onDetails} className={popupDetails}>
            Details<span className="sr-only"> about {props.name}</span>
          </button>
        </>
      )}
      {model.phase === "summary" && <Summary props={props} miles={miles} />}
    </div>
  );
}

function Summary({ props, miles }: { props: StreamPopupModel["click"]["props"]; miles: number | null }) {
  const meaning = IMPAIRED_CATEGORIES[props.category];
  return (
    <>
      <p className={`mt-1 ${popupMeta}`}>{`Causes: ${props.causes}.`}</p>
      <p className={`mt-1 ${popupMeta}`}>
        {`EPA category ${props.category}${meaning ? `: ${meaning}` : ""}. Reported in the ${props.cycle} assessment.`}
      </p>
      {miles !== null && <p className={`mt-1 ${popupMeta}`}>{formatMiles(miles)} from the address you searched.</p>}
      <a
        className="mt-1 inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300"
        href={reportUrl(props.org, props.id, props.cycle)}
        target="_blank"
        rel="noopener noreferrer"
      >
        EPA waterbody report
      </a>
      <p className={`mt-1 ${popupMeta}`}>Source: EPA ATTAINS.</p>
    </>
  );
}
