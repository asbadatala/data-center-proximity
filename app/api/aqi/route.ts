import { aqiRequestUrl, cacheControlFor, fetchAqi, parseCoordinates, type AqiResult } from "@/lib/airnow";

// Results are always 200 with an explicit status so the CDN caches each by its own lifetime.
function reply(body: AqiResult, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": cacheControlFor(body) } });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const input = parseCoordinates(url.searchParams);
  if (!input.ok) return reply({ status: "invalid", message: input.message }, 400);

  // One URL per 0.01 degree cell: anything else (extra digits, extra parameters) is sent to the canonical form.
  const canonical = aqiRequestUrl(input.lat, input.lon)!;
  if (`${url.pathname}${url.search}` !== canonical) {
    return new Response(null, {
      status: 308,
      headers: { Location: canonical, "Cache-Control": "public, max-age=0, s-maxage=86400" },
    });
  }

  return reply(await fetchAqi(input.lat, input.lon, process.env.AIRNOW_API_KEY));
}
