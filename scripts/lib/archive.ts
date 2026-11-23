import { cachedGet } from "./fetch-cache";

// The Internet Archive's capture index: https://github.com/internetarchive/wayback/tree/master/wayback-cdx-server
const CDX = "https://web.archive.org/cdx/search/cdx";

type Capture = { timestamp: string; original: string };

async function cdx(params: Record<string, string>): Promise<Capture[]> {
  const { body } = await cachedGet(`${CDX}?${new URLSearchParams({ output: "json", ...params })}`, (b) => {
    if (!Array.isArray(JSON.parse(b))) throw new Error("CDX: unexpected response");
  });
  const [header, ...rows] = JSON.parse(body) as string[][];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])) as Capture);
}

/** URL of the raw archived body (no Wayback toolbar) for a capture. */
export const archivedUrl = (c: Capture) => `https://web.archive.org/web/${c.timestamp}id_/${c.original}`;

/** "20261115152023" → "2026-11-15". */
export const captureDate = (c: Capture) => `${c.timestamp.slice(0, 4)}-${c.timestamp.slice(4, 6)}-${c.timestamp.slice(6, 8)}`;

/** The most recent successful capture of exactly this URL. */
export async function latestCapture(url: string): Promise<Capture | null> {
  const rows = await cdx({ url, filter: "statuscode:200", fl: "timestamp,original" });
  return rows.at(-1) ?? null;
}

/** One successful capture per URL under `prefix`, keyed by URL, for documents of the given MIME type. */
export async function capturesUnder(prefix: string, mimetype: string): Promise<Map<string, Capture>> {
  const rows = await cdx({
    url: prefix,
    matchType: "prefix",
    filter: "statuscode:200",
    collapse: "urlkey",
    fl: "timestamp,original,mimetype",
  });
  const out = new Map<string, Capture>();
  for (const r of rows as (Capture & { mimetype: string })[]) {
    if (r.mimetype === mimetype) out.set(r.original.replace(/^http:/, "https:"), r);
  }
  return out;
}
