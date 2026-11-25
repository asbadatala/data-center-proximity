type LatLon = { lat: number; lon: number };
export type Padding = { top: number; right: number; bottom: number; left: number };
/** Pixels hidden by floating UI along each edge of the map. */
export type Covered = { top: number; bottom: number; left: number };

export const FIT_MAX_ZOOM = 14;

/**
 * The first view: the lower 48, where all but about 40 of the registry's sites are. Alaska, Hawaii and the
 * territories are a pan away, and a search there frames itself.
 */
export const US_BOUNDS: [[number, number], [number, number]] = [
  [-124.8, 24.4],
  [-66.9, 49.4],
];

// Space for marker radii, plus the zoom and credit column along the right edge and a marker's radius beside it.
const MARGIN = 32;
const CONTROLS_RIGHT = 72;
// Never squeeze the framed area below this many pixels in either direction.
const MIN_FRAME = 48;

export function boundsOf(points: readonly LatLon[]): [[number, number], [number, number]] {
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

/** Padding that keeps a fitted area clear of the floating search, legend and map controls. */
type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Pixels to move `box` so it sits inside `frame`. A box bigger than the frame stays pinned to the frame's top-left.
 */
export function insetShift(box: Box, frame: Box): { x: number; y: number } {
  const x =
    box.left < frame.left
      ? frame.left - box.left
      : box.right > frame.right
        ? Math.max(frame.right - box.right, frame.left - box.left)
        : 0;
  const y =
    box.top < frame.top
      ? frame.top - box.top
      : box.bottom > frame.bottom
        ? Math.max(frame.bottom - box.bottom, frame.top - box.top)
        : 0;
  return { x, y };
}

export function fitPadding(opts: { width: number; height: number; covered: Covered }): Padding {
  const { width, height, covered } = opts;
  const top = Math.min(covered.top + MARGIN, height - MIN_FRAME);
  const bottom = Math.max(0, Math.min(covered.bottom + MARGIN, height - top - MIN_FRAME));
  const left = Math.min(covered.left + MARGIN, width - MIN_FRAME);
  const right = Math.max(0, Math.min(CONTROLS_RIGHT, width - left - MIN_FRAME));
  return { top, right, bottom, left };
}
