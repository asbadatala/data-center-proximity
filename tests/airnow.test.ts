import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aqiCategory,
  aqiRequestUrl,
  airNowUrl,
  cacheControlFor,
  fetchAqi,
  formatObserved,
  parseAirNowResponse,
  parseCoordinates,
  pollutantLabel,
  readAqiResponse,
  titleCase,
} from "../lib/airnow";
import ok from "./fixtures/airnow/current-ok.json";
import empty from "./fixtures/airnow/empty.json";
import invalidKey from "./fixtures/airnow/invalid-key.json";
import noValue from "./fixtures/airnow/no-value.json";
import retired from "./fixtures/airnow/retired.json";

// The fixture was observed at 10:00 EST.
const NOW = new Date("2026-11-24T11:30:00-05:00");
const q = (s: string) => new URLSearchParams(s);

afterEach(() => vi.unstubAllGlobals());

describe("parseCoordinates", () => {
  it("accepts a point in Northern Virginia and rounds it to 0.01 degree", () => {
    const r = parseCoordinates(q("lat=39.04372&lon=-77.48911"));
    expect(r).toMatchObject({ ok: true });
    if (r.ok) {
      expect(r.lat.toFixed(2)).toBe("39.04");
      expect(r.lon.toFixed(2)).toBe("-77.49");
    }
  });

  it.each([
    ["missing", ""],
    ["empty", "lat=&lon="],
    ["words", "lat=abc&lon=def"],
    ["exponent", "lat=3.9e1&lon=-77.4"],
    ["extra characters", "lat=39.0;DROP&lon=-77.4"],
    ["only one", "lat=39.0"],
    ["Infinity", "lat=Infinity&lon=-77.4"],
  ])("rejects %s", (_name, qs) => {
    expect(parseCoordinates(q(qs))).toMatchObject({ ok: false });
  });

  it.each([
    ["Richmond", "lat=37.54&lon=-77.43"],
    ["Baltimore", "lat=39.29&lon=-76.61"],
    ["swapped", "lat=-77.49&lon=39.04"],
    ["null island", "lat=0&lon=0"],
  ])("rejects a point outside the box: %s", (_name, qs) => {
    const r = parseCoordinates(q(qs));
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.message).toMatch(/Northern Virginia/);
  });

  it("collapses nearby points to the same request URL", () => {
    const a = parseCoordinates(q("lat=39.0401&lon=-77.4899"));
    const b = parseCoordinates(q("lat=39.0436&lon=-77.4851"));
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(aqiRequestUrl(a.lat, a.lon)).toBe(aqiRequestUrl(b.lat, b.lon));
  });
});

describe("aqiRequestUrl", () => {
  it("builds the canonical URL, or null outside the box or for bad numbers", () => {
    expect(aqiRequestUrl(39.04372, -77.48911)).toBe("/api/aqi?lat=39.04&lon=-77.49");
    expect(aqiRequestUrl(40, -77.49)).toBeNull();
    expect(aqiRequestUrl(Number.NaN, -77.49)).toBeNull();
  });
});

describe("airNowUrl", () => {
  it("asks the ziplatlong endpoint, not the retired latLong one, and sends no distance", () => {
    const url = new URL(airNowUrl(39.04, -77.49, "KEY123"));
    expect(url.origin + url.pathname).toBe("https://www.airnowapi.org/aq/observation/current/ziplatlong/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      format: "application/json",
      latitude: "39.04",
      longitude: "-77.49",
      API_KEY: "KEY123",
    });
  });
});

describe("aqiCategory", () => {
  it.each([
    [0, "Good"],
    [50, "Good"],
    [51, "Moderate"],
    [100, "Moderate"],
    [101, "Unhealthy for Sensitive Groups"],
    [150, "Unhealthy for Sensitive Groups"],
    [151, "Unhealthy"],
    [201, "Very Unhealthy"],
    [301, "Hazardous"],
  ])("AQI %i is %s", (aqi, name) => expect(aqiCategory(aqi)).toBe(name));
});

describe("parseAirNowResponse", () => {
  it("reads the real response: the highest NowCast AQI, its pollutant, and the named monitor", () => {
    // PM2.5 and ozone tie at 21; the first one listed is kept.
    expect(parseAirNowResponse(ok, NOW)).toEqual({
      status: "ok",
      aqi: 21,
      category: "Good",
      pollutant: "PM2.5",
      siteName: "Ashburn",
      reportingArea: "Northern Virginia",
      observedAt: "2026-11-24T10:00:00-05:00",
    });
  });

  it("makes the pollutant with the highest AQI the main one, even when AirNow lists it later", () => {
    const rows = ok.map((o) => (o.parameterName === "OZONE" ? { ...o, nowcastAQI: 57, aqiCategoryName: "Moderate" } : o));
    expect(parseAirNowResponse(rows, NOW)).toMatchObject({
      aqi: 57,
      category: "Moderate",
      pollutant: "OZONE",
      siteName: "Ashburn",
    });
  });

  it("derives the category from the AQI when AirNow leaves the name empty", () => {
    const rows = [{ ...ok[0], nowcastAQI: 120, aqiCategoryName: "" }];
    expect(parseAirNowResponse(rows, NOW)).toMatchObject({ aqi: 120, category: "Unhealthy for Sensitive Groups" });
  });

  it("uses the daylight-saving offset for EDT", () => {
    const edt = ok.map((o) => ({ ...o, dateObserved: "2026-06-01", localTimeZone: "EDT" }));
    const r = parseAirNowResponse(edt, new Date("2026-06-01T11:00:00-04:00"));
    expect(r).toMatchObject({ status: "ok", observedAt: "2026-06-01T10:00:00-04:00" });
  });

  it("says no station when AirNow finds nothing nearby", () => {
    expect(parseAirNowResponse(empty, NOW)).toEqual({ status: "unavailable", reason: "no_station" });
  });

  it.each([-1, null])("treats a NowCast AQI of %s as no value, so no station", (nowcastAQI) => {
    expect(parseAirNowResponse([{ ...ok[0], nowcastAQI }], NOW)).toEqual({ status: "unavailable", reason: "no_station" });
  });

  it("treats the no-value fixture as no station", () => {
    expect(parseAirNowResponse(noValue, NOW)).toEqual({ status: "unavailable", reason: "no_station" });
  });

  it("skips a pollutant with no value and uses one that has one", () => {
    const mixed = [{ ...ok[0], nowcastAQI: -1 }, ok[2]];
    expect(parseAirNowResponse(mixed, NOW)).toMatchObject({ status: "ok", aqi: 15, pollutant: "PM10" });
  });

  it("is unavailable when the observation is older than four hours", () => {
    expect(parseAirNowResponse(ok, new Date("2026-11-24T14:01:00-05:00"))).toEqual({
      status: "unavailable",
      reason: "stale",
    });
    expect(parseAirNowResponse(ok, new Date("2026-11-24T13:59:00-05:00"))).toMatchObject({ status: "ok" });
  });

  it.each([
    ["AirNow's invalid-key error body", invalidKey],
    ["the retired-service error body", retired],
    ["the old PascalCase shape", [{ DateObserved: "2026-11-24 ", HourObserved: 10, LocalTimeZone: "EST", ReportingArea: "Northern Virginia", ParameterName: "PM2.5", AQI: 42 }]],
    ["an object", { nowcastAQI: 40 }],
    ["null", null],
    ["a string", "oops"],
    ["entries with no usable fields", [{ nowcastAQI: "42" }, null, 7, {}]],
    ["an unknown time zone", [{ ...ok[0], localTimeZone: "PST8PDT" }]],
    ["a bad date", [{ ...ok[0], dateObserved: "yesterday" }]],
    ["an hour that isn't HH:00", [{ ...ok[0], hourObserved: "10" }]],
    ["an hour out of range", [{ ...ok[0], hourObserved: "24:00" }]],
    ["a fractional AQI", [{ ...ok[0], nowcastAQI: 4.5 }]],
    ["a missing reporting area", [{ ...ok[0], reportingAreaName: "  " }]],
    ["a missing site name", [{ ...ok[0], siteName: undefined }]],
  ])("is a bad response for %s", (_name, json) => {
    expect(parseAirNowResponse(json, NOW)).toEqual({ status: "unavailable", reason: "bad_response" });
  });
});

describe("titleCase", () => {
  it.each([
    ["ASHBURN", "Ashburn"],
    ["BROAD RUN HIGH SCHOOL", "Broad Run High School"],
    ["lee district park", "Lee District Park"],
    ["O'BRIEN-SMITH", "O'brien-Smith"],
  ])("%s becomes %s", (input, out) => expect(titleCase(input)).toBe(out));
});

describe("fetchAqi", () => {
  it("does not call AirNow without a key", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    expect(await fetchAqi(39.04, -77.49, undefined, NOW)).toEqual({ status: "unavailable", reason: "no_key" });
    expect(await fetchAqi(39.04, -77.49, "   ", NOW)).toEqual({ status: "unavailable", reason: "no_key" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("sends the key to AirNow with a timeout and returns the parsed reading", async () => {
    const spy = vi.fn().mockResolvedValue(Response.json(ok));
    vi.stubGlobal("fetch", spy);
    const r = await fetchAqi(39.04, -77.49, "KEY123", NOW);
    expect(r).toMatchObject({ status: "ok", aqi: 21, siteName: "Ashburn" });
    const [url, init] = spy.mock.calls[0];
    expect(new URL(url).searchParams.get("API_KEY")).toBe("KEY123");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(r)).not.toContain("KEY123");
  });

  it("reports a timeout", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "timeout" });
  });

  it("reports a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "upstream_error" });
  });

  it.each([401, 429, 500])("reports an upstream HTTP %i", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(invalidKey, { status })));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "upstream_error" });
  });

  it("treats the retired service's HTTP 410 as an upstream error, so the fallback shows", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(retired, { status: 410 })));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "upstream_error" });
  });

  it("treats a 200 that carries the retired-service error body as a bad response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(retired)));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "bad_response" });
  });

  it("reports a body that isn't JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>", { status: 200 })));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "bad_response" });
  });

  it("reports no station", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(empty)));
    expect(await fetchAqi(39.04, -77.49, "K", NOW)).toEqual({ status: "unavailable", reason: "no_station" });
  });
});

describe("cacheControlFor", () => {
  it("caches a reading for 30 minutes, failures briefly, and never a missing key or bad input", () => {
    const reading = parseAirNowResponse(ok, NOW);
    expect(cacheControlFor(reading)).toContain("s-maxage=1800");
    expect(cacheControlFor({ status: "unavailable", reason: "no_station" })).toContain("s-maxage=1800");
    expect(cacheControlFor({ status: "unavailable", reason: "stale" })).toContain("s-maxage=300");
    for (const reason of ["upstream_error", "timeout", "bad_response"] as const) {
      expect(cacheControlFor({ status: "unavailable", reason })).toContain("s-maxage=60");
    }
    expect(cacheControlFor({ status: "unavailable", reason: "no_key" })).toBe("no-store");
    expect(cacheControlFor({ status: "invalid", message: "x" })).toBe("no-store");
  });
});

describe("readAqiResponse", () => {
  const reading = parseAirNowResponse(ok, NOW);

  it("accepts a well-formed ok reading", () => {
    expect(readAqiResponse(JSON.parse(JSON.stringify(reading)))).toMatchObject({ aqi: 21, siteName: "Ashburn" });
  });

  it.each([
    ["unavailable", { status: "unavailable", reason: "no_key" }],
    ["null", null],
    ["missing fields", { status: "ok", aqi: 5 }],
    ["a string AQI", { ...reading, aqi: "21" }],
    ["no site name", { ...reading, siteName: undefined }],
    ["a bad time", { ...reading, observedAt: "later" }],
  ])("rejects %s", (_name, json) => expect(readAqiResponse(json)).toBeNull());
});

describe("display helpers", () => {
  it("formats the observed hour in Eastern time, adding the date when it isn't today", () => {
    expect(formatObserved("2026-11-24T14:00:00-05:00", new Date("2026-11-24T15:30:00-05:00"))).toBe("2 PM EST");
    expect(formatObserved("2026-11-23T23:00:00-05:00", NOW)).toBe("Nov 23, 11 PM EST");
    expect(formatObserved("2026-06-01T14:00:00-04:00", new Date("2026-06-01T16:00:00-04:00"))).toBe("2 PM EDT");
  });

  it("names pollutants, passing unknown ones through", () => {
    expect(pollutantLabel("OZONE")).toBe("ozone");
    expect(pollutantLabel("PM2.5")).toBe("PM2.5");
    expect(pollutantLabel("XYZ")).toBe("XYZ");
  });
});
