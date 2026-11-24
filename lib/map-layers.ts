export const MAP_LAYERS_KEY = "map-layers";
export const MAP_LAYERS_EVENT = "maplayerschange";

export const MAP_BASEMAPS = ["default", "satellite"] as const;
export type MapBasemap = (typeof MAP_BASEMAPS)[number];

export type MapLayers = {
  basemap: MapBasemap;
  sites: boolean;
  streams: boolean;
};

export const DEFAULT_MAP_LAYERS: MapLayers = {
  basemap: "default",
  sites: true,
  streams: false,
};

// Esri World Imagery, no API key. Show SATELLITE_ATTRIBUTION on the map while it is on.
// https://www.esri.com/en-us/legal/terms/data-attributions
export const SATELLITE_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
export const SATELLITE_ATTRIBUTION = "Esri, Maxar, Earthstar Geographics, and the GIS User Community";

export function parseMapLayers(stored: string | null): MapLayers {
  if (!stored) return DEFAULT_MAP_LAYERS;
  try {
    const value: unknown = JSON.parse(stored);
    if (!value || typeof value !== "object") return DEFAULT_MAP_LAYERS;
    const raw = value as Record<string, unknown>;
    return {
      basemap: raw.basemap === "satellite" ? "satellite" : "default",
      sites: typeof raw.sites === "boolean" ? raw.sites : DEFAULT_MAP_LAYERS.sites,
      streams: typeof raw.streams === "boolean" ? raw.streams : DEFAULT_MAP_LAYERS.streams,
    };
  } catch {
    return DEFAULT_MAP_LAYERS;
  }
}

// useSyncExternalStore loops if getSnapshot returns a new object when the stored string has not changed.
let cachedRaw: string | null = null;
let cachedLayers: MapLayers = DEFAULT_MAP_LAYERS;

export function readMapLayers(): MapLayers {
  let stored: string | null;
  try {
    stored = localStorage.getItem(MAP_LAYERS_KEY);
  } catch {
    return DEFAULT_MAP_LAYERS;
  }
  if (stored === cachedRaw) return cachedLayers;
  cachedRaw = stored;
  cachedLayers = parseMapLayers(stored);
  return cachedLayers;
}

export function writeMapLayers(next: MapLayers) {
  try {
    localStorage.setItem(MAP_LAYERS_KEY, JSON.stringify(next));
  } catch {
    // Private mode and blocked storage still apply the choice for this visit.
  }
  window.dispatchEvent(new Event(MAP_LAYERS_EVENT));
}

export function subscribeMapLayers(onChange: () => void) {
  window.addEventListener(MAP_LAYERS_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(MAP_LAYERS_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
