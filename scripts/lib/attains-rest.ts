import type { Api } from "../../lib/attains";
import { retryDelayMs } from "./fetch-cache";

const MAX_ATTEMPTS = 4;
/** Data.gov allows about 1,000 requests an hour; this keeps a run to a small fraction of that. */
const MIN_GAP_MS = 1200;

/** An {@link Api} that sends `key` as X-Api-Key, waits between requests and retries rate limits and server errors. */
export function createAttainsApi(key: string, fetchImpl: typeof fetch = fetch, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Api {
  let last = 0;
  return async (url) => {
    let failure = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const wait = last + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let retryAfter: string | null = null;
      try {
        const res = await fetchImpl(url, {
          headers: { "X-Api-Key": key, "User-Agent": "data-center-proximity data build" },
          signal: AbortSignal.timeout(60_000),
        });
        retryAfter = res.headers.get("retry-after");
        if (res.ok) return await res.json();
        failure = `HTTP ${res.status}`;
        if (res.status < 500 && res.status !== 429) break;
      } catch (err) {
        failure = String((err as Error)?.message ?? err).replaceAll(key, "[key]");
      }
      if (attempt < MAX_ATTEMPTS) await sleep(retryDelayMs(attempt, retryAfter));
    }
    throw new Error(`ATTAINS API request failed (${failure}): ${url}`);
  };
}
