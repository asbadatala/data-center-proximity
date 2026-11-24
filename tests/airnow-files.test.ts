import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_MS,
  clearHourlyCache,
  fetchHourlyAqi,
  hourlyFileUrl,
  parseHourlyFile,
  readingFromSites,
} from "../lib/airnow-files";

// Real rows from AirNow's HourlyAQObs_2026112416.dat: Phoenix, Ashburn, Anchorage, Hilo, Honolulu and Puerto Rico
// sites, plus a Canadian, a Mexican and a Japanese one that must be ignored. See tests/fixtures/airnow/README.md.
const FILE = readFileSync(path.join(__dirname, "fixtures", "airnow", "hourly-sample.dat"), "utf8");
const NOW = new Date("2026-11-24T16:30:00Z");
const PHOENIX = [33.45, -112.05] as const;
const URL_16 = "https://files.airnowtech.org/airnow/2026/20261124/HourlyAQObs_2026112416.dat";
const URL_15 = "https://files.airnowtech.org/airnow/2026/20261124/HourlyAQObs_2026112415.dat";

beforeEach(clearHourlyCache);
afterEach(() => vi.unstubAllGlobals());

const serve = (files: Record<string, Response | Error>) =>
  vi.fn(async (url: string) => {
    const hit = files[url];
    if (!hit) throw new Error(`unexpected request: ${url}`);
    if (hit instanceof Error) throw hit;
    return hit.clone();
  });

describe("hourlyFileUrl", () => {
  it("names the file by its UTC hour", () => {
    expect(hourlyFileUrl(NOW)).toBe(URL_16);
    expect(hourlyFileUrl(new Date("2027-01-01T00:59:00Z"))).toBe(
      "https://files.airnowtech.org/airnow/2027/20270101/HourlyAQObs_2027010100.dat",
    );
  });
});

describe("parseHourlyFile", () => {
  const sites = parseHourlyFile(FILE, NOW);

  it("keeps U.S. sites that have a current AQI, and drops everything else", () => {
    expect(sites.map((s) => s.name)).toEqual([
      "Central Phoenix",
      "Durango Complex",
      "South Phoenix",
      "Thirty Third",
      "West 43rd",
      "ASHBURN",
      "Garden",
      "Hilo",
      "Cataño 40",
    ]);
  });

  it("reads coordinates, UTC time, reporting area and each pollutant's AQI", () => {
    expect(sites[0]).toEqual({
      name: "Central Phoenix",
      area: "Phoenix",
      lat: 33.4579,
      lon: -112.046,
      observedAt: "2026-11-24T16:00:00Z",
      aqi: { OZONE: 6, PM10: 41, NO2: 25 },
    });
  });

  it("uses the state when a site has no reporting area", () => {
    expect(sites.find((s) => s.name === "Hilo")).toMatchObject({ area: "Hilo", aqi: { "PM2.5": 6 } });
    const noArea = FILE.replace('"Hilo","","",', '"","","",');
    expect(parseHourlyFile(noArea, NOW).find((s) => s.name === "Hilo")?.area).toBe("HI");
  });

  it("drops rows older than four hours", () => {
    expect(parseHourlyFile(FILE, new Date("2026-11-24T20:01:00Z"))).toEqual([]);
    expect(parseHourlyFile(FILE, new Date("2026-11-24T19:59:00Z"))).toHaveLength(9);
  });

  it("skips rows with bad coordinates, dates or AQI values", () => {
    const [header, row] = FILE.split("\r\n");
    const bad = [
      row.replace('"33.4579"', '"north"'),
      row.replace('"11/24/2026"', '"2026-11-24"'),
      row.replace('"16:00"', '"16:30"'),
      row.replace('"6"', '"-999"').replace('"41"', '""').replace('"25"', '"4.5"'),
    ];
    expect(parseHourlyFile([header, ...bad].join("\r\n"), NOW)).toEqual([]);
  });

  it.each([
    ["an HTML error page", "<html><body>Access denied</body></html>"],
    ["an empty body", ""],
    ["a renamed column", FILE.replace("PM25_AQI", "PM25_INDEX")],
  ])("rejects %s instead of reading it as no stations", (_name, text) => {
    expect(() => parseHourlyFile(text, NOW)).toThrow("not the AirNow hourly file");
  });
});

describe("readingFromSites", () => {
  const sites = parseHourlyFile(FILE, NOW);

  it("takes each pollutant from its closest site and the highest AQI as the headline", () => {
    // Central Phoenix is closest for ozone (6), PM10 (41) and NO2 (25), South Phoenix for PM2.5 (73). West 43rd's
    // PM10 of 94 is higher but not the closest, so it doesn't count.
    expect(readingFromSites(...PHOENIX, sites)).toEqual({
      aqi: 73,
      category: "Moderate",
      pollutant: "PM2.5",
      siteName: "South Phoenix",
      reportingArea: "Phoenix",
      observedAt: "2026-11-24T16:00:00Z",
    });
  });

  it("reads Alaska, Hawaii and Puerto Rico", () => {
    expect(readingFromSites(61.2, -149.8, sites)).toMatchObject({ aqi: 52, pollutant: "PM2.5", siteName: "Garden", reportingArea: "Anchorage" });
    expect(readingFromSites(19.7, -155.1, sites)).toMatchObject({ aqi: 6, siteName: "Hilo" });
    expect(readingFromSites(18.45, -66.15, sites)).toMatchObject({ aqi: 59, category: "Moderate", siteName: "Cataño 40" });
  });

  it("is null when no site with a value is within 50 miles", () => {
    expect(readingFromSites(21.3, -157.85, sites)).toBeNull();
    expect(readingFromSites(40.7, -74, sites)).toBeNull();
  });
});

describe("fetchHourlyAqi", () => {
  it("downloads the current hour's file once and shares it for ten minutes", async () => {
    const spy = serve({ [URL_16]: new Response(FILE) });
    vi.stubGlobal("fetch", spy);
    const first = await fetchHourlyAqi(...PHOENIX, NOW);
    expect(first).toMatchObject({ status: "ok", aqi: 73, pollutant: "PM2.5", siteName: "South Phoenix" });
    await fetchHourlyAqi(61.2, -149.8, new Date(NOW.getTime() + CACHE_MS - 1000));
    expect(spy).toHaveBeenCalledTimes(1);
    await fetchHourlyAqi(...PHOENIX, new Date(NOW.getTime() + CACHE_MS + 1000));
    expect(spy).toHaveBeenCalledTimes(2);
    expect((spy.mock.calls[0] as unknown[])[1]).toMatchObject({ signal: expect.any(AbortSignal) });
  });

  it("shares one download between simultaneous requests", async () => {
    const spy = serve({ [URL_16]: new Response(FILE) });
    vi.stubGlobal("fetch", spy);
    await Promise.all([fetchHourlyAqi(...PHOENIX, NOW), fetchHourlyAqi(61.2, -149.8, NOW)]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("uses the previous hour's file when the newest one isn't posted yet", async () => {
    const spy = serve({ [URL_16]: new Response("<Error>NoSuchKey</Error>", { status: 404 }), [URL_15]: new Response(FILE) });
    vi.stubGlobal("fetch", spy);
    expect(await fetchHourlyAqi(...PHOENIX, NOW)).toMatchObject({ status: "ok", aqi: 73 });
    expect(spy.mock.calls.map((c) => c[0])).toEqual([URL_16, URL_15]);
  });

  it("says no station when nothing is within 50 miles", async () => {
    vi.stubGlobal("fetch", serve({ [URL_16]: new Response(FILE) }));
    expect(await fetchHourlyAqi(40.7, -74, NOW)).toEqual({ status: "unavailable", reason: "no_station" });
  });

  it("is unavailable, without throwing, when every file fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("down", { status: 503 })));
    expect(await fetchHourlyAqi(...PHOENIX, NOW)).toEqual({ status: "unavailable", reason: "upstream_error" });
  });

  it("is unavailable when the body isn't the hourly file", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response("<html>captive portal</html>")));
    expect(await fetchHourlyAqi(...PHOENIX, NOW)).toEqual({ status: "unavailable", reason: "upstream_error" });
  });

  it("reports a timeout, and does not cache the failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
    expect(await fetchHourlyAqi(...PHOENIX, NOW)).toEqual({ status: "unavailable", reason: "timeout" });
    vi.stubGlobal("fetch", serve({ [URL_16]: new Response(FILE) }));
    expect(await fetchHourlyAqi(...PHOENIX, NOW)).toMatchObject({ status: "ok" });
  });
});
