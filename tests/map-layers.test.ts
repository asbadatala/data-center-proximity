import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MAP_LAYERS, MAP_LAYERS_KEY, SATELLITE_ATTRIBUTION, SATELLITE_TILES, parseMapLayers, readMapLayers } from "../lib/map-layers";

describe("parseMapLayers", () => {
  it("starts from data centers on, streams off, and the default map", () => {
    expect(parseMapLayers(null)).toEqual(DEFAULT_MAP_LAYERS);
    expect(DEFAULT_MAP_LAYERS).toEqual({ basemap: "default", sites: true, streams: false });
  });

  it("keeps a saved satellite map with either layer toggled", () => {
    expect(parseMapLayers(JSON.stringify({ basemap: "satellite", sites: false, streams: true }))).toEqual({
      basemap: "satellite",
      sites: false,
      streams: true,
    });
  });

  it("fills in missing fields and ignores junk", () => {
    expect(parseMapLayers("{}")).toEqual(DEFAULT_MAP_LAYERS);
    expect(parseMapLayers("not json")).toEqual(DEFAULT_MAP_LAYERS);
    expect(parseMapLayers(JSON.stringify({ basemap: "hybrid", sites: "yes", streams: 1 }))).toEqual(DEFAULT_MAP_LAYERS);
    expect(parseMapLayers(JSON.stringify({ streams: true }))).toEqual({ ...DEFAULT_MAP_LAYERS, streams: true });
  });
});

describe("readMapLayers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the same object while the saved string is unchanged", () => {
    const saved = JSON.stringify({ basemap: "satellite", sites: false, streams: true });
    vi.stubGlobal("localStorage", { getItem: () => saved });
    const first = readMapLayers();
    expect(readMapLayers()).toBe(first);
    expect(first).toEqual({ basemap: "satellite", sites: false, streams: true });
  });
});

describe("satellite imagery", () => {
  it("uses the keyless Esri World Imagery tiles and names Esri's required sources", () => {
    expect(SATELLITE_TILES).toBe(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    );
    expect(SATELLITE_TILES).not.toMatch(/[?&](key|token|apikey)=/i);
    expect(SATELLITE_ATTRIBUTION).toBe("Esri, Maxar, Earthstar Geographics, and the GIS User Community");
    expect(MAP_LAYERS_KEY).toBe("map-layers");
  });
});
