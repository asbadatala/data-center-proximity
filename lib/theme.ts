export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export const THEME_KEY = "theme";

export function parseChoice(stored: string | null): ThemeChoice {
  return THEME_CHOICES.find((c) => c === stored) ?? "system";
}

/** System follows the OS; an explicit choice wins over it. */
export function isDark(choice: ThemeChoice, systemDark: boolean): boolean {
  return choice === "dark" || (choice === "system" && systemDark);
}

// Runs in <head> before first paint, so it repeats isDark rather than importing it.
// It also keeps System in step with the OS while the page is open.
export const THEME_INIT_SCRIPT = `(function(){var q=matchMedia("(prefers-color-scheme: dark)");function a(){var c;try{c=localStorage.getItem("${THEME_KEY}")}catch(e){}document.documentElement.classList.toggle("dark",c==="dark"||(c!=="light"&&q.matches))}a();q.addEventListener("change",a)})()`;
