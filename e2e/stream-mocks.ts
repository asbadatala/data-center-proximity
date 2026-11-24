import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { assessmentFromMapService, toImpairedStreams, type Waterbody } from "@/lib/attains";
import type { StreamProperties } from "@/lib/environment";
import type { StreamAssessments } from "@/lib/stream-assessments";

// Everything here is recorded from EPA (see tests/fixtures/attains-map and attains-rest), so no test reaches EPA.
const fixture = (...parts: string[]) => readFileSync(path.join(__dirname, "..", "tests", "fixtures", ...parts), "utf8");

export type Stream = GeoJSON.Feature<GeoJSON.MultiLineString, StreamProperties>;
const tile = (name: string) => toImpairedStreams(JSON.parse(fixture("attains-map", name)));

// z12 tiles with recorded streams: Houston, Atlanta, and Virginia's South Fork Broad Run.
const TILES: Record<string, string> = {
  "962/1693": "tile-tx-houston.json",
  "1087/1639": "tile-ga-atlanta.json",
  "1165/1566": "tile-va-sfbr.json",
};
export const TEXAS = tile("tile-tx-houston.json").features;
export const GEORGIA = tile("tile-ga-atlanta.json").features;
export const VIRGINIA = tile("tile-va-sfbr.json").features;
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
    const name = TILES[requests.at(-1)!];
    return route.fulfill({ json: name ? tile(name) : { type: "FeatureCollection", features: [] } });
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
