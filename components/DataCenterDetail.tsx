"use client";

import { useEffect, useRef, useState } from "react";
import {
  capacityText,
  pointNote,
  precisionLine,
  showsApproxDistance,
  STATUS_LABELS,
  statusSentence,
  type DataCenter,
  type LocationSource,
  type SitePin,
  type SiteSource,
} from "@/lib/domain";
import { formatDate, formatMiles, formatSourceAddress, placeName } from "@/lib/format";
import { ApproxMark, DistanceLabel } from "./DistanceLabel";
import InfoTip from "./InfoTip";
import NearestMonitor, { AirQualityNote } from "./NearestMonitor";
import { useSiteDetail } from "./use-site-detail";
import { DialogClose } from "./CloseButton";

type Props = { site: SitePin; milesFromHome: number | null; onClose: () => void };

const term = "text-neutral-500 dark:text-neutral-400";

function LocationSourceLine({ source }: { source: LocationSource }) {
  const address = formatSourceAddress(source.address);
  const body = /^https?:\/\//.test(source.sourceUrl) ? (
    <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline dark:text-blue-300">
      {address}
    </a>
  ) : (
    address
  );
  return (
    <>
      <dt className={term}>Address</dt>
      <dd>
        {body} ({source.sourceType} source)
      </dd>
    </>
  );
}

/** The registry record's fields, from the state's detail file. */
function RecordFields({ dc }: { dc: DataCenter }) {
  return (
    <>
      <dt className={term}>Operator</dt>
      <dd>{dc.operator || "Not stated in source"}</dd>
      <dt className={term}>Site capacity</dt>
      <dd>{capacityText(dc.capacityMw)}</dd>
      <dt className={term}>Location</dt>
      <dd>
        {placeName(dc) || "Not stated in source"}
        <span data-testid="precision-note" className={`block text-xs ${term}`}>
          {pointNote(dc.precision)}
        </span>
        <span data-testid="precision-line" className={`block text-xs ${term}`}>
          {precisionLine(dc)}
        </span>
      </dd>
      {dc.locationSource && <LocationSourceLine source={dc.locationSource} />}
    </>
  );
}

/** One row per dataset, in the order they were merged, linking that dataset's first record. */
function sourceGroups(dc: DataCenter): { first: SiteSource; count: number }[] {
  const groups = new Map<string, { first: SiteSource; count: number }>();
  for (const source of dc.sources ?? []) {
    const group = groups.get(source.name);
    if (group) group.count++;
    else groups.set(source.name, { first: source, count: 1 });
  }
  return [...groups.values()];
}

// How far the phone sheet must be dragged down before letting go closes it.
const DISMISS_PX = 120;

/** All of a site's details: a centered modal from md up, a full-height bottom sheet below that. */
export default function DataCenterDetail({ site: dc, milesFromHome, onClose }: Props) {
  const detail = useSiteDetail(dc);
  const record = detail.status === "ok" ? detail.dc : null;
  const ref = useRef<HTMLDialogElement>(null);
  const hiding = useRef(false);
  const dragStart = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);

  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    hiding.current = false;
    dialog.showModal();
    // Also runs when navigation hides this route, so closing here must not clear the selection.
    return () => {
      hiding.current = true;
      dialog.close();
      const pin = document.querySelector<HTMLElement>(`[data-pin~="${CSS.escape(dc.id)}"]`);
      (opener?.isConnected && opener !== document.body ? opener : pin)?.focus({ preventScroll: true });
    };
  }, [dc.id]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dc-name"
      // A close queued by an earlier cleanup can arrive after the dialog has reopened.
      onClose={() => hiding.current || ref.current?.open || onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={dragY ? { translate: `0 ${dragY}px` } : undefined}
      className="detail-dialog fixed inset-x-0 top-auto bottom-0 m-0 flex h-[calc(100dvh-1.5rem)] max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-3xl bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-black/40 not-open:hidden md:inset-0 md:m-auto md:h-fit md:max-h-[min(86dvh,880px)] md:w-[min(92vw,680px)] md:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100"
    >
      <header
        className="shrink-0 touch-none border-b border-neutral-100 px-5 pt-2 pb-4 md:touch-auto md:px-7 md:pt-7 dark:border-neutral-800"
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
          dragStart.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => dragStart.current !== null && setDragY(Math.max(0, e.clientY - dragStart.current))}
        onPointerUp={() => {
          dragStart.current = null;
          if (dragY > DISMISS_PX) onClose();
          else setDragY(0);
        }}
        onPointerCancel={() => {
          dragStart.current = null;
          setDragY(0);
        }}
      >
        <span aria-hidden className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-neutral-300 md:hidden dark:bg-neutral-700" />
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="dc-name" className="text-xl leading-snug font-semibold text-balance md:text-2xl">
              {dc.name}
            </h2>
            <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-200">{statusSentence(dc)}</p>
          </div>
          <DialogClose onClose={onClose} className="-mr-2" />
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-7 md:pb-7">
        {milesFromHome !== null && (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            <DistanceLabel className="block text-xs font-semibold tracking-wide text-neutral-500 dark:text-neutral-400" />
            <span className="mt-1 flex items-baseline text-3xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-50">
              {showsApproxDistance(dc.precision) && <ApproxMark className="mr-1 font-normal text-neutral-500 dark:text-neutral-400" />}
              <span>{formatMiles(milesFromHome, showsApproxDistance(dc.precision))}</span>
            </span>
          </p>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
          {record ? (
            <RecordFields dc={record} />
          ) : (
            <>
              <dt className={term}>Details</dt>
              <dd role="status">
                {detail.status === "error" ? "Couldn't load this site's details. Check your connection and try again." : "Loading…"}
              </dd>
            </>
          )}
          <dt className={term}>{record && sourceGroups(record).length > 1 ? "Sources" : "Source"}</dt>
          <dd className="space-y-1">
            {record?.sources?.length ? (
              <ul data-testid="site-sources">
                {sourceGroups(record).map(({ first, count }) => (
                  <li key={first.name}>
                    {/^https?:\/\//.test(first.url) ? (
                      <a
                        href={first.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300"
                      >
                        {first.name}
                      </a>
                    ) : (
                      first.name
                    )}
                    {count > 1 && <span className={term}>{` · ${count} records`}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <span>SueDataCenters.org registry</span>
            )}
            <span className="block text-neutral-500 dark:text-neutral-400">
              {[
                record?.sourceConfidence && `Confidence: ${record.sourceConfidence}`,
                record && record.sourceCount !== null && `${record.sourceCount} cited source${record.sourceCount === 1 ? "" : "s"}`,
                record?.recordUpdated && `updated ${formatDate(record.recordUpdated)}`,
              ]
                .filter(Boolean)
                .join(", ")}
            </span>
          </dd>
          {record?.statusSource && (
            <>
              <dt className={term}>Status source</dt>
              <dd>
                <a
                  href={record.statusSource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 underline dark:text-blue-300"
                >
                  {STATUS_LABELS[record.status]}
                </a>
                {`, as of ${formatDate(record.statusSource.date)}. The Sue registry still lists this site as cancelled.`}
              </dd>
            </>
          )}
        </dl>
        <section aria-labelledby="air-heading" className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <h3 id="air-heading" className="flex items-center gap-1 text-sm font-semibold">
            Air quality near this data center
            <InfoTip label="About air quality readings">
              <AirQualityNote />
            </InfoTip>
          </h3>
          {/* Readings around the site's own pin, so a pin that isn't on the building makes every monitor distance
              approximate too. The live AQI lookup is safe here: it sends the site's location, never the reader's. */}
          <NearestMonitor lat={dc.lat} lon={dc.lon} approximate={showsApproxDistance(dc.precision)} />
        </section>
      </div>
    </dialog>
  );
}
