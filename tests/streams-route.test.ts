import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/streams/route";
import { tileBounds } from "../lib/stream-tiles";

// Recorded from EPA's ATTAINS map service on 2026-11-24, for the z12 tiles over Houston, Texas and Atlanta, Georgia.
const recorded = (name: string) => readFileSync(path.join(__dirname, "fixtures", "attains-map", name), "utf8");
const call = (qs: string) => GET(new Request(`http://localhost/api/streams${qs}`));
const serve = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/streams", () => {
  it("returns slim GeoJSON for a Texas tile, cached for a day with stale-while-revalidate", async () => {
    const fetchSpy = serve(recorded("tile-tx-houston.json"));
    vi.stubGlobal("fetch", fetchSpy);
    const res = await call("?x=962&y=1693");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/s-maxage=86400, stale-while-revalidate=\d+/);
    const body = await res.json();
    expect(body.type).toBe("FeatureCollection");
    expect(body.features.map((f: { properties: { id: string } }) => f.properties.id)).toContain("TX-1013C_01");
    expect(body.features[0].geometry.type).toBe("MultiLineString");
    const buffalo = body.features.find((f: { properties: { id: string } }) => f.properties.id === "TX-1013C_01");
    expect(buffalo.properties).toEqual({
      id: "TX-1013C_01",
      name: "Unnamed Non-Tidal Tributary of Buffalo Bayou Tidal",
      org: "TCEQMAIN",
      category: "5",
      causes: "low oxygen, bacteria (pathogens)",
      cycle: 2026,
    });
    // One query for the tile, nothing else, and the 38 cause columns are folded into one string.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const upstream = new URL((fetchSpy.mock.calls[0] as unknown as [string])[0]);
    expect(upstream.origin + upstream.pathname).toBe("https://gispub.epa.gov/arcgis/rest/services/OW/ATTAINS_Assessment/MapServer/1/query");
    expect(upstream.searchParams.get("where")).not.toContain("state");
    expect(upstream.searchParams.get("geometry")).toBe(tileBounds(962, 1693).flat().join(","));
  });

  it("serves a Georgia tile the same way", async () => {
    vi.stubGlobal("fetch", serve(recorded("tile-ga-atlanta.json")));
    const body = await (await call("?x=1087&y=1639")).json();
    expect(body.features.map((f: { properties: { org: string } }) => f.properties.org)).toEqual(Array(4).fill("21GAEPD"));
  });

  it.each(["", "?x=962", "?x=962&y=abc", "?x=962&y=4096", "?x=-1&y=5", "?x=0962&y=1693", "?x=962&y=1693&cachebust=1", "?x=962&x=963&y=1693"])(
    "rejects %j without calling EPA",
    async (qs) => {
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);
      const res = await call(qs);
      expect(res.status).toBe(400);
      expect((await res.json()).status).toBe("invalid");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["an HTTP error", () => serve("down", 503)],
    ["an error body with status 200", () => serve(JSON.stringify({ error: { code: 500, message: "Service busy" } }))],
    ["a timeout", () => vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError"))],
    ["a truncated answer", () => serve(JSON.stringify({ ...JSON.parse(recorded("tile-tx-houston.json")), exceededTransferLimit: true }))],
  ])("answers 502, uncacheable, when EPA fails with %s", async (_name, make) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", make());
    const res = await call("?x=962&y=1693");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "unavailable" });
  });
});
