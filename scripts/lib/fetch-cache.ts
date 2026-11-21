import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const CACHE_DIR = path.join(process.cwd(), ".cache", "raw");
const refresh = process.argv.includes("--refresh");

type Cached = { url: string; fetchedAt: string; body: string };

/**
 * GET a URL, caching the body under .cache/raw so reruns don't refetch.
 * `validate` should throw for bodies that must not be cached (e.g. API errors).
 */
export async function cachedGet(url: string, validate: (body: string) => void = () => {}): Promise<Cached> {
  const file = path.join(CACHE_DIR, createHash("sha1").update(url).digest("hex") + ".json");
  if (!refresh) {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Cached;
    } catch {
      // not cached yet
    }
  }

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "data-center-proximity data build" },
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      validate(body);
      const entry: Cached = { url, fetchedAt: new Date().toISOString(), body };
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(file, JSON.stringify(entry));
      return entry;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw new Error(`Failed to fetch ${url}: ${String(lastError)}`);
}

function assertNoArcgisError(body: string) {
  const data = JSON.parse(body);
  if (data && typeof data === "object" && data.error) {
    throw new Error(`ArcGIS error: ${data.error.message ?? JSON.stringify(data.error)}`);
  }
}

export async function cachedArcgis<T>(url: string): Promise<{ data: T; fetchedAt: string }> {
  const { body, fetchedAt } = await cachedGet(url, assertNoArcgisError);
  return { data: JSON.parse(body) as T, fetchedAt };
}
