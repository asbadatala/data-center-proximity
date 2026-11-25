import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

const OLD_HOST = "data-center-proximity.vercel.app";

describe("legacy host redirect", () => {
  it("permanently redirects only the old production host", async () => {
    const redirects = await nextConfig.redirects?.();
    expect(redirects).toEqual([
      {
        source: "/:path*",
        has: [{ type: "host", value: OLD_HOST }],
        destination: "https://howclose.vercel.app/:path*",
        permanent: true,
      },
    ]);
  });
});
