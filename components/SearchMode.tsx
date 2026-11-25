type Mode = "address" | "ask";

type Props = {
  mode: Mode;
  onChange: (mode: Mode) => void;
};

const option =
  "h-11 min-w-11 rounded-full px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600";

/** Address search and Ask share the bar. Address stays the default so a street search is unchanged. */
export default function SearchMode({ mode, onChange }: Props) {
  return (
    <div
      role="radiogroup"
      aria-label="Search mode"
      className="pointer-events-auto flex h-11 w-fit gap-0.5 rounded-full bg-white/95 shadow-sm ring-1 ring-black/5 dark:bg-neutral-900/95 dark:ring-white/10"
    >
      {(
        [
          ["address", "Address"],
          ["ask", "Ask"],
        ] as const
      ).map(([value, label]) => {
        const selected = mode === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(value)}
            className={`${option} ${selected ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
