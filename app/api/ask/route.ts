import { answerQuery } from "@/lib/ask-answer";
import type { AskResult } from "@/lib/ask-types";
import { interpretQuestion } from "@/lib/interpret-question";
import {
  mapQuerySchema,
  NEEDS_PLACE_MESSAGE,
  normalizeQuestion,
  UNSUPPORTED_MESSAGE,
  UNUSABLE_MESSAGE,
} from "@/lib/map-query";

const LIMIT = 10;
const WINDOW_MS = 10_000;
const MAX_IPS = 4096;
const MEMORY_TTL_MS = 60 * 60 * 1000;
const MEMORY_MAX = 200;
const HIT = "public, s-maxage=3600, stale-while-revalidate=86400";
const MISS = "no-store";

const RATE_LIMITED: AskResult = {
  status: "rate_limited",
  message: "Too many questions from this network. Wait a moment and try again.",
};

// Same window, cap, and oldest-IP eviction as /api/suggest. A refusal is this instance's own cap.
const hits = new Map<string, number[]>();
const memory = new Map<string, { at: number; body: AskResult }>();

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

function recall(key: string, now = Date.now()): AskResult | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (now - hit.at > MEMORY_TTL_MS) {
    memory.delete(key);
    return null;
  }
  memory.delete(key);
  memory.set(key, hit);
  return hit.body;
}

function remember(key: string, body: AskResult, now = Date.now()) {
  memory.delete(key);
  memory.set(key, { at: now, body });
  if (memory.size <= MEMORY_MAX) return;
  const oldest = memory.keys().next().value;
  if (oldest) memory.delete(oldest);
}

function json(body: AskResult, status: number, cache: string) {
  return Response.json(body, { status, headers: { "Cache-Control": cache } });
}

function clarify(message: string): AskResult {
  return { status: "clarify", message };
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ status: "invalid", message: "Send a question as JSON." }, 400, MISS);
  }
  if (!payload || typeof payload !== "object") return json({ status: "invalid", message: "Send a question as JSON." }, 400, MISS);

  const record = payload as { question?: unknown; query?: unknown };
  if ("query" in record) {
    if (!allow(clientIp(request))) return json(RATE_LIMITED, 429, MISS);
    const parsed = mapQuerySchema.safeParse(record.query);
    if (!parsed.success) return json({ status: "invalid", message: UNUSABLE_MESSAGE }, 400, MISS);
    const answered = await answerQuery(parsed.data);
    return json(answered.body, 200, answered.cache ? HIT : MISS);
  }

  if (typeof record.question !== "string") return json({ status: "invalid", message: "Ask a question about the sites on the map." }, 400, MISS);
  const input = normalizeQuestion(record.question);
  if (!input.ok) return json({ status: "invalid", message: input.message }, 400, MISS);
  if (!allow(clientIp(request))) return json(RATE_LIMITED, 429, MISS);

  const cached = recall(input.cacheKey);
  if (cached) return json(cached, 200, HIT);

  let interpreted;
  try {
    interpreted = await interpretQuestion(input.question, AbortSignal.timeout(8_000));
  } catch {
    return json({ status: "fallback" }, 200, MISS);
  }
  if (!interpreted.ok) {
    if (interpreted.reason === "model_failed") return json({ status: "fallback" }, 200, MISS);
    const message = interpreted.reason === "unsupported" ? UNSUPPORTED_MESSAGE : interpreted.reason === "needs_place" ? NEEDS_PLACE_MESSAGE : UNUSABLE_MESSAGE;
    const body = clarify(message);
    remember(input.cacheKey, body);
    return json(body, 200, HIT);
  }

  const answered = await answerQuery(interpreted.query);
  if (answered.cache) remember(input.cacheKey, answered.body);
  return json(answered.body, 200, answered.cache ? HIT : MISS);
}
