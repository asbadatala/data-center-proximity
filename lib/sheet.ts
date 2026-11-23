export const SNAPS = ["peek", "half", "full"] as const;
export type Snap = (typeof SNAPS)[number];
export type SnapHeights = Record<Snap, number>;

// Room left above the full sheet, so a strip of map stays visible and reads as "behind" the sheet.
const FULL_GAP_PX = 56;

/** Pixel height of each snap for a viewport, where `peek` is just tall enough to show the search bar. */
export function snapHeights(viewportHeight: number, peek: number): SnapHeights {
  const full = Math.max(viewportHeight - FULL_GAP_PX, peek);
  const half = Math.min(Math.max(Math.round(viewportHeight / 2), peek), full);
  return { peek, half, full };
}

export function nearestSnap(heights: SnapHeights, height: number): Snap {
  return SNAPS.reduce((best, s) => (Math.abs(heights[s] - height) < Math.abs(heights[best] - height) ? s : best));
}

/** One step taller (+1) or shorter (-1), stopping at the ends. */
export function stepSnap(snap: Snap, dir: 1 | -1): Snap {
  const i = SNAPS.indexOf(snap) + dir;
  return SNAPS[Math.min(Math.max(i, 0), SNAPS.length - 1)];
}

/** Tapping the handle grows the sheet, and collapses it from full. */
export function tapSnap(snap: Snap): Snap {
  return snap === "full" ? "peek" : stepSnap(snap, 1);
}
