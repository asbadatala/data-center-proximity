import { EXAMPLE_ADDRESSES, type ExampleAddress } from "@/lib/examples";

const card =
  "pointer-events-auto rounded-3xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.1),0_10px_30px_-8px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10";

/** Shown until someone searches: what the app does, and three real addresses that run a real search. */
export default function IntroCard({ onPick, onHide }: { onPick: (example: ExampleAddress) => void; onHide: () => void }) {
  return (
    <section aria-label="Getting started" className={`${card} relative p-1.5`}>
      <p className="px-3 pt-2 pr-12 pb-1 text-sm text-balance text-neutral-700 dark:text-neutral-200">
        See how far a Northern Virginia home is from the nearest data center. Try an example or search your own.
      </p>
      <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {EXAMPLE_ADDRESSES.map((example) => (
          <li key={example.address}>
            <button
              type="button"
              onClick={() => onPick(example)}
              className="group flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-left transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-blue-600 motion-reduce:transition-none dark:hover:bg-neutral-800"
            >
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{example.street}</span>
              <span className="shrink-0 text-xs text-neutral-500 dark:text-neutral-400">{example.label}</span>
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="size-4 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onHide}
        aria-label="Hide intro"
        className="absolute top-1 right-1 inline-flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </section>
  );
}
