import { connection } from "next/server";
import { fetchImpairedCount } from "@/lib/attains";

const DAY_S = 86400;
// Browsers ask again every time (max-age=0) and the CDN answers from its day-long copy, so a change to what the
// count covers shows up on the next page load instead of a day later.
const CACHE = `public, max-age=0, s-maxage=${DAY_S}, stale-while-revalidate=${7 * DAY_S}`;

/** How many impaired waters EPA lists nationwide, across lines, areas and points, for the count beside the Layers toggle. */
export async function GET() {
  // Asked of EPA when someone opens the page, not while building, so a slow EPA can't fail or freeze the build.
  await connection();
  try {
    return Response.json({ status: "ok", count: await fetchImpairedCount() }, { headers: { "Cache-Control": CACHE } });
  } catch (err) {
    console.error("streams count: EPA map service failed;", (err as Error).message);
    return Response.json({ status: "unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
