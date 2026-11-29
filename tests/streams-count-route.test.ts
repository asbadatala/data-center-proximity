import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/attains", () => ({ fetchImpairedCount: vi.fn() }));

const { GET } = await import("../app/api/streams/count/route");
const { fetchImpairedCount } = await import("@/lib/attains");

afterEach(() => vi.restoreAllMocks());

describe("GET /api/streams/count", () => {
  it("lets the CDN keep the count for a day, but not the browser", async () => {
    vi.mocked(fetchImpairedCount).mockResolvedValue(137639);
    const res = await GET();
    expect(await res.json()).toEqual({ status: "ok", count: 137639 });
    const cache = res.headers.get("cache-control")!;
    expect(cache).toContain("max-age=0,");
    expect(cache).toContain("s-maxage=86400");
  });

  it("answers 502, uncacheable, when EPA fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(fetchImpairedCount).mockRejectedValue(new Error("down"));
    const res = await GET();
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
