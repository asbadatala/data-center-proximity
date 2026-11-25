import { generateText, Output } from "ai";
import { draftToQuery, modelDraftSchema, type DraftResult } from "./map-query";

/**
 * Cheap structured-output model on Vercel AI Gateway.
 * Gemini 2.5 Flash Lite is the lowest-priced Gemini Flash model in the live catalog
 * that supports structured output and reasoning: "none", so a filter extraction
 * does not spend a thinking budget. Input $0.10 / output $0.40 per million tokens
 * (catalog pricing, November 2026). Change this constant to switch models.
 */
export const ASK_MODEL_ID = "google/gemini-2.5-flash-lite";

export const ASK_MODEL_TIMEOUT_MS = 8_000;

export const ASK_SYSTEM_PROMPT = `You convert one question about a map of US data centers into a filter object. You do not answer the question, name sites, or add facts from memory.

Set supported to false for anything this map cannot filter: power source, renewables, emissions, water, health, noise, jobs, taxes, incentives, or whether a site is good or bad. Do not invent a filter for those.

Fields you may set:
- place and radius_mi go together. place is a city, county, or address. radius_mi is miles. A radius requires a place. "Near" or "around" without a number is 25 miles. "In Texas" is a state, not a place.
- states are USPS codes such as TX, OH, DC, PR.
- county is the name without the word County.
- status values: operational for operating, under_construction, permitted, proposed, cancelled for cancelled or withdrawn. Empty means every status.
- operator is a short company name such as Microsoft or Amazon, or null.
- reception values: supported, mixed, contested, opposed, litigation. They are source labels, not judgments. Empty means every reception.
- facility_type is data_center, crypto_mining, or null when they did not say.
- capacity_mw_min and capacity_mw_max are megawatts. "Over 100 MW" means min 100. "Under 20 MW" means max 20. Null when they did not say.
- sort is distance when a place is set and they did not ask for the largest. capacity for largest, biggest, or when there is no place.
- limit is 10 for a largest or top list, otherwise 50.

Leave unused lists empty and unused scalars null. Do not invent a state, an operator, or a capacity.`;

export type InterpretResult = DraftResult | { ok: false; reason: "model_failed" };

/** Asks the model for a filter only. A timeout or a bad payload is model_failed, which the route turns into address search. */
export async function interpretQuestion(question: string, signal?: AbortSignal): Promise<InterpretResult> {
  try {
    const { output } = await generateText({
      model: ASK_MODEL_ID,
      system: ASK_SYSTEM_PROMPT,
      prompt: question,
      maxRetries: 0,
      reasoning: "none",
      timeout: ASK_MODEL_TIMEOUT_MS,
      abortSignal: signal,
      output: Output.object({ schema: modelDraftSchema }),
    });
    const parsed = modelDraftSchema.safeParse(output);
    if (!parsed.success) return { ok: false, reason: "model_failed" };
    return draftToQuery(parsed.data);
  } catch {
    return { ok: false, reason: "model_failed" };
  }
}
