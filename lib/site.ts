export const SITE_NAME = "How Close";

/** Production origin. The previous data-center-proximity.vercel.app host redirects here. */
export const SITE_ORIGIN = "https://howclose.vercel.app";

/** Where absolute URLs (Open Graph images) should point: the production origin, a preview's own host, or localhost. */
export function siteUrl(env: Record<string, string | undefined> = process.env): URL {
  if (env.VERCEL_ENV === "production") return new URL(SITE_ORIGIN);
  const host = env.VERCEL_URL ?? env.VERCEL_PROJECT_PRODUCTION_URL ?? `localhost:${env.PORT ?? 3000}`;
  return new URL(`${host.startsWith("localhost") ? "http" : "https"}://${host}`);
}
