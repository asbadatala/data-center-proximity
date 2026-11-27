import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/meaning", () => ({
  gatherMeaning: vi.fn(),
  writeMeaning: vi.fn(),
  APPROXIMATE_NOTE: "A rough distance is to the listed point.",
}));

import { POST } from "../app/api/meaning/route";
import { gatherMeaning, writeMeaning } from "../lib/meaning";

const facts = {
  missing: ["A current AirNow reading is not configured."],
  roughPins: true,
  sources: ["Sue Data Centers registry"],
};

const written = {
  ok: true as const,
  summary: "The nearest listed site is a few miles away. Two of the closest pins are operating. One distance uses a city center.",
  takeaways: ["The closest site is operating.", "A second site is within 10 miles.", "One pin is a city or county center."],
  basedOn: ["Sue Data Centers registry"],
};

function post(body: unknown, ip: string) {
  return POST(
    new Request("http://localhost/api/meaning", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/meaning", () => {
  beforeEach(() => {
    vi.mocked(gatherMeaning).mockReset();
    vi.mocked(writeMeaning).mockReset();
    vi.mocked(gatherMeaning).mockResolvedValue(facts as Awaited<ReturnType<typeof gatherMeaning>>);
    vi.mocked(writeMeaning).mockResolvedValue(written);
  });

  it("rejects a point outside coverage before gathering facts", async () => {
    const res = await post({ lat: 0, lon: 0 }, "203.0.113.10");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ status: "invalid" });
    expect(gatherMeaning).not.toHaveBeenCalled();
  });

  it("returns the summary, the missing-data lines, and the approximate note", async () => {
    const res = await post({ lat: 39.0438, lon: -77.4874 }, "203.0.113.11");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=3600");
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.summary).toContain("city center");
    expect(body.takeaways).toHaveLength(3);
    expect(body.basedOn).toEqual(["Sue Data Centers registry"]);
    expect(body.missing).toEqual(facts.missing);
    expect(body.approximateNote).toContain("rough distance");
  });

  it("serves the same point from memory without a second model call", async () => {
    await post({ lat: 30.2672, lon: -97.7431 }, "203.0.113.12");
    const again = await post({ lat: 30.2672, lon: -97.7431 }, "203.0.113.12");
    expect(writeMeaning).toHaveBeenCalledTimes(1);
    expect(again.headers.get("Cache-Control")).toContain("s-maxage=3600");
  });

  it("turns a withheld or failed model call into an unavailable response", async () => {
    vi.mocked(writeMeaning).mockResolvedValueOnce({ ok: false, reason: "withheld" });
    const withheld = await post({ lat: 47.32, lon: -106.91 }, "203.0.113.13");
    expect(withheld.status).toBe(200);
    expect(withheld.headers.get("Cache-Control")).toBe("no-store");
    expect(await withheld.json()).toMatchObject({ status: "unavailable" });

    vi.mocked(writeMeaning).mockResolvedValueOnce({ ok: false, reason: "model_failed" });
    const failed = await post({ lat: 46.8, lon: -114.0 }, "203.0.113.14");
    expect((await failed.json()).status).toBe("unavailable");
  });

  it("stops the 11th request from one address", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post({ lat: 40 + i * 0.01, lon: -77 }, "203.0.113.20");
      expect(res.status).toBe(200);
    }
    const blocked = await post({ lat: 41, lon: -77 }, "203.0.113.20");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(await blocked.json()).toMatchObject({ status: "rate_limited" });
  });
});
