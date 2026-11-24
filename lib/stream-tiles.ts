/** Streams are fetched and cached one web-map tile at a time, at this zoom. */
export const TILE_ZOOM = 12;
const TILES = 2 ** TILE_ZOOM;
/** Below this map zoom the streams layer stays empty: a tile's worth of the country is too much to draw. */
export const MIN_STREAMS_ZOOM = 11;

export type Bounds = [[number, number], [number, number]];

/** [[west, south], [east, north]] of tile x, y. */
export function tileBounds(x: number, y: number): Bounds {
  const lon = (t: number) => (t / TILES) * 360 - 180;
  const lat = (t: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * t) / TILES))) * 180) / Math.PI;
  return [
    [lon(x), lat(y + 1)],
    [lon(x + 1), lat(y)],
  ];
}

const clamp = (n: number) => Math.min(TILES - 1, Math.max(0, Math.floor(n)));

/** Every tile touching `bounds`, as [x, y]. */
export function tilesIn([[west, south], [east, north]]: Bounds): [number, number][] {
  const col = (lon: number) => clamp(((lon + 180) / 360) * TILES);
  const row = (lat: number) => {
    const r = (lat * Math.PI) / 180;
    return clamp(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * TILES);
  };
  const out: [number, number][] = [];
  for (let x = col(west); x <= col(east); x++) for (let y = row(north); y <= row(south); y++) out.push([x, y]);
  return out;
}

/** Reads a tile index from a query value: digits only, no leading zeros, inside the grid. */
export function parseTileIndex(raw: string | null): number | null {
  if (raw === null || !/^(0|[1-9]\d{0,3})$/.test(raw)) return null;
  const n = Number(raw);
  return n < TILES ? n : null;
}
