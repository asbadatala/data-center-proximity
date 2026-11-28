import { DISTANCE_LABEL } from "@/lib/format";

export function DistanceLabel({ className }: { className?: string }) {
  return <span className={className}>{DISTANCE_LABEL}</span>;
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
