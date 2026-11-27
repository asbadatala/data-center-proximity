import { generateText, Output } from "ai";
import { z } from "zod";
import { fetchAqi } from "./airnow";
import { loadRegistry } from "./registry";
import { nearbyStreams, type StreamFacts } from "./nearby-streams";
import { siteFacts, type SiteFacts } from "./meaning-facts";

/**
 * Cheap structured-output model on Vercel AI Gateway.
 * Gemini 2.5 Flash Lite supports structured output with reasoning off, at
 * $0.10 / $0.40 per million tokens (catalog pricing, November 2026).
 */
export const MEANING_MODEL_ID = "google/gemini-2.5-flash-lite";
const TIMEOUT_MS = 8_000;

const SOURCE_REGISTRY = "Sue Data Centers registry";
const SOURCE_STREAMS = "EPA ATTAINS";
const SOURCE_AIR = "EPA AirNow";

export type AirFacts =
  | { included: true; aqi: number; epaCategory: string; pollutant: string; monitor: string; observedAt: string }
  | { included: false; reason: string };

export type MeaningFacts = SiteFacts & {
  streams: StreamFacts;
  air: AirFacts;
  /** The only source names the model may put in basedOn. */
  sources: string[];
  /** Sentences our code already knows are missing. The model is told to say these, and the page shows them too. */
  missing: string[];
};

const meaningSchema = z.object({
  summary: z.string().min(40).max(900),
  takeaways: z.array(z.string().min(8).max(280)).min(3).max(5),
  basedOn: z.array(z.string().min(3).max(80)).min(1).max(4),
});

export type MeaningText = z.infer<typeof meaningSchema>;

const BANNED = [
  /you(?:'re| are) safe/i,
  /you(?:'re| are) in danger/i,
  /this is (?:dangerous|safe)/i,
  /\bunsafe\b/i,
  /\bsafe to\b/i,
  /\bdanger(?:ous)?\b/i,
  /\brisk\b/i,
  /\bhealth\b/i,
  /regulat(?:ion|ory|ions)/i,
  /complies with/i,
  /in violation/i,
];

/** True when the prose makes a safety, health, or regulation claim. */
export function hasBannedPhrase(text: string): boolean {
  return BANNED.some((pattern) => pattern.test(text));
}

const SYSTEM = `You write a short explanation of one location from a JSON fact sheet. You use only that JSON. You do not add sites, distances, counts, stream names, or air readings from memory.

Return:
- summary: 2 to 4 sentences of plain English.
- takeaways: 3 to 5 short factual bullets.
- basedOn: source names copied from facts.sources only.

Rules:
- Give distances, operators, and megawatts only as the JSON states them. A null operator or capacity is "not stated".
- Say status values in plain words: operating, under construction, permitted, proposed, cancelled.
- underConstructionOrProposed counts sites that are under construction, permitted, or proposed.
- If a nearest site has rough: true, say the distance is to the listed point. A city or county center, or one point for several sites, can be miles from the building.
- If streams.included is false, say impaired streams were not included. If the count is 0, say no impaired stream was returned within the stated miles.
- If air.included is false, say a current air reading is not in this summary. If it is included, give the AQI number, the pollutant, the monitor, and the EPA category label as written. Do not explain what the category means for a person.
- Do not say anyone is safe, unsafe, or in danger. Do not mention health, risk, regulations, permits, or compliance.
- Do not use these words: safe, dangerous, unsafe, risk, health, regulation, violation.`;

function airFacts(lat: number, lon: number): Promise<AirFacts> {
  return fetchAqi(lat, lon, process.env.AIRNOW_API_KEY).then((result) => {
    if (result.status === "ok") {
      return {
        included: true as const,
        aqi: result.aqi,
        epaCategory: result.category,
        pollutant: result.pollutant,
        monitor: result.siteName,
        observedAt: result.observedAt,
      };
    }
    const reason =
      result.status === "unavailable" && result.reason === "no_key"
        ? "A current AirNow reading is not configured."
        : "A current AirNow reading was not available.";
    return { included: false as const, reason };
  });
}

/** Registry counts plus streams and air. Streams and air are best-effort. */
export async function gatherMeaning(lat: number, lon: number): Promise<MeaningFacts> {
  const [streams, air] = await Promise.all([nearbyStreams(lat, lon), airFacts(lat, lon)]);
  const sites = siteFacts(loadRegistry(), lat, lon);
  const sources = [SOURCE_REGISTRY];
  if (streams.included) sources.push(SOURCE_STREAMS);
  if (air.included) sources.push(SOURCE_AIR);
  const missing: string[] = [];
  if (!streams.included) missing.push(streams.reason);
  else if (streams.count === 0) missing.push("No impaired stream from EPA ATTAINS within 5 miles.");
  if (!air.included) missing.push(air.reason);
  return { ...sites, streams, air, sources, missing };
}

function allowedSources(basedOn: string[], sources: readonly string[]): string[] {
  const kept = basedOn.filter((item) => sources.some((source) => source.toLowerCase() === item.trim().toLowerCase()));
  return kept.length > 0 ? kept : [...sources];
}

export type WrittenMeaning =
  | { ok: true; summary: string; takeaways: string[]; basedOn: string[] }
  | { ok: false; reason: "model_failed" | "withheld" };

/** Asks the model to phrase the fact sheet. Banned prose is withheld and not returned. */
export async function writeMeaning(facts: MeaningFacts, signal?: AbortSignal): Promise<WrittenMeaning> {
  try {
    const { output } = await generateText({
      model: MEANING_MODEL_ID,
      system: SYSTEM,
      prompt: JSON.stringify(facts),
      maxRetries: 0,
      reasoning: "none",
      timeout: TIMEOUT_MS,
      abortSignal: signal,
      output: Output.object({ schema: meaningSchema }),
    });
    const parsed = meaningSchema.safeParse(output);
    if (!parsed.success) return { ok: false, reason: "model_failed" };
    const text = [parsed.data.summary, ...parsed.data.takeaways].join("\n");
    if (hasBannedPhrase(text)) return { ok: false, reason: "withheld" };
    return { ok: true, summary: parsed.data.summary, takeaways: parsed.data.takeaways, basedOn: allowedSources(parsed.data.basedOn, facts.sources) };
  } catch {
    return { ok: false, reason: "model_failed" };
  }
}

export const APPROXIMATE_NOTE =
  "A rough distance is to the listed point. A city or county center, or one point for several sites, can be miles from the building.";
