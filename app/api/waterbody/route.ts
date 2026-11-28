import { lookupWaterbody } from "@/lib/attains";

const DAY_S = 86400;
// Ids are letters, digits and a few separators (some states use spaces and parentheses); anything else never reaches EPA.
const ID = /^[A-Za-z0-9_.\-() &]{1,64}$/;

const cache = (maxAge: number) => `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=${7 * DAY_S}`;

/**
 * One assessment unit's newest and newest EPA-approved assessment. Always 200 once the input is valid: with no
 * DATA_GOV_API_KEY, or when EPA's API fails, the answer is the approved cycle from the map service, and when EPA is
 * down altogether it is `{ status: "unavailable" }`.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const org = params.get("org") ?? "";
  const id = params.get("id") ?? "";
  if (!ID.test(org) || !ID.test(id) || [...params.keys()].length !== 2) {
    return Response.json({ status: "invalid", message: "org and id must be an ATTAINS organization and assessment unit id." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const result = await lookupWaterbody(org, id, process.env.DATA_GOV_API_KEY?.trim());
  // A stand-in answer is kept for less time, so the full one replaces it soon after EPA recovers.
  const cacheControl = result.status === "unavailable" ? "no-store" : cache(result.source === "rest" ? DAY_S : 3600);
  return Response.json(result, { headers: { "Cache-Control": cacheControl } });
}
