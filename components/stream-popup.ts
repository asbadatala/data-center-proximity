import { IMPAIRED_CATEGORIES, type StreamProperties } from "@/lib/environment";
import { formatMiles } from "@/lib/format";
import { headline, reportUrl, type StreamAssessment } from "@/lib/stream-assessments";

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const MUTED = "text-xs text-neutral-500 dark:text-neutral-400";

/** Assessment unit id, so two segments that share a stream name can be told apart. */
export function segmentLabel(id: string): string {
  return `Segment ${id}`;
}

/** Hides or shows the MapLibre popup that holds the stream card. The card stays mounted, so focus can return to it. */
export function setStreamPopupHidden(hidden: boolean, root: ParentNode = document): void {
  const popup = root.querySelector("[data-testid=stream-popup]")?.closest(".maplibregl-popup");
  if (popup && "hidden" in popup) (popup as { hidden: boolean }).hidden = hidden;
}

/**
 * The map popup for a tapped impaired stream. Built as DOM because MapLibre owns the popup.
 * With the newest assessment it is a short summary and a "Read more" button; without it, the map service's data.
 */
export function streamPopupContent(
  p: StreamProperties,
  milesFromHome: number | null,
  assessment: StreamAssessment | null = null,
  onReadMore: () => void = () => {},
): HTMLElement {
  const root = el("div", "space-y-1 text-sm leading-snug text-neutral-900 dark:text-neutral-100");
  root.dataset.testid = "stream-popup";
  root.append(el("p", "font-semibold", p.name));
  root.append(el("p", MUTED, segmentLabel(p.id)));
  if (assessment) {
    root.append(el("p", "", headline(assessment.latest)));
    if (assessment.latest.status === "awaiting") {
      root.append(
        el(
          "p",
          "w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100",
          "Awaiting EPA approval",
        ),
      );
    }
    if (milesFromHome !== null) root.append(el("p", MUTED, `${formatMiles(milesFromHome)} from the address you searched.`));
    // Text link, same sizing as the data-center pin preview's Details button. That preview is a React card; this popup is DOM because MapLibre owns it.
    // Block, not inline, so the approval chip and this link each take their own line.
    const button = el(
      "button",
      "flex w-fit min-h-10 items-center text-left text-sm font-medium text-blue-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-blue-300",
      "Read more",
    );
    button.setAttribute("type", "button");
    button.addEventListener("click", onReadMore);
    root.append(button);
    return root;
  }
  root.append(el("p", "", `Causes: ${p.causes}.`));
  const meaning = IMPAIRED_CATEGORIES[p.category];
  root.append(el("p", MUTED, `EPA category ${p.category}${meaning ? `: ${meaning}` : ""}. Reported in the ${p.cycle} assessment.`));
  if (milesFromHome !== null) root.append(el("p", "text-xs", `${formatMiles(milesFromHome)} from the address you searched.`));
  const link = el("a", "inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300", "EPA waterbody report");
  Object.assign(link, { href: reportUrl(p.org, p.id, p.cycle), target: "_blank", rel: "noopener noreferrer" });
  root.append(link);
  root.append(el("p", MUTED, "Source: EPA ATTAINS."));
  return root;
}
