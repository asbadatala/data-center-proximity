import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/aqi/route";
import { clearHourlyCache } from "../lib/airnow-files";
import ok from "./fixtures/airnow/current-ok.json";
import empty from "./fixtures/airnow/empty.json";
import retired from "./fixtures/airnow/retired.json";

const call = (qs: string) => GET(new Request(`http://localhost/api/aqi${qs}`));
const CANONICAL = "?lat=39.05&lon=-77.50";

const HOURLY = readFileSync(path.join(__dirname, "fixtures", "airnow", "hourly-sample.dat"), "utf8");
const PHOENIX = "?lat=33.45&lon=-112.05";
const HOURLY_URL = "https://files.airnowtech.org/airnow/2026/20261124/HourlyAQObs_2026112416.dat";

// The fixtures were observed at 10:00 EST (16:00 UTC), so pin the clock near it.
beforeEach(() => {
  clearHourlyCache();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-24T11:30:00-05:00") });
});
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
    for (const qs of ["", "?lat=x&lon=y", "?lat=51.51&lon=-0.13"]) {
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
    for (const qs of ["?lat=39.0437&lon=-77.4891", "?lat=39.05&lon=-77.50&cachebust=1", "?lon=-77.50&lat=39.05"]) {
      const res = await call(qs);
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe("/api/aqi?lat=39.05&lon=-77.50");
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

  it("serves a point outside Virginia from the closest monitor, cached by its 0.05 degree cell", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(ok)));
    expect((await call("?lat=33.4484&lon=-112.074")).headers.get("location")).toBe("/api/aqi?lat=33.45&lon=-112.05");
    const res = await call(PHOENIX);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=1800");
  });

  it.each([
    ["Anchorage", "?lat=61.20&lon=-149.80"],
    ["Honolulu", "?lat=21.30&lon=-157.85"],
    ["San Juan", "?lat=18.45&lon=-66.10"],
    ["Hagatna", "?lat=13.45&lon=144.80"],
  ])("accepts %s", async (_name, qs) => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(empty)));
    const res = await call(qs);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "unavailable", reason: "no_station" });
  });
});

describe("GET /api/aqi when AirNow's API fails", () => {
  const PHOENIX_READING = {
    status: "ok",
    aqi: 73,
    category: "Moderate",
    pollutant: "PM2.5",
    siteName: "South Phoenix",
    reportingArea: "Phoenix",
    observedAt: "2026-11-24T16:00:00Z",
  };

  /** AirNow's API answers with `api`; the hourly file answers with `file`. Anything else fails the test. */
  const stubUpstreams = (api: Response | Error, file: Response | Error = new Response(HOURLY)) =>
    vi.fn(async (url: string) => {
      const answer = url.startsWith("https://www.airnowapi.org/") ? api : url === HOURLY_URL ? file : null;
      if (!answer) throw new Error(`unexpected request: ${url}`);
      if (answer instanceof Error) throw answer;
      return answer.clone();
    });

  it("falls back to the hourly file on a 429, without the key reaching the response", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const spy = stubUpstreams(new Response(JSON.stringify({ message: "Too Many Requests" }), { status: 429 }));
    vi.stubGlobal("fetch", spy);
    const res = await call(PHOENIX);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toEqual(PHOENIX_READING);
    expect(text).not.toContain("KEY123");
    expect(res.headers.get("cache-control")).toContain("s-maxage=1800");
    const urls = spy.mock.calls.map((c) => c[0]);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("airnowapi.org/aq/observation/current/ziplatlong/");
    expect(urls[1]).toBe(HOURLY_URL);
    expect(urls[1]).not.toContain("KEY123");
  });

  it.each([500, 502, 503])("falls back on a %i", async (status) => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", stubUpstreams(new Response("down", { status })));
    expect(await (await call(PHOENIX)).json()).toEqual(PHOENIX_READING);
  });

  it.each([401, 403])("falls back on a %i and warns on the server, without the key or the URL", async (status) => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", stubUpstreams(Response.json({ WebServiceError: [{ Message: "Invalid API key" }] }, { status })));
    expect(await (await call(PHOENIX)).json()).toEqual(PHOENIX_READING);
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain(`HTTP ${status}`);
    expect(logged).toContain("AIRNOW_API_KEY");
    expect(logged).not.toMatch(/KEY123|API_KEY=|airnowapi\.org|https?:/);
    warn.mockRestore();
  });

  it.each([429, 500, 503])("does not warn about the key on a %i", async (status) => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", stubUpstreams(new Response("busy", { status })));
    await call(PHOENIX);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("falls back when AirNow times out or can't be reached", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", stubUpstreams(new DOMException("timed out", "TimeoutError")));
    expect(await (await call(PHOENIX)).json()).toEqual(PHOENIX_READING);
    vi.stubGlobal("fetch", stubUpstreams(new TypeError("fetch failed")));
    expect(await (await call(PHOENIX)).json()).toEqual(PHOENIX_READING);
  });

  it("falls back when the API answers with nothing usable", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", stubUpstreams(Response.json([{ nowcastAQI: "42" }])));
    expect(await (await call(PHOENIX)).json()).toEqual(PHOENIX_READING);
  });

  it("does not touch the hourly file when the API answers", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const spy = stubUpstreams(Response.json(ok), new Error("must not be called"));
    vi.stubGlobal("fetch", spy);
    expect((await (await call(CANONICAL)).json()).siteName).toBe("Ashburn");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not use the hourly file when AirNow answers with no station", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    const spy = stubUpstreams(Response.json(empty), new Error("must not be called"));
    vi.stubGlobal("fetch", spy);
    expect(await (await call(PHOENIX)).json()).toEqual({ status: "unavailable", reason: "no_station" });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("keeps the API's failure, cached briefly, when the hourly file fails too, so the client shows the annual mean", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("busy", { status: 429 })));
    const res = await call(PHOENIX);
    expect(await res.json()).toEqual({ status: "unavailable", reason: "upstream_error" });
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");
  });

  it("keeps the API's failure when no hourly site is within 50 miles", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "KEY123");
    vi.stubGlobal("fetch", stubUpstreams(new Response("down", { status: 503 })));
    expect(await (await call("?lat=40.70&lon=-74.00")).json()).toEqual({ status: "unavailable", reason: "upstream_error" });
  });

  it("makes no upstream call at all without a key", async () => {
    vi.stubEnv("AIRNOW_API_KEY", "");
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    expect(await (await call(PHOENIX)).json()).toEqual({ status: "unavailable", reason: "no_key" });
    expect(spy).not.toHaveBeenCalled();
  });
});
