import {
  COORDINATE_PRECISIONS,
  DATA_CENTER_STATUSES,
  RECEPTIONS,
  type DataCenter,
  type SitePin,
} from "./domain";
import { REGISTRY_DATA_VERSION } from "./dataset-version";

const versionedDataPath = (path: string) => `${path}?v=${encodeURIComponent(REGISTRY_DATA_VERSION)}`;

export const PINS_URL = versionedDataPath("/data/sites.geojson");
export const stateDetailUrl = (state: string) => versionedDataPath(`/data/sites/${state}.json`);

/** Two capital letters: a state, DC or a territory. Also the detail file's name, so nothing else gets in a URL. */
export const STATE_CODE = /^[A-Z]{2}$/;

type PinProperties = Pick<SitePin, "id" | "name" | "operator" | "status" | "precision" | "state"> & {
  reception?: SitePin["reception"];
  capacityMw?: number;
};
export type PinsGeoJson = GeoJSON.FeatureCollection<GeoJSON.Point, PinProperties>;

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** The slim national file the map loads first. The popup's fact line is on the pin, so it does not wait on the state file. Reception and capacity are left out when the source has none. */
export function pinsGeoJson(sites: readonly DataCenter[]): PinsGeoJson {
  return {
    type: "FeatureCollection",
    features: sites.map((d) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [round5(d.lon), round5(d.lat)] },
      properties: {
        id: d.id,
        name: d.name,
        operator: d.operator,
        status: d.status,
        precision: d.precision,
        state: d.state,
        ...(d.reception ? { reception: d.reception } : {}),
        ...(d.capacityMw !== null ? { capacityMw: d.capacityMw } : {}),
      },
    })),
  };
}

/** Every site's full record, one file per state, keyed by site id. */
export function detailsByState(sites: readonly DataCenter[]): Map<string, Record<string, DataCenter>> {
  const out = new Map<string, Record<string, DataCenter>>();
  for (const d of sites) {
    const file = out.get(d.state) ?? {};
    file[d.id] = d;
    out.set(d.state, file);
  }
  return out;
}

const oneOf = <T extends string>(values: readonly T[], v: unknown): v is T => (values as readonly unknown[]).includes(v);
const isCoord = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;

/** Reads the pins file, rejecting it whole if any feature is malformed: a half-read file would silently hide sites. */
export function parsePins(json: unknown): SitePin[] {
  const fc = json as Partial<PinsGeoJson> | null;
  if (fc?.type !== "FeatureCollection" || !Array.isArray(fc.features)) throw new Error("pins: not a FeatureCollection");
  return fc.features.map((f, i) => {
    const p = f?.properties as Partial<PinProperties> | undefined;
    const [lon, lat] = (f?.geometry?.type === "Point" ? f.geometry.coordinates : []) as unknown[];
    const reception = p?.reception ?? null;
    const capacityMw = p?.capacityMw ?? null;
    if (
      !p ||
      typeof p.id !== "string" ||
      !p.id ||
      typeof p.name !== "string" ||
      typeof p.operator !== "string" ||
      !oneOf(DATA_CENTER_STATUSES, p.status) ||
      !oneOf(COORDINATE_PRECISIONS, p.precision) ||
      typeof p.state !== "string" ||
      !STATE_CODE.test(p.state) ||
      (reception !== null && !oneOf(RECEPTIONS, reception)) ||
      (capacityMw !== null && (typeof capacityMw !== "number" || !Number.isFinite(capacityMw) || capacityMw < 0)) ||
      !isCoord(lat, 90) ||
      !isCoord(lon, 180)
    ) {
      throw new Error(`pins: feature ${i} is malformed`);
    }
    return {
      id: p.id,
      name: p.name,
      operator: p.operator,
      status: p.status,
      precision: p.precision,
      state: p.state,
      reception,
      capacityMw,
      lat,
      lon,
    };
  });
}

/** The full record for one site from its state's detail file, checked against the pin it was opened from. */
export function parseSiteDetail(json: unknown, pin: SitePin): DataCenter {
  const d = (json as Record<string, Partial<DataCenter>> | null)?.[pin.id];
  if (
    !d ||
    d.id !== pin.id ||
    typeof d.name !== "string" ||
    typeof d.operator !== "string" ||
    typeof d.city !== "string" ||
    typeof d.county !== "string" ||
    typeof d.profileUrl !== "string" ||
    !(d.capacityMw === null || typeof d.capacityMw === "number")
  ) {
    throw new Error(`site detail: no valid record for ${pin.id}`);
  }
  return d as DataCenter;
}

async function getJson(url: string): Promise<unknown> {
  // Default cache (not force-cache): a rejected preview deployment-protection redirect returns HTML and must not be
  // reused as JSON. The ?v= query busts cache after a data refresh. Only OK responses with a JSON content-type parse.
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("json")) throw new Error(`unexpected content-type: ${type || "(none)"}`);
  return res.json();
}

let pinsRequest: Promise<SitePin[]> | null = null;

/** Every site, fetched once per page load. A failed fetch is forgotten so the next call retries. */
export function loadPins(): Promise<SitePin[]> {
  pinsRequest ??= getJson(PINS_URL).then(parsePins);
  pinsRequest.catch(() => (pinsRequest = null));
  return pinsRequest;
}

const stateRequests = new Map<string, Promise<unknown>>();

/** A site's full record. Its state's file is fetched on first use and shared by every site in that state. */
export function loadSiteDetail(pin: SitePin): Promise<DataCenter> {
  let request = stateRequests.get(pin.state);
  if (!request) {
    request = getJson(stateDetailUrl(pin.state));
    request.catch(() => {
      if (stateRequests.get(pin.state) === request) stateRequests.delete(pin.state);
    });
    stateRequests.set(pin.state, request);
  }
  return request.then((json) => parseSiteDetail(json, pin));
}
