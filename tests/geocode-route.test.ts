import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/geocode/route";

const call = (address: string) => GET(new Request(`http://localhost/api/geocode?address=${encodeURIComponent(address)}`));

afterEach(() => vi.unstubAllGlobals());

describe("GET /api/geocode", () => {
  it("rejects bad input without calling the geocoder", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const res = await call("ab");
    expect(res.status).toBe(400);
    expect((await res.json()).status).toBe("invalid");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns a plain message when the geocoder times out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
    const res = await call("1 Harrison St SE, Leesburg, VA");
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({
      status: "unavailable",
      message: "The Census geocoder took too long to answer. Try again in a moment.",
    });
  });

  it("returns a plain message when the geocoder errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("oops", { status: 500 })));
    const res = await call("1 Harrison St SE, Leesburg, VA");
    expect(res.status).toBe(502);
    expect((await res.json()).status).toBe("unavailable");
  });

  it("resolves a 5-digit ZIP to that ZIP's area instead of a street", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      Response.json({
        features: [{ attributes: { ZCTA5: "20147", INTPTLAT: "+39.0419474", INTPTLON: "-077.4781301" } }],
      }),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const res = await call("20147");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage");
    expect(await res.json()).toEqual({
      status: "ok",
      address: "ZIP code 20147",
      lat: 39.0419474,
      lon: -77.4781301,
      countyFips: null,
      countyName: null,
    });
    const [url] = fetchSpy.mock.calls[0] as [string];
    expect(url).toContain("tigerWMS_Current/MapServer/2/query");
    expect(url).toContain("20147");
    expect(url).not.toContain("onelineaddress");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("says no match for a ZIP that has no area", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ features: [] })));
    const res = await call("00000");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "no_match" });
  });

  it("reports the ZIP lookup unavailable when Census does not answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const res = await call("20147");
    expect(res.status).toBe(502);
    expect((await res.json()).status).toBe("unavailable");
  });

  it("passes through a match and allows CDN caching", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          result: {
            addressMatches: [
              {
                matchedAddress: "1 HARRISON ST SE, LEESBURG, VA, 20175",
                coordinates: { x: -77.5615, y: 39.1139 },
                geographies: { Counties: [{ GEOID: "51107", NAME: "Loudoun County" }] },
              },
            ],
          },
        }),
      ),
    );
    const res = await call("1 Harrison St SE, Leesburg, VA");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage");
    expect(await res.json()).toMatchObject({ status: "ok", countyName: "Loudoun County" });
  });
});
