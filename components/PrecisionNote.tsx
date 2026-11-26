import { precisionDistanceSentence, precisionNote, type CoordinatePrecision } from "@/lib/domain";

/** "Approximate location: listed at city/county level", with what that does to a distance; nothing for an exact site. */
export default function PrecisionNote({
  precision,
  className = "",
}: {
  precision: CoordinatePrecision;
  className?: string;
}) {
  const note = precisionNote(precision);
  const distance = precisionDistanceSentence(precision);
  if (!note || !distance) return null;
  return (
    <p className={`flex items-start gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 ${className}`} data-testid="precision-note">
      <svg aria-hidden viewBox="0 0 16 16" className="mt-px size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="8" cy="8" r="6.5" />
        <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
      </svg>
      <span>
        <span className="font-medium">{note}.</span> {distance}
      </span>
    </p>
  );
}
