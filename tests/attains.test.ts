import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COVERAGE_BOUNDS } from "../lib/domain";
import {
  ATTAINS_LAYERS,
  attainsQueryUrl,
  dedupeStreamFeatures,
  fetchImpairedCount,
  fetchStreamTile,
  impairedCountUrl,
  StreamMerge,
  toImpairedShapes,
  toImpairedStreams,
  toImpairedWaters,
} from "../lib/attains";

// Features from EPA's ATTAINS map service: Dutchman Creek and Milltown Creek, each returned five times.
const body = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-lines.json"), "utf8"));

describe("toImpairedStreams", () => {
  const streams = toImpairedStreams(body);

  it("keeps one feature per assessment unit, with each repeated path once", () => {
    expect(body.features).toHaveLength(10);
    expect(streams.features.map((f) => [f.properties.id, f.geometry.coordinates.length])).toEqual([
      ["VAN-A01R_DUT01A06", 1],
      ["VAN-A02R_MIH01A06", 1],
    ]);
    expect(streams.features[0].geometry.coordinates[0]).toEqual(body.features[0].geometry.paths[0]);
  });

  it("lists only the cause groups EPA marks as a cause", () => {
    expect(streams.features[0].properties).toEqual({
      id: "VAN-A01R_DUT01A06",
      name: "Dutchman Creek",
      org: "21VASWCB",
      category: "5",
      // Pathogens are "Insufficient Information" here, and oxygen "Meeting Criteria".
      causes: "impaired aquatic life, cause unknown",
      cycle: 2024,
    });
    expect(streams.features[1].properties.causes).toBe("impaired aquatic life, cause unknown, bacteria (pathogens)");
  });

  it("refuses a truncated response", () => {
    expect(() => toImpairedStreams({ ...body, exceededTransferLimit: true })).toThrow("more features than one query returns");
  });
});

describe("repeated segments", () => {
  // Recorded 2026-11-24: Atlanta's Proctor Creek and Woodall Creek each come back twice, a few hundred meters apart.
  const atlanta = toImpairedStreams(JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-map", "tile-ga-atlanta.json"), "utf8")));

  it("keeps the longer drawing of a segment EPA published twice", () => {
    const proctor = atlanta.features.find((f) => f.properties.id === "GAR031300020103")!;
    const woodall = atlanta.features.find((f) => f.properties.id === "GAR031300011209")!;
    expect(atlanta.features.filter((f) => f.properties.id === proctor.properties.id)).toHaveLength(1);
    expect(proctor.geometry.coordinates).toHaveLength(1);
    expect(proctor.geometry.coordinates[0]).toHaveLength(79);
    expect(woodall.geometry.coordinates[0]).toHaveLength(22);
  });

  it("collapses the same stream when two tiles both return it whole", () => {
    const [one] = atlanta.features;
    const copy = { ...one, geometry: { type: "MultiLineString" as const, coordinates: one.geometry.coordinates.map((p) => p.map((c) => [...c])) } };
    expect(dedupeStreamFeatures([one, copy])).toHaveLength(1);
  });
});

describe("StreamMerge", () => {
  const read = (name: string) => toImpairedStreams(JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-map", name), "utf8"))).features;
  const shape = (features: ReturnType<typeof read>) =>
    features.map((f) => `${f.properties.id}:${f.geometry.coordinates.map((p) => p.length).sort((a, b) => b - a)}`).sort();
  const copy = (features: ReturnType<typeof read>) => structuredClone(features);

  it("gives what deduplicating every tile at once gives, when tiles arrive one by one and repeat streams", () => {
    const tiles = [read("tile-va-sfbr.json"), read("tile-ga-atlanta.json"), read("tile-va-sfbr.json"), read("tile-tx-houston.json")];
    const merge = new StreamMerge();
    for (const tile of tiles) merge.add(copy(tile));
    expect(shape(merge.features)).toEqual(shape(dedupeStreamFeatures(tiles.flatMap(copy))));
  });

  it("collapses a near-copy of a stream from a second tile", () => {
    const [one] = read("tile-ga-atlanta.json");
    const shifted = { ...one, geometry: { type: "MultiLineString" as const, coordinates: one.geometry.coordinates.map((p) => p.map(([x, y]) => [x + 0.0001, y])) } };
    const merge = new StreamMerge();
    merge.add([one]);
    merge.add([shifted]);
    expect(merge.get(one.properties.id)!.geometry.coordinates).toHaveLength(1);
  });

  it("keeps the same list until something new arrives", () => {
    const merge = new StreamMerge();
    const tile = read("tile-ga-atlanta.json");
    merge.add(tile);
    const first = merge.features;
    merge.add(copy(tile));
    expect(merge.features).toBe(first);
  });
});

describe("attainsQueryUrl", () => {
  it("asks for Virginia's Category 4 and 5 waters in the area, simplified", () => {
    const params = new URL(attainsQueryUrl(COVERAGE_BOUNDS, { state: "VA" })).searchParams;
    expect(params.get("where")).toBe("state = 'VA' AND (ircategory LIKE '4%' OR ircategory LIKE '5%')");
    expect(params.get("geometry")).toBe("-77.96,38.47,-77.04,39.33");
    expect(params.get("maxAllowableOffset")).toBe("0.0005");
  });
});

describe("impaired water count", () => {
  const ids = (...list: string[]) => ({ features: list.map((id) => ({ attributes: { assessmentunitidentifier: id } })) });
  /** Lines hold 100 units; areas A, B, C and point C, D; A and D are also lines. */
  const epa = (async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    // The overlap lookup is POSTed, so a long id list stays out of the URL.
    const where = (init?.body instanceof URLSearchParams ? init.body : u.searchParams).get("where") ?? "";
    if (where.includes(" IN (")) expect(init?.method).toBe("POST");
    if (u.pathname.endsWith("/2/query")) return new Response(JSON.stringify(ids("A", "B", "C")));
    if (u.pathname.endsWith("/0/query")) return new Response(JSON.stringify(ids("C", "D")));
    if (where.includes(" IN (")) return new Response(JSON.stringify({ count: ["'A'", "'D'"].filter((id) => where.includes(id)).length }));
    return new Response(JSON.stringify({ count: 100 }));
  }) as unknown as typeof fetch;

  it("counts distinct impaired units in the line layer with its own filter", () => {
    const url = new URL(impairedCountUrl());
    expect(url.searchParams.get("where")).toBe("(ircategory LIKE '4%' OR ircategory LIKE '5%')");
    expect(url.searchParams.get("returnDistinctValues")).toBe("true");
    expect(url.searchParams.get("returnCountOnly")).toBe("true");
    expect(url.searchParams.get("outFields")).toBe("assessmentunitidentifier");
  });

  it("adds the area and point units once each, without the ones the line layer already counts", async () => {
    // 100 lines + {A, B, C, D} - {A, D} already lines.
    expect(await fetchImpairedCount(epa)).toBe(102);
  });

  it("rejects an answer without a number", async () => {
    const bad = (async () => new Response(JSON.stringify({ error: { code: 400 } }))) as unknown as typeof fetch;
    await expect(fetchImpairedCount(bad)).rejects.toThrow();
  });
});

describe("impaired lakes, bays and monitoring points", () => {
  const recorded = (name: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-map", name), "utf8"));
  // Recorded 2026-11-29. Florida reports impaired water only as areas, and South Carolina only as points.
  const miami = recorded("tile-fl-miami-areas.json");
  const greenville = recorded("tile-sc-greenville-points.json");

  it("turns Florida's areas into one polygon feature per unit, with its causes", () => {
    const areas = toImpairedShapes(miami, "areas");
    expect(areas.map((f) => f.properties.id)).toEqual(["FL3226H3", "FL3286C", "FL3288", "FL3288A", "FL3288B", "FL3291"]);
    expect(areas.every((f) => f.geometry.type === "MultiPolygon")).toBe(true);
    expect(areas[0].properties).toEqual({ id: "FL3226H3", name: "PORT OF MIAMI", org: "21FL303D", category: "4A", causes: "mercury", cycle: 2024 });
  });

  it("turns South Carolina's stations into point features", () => {
    const points = toImpairedShapes(greenville, "points");
    expect(points).toHaveLength(6);
    expect(points[0].geometry.type).toBe("MultiPoint");
    expect(points[0].properties).toMatchObject({ id: "SCRS-14189", org: "21SC60WQ", causes: "bacteria (pathogens)" });
  });

  it("keeps one copy of a piece EPA repeats", () => {
    const twice = { ...miami, features: [...miami.features, miami.features[0]] };
    const [port] = toImpairedShapes(twice, "areas");
    expect(port.geometry.coordinates).toHaveLength(toImpairedShapes(miami, "areas")[0].geometry.coordinates.length);
  });

  it("refuses a truncated area or point response", () => {
    expect(() => toImpairedShapes({ ...miami, exceededTransferLimit: true }, "areas")).toThrow("more features than one query returns");
  });

  it("puts lines, areas and points in one tile", () => {
    const empty = { features: [] };
    const tile = toImpairedWaters({ lines: body, areas: miami, points: greenville });
    expect(tile.features.map((f) => f.geometry.type)).toEqual([
      ...Array(2).fill("MultiLineString"),
      ...Array(6).fill("MultiPolygon"),
      ...Array(6).fill("MultiPoint"),
    ]);
    expect(toImpairedWaters({ lines: empty, areas: empty, points: empty }).features).toEqual([]);
  });

  it("asks all three layers for a tile, and fails the tile when one of them fails", async () => {
    const seen: string[] = [];
    const serve = (failing?: string) =>
      (async (url: string) => {
        seen.push(url);
        if (failing && url.startsWith(failing)) return new Response("down", { status: 503 });
        if (url.startsWith(ATTAINS_LAYERS.areas)) return new Response(JSON.stringify(miami));
        if (url.startsWith(ATTAINS_LAYERS.points)) return new Response(JSON.stringify(greenville));
        return new Response(JSON.stringify(body));
      }) as unknown as typeof fetch;
    const tile = await fetchStreamTile(1135, 1744, serve());
    expect(tile.features).toHaveLength(14);
    expect(seen.map((u) => u.split("/query")[0]).sort()).toEqual(Object.values(ATTAINS_LAYERS).sort());
    await expect(fetchStreamTile(1135, 1744, serve(ATTAINS_LAYERS.points))).rejects.toThrow();
  });
});
