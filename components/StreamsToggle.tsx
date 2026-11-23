import Link from "next/link";
import streamsSourceJson from "@/data/impaired-streams-source.json";
import { ENVIRONMENT_NOTE, type ImpairedStreamsSource } from "@/lib/environment";

const streamsSource = streamsSourceJson as ImpairedStreamsSource;

type Props = { on: boolean; error: boolean; onChange: (on: boolean) => void };

export default function StreamsToggle({ on, error, onChange }: Props) {
  return (
    <div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-blue-600" />
        <span aria-hidden className="h-[3px] w-5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
        Impaired streams
      </label>
      {error ? (
        <p role="alert" className="text-xs text-amber-800 dark:text-amber-200">
          The impaired streams layer didn&apos;t load. Try turning it on again.
        </p>
      ) : (
        on && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Streams Virginia reported to EPA as impaired in its {streamsSource.cycles.join(" and ")} assessment (EPA
            ATTAINS). Tap one for its causes. {ENVIRONMENT_NOTE}{" "}
            <Link href="/methodology#impaired-streams" className="text-blue-700 underline dark:text-blue-300">
              About this layer
            </Link>
          </p>
        )
      )}
    </div>
  );
}
