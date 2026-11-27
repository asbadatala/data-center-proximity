import { inCoverage } from "@/lib/geo";
import { APPROXIMATE_NOTE, gatherMeaning, writeMeaning } from "@/lib/meaning";
import { MEANING_UNAVAILABLE, type MeaningResult } from "@/lib/meaning-result";

const LIMIT = 10;
const WINDOW_MS = 10_000;
const MAX_IPS = 4096;
const MEMORY_TTL_MS = 60 * 60 * 1000;
const MEMORY_MAX = 200;
const HIT = "public, s-maxage=3600, stale-while-revalidate=86400";
const MISS = "no-store";

const RATE_LIMITED: MeaningResult = {
  status: "rate_limited",
  message: "Too many summaries from this network. Wait a moment and try again.",
};

const UNAVAILABLE: MeaningResult = { status: "unavailable", message: MEANING_UNAVAILABLE };

const hits = new Map<string, number[]>();
const memory = new Map<string, { at: number; body: MeaningResult }>();

function clientIp(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

function allow(ip: string, now = Date.now()): boolean {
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

function recall(key: string, now = Date.now()): MeaningResult | null {
  const hit = memory.get(key);
  if (!hit || now - hit.at > MEMORY_TTL_MS) {
    if (hit) memory.delete(key);
    return null;
  }
  memory.delete(key);
  memory.set(key, hit);
  return hit.body;
}

function remember(key: string, body: MeaningResult, now = Date.now()) {
  memory.delete(key);
  memory.set(key, { at: now, body });
  if (memory.size <= MEMORY_MAX) return;
  const oldest = memory.keys().next().value;
  if (oldest) memory.delete(oldest);
}

function json(body: MeaningResult, status: number, cache: string) {
  return Response.json(body, { status, headers: { "Cache-Control": cache } });
}

function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}

/** A grounded summary of one resolved point. The model only phrases facts this route gathered. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "invalid", message: "Send a latitude and a longitude." }, 400, MISS);
  }
  if (!body || typeof body !== "object") return json({ status: "invalid", message: "Send a latitude and a longitude." }, 400, MISS);
  const { lat, lon } = body as { lat?: unknown; lon?: unknown };
  if (typeof lat !== "number" || typeof lon !== "number" || !inCoverage(lat, lon)) {
    return json({ status: "invalid", message: "That point is outside the area this map covers." }, 400, MISS);
  }
  if (!allow(clientIp(request))) return json(RATE_LIMITED, 429, MISS);

  const key = cacheKey(lat, lon);
  const cached = recall(key);
  if (cached) return json(cached, 200, HIT);

  try {
    const facts = await gatherMeaning(lat, lon);
    const written = await writeMeaning(facts, AbortSignal.timeout(8_000));
    if (!written.ok) return json(UNAVAILABLE, 200, MISS);
    const result: MeaningResult = {
      status: "ok",
      summary: written.summary,
      takeaways: written.takeaways,
      basedOn: written.basedOn,
      missing: facts.missing,
      approximateNote: facts.roughPins ? APPROXIMATE_NOTE : null,
    };
    remember(key, result);
    return json(result, 200, HIT);
  } catch {
    return json(UNAVAILABLE, 200, MISS);
  }
}
