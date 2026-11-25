"use client";

import { useSyncExternalStore } from "react";
import { DARK_CHROME, LIGHT_CHROME, THEME_CHOICES, THEME_KEY, isDark, parseChoice, type ThemeChoice } from "@/lib/theme";

const LABELS: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" };
const ICONS: Record<ThemeChoice, string> = {
  system: "M3 5h18v11H3zM9 20h6M12 16v4",
  light: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5",
  dark: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
};
const CHANGE = "themechange";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function read(): ThemeChoice {
  try {
    return parseChoice(localStorage.getItem(THEME_KEY));
  } catch {
    return "light";
  }
}

function choose(choice: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {}
  const dark = isDark(choice, window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? DARK_CHROME : LIGHT_CHROME);
  window.dispatchEvent(new Event(CHANGE));
}

/** System / Light / Dark as a segmented control; the choice is saved on this device. */
export default function ThemeToggle() {
  const current = useSyncExternalStore(subscribe, read, () => "light" as const);
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-full bg-neutral-100 p-0.5 dark:bg-neutral-800">
      {THEME_CHOICES.map((c) => (
        <label
          key={c}
          className="relative flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full text-sm font-medium text-neutral-600 has-checked:bg-white has-checked:text-neutral-900 has-checked:shadow-sm dark:text-neutral-300 dark:has-checked:bg-neutral-600 dark:has-checked:text-white"
        >
          <input
            type="radio"
            name="theme"
            checked={current === c}
            onChange={() => choose(c)}
            className="absolute inset-0 cursor-pointer appearance-none rounded-full focus-visible:outline-2 focus-visible:outline-blue-600"
          />
          <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICONS[c]} />
          </svg>
          {LABELS[c]}
        </label>
      ))}
    </div>
  );
}
