import Link from "next/link";
import { ENVIRONMENT_NOTE } from "@/lib/environment";
import { chip } from "./HousingToggle";

type Props = { on: boolean; onChange: (on: boolean) => void };

export default function StreamsToggle({ on, onChange }: Props) {
  return (
    <label
      className={`${chip} relative flex min-h-12 shrink-0 items-center gap-2 px-4 text-sm font-medium text-neutral-700 has-checked:bg-teal-50 has-checked:text-teal-900 dark:text-neutral-200 dark:has-checked:bg-teal-950 dark:has-checked:text-teal-100`}
    >
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="absolute inset-0 cursor-pointer appearance-none rounded-full focus-visible:outline-2 focus-visible:outline-blue-600"
      />
      <span aria-hidden className="h-[3px] w-4 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
      Impaired streams
    </label>
  );
}

/** The streams entry in the map key, shown while the layer is on. */
export function StreamsNote() {
  return (
    <p className="flex gap-2 text-xs text-neutral-600 dark:text-neutral-300">
      <span aria-hidden className="mt-1.5 h-[3px] w-4 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
      <span>
        Streams that states reported to EPA as impaired (EPA ATTAINS), shown when you zoom in. Tap one for its causes.{" "}
        {ENVIRONMENT_NOTE}{" "}
        <Link href="/methodology#impaired-streams" className="text-blue-700 underline dark:text-blue-300">
          About this layer
        </Link>
      </span>
    </p>
  );
}
