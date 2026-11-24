import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { censusUrl, normalizeAddress, parseCensusResponse } from "@/lib/geocode";
import { ogImage } from "@/lib/og";
import { ogHeadline, type OgHeadline } from "@/lib/og-headline";
import { addressFromSearch } from "@/lib/share";

const TIMEOUT_MS = 4000;
const GOOD = { "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800" };
// A link preview must still show something when the geocoder is slow, but not for long.
const FALLBACK = { "Cache-Control": "public, max-age=0, s-maxage=60" };

/** The preview for a shared address. Geocodes the address itself, so the picture can't say more than the address supports. */
export async function GET(request: Request) {
  const q = addressFromSearch(new URL(request.url).searchParams);
  const input = q ? normalizeAddress(q) : null;
  if (!input?.ok) return ogImage({ kind: "site" }, dataCenters.length, GOOD);

  let headline: OgHeadline;
  try {
    const res = await fetch(censusUrl(input.address), { signal: AbortSignal.timeout(TIMEOUT_MS), next: { revalidate: 86400 } });
    if (!res.ok) throw new Error(`Census geocoder ${res.status}`);
    const result = parseCensusResponse(await res.json());
    if (result.status === "unavailable") throw new Error(result.message);
    headline = ogHeadline(result, dataCenters as DataCenter[]);
  } catch {
    return ogImage({ kind: "site" }, dataCenters.length, FALLBACK);
  }
  return ogImage(headline, dataCenters.length, headline.kind === "site" ? FALLBACK : GOOD);
}
