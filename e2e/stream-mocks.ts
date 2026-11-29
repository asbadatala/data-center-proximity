import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { assessmentFromMapService, toImpairedShapes, toImpairedStreams, type WaterFeature, type Waterbody } from "@/lib/attains";
import type { StreamProperties } from "@/lib/environment";
import type { StreamAssessments } from "@/lib/stream-assessments";

// Everything here is recorded from EPA (see tests/fixtures/attains-map and attains-rest), so no test reaches EPA.
const fixture = (...parts: string[]) => readFileSync(path.join(__dirname, "..", "tests", "fixtures", ...parts), "utf8");

export type Stream = GeoJSON.Feature<GeoJSON.MultiLineString, StreamProperties>;
const tile = (name: string) => toImpairedStreams(JSON.parse(fixture("attains-map", name)));

const shapes = (name: string, kind: "areas" | "points") => toImpairedShapes(JSON.parse(fixture("attains-map", name)), kind);

// z12 tiles with recorded waters: Houston, Atlanta and Virginia's South Fork Broad Run (lines), Miami (areas only)
// and Greenville, South Carolina (points only).
const TILES: Record<string, () => { type: "FeatureCollection"; features: WaterFeature[] }> = {
  "962/1693": () => tile("tile-tx-houston.json"),
  "1087/1639": () => tile("tile-ga-atlanta.json"),
  "1165/1566": () => tile("tile-va-sfbr.json"),
  "1135/1744": () => ({ type: "FeatureCollection", features: shapes("tile-fl-miami-areas.json", "areas") }),
  "1110/1624": () => ({ type: "FeatureCollection", features: shapes("tile-sc-greenville-points.json", "points") }),
};
export const TEXAS = tile("tile-tx-houston.json").features;
export const GEORGIA = tile("tile-ga-atlanta.json").features;
export const VIRGINIA = tile("tile-va-sfbr.json").features;
export const MIAMI_AREAS = shapes("tile-fl-miami-areas.json", "areas");
export const GREENVILLE_POINTS = shapes("tile-sc-greenville-points.json", "points");
export const find = (streams: Stream[], id: string) => streams.find((f) => f.properties.id === id)!;

const SAMPLE = JSON.parse(fixture("attains-rest", "stream-assessments-sample.json")) as StreamAssessments;

/** What /api/waterbody says per unit: the ATTAINS API's newest and approved cycles, or only the map service's, or nothing. */
export const waterbody = {
  rest: (id: string): Waterbody => ({ status: "ok", source: "rest", asOf: SAMPLE.asOf, org: SAMPLE.org, assessment: SAMPLE.units[id] }),
  mapService: (): Waterbody => ({
    status: "ok",
    source: "map-service",
    asOf: SAMPLE.asOf,
    org: "TCEQMAIN",
    assessment: { latest: assessmentFromMapService(JSON.parse(fixture("attains-map", "unit-tx-1013c.json")))! },
  }),
  unavailable: (): Waterbody => ({ status: "unavailable" }),
};

type Mocks = {
  /** Answers /api/waterbody; the default is the ATTAINS API's answer for each recorded unit. */
  waterbody?: (id: string) => Waterbody;
  /** Fails /api/streams while this returns true. */
  streamsDown?: () => boolean;
};

/** Serves the recorded tiles and assessments in place of /api/streams and /api/waterbody, and returns the streams requests made. */
export async function mockStreamApi(page: Page, { waterbody: answer = waterbody.rest, streamsDown = () => false }: Mocks = {}) {
  const requests: string[] = [];
  await page.route("**/api/streams?*", (route) => {
    const { searchParams } = new URL(route.request().url());
    requests.push(`${searchParams.get("x")}/${searchParams.get("y")}`);
    if (streamsDown()) return route.fulfill({ status: 502, json: { status: "unavailable" } });
    const recorded = TILES[requests.at(-1)!];
    return route.fulfill({ json: recorded ? recorded() : { type: "FeatureCollection", features: [] } });
  });
  await page.route("**/api/waterbody?*", (route) => {
    const id = new URL(route.request().url()).searchParams.get("id")!;
    return route.fulfill({ json: answer(id) });
  });
  return requests;
}

type MapLike = {
  getLayer: (id: string) => unknown;
  jumpTo: (o: object) => void;
  project: (p: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (p: [number, number], o: object) => unknown[];
};
export type MapContainer = HTMLElement & { maplibreMap?: MapLike };
export const MAP = '[aria-label="Map of data centers"]';

/** Centers the map on the stream at street level. Returns where to tap it. */
export async function showStream(page: Page, stream: Stream) {
  const line = stream.geometry.coordinates[0];
  const [lon, lat] = line[Math.floor(line.length / 2)];
  await expect.poll(() => page.evaluate((sel) => Boolean(document.querySelector<MapContainer>(sel)?.maplibreMap), MAP)).toBe(true);
  const point = await page.evaluate(
    ({ sel, lon, lat }) => {
      const el = document.querySelector<MapContainer>(sel)!;
      el.maplibreMap!.jumpTo({ center: [lon, lat], zoom: 14 });
      const box = el.getBoundingClientRect();
      const p = el.maplibreMap!.project([lon, lat]);
      return { x: box.left + p.x, y: box.top + p.y, local: [p.x, p.y] as [number, number] };
    },
    { sel: MAP, lon, lat },
  );
  await expect
    .poll(() =>
      page.evaluate(
        ({ sel, local }) => document.querySelector<MapContainer>(sel)!.maplibreMap!.queryRenderedFeatures(local, { layers: ["streams"] }).length,
        { sel: MAP, local: point.local },
      ),
    )
    .toBeGreaterThan(0);
  return point;
}

export async function tapStream(page: Page, stream: Stream) {
  const { x, y } = await showStream(page, stream);
  await page.mouse.click(x, y);
}

/** Centers the map on [lon, lat] at street level, waits for `layer` to draw there, and taps it. */
export async function tapWaterAt(page: Page, [lon, lat]: number[], layer: string) {
  await expect.poll(() => page.evaluate((sel) => Boolean(document.querySelector<MapContainer>(sel)?.maplibreMap), MAP)).toBe(true);
  const point = await page.evaluate(
    ({ sel, lon, lat }) => {
      const el = document.querySelector<MapContainer>(sel)!;
      el.maplibreMap!.jumpTo({ center: [lon, lat], zoom: 14 });
      const box = el.getBoundingClientRect();
      const p = el.maplibreMap!.project([lon, lat]);
      return { x: box.left + p.x, y: box.top + p.y, local: [p.x, p.y] as [number, number] };
    },
    { sel: MAP, lon, lat },
  );
  await expect
    .poll(() =>
      page.evaluate(
        ({ sel, local, layer }) => document.querySelector<MapContainer>(sel)!.maplibreMap!.queryRenderedFeatures(local, { layers: [layer] }).length,
        { sel: MAP, local: point.local, layer },
      ),
    )
    .toBeGreaterThan(0);
  await page.mouse.click(point.x, point.y);
}
