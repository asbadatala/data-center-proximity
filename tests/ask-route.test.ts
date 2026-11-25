import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/interpret-question", () => ({ interpretQuestion: vi.fn() }));

import { POST } from "../app/api/ask/route";
import { interpretQuestion } from "../lib/interpret-question";
import { UNSUPPORTED_MESSAGE } from "../lib/map-query";

const interpret = vi.mocked(interpretQuestion);

const near = {
  mode: "near" as const,
  place: "Columbus, Ohio",
  radius_mi: 20,
  sort: "distance" as const,
  states: [],
  county: null,
  status: ["operational" as const],
  operator: null,
  reception: [],
  facility_type: null,
  capacity_mw_min: null,
  capacity_mw_max: null,
  limit: 50,
};

const photon = {
  features: [
    {
      properties: { name: "Columbus", state: "Ohio", countrycode: "us" },
      geometry: { coordinates: [-82.9988, 39.9612] },
    },
  ],
};

function post(body: unknown, ip = "203.0.113.10") {
  return POST(
    new Request("http://localhost/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => interpret.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/ask", () => {
  it("rejects a long question before calling the model", async () => {
    const res = await post({ question: "a".repeat(301) });
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(interpret).not.toHaveBeenCalled();
  });

  it("turns a model filter into sites inside the radius and caches the normalized question", async () => {
    interpret.mockResolvedValue({ ok: true, query: near });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(photon)));
    const first = await post({ question: "  Operating sites over 100 MW within 20 miles of Columbus  " }, "203.0.113.20");
    const second = await post({ question: "operating sites over 100 mw within 20 miles of columbus" }, "203.0.113.20");
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toContain("s-maxage=3600");
    const body = await first.json();
    expect(body.status).toBe("ok");
    expect(body.origin.label).toBe("Columbus, OH");
    expect(body.chips.map((chip: { label: string }) => chip.label)).toEqual(["Within 20 mi of Columbus, OH", "Operating"]);
    expect(body.sites.length).toBeGreaterThan(0);
    expect(body.sites.every((site: { miles: number; status: string }) => site.miles <= 20 && site.status === "operational")).toBe(true);
    expect(body.radiusUsesApproximatePoints).toBe(true);
    expect(second.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(await second.json()).toEqual(body);
    expect(interpret).toHaveBeenCalledTimes(1);
  });

  it("explains an unsupported question without geocoding", async () => {
    interpret.mockResolvedValue({ ok: false, reason: "unsupported" });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const res = await post({ question: "which sites use renewable energy" }, "203.0.113.30");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "clarify", message: UNSUPPORTED_MESSAGE });
    expect(res.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("falls back when the model fails, which is also how a timeout is reported", async () => {
    interpret.mockResolvedValue({ ok: false, reason: "model_failed" });
    const res = await post({ question: "1 Main St, Columbus, OH" }, "203.0.113.40");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "fallback" });
    expect(res.headers.get("cache-control")).toBe("no-store");

  });

  it("caps one address at 10 questions in 10 seconds", async () => {
    interpret.mockResolvedValue({ ok: false, reason: "unsupported" });
    const ip = "203.0.113.50";
    for (let i = 0; i < 10; i++) {
      const ok = await post({ question: `question ${i} about sites` }, ip);
      expect(ok.status).toBe(200);
    }
    const blocked = await post({ question: "one more question about sites" }, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("cache-control")).toBe("no-store");
    expect(interpret).toHaveBeenCalledTimes(10);
  });

  it("reapplies a structured query without calling the model", async () => {
    const res = await post(
      {
        query: {
          mode: "catalog",
          sort: "capacity",
          states: ["TX"],
          county: null,
          status: ["proposed"],
          operator: null,
          reception: [],
          facility_type: null,
          capacity_mw_min: null,
          capacity_mw_max: null,
          limit: 50,
        },
      },
      "203.0.113.60",
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.sites.length).toBeGreaterThan(0);
    expect(body.sites.length).toBeLessThanOrEqual(50);
    expect(body.total).toBeGreaterThanOrEqual(body.sites.length);
    expect(body.sites.every((site: { state: string; status: string }) => site.state === "TX" && site.status === "proposed")).toBe(true);
    expect(interpret).not.toHaveBeenCalled();
  });

  it("rejects a radius that has no place", async () => {
    const res = await post({ query: { mode: "near", radius_mi: 20, sort: "distance" } }, "203.0.113.70");
    expect(res.status).toBe(400);
    expect(interpret).not.toHaveBeenCalled();
  });

  it("does not cache a place the geocoder cannot find", async () => {
    interpret.mockResolvedValue({ ok: true, query: { ...near, place: "Atlantis", capacity_mw_min: null, status: [] } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ features: [], result: { addressMatches: [] } })));
    const res = await post({ question: "sites near Atlantis" }, "203.0.113.80");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("clarify");
    expect(body.message).toContain("Atlantis");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
