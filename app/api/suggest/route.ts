import { parseSuggestInput, photonSuggest, type Suggestion } from "@/lib/suggest";

const TIMEOUT_MS = 4_000;

function reply(suggestions: Suggestion[], status: number, cache: string) {
  return Response.json({ suggestions }, { status, headers: { "Cache-Control": cache } });
}

export async function GET(request: Request) {
  const input = parseSuggestInput(new URL(request.url).searchParams);
  if (!input.ok) return reply([], 400, "no-store");
  try {
    const suggestions = await photonSuggest.suggest(input.query, input.bias, AbortSignal.timeout(TIMEOUT_MS));
    return reply(suggestions, 200, "public, s-maxage=60");
  } catch {
    return reply([], 200, "no-store");
  }
}
