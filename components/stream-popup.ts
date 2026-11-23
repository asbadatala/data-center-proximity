import { IMPAIRED_CATEGORIES, type StreamProperties } from "@/lib/environment";
import { formatMiles } from "@/lib/format";

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The map popup for a tapped impaired stream. Built as DOM because MapLibre owns the popup. */
export function streamPopupContent(p: StreamProperties, milesFromHome: number | null): HTMLElement {
  const root = el("div", "space-y-1 text-sm leading-snug text-neutral-900 dark:text-neutral-100");
  root.dataset.testid = "stream-popup";
  root.append(el("p", "font-semibold", p.name));
  root.append(el("p", "", `Causes: ${p.causes}.`));
  const meaning = IMPAIRED_CATEGORIES[p.category];
  root.append(
    el(
      "p",
      "text-xs text-neutral-500 dark:text-neutral-400",
      `EPA category ${p.category}${meaning ? `: ${meaning}` : ""}. Virginia's ${p.cycle} assessment.`,
    ),
  );
  if (milesFromHome !== null) root.append(el("p", "text-xs", `${formatMiles(milesFromHome)} from the address you searched.`));
  const link = el("a", "inline-flex min-h-11 items-center text-blue-700 underline dark:text-blue-300", "EPA waterbody report");
  Object.assign(link, { href: p.url, target: "_blank", rel: "noopener noreferrer" });
  root.append(link);
  root.append(el("p", "text-xs text-neutral-500 dark:text-neutral-400", "Source: EPA ATTAINS."));
  return root;
}
