import type { StreamProperties } from "./environment";
import type { Waterbody } from "./attains";

/** A tap on a stream, with everything the map feature already knows. */
export type StreamClick = {
  props: StreamProperties;
  miles: number | null;
  /** The searched point is inside this assessed area, so `miles` is 0 but no water need be in sight. */
  inside?: boolean;
  lngLat: [number, number];
};

export type StreamPopupPhase = "loading" | "ready" | "error" | "summary";

export type StreamPopupModel = {
  /** Bumps on every open, including a retry, so a late answer cannot fill a newer popup. */
  token: number;
  click: StreamClick;
  phase: StreamPopupPhase;
  found: Waterbody | null;
};

/**
 * Opens a popup in the loading state. `lastToken` is the newest token ever issued, including one whose popup
 * has since closed, so a response for that closed popup cannot match the next one.
 */
export function beginStreamPopup(current: StreamPopupModel | null, click: StreamClick, lastToken = 0): StreamPopupModel {
  const previous = current?.token ?? lastToken;
  return { token: previous + 1, click, phase: "loading", found: null };
}

/**
 * Applies a lookup to the popup that started it. A token from an older tap, or from a popup that already closed,
 * leaves the current popup alone.
 */
export function applyStreamResult(
  current: StreamPopupModel | null,
  token: number,
  result: { ok: true; found: Waterbody } | { ok: false },
): StreamPopupModel | null {
  if (!current || current.token !== token) return current;
  if (!result.ok) return { ...current, phase: "error", found: null };
  if (result.found.status === "ok") return { ...current, phase: "ready", found: result.found };
  return { ...current, phase: "summary", found: result.found };
}
