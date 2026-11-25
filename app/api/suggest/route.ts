import { parseSuggestInput, photonSuggest, type Suggestion } from "@/lib/suggest";

const TIMEOUT_MS = 4_000;
const LIMIT = 10;
const WINDOW_MS = 10_000;
const MAX_IPS = 4096;
const hits = new Map<string, number[]>();

function reply(suggestions: Suggestion[], status: number, cache: string) {
  return Response.json({ suggestions }, { status, headers: { "Cache-Control": cache } });
}

function clientIp(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** Best-effort cap for this server instance. A CDN hit never reaches it, so identical queries still share s-maxage. */
function allowSuggest(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  if (!hits.has(ip) && hits.size >= MAX_IPS) {
    const oldest = hits.keys().next().value;
    if (oldest) hits.delete(oldest);
  }
  hits.delete(ip);
  hits.set(ip, recent);
  return true;
}

export async function GET(request: Request) {
  const input = parseSuggestInput(new URL(request.url).searchParams);
  if (!input.ok) return reply([], 400, "no-store");
  // A refusal is this instance's own cap, so it must not be stored for other visitors.
  if (!allowSuggest(clientIp(request))) return reply([], 429, "no-store");
  try {
    const suggestions = await photonSuggest.suggest(input.query, input.bias, AbortSignal.timeout(TIMEOUT_MS));
    return reply(suggestions, 200, "public, s-maxage=60");
  } catch {
    return reply([], 200, "no-store");
  }
}
