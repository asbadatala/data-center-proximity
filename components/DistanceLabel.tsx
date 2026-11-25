import { DISTANCE_EXPANSION, DISTANCE_METRIC } from "@/lib/format";

/** "DTDC · Distance to Data Center". The title is the same expansion, for the tooltip. */
export function DistanceLabel({ className }: { className?: string }) {
  return (
    <span className={className}>
      <abbr title={DISTANCE_EXPANSION} className="no-underline">
        {DISTANCE_METRIC}
      </abbr>
      {" · "}
      {DISTANCE_EXPANSION}
    </span>
  );
}

/** Compact mark in front of a distance that is not an exact or street-address pin. */
export function ApproxMark({ className }: { className?: string }) {
  return (
    <span className={className}>
      <span aria-hidden>≈</span>
      <span className="sr-only">approximately </span>
    </span>
  );
}
