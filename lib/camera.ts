type LatLon = { lat: number; lon: number };
export type Padding = { top: number; right: number; bottom: number; left: number };

export const FIT_MAX_ZOOM = 14;

// Space for marker radii, plus the overlays that float over the map:
// phones have the legend along the top and the zoom/credit column top-right; desktop has
// the zoom buttons top-right and the legend bottom-left.
const MARGIN = 32;
const PHONE_TOP = 96;
const CONTROLS_RIGHT = 64;
const DESKTOP_BOTTOM = 112;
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

/** Padding that keeps a fitted area clear of the panel and floating controls. `bottomInset` is the sheet height on phones. */
export function fitPadding(opts: { desktop: boolean; width: number; height: number; bottomInset: number }): Padding {
  const { desktop, width, height, bottomInset } = opts;
  const top = desktop ? MARGIN : PHONE_TOP;
  const wanted = desktop ? DESKTOP_BOTTOM : bottomInset + MARGIN;
  const bottom = Math.max(0, Math.min(wanted, height - top - MIN_FRAME));
  const right = Math.min(CONTROLS_RIGHT, Math.max(0, width - MARGIN - MIN_FRAME));
  return { top, right, bottom, left: MARGIN };
}
