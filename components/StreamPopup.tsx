"use client";

import { IMPAIRED_CATEGORIES } from "@/lib/environment";
import { milesAway } from "@/lib/format";
import { headline, problems, reportUrl } from "@/lib/stream-assessments";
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
      {/* Laid out like a data center's popup: the distance, then the name, then what's wrong. */}
      {miles !== null && model.phase !== "error" && (
        <p data-testid="stream-distance" className={model.click.inside ? "text-base font-semibold text-neutral-900 dark:text-neutral-50" : "text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-50"}>
          {/* An assessed area can be a whole drainage basin, dry land included: "0 miles away" would read as standing in water. */}
          {model.click.inside ? "Your address is inside this assessed area" : milesAway(miles)}
          {!model.click.inside && <span className="sr-only"> from your search</span>}
        </p>
      )}
      <p className={`${miles !== null && model.phase !== "error" ? "mt-0.5" : ""} ${popupTitle}`}>{props.name}</p>
      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{segmentLabel(props.id)}</p>
      {model.phase === "loading" && (
        <>
          <p className="sr-only">Loading details</p>
          <div data-testid="stream-popup-loading" className="mt-2 space-y-2" aria-hidden>
            <div className="h-3 w-4/5 animate-pulse rounded-full bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-700" />
            <div className="h-3 w-3/5 animate-pulse rounded-full bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-700" />
          </div>
        </>
      )}
      {model.phase === "error" && (
        <>
          <p role="alert" className={`mt-1 ${popupMeta}`}>
            {"Couldn't load this water."}
          </p>
          <button type="button" onClick={onRetry} className={popupDetails}>
            Try again
          </button>
        </>
      )}
      {assessment && (
        <>
          <Problems items={problems(assessment.latest)} fallback={headline(assessment.latest)} />
          {assessment.latest.status === "awaiting" && (
            <p className="mt-2 w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              Awaiting EPA approval
            </p>
          )}
          <button type="button" onClick={onDetails} className={popupDetails}>
            Details<span className="sr-only"> about {props.name}</span>
          </button>
        </>
      )}
      {model.phase === "summary" && <Summary props={props} />}
    </div>
  );
}

/** One impaired use per line, each with a red ✕, so a glance shows how many things are wrong and what. */
function Problems({ items, fallback }: { items: string[]; fallback: string }) {
  if (items.length === 0) return <p className={`mt-2 ${popupMeta}`}>{fallback}</p>;
  return (
    <ul aria-label="Problems" className="mt-2 space-y-1">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2 text-sm text-neutral-800 dark:text-neutral-100">
          <svg aria-hidden viewBox="0 0 16 16" className="mt-[3px] size-3.5 shrink-0 text-red-700 dark:text-red-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Summary({ props }: { props: StreamPopupModel["click"]["props"] }) {
  const meaning = IMPAIRED_CATEGORIES[props.category];
  return (
    <>
      <p className={`mt-1 ${popupMeta}`}>{`Causes: ${props.causes}.`}</p>
      <p className={`mt-1 ${popupMeta}`}>
        {`EPA category ${props.category}${meaning ? `: ${meaning}` : ""}. Reported in the ${props.cycle} assessment.`}
      </p>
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
