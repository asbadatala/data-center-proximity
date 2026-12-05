import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import dataCenters from "../data/data-centers.json";
import type { DataCenter, SitePin } from "../lib/domain";
import { REGISTRY_DATA_VERSION } from "../lib/dataset-version";
import { detailsByState, parsePins, parseSiteDetail, pinsGeoJson, PINS_URL, stateDetailUrl } from "../lib/sites";

const dcs = dataCenters as DataCenter[];
const committedPins = () => JSON.parse(readFileSync("public/data/sites.geojson", "utf8"));
const detailFile = (state: string) => JSON.parse(readFileSync(`public/data/sites/${state}.json`, "utf8"));

describe("static data URLs", () => {
  it("version pins and state files so a refresh busts browser cache", () => {
    expect(PINS_URL).toBe(`/data/sites.geojson?v=${encodeURIComponent(REGISTRY_DATA_VERSION)}`);
    expect(stateDetailUrl("VA")).toBe(`/data/sites/VA.json?v=${encodeURIComponent(REGISTRY_DATA_VERSION)}`);
  });
});

describe("the committed national registry", () => {
  it("covers the country, not one region", () => {
    expect(dcs.length).toBeGreaterThan(2000);
    expect(new Set(dcs.map((d) => d.state)).size).toBeGreaterThanOrEqual(50);
  });

  // About 3,400 sites after the Data Centers Near Me merge, up from 2,535.
  it("ships pins small enough to load on a phone, about 160 KB compressed", () => {
    const raw = readFileSync("public/data/sites.geojson");
    expect(gzipSync(raw, { level: 9 }).length).toBeLessThan(180_000);
  });

  it("pins every site, and each opens to the record it came from", () => {
    const pins = parsePins(committedPins());
    expect(pins.map((p) => p.id)).toEqual(dcs.map((d) => d.id));
    const byId = new Map(dcs.map((d) => [d.id, d]));
    const files = new Map<string, unknown>();
    for (const pin of pins) {
      if (!files.has(pin.state)) files.set(pin.state, detailFile(pin.state));
      expect(parseSiteDetail(files.get(pin.state), pin)).toEqual(byId.get(pin.id));
    }
  });
});

describe("pinsGeoJson", () => {
  it("keeps only what the map needs, rounded to about a metre", () => {
    const bare = dcs.find((d) => d.reception === null && d.capacityMw === null)!;
    const [f] = pinsGeoJson([{ ...bare, lat: 32.123456789, lon: -99.987654321 }]).features;
    expect(f.geometry.coordinates).toEqual([-99.98765, 32.12346]);
    expect(Object.keys(f.properties).sort()).toEqual(["id", "name", "operator", "precision", "state", "status"]);
  });

  it("keeps capacity when the registry states one", () => {
    const stated = dcs.find((d) => d.capacityMw !== null)!;
    const [f] = pinsGeoJson([stated]).features;
    expect(f.properties.operator).toBe(stated.operator);
    expect(f.properties.capacityMw).toBe(stated.capacityMw);
  });

  it("round-trips through parsePins", () => {
    const sites = dcs.slice(0, 50);
    expect(parsePins(pinsGeoJson(sites))).toEqual(
      sites.map(({ id, name, operator, status, precision, state, reception, capacityMw, lat, lon }) => ({
        id,
        name,
        operator,
        status,
        precision,
        state,
        reception,
        capacityMw,
        lat: Math.round(lat * 1e5) / 1e5,
        lon: Math.round(lon * 1e5) / 1e5,
      })),
    );
  });
});

describe("parsePins", () => {
  const valid = () => pinsGeoJson(dcs.slice(0, 3));

  it("rejects anything that isn't a pins collection", () => {
    expect(() => parsePins(null)).toThrow(/not a FeatureCollection/);
    expect(() => parsePins({ type: "Feature" })).toThrow(/not a FeatureCollection/);
  });

  it.each([
    ["an unknown status", (p: Record<string, unknown>) => (p.status = "rumored")],
    ["an unknown precision", (p: Record<string, unknown>) => (p.precision = "zip")],
    ["a state that isn't a code", (p: Record<string, unknown>) => (p.state = "../secrets")],
    ["an empty id", (p: Record<string, unknown>) => (p.id = "")],
    ["a missing operator", (p: Record<string, unknown>) => delete p.operator],
    ["a capacity that isn't a number", (p: Record<string, unknown>) => (p.capacityMw = "big")],
    ["an unknown reception", (p: Record<string, unknown>) => (p.reception = "lukewarm")],
  ])("rejects the whole file for one pin with %s", (_, damage) => {
    const fc = valid();
    damage(fc.features[1].properties as Record<string, unknown>);
    expect(() => parsePins(fc)).toThrow(/feature 1 is malformed/);
  });

  it("rejects impossible coordinates", () => {
    const fc = valid();
    fc.features[2].geometry.coordinates = [-99, 91];
    expect(() => parsePins(fc)).toThrow(/feature 2 is malformed/);
  });
});

describe("parseSiteDetail", () => {
  const [pin] = parsePins(pinsGeoJson(dcs.slice(0, 1))) as [SitePin];
  const file = () => detailsByState(dcs).get(pin.state)!;

  it("returns the record for the pin", () => {
    expect(parseSiteDetail(file(), pin).id).toBe(pin.id);
  });

  it("rejects a file without the pin's site, or with a malformed record", () => {
    expect(() => parseSiteDetail({}, pin)).toThrow(/no valid record/);
    expect(() => parseSiteDetail({ [pin.id]: { ...file()[pin.id], id: "someone-else" } }, pin)).toThrow(/no valid record/);
    expect(() => parseSiteDetail({ [pin.id]: { ...file()[pin.id], capacityMw: "big" } }, pin)).toThrow(/no valid record/);
  });
});

describe("detailsByState", () => {
  it("files every site under its own state exactly once", () => {
    const byState = detailsByState(dcs);
    let total = 0;
    for (const [state, sites] of byState) {
      for (const d of Object.values(sites)) expect(d.state).toBe(state);
      total += Object.keys(sites).length;
    }
    expect(total).toBe(dcs.length);
  });
});

describe("loadSiteDetail", () => {
  const mustang = dcs.find((d) => d.id === "beale-project-mustang-claremore-ok")!;
  const pin = parsePins(pinsGeoJson([mustang]))[0];

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("does not reuse a failed state file, so the next open tries again", async () => {
    vi.resetModules();
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) return { ok: false, status: 302 };
        return {
          ok: true,
          status: 200,
          headers: { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) },
          json: async () => ({ [mustang.id]: mustang }),
        };
      }),
    );
    const { loadSiteDetail } = await import("../lib/sites");
    await expect(loadSiteDetail(pin)).rejects.toThrow(/HTTP 302/);
    await expect(loadSiteDetail(pin)).resolves.toMatchObject({ id: mustang.id, operator: "Beale Infrastructure" });
    expect(calls).toBe(2);
  });
});
