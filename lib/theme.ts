export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export const THEME_KEY = "theme";

export const LIGHT_CHROME = "#FFF8F1";
export const DARK_CHROME = "#1C1612";

/** Nothing saved, or a value this app did not write, is light. System is only an explicit choice. */
export function parseChoice(stored: string | null): ThemeChoice {
  return THEME_CHOICES.find((c) => c === stored) ?? "light";
}

/** System follows the OS; an explicit choice wins over it. Light is the fallback. */
export function isDark(choice: ThemeChoice, systemDark: boolean): boolean {
  return choice === "dark" || (choice === "system" && systemDark);
}

// Runs in <head> before first paint, so it repeats isDark rather than importing it.
// Only a saved "system" choice tracks the OS. A first visit stays light.
export const THEME_INIT_SCRIPT = `(function(){var q=matchMedia("(prefers-color-scheme: dark)");function a(){var c;try{c=localStorage.getItem("${THEME_KEY}")}catch(e){}var dark=c==="dark"||(c==="system"&&q.matches);document.documentElement.classList.toggle("dark",dark);var m=document.querySelector&&document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",dark?"${DARK_CHROME}":"${LIGHT_CHROME}")}a();q.addEventListener("change",a)})()`;
