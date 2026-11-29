import { fetchStreamTile } from "@/lib/attains";
import { parseTileIndex } from "@/lib/stream-tiles";

const DAY_S = 86400;
const CACHE = `public, max-age=0, s-maxage=${DAY_S}, stale-while-revalidate=${7 * DAY_S}`;

/** Impaired waters (lines, areas and points) in one z12 web-map tile, from EPA's ATTAINS map service. `?x=&y=` is the only accepted form, so each tile has one cache key. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const x = parseTileIndex(params.get("x"));
  const y = parseTileIndex(params.get("y"));
  if (x === null || y === null || [...params.keys()].length !== 2) {
    return Response.json({ status: "invalid", message: "x and y must be z12 tile numbers." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  try {
    return Response.json(await fetchStreamTile(x, y), { headers: { "Cache-Control": CACHE } });
  } catch (err) {
    console.error("streams: EPA map service failed;", (err as Error).message);
    // Not cacheable, so an error never replaces a stale tile the CDN still holds.
    return Response.json({ status: "unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
