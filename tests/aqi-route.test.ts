import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/aqi/route";
import ok from "./fixtures/airnow/current-ok.json";
import empty from "./fixtures/airnow/empty.json";
import retired from "./fixtures/airnow/retired.json";

const call = (qs: string) => GET(new Request(`http://localhost/api/aqi${qs}`));
const CANONICAL = "?lat=39.04&lon=-77.49";

// The fixture was observed at 10:00 EST, so pin the clock near it.
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-24T11:30:00-05:00") }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/aqi", () => {
  it("rejects bad or out-of-area input without calling AirNow", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    for (const qs of ["", "?lat=x&lon=y", "?lat=37.54&lon=-77.43"]) {
      const res = await call(qs);
      expect(res.status).toBe(400);
      expect((await res.json()).status).toBe("invalid");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("redirects a non-canonical URL to the rounded one, without calling AirNow", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    for (const qs of ["?lat=39.0437&lon=-77.4891", "?lat=39.04&lon=-77.49&cachebust=1", "?lon=-77.49&lat=39.04"]) {
      const res = await call(qs);
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe("/api/aqi?lat=39.04&lon=-77.49");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("is unavailable, uncached and makes no upstream call when AIRNOW_API_KEY is unset", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const res = await call(CANONICAL);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "unavailable", reason: "no_key" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns a typed reading, cacheable for 30 minutes, without the key", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(ok)));
    const res = await call(CANONICAL);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=1800");
    const text = await res.text();
    expect(text).not.toContain("KEY123");
    expect(JSON.parse(text)).toEqual({
      status: "ok",
      aqi: 21,
      category: "Good",
      pollutant: "PM2.5",
      siteName: "Ashburn",
      reportingArea: "Northern Virginia",
      observedAt: "2026-11-24T10:00:00-05:00",
    });
  });

  it("is unavailable, cached briefly, when AirNow fails", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("down", { status: 503 })));
    const res = await call(CANONICAL);
    expect(await res.json()).toEqual({ status: "unavailable", reason: "upstream_error" });
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");
  });

  it("is unavailable, cached briefly, when the endpoint has been retired (410)", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(retired, { status: 410 })));
    const res = await call(CANONICAL);
    expect(await res.json()).toEqual({ status: "unavailable", reason: "upstream_error" });
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");
  });

  it("is unavailable when AirNow times out", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
    expect(await (await call(CANONICAL)).json()).toEqual({ status: "unavailable", reason: "timeout" });
  });

  it("is unavailable with no nearby station", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(empty)));
    expect(await (await call(CANONICAL)).json()).toEqual({ status: "unavailable", reason: "no_station" });
  });
});
