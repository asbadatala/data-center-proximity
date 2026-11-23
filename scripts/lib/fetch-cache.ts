import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const CACHE_DIR = path.join(process.cwd(), ".cache", "raw");
const refresh = process.argv.includes("--refresh");

type Cached = { url: string; fetchedAt: string; body: string };

const cachePath = (url: string, ext: string) =>
  path.join(CACHE_DIR, createHash("sha1").update(url).digest("hex") + ext);

async function fetchWithRetry<T>(url: string, read: (res: Response) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "data-center-proximity data build" },
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await read(res);
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw new Error(`Failed to fetch ${url}: ${String(lastError)}`);
}

/**
 * GET a URL, caching the body under .cache/raw so reruns don't refetch.
 * `validate` should throw for bodies that must not be cached (e.g. API errors).
 */
export async function cachedGet(url: string, validate: (body: string) => void = () => {}): Promise<Cached> {
  const file = cachePath(url, ".json");
  if (!refresh) {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Cached;
    } catch {
      // not cached yet
    }
  }
  return fetchWithRetry(url, async (res) => {
    const body = await res.text();
    validate(body);
    const entry: Cached = { url, fetchedAt: new Date().toISOString(), body };
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, JSON.stringify(entry));
    return entry;
  });
}

/** Like cachedGet, for binary bodies such as PDFs and zip files. */
export async function cachedBytes(url: string): Promise<{ bytes: Uint8Array; fetchedAt: string }> {
  const file = cachePath(url, ".bin");
  if (!refresh) {
    try {
      const { fetchedAt } = JSON.parse(await readFile(file + ".json", "utf8")) as { fetchedAt: string };
      return { bytes: new Uint8Array(await readFile(file)), fetchedAt };
    } catch {
      // not cached yet
    }
  }
  return fetchWithRetry(url, async (res) => {
    const bytes = new Uint8Array(await res.arrayBuffer());
    const fetchedAt = new Date().toISOString();
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, bytes);
    await writeFile(file + ".json", JSON.stringify({ url, fetchedAt }));
    return { bytes, fetchedAt };
  });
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
