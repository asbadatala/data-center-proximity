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

/**
 * How far the camera may go: every site in the registry, from Guam and the Northern Marianas (about 145°E)
 * east across the antimeridian to St. Croix (about 65°W), and from Guam (13°N) to the North Slope (70°N),
 * with a few degrees spare so an edge pin and its popup aren't against the frame. West is written as a
 * longitude below -180 so the box runs east across the Pacific instead of the long way around. Zooming out
 * stops once this box fills the screen.
 */
export const MAX_BOUNDS: [[number, number], [number, number]] = [
  [139.5 - 360, 8],
  [-59.5, 74],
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

// The layers button sits at bottom-28 (112px) and is 44px tall; zoom is stacked under it.
const MOBILE_CONTROLS_BOTTOM = 168;
// Popup padding, the tip, and the close control sit outside the scrolling list.
const PREVIEW_CHROME = 56;

/** On a phone, keep a popup above the layers button and the zoom control. */
export function previewCovered(covered: Covered, narrow: boolean): Covered {
  if (!narrow) return covered;
  return { ...covered, bottom: Math.max(covered.bottom, MOBILE_CONTROLS_BOTTOM) };
}

/** How tall the scrolling pin list can be and still leave the search card and the map controls tappable. */
export function previewMaxHeight(opts: { width: number; height: number; covered: Covered; narrow: boolean }): number {
  const frame = fitPadding({ ...opts, covered: previewCovered(opts.covered, opts.narrow) });
  const room = opts.height - frame.top - frame.bottom - PREVIEW_CHROME;
  const cap = Math.round(opts.height * 0.45);
  return Math.max(140, Math.min(cap, Math.floor(room)));
}

const TILE = 512;

/** Web Mercator y, 0 at the north edge of the world and 1 at the south edge. */
export function mercatorY(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  const merc = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return (1 - merc / Math.PI) / 2;
}

function latFromMercatorY(y: number): number {
  const merc = (1 - 2 * y) * Math.PI;
  return (Math.atan(Math.sinh(merc)) * 180) / Math.PI;
}

export type InitialCamera = { center: [number, number]; zoom: number };

/**
 * The opening camera. A wide screen fits the whole lower 48. A phone is too tall for that: fitting the
 * longitude shows Canada through South America, so the latitude of the lower 48 fills the band under the
 * search bar instead. The coasts, Alaska, Hawaii and Puerto Rico are a pan away.
 */
export function initialCamera(opts: { width: number; height: number; covered: Covered }): InitialCamera | null {
  const { width, height, covered } = opts;
  if (width < MIN_FRAME || height < MIN_FRAME) return null;
  const [[west, south], [east, north]] = US_BOUNDS;
  const tall = height > width;
  // The credit line sits on the bottom edge. Leave it clear, and leave the search bar clear.
  const pad = tall
    ? {
        top: Math.min(covered.top + 8, height * 0.45),
        bottom: Math.min(Math.max(covered.bottom, 96) + 8, height * 0.28),
        left: 8,
        right: 8,
      }
    : { top: 0, bottom: 0, left: 0, right: 0 };
  const availW = Math.max(1, width - pad.left - pad.right);
  const availH = Math.max(1, height - pad.top - pad.bottom);
  const latFrac = mercatorY(south) - mercatorY(north);
  const lonFrac = (east - west) / 360;
  const zoomX = Math.log2(availW / (lonFrac * TILE));
  const zoomY = Math.log2(availH / (latFrac * TILE));
  const zoom = tall ? zoomY : Math.min(zoomX, zoomY);
  const world = TILE * 2 ** zoom;
  const midLon = (west + east) / 2;
  const midY = (mercatorY(south) + mercatorY(north)) / 2;
  // Put the middle of the lower 48 at the middle of the padded band, not the middle of the screen.
  const dx = pad.left + availW / 2 - width / 2;
  const dy = pad.top + availH / 2 - height / 2;
  return {
    center: [midLon - (dx / world) * 360, latFromMercatorY(midY - dy / world)],
    zoom,
  };
}
