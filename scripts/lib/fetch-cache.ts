import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const CACHE_DIR = path.join(process.cwd(), ".cache", "raw");

/** `--refresh` refetches everything. `--refresh-sources` refetches the live sources but keeps immutable downloads. */
const refresh = process.argv.includes("--refresh");
const refreshSources = process.argv.includes("--refresh-sources");

type Cached = { url: string; fetchedAt: string; body: string };

export type CacheOptions = {
  /**
   * The body at this URL never changes (a versioned permit PDF, a geocoded address), so `--refresh-sources`
   * keeps it. Only `--refresh` refetches it.
   */
  immutable?: boolean;
  /** Cache under this URL instead of the fetched one, e.g. a permit's own URL when it is fetched from an archive copy. */
  cacheKey?: string;
  /** POST body. When set, the request is POST with Content-Type application/x-www-form-urlencoded. */
  postBody?: string;
  /** Per-request fetch timeout. Overpass queries declare their own server timeout and need a longer client wait. */
  timeoutMs?: number;
};

const cachePath = (url: string, ext: string) =>
  path.join(CACHE_DIR, createHash("sha1").update(url).digest("hex") + ext);

/** Files fetched during this run: a source asked for twice in one run is fetched once, even when refreshing. */
const fetchedThisRun = new Set<string>();

function mayReuse(file: string, immutable: boolean | undefined): boolean {
  if (refresh) return false;
  return Boolean(immutable) || !refreshSources || fetchedThisRun.has(file);
}

/** Minimum gap between requests to one host, so a full run stays inside each source's rate limits. */
export function minIntervalMs(host: string): number {
  if (host.endsWith("archive.org")) return 1500;
  if (host.endsWith("epa.gov")) return 1500;
  if (host.endsWith("census.gov")) return 500;
  if (host.endsWith("overpass-api.de")) return 1000;
  return 250;
}

/** Default client timeout for GET fetches during data builds. */
export const DEFAULT_FETCH_TIMEOUT_MS = 120_000;

/** How long to wait before retrying: the server's Retry-After (seconds or a date) when it sent one, else backoff. */
export function retryDelayMs(attempt: number, retryAfter: string | null, now = Date.now()): number {
  const backoff = 2000 * 2 ** (attempt - 1);
  if (!retryAfter) return backoff;
  const seconds = Number(retryAfter);
  const asked = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - now;
  if (!Number.isFinite(asked) || asked < 0) return backoff;
  return Math.min(Math.max(asked, backoff), 120_000);
}

const lastRequestAt = new Map<string, number>();

async function pace(url: string) {
  const host = new URL(url).hostname;
  // Claim the slot before sleeping so concurrent callers queue instead of bursting.
  const slot = Math.max(Date.now(), (lastRequestAt.get(host) ?? 0) + minIntervalMs(host));
  lastRequestAt.set(host, slot);
  const wait = slot - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: string | null,
  ) {
    super(`HTTP ${status}`);
  }
}

const MAX_ATTEMPTS = 4;

type FetchRequest = {
  url: string;
  init: RequestInit;
  timeoutMs: number;
};

async function fetchWithRetry<T>(request: FetchRequest, read: (res: Response) => Promise<T>): Promise<T> {
  const { url, init, timeoutMs } = request;
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let retryAfter: string | null = null;
    try {
      await pace(url);
      const res = await fetch(url, {
        ...init,
        headers: { "User-Agent": "data-center-proximity data build", ...init.headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      retryAfter = res.headers.get("retry-after");
      if (!res.ok) throw new HttpError(res.status, retryAfter);
      return await read(res);
    } catch (err) {
      lastError = err;
      // A client error other than rate limiting won't change on retry.
      if (err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 429) break;
      if (attempt < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, retryDelayMs(attempt, retryAfter)));
    }
  }
  const label = init.method === "POST" ? `POST ${url}` : url;
  throw new Error(`Failed to fetch ${label}: ${String(lastError)}`);
}

function requestFor(url: string, options: CacheOptions): FetchRequest {
  if (options.postBody !== undefined) {
    return {
      url,
      timeoutMs: options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
      init: {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: options.postBody,
      },
    };
  }
  return { url, timeoutMs: options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS, init: {} };
}

/**
 * GET a URL, caching the body under .cache/raw so reruns don't refetch.
 * `validate` should throw for bodies that must not be cached (e.g. API errors).
 */
export async function cachedGet(
  url: string,
  validate: (body: string) => void = () => {},
  options: CacheOptions = {},
): Promise<Cached> {
  const file = cachePath(options.cacheKey ?? url, ".json");
  if (mayReuse(file, options.immutable)) {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Cached;
    } catch {
      // not cached yet
    }
  }
  return fetchWithRetry(requestFor(url, options), async (res) => {
    const body = await res.text();
    validate(body);
    const entry: Cached = { url: options.cacheKey ?? url, fetchedAt: new Date().toISOString(), body };
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, JSON.stringify(entry));
    fetchedThisRun.add(file);
    return entry;
  });
}

/**
 * Like cachedGet, but when the live fetch fails, falls back to the copy cached by an earlier run and says so. With
 * no cached copy the error stands, so a source can't silently drop out of a build.
 */
export async function cachedGetOrStale(
  url: string,
  validate: (body: string) => void = () => {},
  options: CacheOptions = {},
): Promise<Cached & { stale: boolean }> {
  const cacheUrl = options.cacheKey ?? url;
  try {
    return { ...(await cachedGet(url, validate, options)), stale: false };
  } catch (err) {
    try {
      const entry = JSON.parse(await readFile(cachePath(cacheUrl, ".json"), "utf8")) as Cached;
      validate(entry.body);
      return { ...entry, stale: true };
    } catch {
      throw err;
    }
  }
}

/** Like cachedGet, for binary bodies such as PDFs and zip files. */
export async function cachedBytes(
  url: string,
  options: CacheOptions = {},
): Promise<{ bytes: Uint8Array; fetchedAt: string; cached: boolean }> {
  const file = cachePath(options.cacheKey ?? url, ".bin");
  if (mayReuse(file, options.immutable)) {
    try {
      const { fetchedAt } = JSON.parse(await readFile(file + ".json", "utf8")) as { fetchedAt: string };
      return { bytes: new Uint8Array(await readFile(file)), fetchedAt, cached: true };
    } catch {
      // not cached yet
    }
  }
  return fetchWithRetry(requestFor(url, options), async (res) => {
    const bytes = new Uint8Array(await res.arrayBuffer());
    const fetchedAt = new Date().toISOString();
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, bytes);
    await writeFile(file + ".json", JSON.stringify({ url, fetchedAt }));
    fetchedThisRun.add(file);
    return { bytes, fetchedAt, cached: false };
  });
}
