import { censusUrl, classifyQuery, normalizeAddress, parseCensusResponse, parseZctaResponse, zctaUrl, type GeocodeResult } from "@/lib/geocode";

const TIMEOUT_MS = 8000;

function reply(body: GeocodeResult, status = 200, cache = false) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": cache ? "public, s-maxage=86400" : "no-store" },
  });
}

function zipFailure(err: unknown): Response {
  const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
  return reply(
    {
      status: "unavailable",
      message: timedOut
        ? "The ZIP code lookup took too long to answer. Try again in a moment."
        : "We couldn't reach the ZIP code lookup. Try again in a moment.",
    },
    timedOut ? 504 : 502,
  );
}

/** A ZIP is the Census area for that code. A street address still goes to the address geocoder. */
async function lookupZip(zip: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(zctaUrl(zip), { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (err) {
    return zipFailure(err);
  }
  if (!res.ok) return reply({ status: "unavailable", message: "The ZIP code lookup returned an error. Try again in a moment." }, 502);

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return reply({ status: "unavailable", message: "The ZIP code lookup sent an unexpected response." }, 502);
  }
  const result = parseZctaResponse(json, zip);
  return reply(result, result.status === "unavailable" ? 502 : 200, result.status !== "unavailable");
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("address") ?? "";
  const kind = classifyQuery(raw);
  if (kind.kind === "zip") return lookupZip(kind.zip);
  const input = normalizeAddress(raw);
  if (!input.ok) return reply({ status: "invalid", message: input.message }, 400);

  let res: Response;
  try {
    res = await fetch(censusUrl(input.address), { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (err) {
    const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    return reply(
      {
        status: "unavailable",
        message: timedOut
          ? "The Census geocoder took too long to answer. Try again in a moment."
          : "We couldn't reach the Census geocoder. Try again in a moment.",
      },
      timedOut ? 504 : 502,
    );
  }
  if (!res.ok) {
    return reply({ status: "unavailable", message: "The Census geocoder returned an error. Try again in a moment." }, 502);
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return reply({ status: "unavailable", message: "The geocoder sent an unexpected response." }, 502);
  }
  const result = parseCensusResponse(json);
  return reply(result, result.status === "unavailable" ? 502 : 200, result.status !== "unavailable");
}
