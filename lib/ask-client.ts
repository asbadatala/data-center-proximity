import type { AskResult } from "./ask-types";
import type { MapQuery } from "./map-query";

/** Posts a question or an edited filter. A network failure is the same fallback as a model timeout. */
export async function postAsk(body: { question: string } | { query: MapQuery }): Promise<AskResult> {
  try {
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as AskResult;
    if (!json || typeof json !== "object" || !("status" in json)) return { status: "fallback" };
    return json;
  } catch {
    return { status: "fallback" };
  }
}
