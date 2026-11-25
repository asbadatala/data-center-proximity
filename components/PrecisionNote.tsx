import { precisionDistanceSentence, precisionNote, type CoordinatePrecision } from "@/lib/domain";

const SHORT_LEAD = "Approximate location";

/** "Approximate location: listed at city/county level", with what that does to a distance; nothing for an exact site. */
export default function PrecisionNote({
  precision,
  className = "",
  compact = false,
}: {
  precision: CoordinatePrecision;
  className?: string;
  /** Below the `md` breakpoint, one line plus the info icon. The full note stays in the tooltip and for screen readers. */
  compact?: boolean;
}) {
  const note = precisionNote(precision);
  const distance = precisionDistanceSentence(precision);
  if (!note || !distance) return null;
  const detail = `${note}. ${distance}`;
  const shortLead = note.startsWith(SHORT_LEAD) ? SHORT_LEAD : note;
  const remainder = note.startsWith(SHORT_LEAD) ? note.slice(SHORT_LEAD.length) : "";
  return (
    <p
      className={`flex items-start gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 ${className}`}
      data-testid="precision-note"
      title={compact ? detail : undefined}
    >
      <svg aria-hidden viewBox="0 0 16 16" className="mt-px size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="8" cy="8" r="6.5" />
        <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
      </svg>
      <span>
        {compact ? (
          <>
            <span className="md:hidden">
              <span className="font-medium">{shortLead}</span>
              <span className="sr-only">
                {remainder}. {distance}
              </span>
            </span>
            <span className="hidden md:inline">
              <span className="font-medium">{note}.</span> {distance}
            </span>
          </>
        ) : (
          <>
            <span className="font-medium">{note}.</span> {distance}
          </>
        )}
      </span>
    </p>
  );
}
