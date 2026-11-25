import { afterEach, describe, expect, it, vi } from "vitest";
import { censusUrl } from "../lib/geocode";
import { geocodePlace } from "../lib/place-geocode";

const columbus = {
  type: "FeatureCollection",
  features: [
    {
      properties: { name: "Columbus", state: "Ohio", countrycode: "us" },
      geometry: { type: "Point", coordinates: [-82.9988, 39.9612] },
    },
  ],
};

const censusHit = {
  result: {
    addressMatches: [
      {
        matchedAddress: "1 MAIN ST, COLUMBUS, OH, 43215",
        coordinates: { x: -83, y: 39.96 },
        geographies: { Counties: [] },
      },
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("geocodePlace", () => {
  it("asks Photon for a city and labels it with the state code", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(Response.json(columbus));
    vi.stubGlobal("fetch", fetchSpy);
    const origin = await geocodePlace("Columbus, Ohio");
    expect(origin).toEqual({ lat: 39.9612, lon: -82.9988, label: "Columbus, OH" });
    const url = new URL(fetchSpy.mock.calls[0][0] as string);
    expect(url.hostname).toBe("photon.komoot.io");
    expect(url.searchParams.get("countrycode")).toBe("us");
    expect(url.searchParams.getAll("layer")).toEqual(["city", "locality", "district", "county", "state"]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("asks the Census geocoder first for a street address", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(Response.json(censusHit));
    vi.stubGlobal("fetch", fetchSpy);
    const origin = await geocodePlace("1 Main St, Columbus, OH");
    expect(origin).toEqual({ lat: 39.96, lon: -83, label: "1 MAIN ST, COLUMBUS, OH, 43215" });
    expect(fetchSpy.mock.calls[0][0]).toBe(censusUrl("1 Main St, Columbus, OH"));
  });

  it("falls through to the Census geocoder when Photon has no city", async () => {
    const fetchSpy = vi.fn(async (url: string) => {
      if (String(url).includes("photon")) return Response.json({ features: [] });
      return Response.json(censusHit);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const origin = await geocodePlace("Columbus, Ohio");
    expect(origin?.label).toBe("1 MAIN ST, COLUMBUS, OH, 43215");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("returns null when both geocoders miss or the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ features: [], result: { addressMatches: [] } })));
    expect(await geocodePlace("Nowhere")).toBeNull();

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await geocodePlace("Columbus")).toBeNull();
  });
});
