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
  it("accepts a point and rounds it to the 0.05 degree cell", () => {
    const r = parseCoordinates(q("lat=39.04372&lon=-77.48911"));
    expect(r).toMatchObject({ ok: true });
    if (r.ok) {
      expect(r.lat.toFixed(2)).toBe("39.05");
      expect(r.lon.toFixed(2)).toBe("-77.50");
    }
  });

  it.each([
    ["Phoenix", "lat=33.4484&lon=-112.074", "33.45", "-112.05"],
    ["Seattle", "lat=47.6062&lon=-122.3321", "47.60", "-122.35"],
    ["Miami", "lat=25.7617&lon=-80.1918", "25.75", "-80.20"],
    ["Anchorage", "lat=61.2181&lon=-149.9003", "61.20", "-149.90"],
    ["Honolulu", "lat=21.3069&lon=-157.8583", "21.30", "-157.85"],
    ["Adak, west of the antimeridian", "lat=51.88&lon=-176.66", "51.90", "-176.65"],
    ["San Juan", "lat=18.4655&lon=-66.1057", "18.45", "-66.10"],
    ["Charlotte Amalie", "lat=18.3419&lon=-64.9307", "18.35", "-64.95"],
    ["Hagatna", "lat=13.4443&lon=144.7937", "13.45", "144.80"],
    ["Pago Pago", "lat=-14.2756&lon=-170.702", "-14.30", "-170.70"],
  ])("accepts %s", (_name, qs, lat, lon) => {
    const r = parseCoordinates(q(qs));
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect([r.lat.toFixed(2), r.lon.toFixed(2)]).toEqual([lat, lon]);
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
    ["London", "lat=51.5072&lon=-0.1276"],
    ["Mexico City", "lat=19.4326&lon=-99.1332"],
    ["Havana", "lat=23.1136&lon=-82.3666"],
    ["Tokyo", "lat=35.68&lon=139.69"],
    ["swapped", "lat=-77.49&lon=39.04"],
    ["null island", "lat=0&lon=0"],
  ])("rejects a point outside the box: %s", (_name, qs) => {
    const r = parseCoordinates(q(qs));
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.message).toMatch(/United States/);
  });

  it("collapses nearby points to the same request URL", () => {
    const a = parseCoordinates(q("lat=39.0401&lon=-77.4899"));
    const b = parseCoordinates(q("lat=39.0436&lon=-77.4851"));
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(aqiRequestUrl(a.lat, a.lon)).toBe(aqiRequestUrl(b.lat, b.lon));
  });
});

describe("aqiRequestUrl", () => {
  it("builds the canonical URL, or null outside the country or for bad numbers", () => {
    expect(aqiRequestUrl(39.04372, -77.48911)).toBe("/api/aqi?lat=39.05&lon=-77.50");
    expect(aqiRequestUrl(33.4484, -112.074)).toBe("/api/aqi?lat=33.45&lon=-112.05");
    expect(aqiRequestUrl(51.5072, -0.1276)).toBeNull();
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

  it.each([
    ["Phoenix", "MST", "-07:00"],
    ["Los Angeles", "PDT", "-07:00"],
    ["Chicago", "CST", "-06:00"],
    ["Anchorage", "AKST", "-09:00"],
    ["Honolulu", "HST", "-10:00"],
    ["San Juan", "AST", "-04:00"],
  ])("reads %s's %s clock", (_city, localTimeZone, offset) => {
    const local = ok.map((o) => ({ ...o, localTimeZone }));
    expect(parseAirNowResponse(local, new Date(`2026-11-24T11:30:00${offset}`))).toMatchObject({
      status: "ok",
      observedAt: `2026-11-24T10:00:00${offset}`,
    });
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
    ["a missing site name", [{ ...ok[0], siteName: undefined }]],
  ])("is a bad response for %s", (_name, json) => {
    expect(parseAirNowResponse(json, NOW)).toEqual({ status: "unavailable", reason: "bad_response" });
  });
});

describe("a station with no reporting area", () => {
  it("still gives its reading, named by the site", () => {
    // AirNow lists Springfield, MA and Calvert, MD with a blank reporting area.
    const r = parseAirNowResponse([{ ...ok[0], reportingAreaName: "  " }], NOW);
    expect(r).toMatchObject({ status: "ok", siteName: "Ashburn", reportingArea: "" });
  });
});

describe("titleCase", () => {
  it.each([
    ["ASHBURN", "Ashburn"],
    ["BROAD RUN HIGH SCHOOL", "Broad Run High School"],
    ["lee district park", "Lee District Park"],
    ["O'BRIEN-SMITH", "O'brien-Smith"],
    ["CATAÑO 40", "Cataño 40"],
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
  it("formats the observed hour in the given time zone, adding the date when it isn't today", () => {
    const ny = "America/New_York";
    expect(formatObserved("2026-11-24T14:00:00-05:00", new Date("2026-11-24T15:30:00-05:00"), ny)).toBe("2 PM EST");
    expect(formatObserved("2026-11-23T23:00:00-05:00", NOW, ny)).toBe("Nov 23, 11 PM EST");
    expect(formatObserved("2026-06-01T14:00:00-04:00", new Date("2026-06-01T16:00:00-04:00"), ny)).toBe("2 PM EDT");
    expect(formatObserved("2026-11-24T10:00:00-07:00", new Date("2026-11-24T11:00:00-07:00"), "America/Phoenix")).toBe("10 AM MST");
  });

  it("shows an Eastern observation in the viewer's zone, with that zone's label", () => {
    const at = "2026-11-24T16:00:00-05:00";
    const now = new Date("2026-11-24T16:30:00-05:00");
    expect(formatObserved(at, now, "America/New_York")).toBe("4 PM EST");
    expect(formatObserved(at, now, "America/Chicago")).toBe("3 PM CST");
    expect(formatObserved(at, now, "America/Los_Angeles")).toBe("1 PM PST");
    const viewer = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(formatObserved(at, now)).toBe(formatObserved(at, now, viewer));
  });

  it("names pollutants, passing unknown ones through", () => {
    expect(pollutantLabel("OZONE")).toBe("ozone");
    expect(pollutantLabel("PM2.5")).toBe("PM2.5");
    expect(pollutantLabel("XYZ")).toBe("XYZ");
  });
});
