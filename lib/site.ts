/** Where absolute URLs (Open Graph images) should point: this deployment's own host on Vercel, localhost elsewhere. */
export function siteUrl(env: Record<string, string | undefined> = process.env): URL {
  const host =
    (env.VERCEL_ENV === "production" ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL) ??
    env.VERCEL_PROJECT_PRODUCTION_URL ??
    `localhost:${env.PORT ?? 3000}`;
  return new URL(`${host.startsWith("localhost") ? "http" : "https"}://${host}`);
}
