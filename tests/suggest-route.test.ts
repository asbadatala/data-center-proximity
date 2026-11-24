import { afterEach, describe, expect, it, vi } from "vitest";
import { US_BBOX } from "../lib/suggest";
import { GET } from "../app/api/suggest/route";

const call = (qs: string) => GET(new Request(`http://localhost/api/suggest?${qs}`));

const house = {
  type: "Feature",
  properties: {
    osm_type: "W",
    osm_id: 956631941,
    housenumber: "24444",
    street: "Permian Circle",
    city: "Stone Ridge",
    state: "Virginia",
    postcode: "20105",
    countrycode: "US",
  },
  geometry: { type: "Point", coordinates: [-77.5667615, 38.9415703] },
};

afterEach(() => vi.unstubAllGlobals());

describe("GET /api/suggest", () => {
  it("rejects a short or unsafe query without calling Photon", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const short = await call("q=ab");
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({ suggestions: [] });
    const unsafe = await call(`q=${encodeURIComponent("1 Main <st>")}`);
    expect(unsafe.status).toBe(400);
    const huge = await call(`q=${"a".repeat(201)}`);
    expect(huge.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("asks Photon for five US results inside the US bbox, with a polite user agent", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(Response.json({ type: "FeatureCollection", features: [house] }));
    vi.stubGlobal("fetch", fetchSpy);
    const res = await call("q=24444%20permian&lat=38.95123&lon=-77.55123");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");
    const [url, init] = fetchSpy.mock.calls[0] as [string, { headers: Record<string, string> }];
    const photon = new URL(url);
    expect(photon.hostname).toBe("photon.komoot.io");
    expect(photon.searchParams.get("q")).toBe("24444 permian");
    expect(photon.searchParams.get("countrycode")).toBe("us");
    expect(photon.searchParams.get("bbox")).toBe(US_BBOX);
    expect(photon.searchParams.get("limit")).toBe("5");
    expect(photon.searchParams.get("lat")).toBe("38.95");
    expect(photon.searchParams.get("lon")).toBe("-77.55");
    expect(init.headers["User-Agent"]).toMatch(/DataCenterProximity/);
    expect(await res.json()).toEqual({
      suggestions: [
        {
          id: "W:956631941",
          primary: "24444 Permian Circle",
          secondary: "Stone Ridge, VA 20105",
          address: "24444 Permian Circle, Stone Ridge, VA 20105",
          lat: 38.9415703,
          lon: -77.5667615,
        },
      ],
    });
  });

  it("returns no suggestions when Photon fails or answers with an error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const down = await call("q=24444%20permian");
    expect(down.status).toBe(200);
    expect(down.headers.get("cache-control")).toContain("no-store");
    expect(await down.json()).toEqual({ suggestions: [] });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 503 })));
    const error = await call("q=24444%20permian");
    expect(error.status).toBe(200);
    expect(await error.json()).toEqual({ suggestions: [] });
  });
});
