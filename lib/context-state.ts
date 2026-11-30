/**
 * Which context layers are on: at most one shaded area, and the transmission lines. Saved apart from the other map
 * layers so that nothing in the first page load reads or parses it; only the lazy layer chunks (the map, the Layers
 * rows, the credit) import this file.
 */
export const CONTEXT_STATE_KEY = "context-layers";
export const CONTEXT_STATE_EVENT = "contextlayerschange";

/** At most one polygon layer is on; the transmission lines are separate and can sit over either. */
export type AreaLayer = "hazard" | "water" | null;
export type ContextState = { area: AreaLayer; transmission: boolean };

export const DEFAULT_CONTEXT_STATE: ContextState = { area: null, transmission: false };

export function parseContextState(stored: string | null): ContextState {
  if (!stored) return DEFAULT_CONTEXT_STATE;
  try {
    const raw = JSON.parse(stored) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_CONTEXT_STATE;
    return {
      area: raw.area === "hazard" || raw.area === "water" ? raw.area : null,
      transmission: raw.transmission === true,
    };
  } catch {
    return DEFAULT_CONTEXT_STATE;
  }
}

// useSyncExternalStore loops if getSnapshot returns a new object when the stored string has not changed.
let cachedRaw: string | null = null;
let cached: ContextState = DEFAULT_CONTEXT_STATE;
// Blocked storage: the choice still holds for this visit.
let memory: string | null = null;

export function readContextState(): ContextState {
  let stored: string | null;
  try {
    stored = localStorage.getItem(CONTEXT_STATE_KEY);
  } catch {
    stored = memory;
  }
  if (stored === cachedRaw) return cached;
  cachedRaw = stored;
  cached = parseContextState(stored);
  return cached;
}

export function writeContextState(patch: Partial<ContextState>) {
  const next = { ...readContextState(), ...patch };
  try {
    localStorage.setItem(CONTEXT_STATE_KEY, JSON.stringify(next));
  } catch {
    memory = JSON.stringify(next);
  }
  window.dispatchEvent(new Event(CONTEXT_STATE_EVENT));
}

export function subscribeContextState(onChange: () => void) {
  window.addEventListener(CONTEXT_STATE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CONTEXT_STATE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
