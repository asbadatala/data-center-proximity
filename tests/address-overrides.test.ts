import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DataCenter } from "../lib/domain";
import { parsePins } from "../lib/sites";
import { EARTH_RADIUS_MILES, haversineMiles } from "../lib/geo";
import {
  addressPinGaps,
  applyAddressOverrides,
  formatAddressOverrideWarning,
  formatAddressPinGap,
  MAX_ADDRESS_PIN_MI,
  parseAddressOverrides,
  type AddressOverride,
} from "../scripts/lib/address-overrides";

const site = (partial: Pick<DataCenter, "id" | "lat" | "lon" | "precision">): DataCenter => ({
  name: partial.id,
  operator: "Example",
  status: "operational",
  reception: null,
  facilityType: "data_center",
  city: "Southfield",
  county: "Oakland",
  state: "MI",
  capacityMw: null,
  sourceConfidence: "reported",
  sourceCount: 1,
  recordUpdated: "2026-11-01",
  profileUrl: "",
  ...partial,
});

const entry = (lat: number, lon: number, extra: Record<string, unknown> = {}): AddressOverride =>
  ({
    precision: "address",
    lat,
    lon,
    upstreamLat: lat,
    upstreamLon: lon,
    address: "24700 Northwestern Hwy, Southfield, MI 48075",
    sourceType: "operator",
    sourceUrl: "https://www.123.net/data-center-colocation/",
    geocoder: "census",
    verifiedOn: "2026-11-25",
    ...extra,
  }) as AddressOverride;

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

describe("applyAddressOverrides", () => {
  it("moves an approximate site to the address point and leaves the input alone", () => {
    const before = site({ id: "123net-dc1-southfield-mi", lat: 42.47, lon: -83.24, precision: "approximate" });
    const override = entry(42.470952, -83.238704, { upstreamLat: before.lat, upstreamLon: before.lon });
    const { sites, warnings } = applyAddressOverrides([before], { "123net-dc1-southfield-mi": override });

    expect(warnings).toEqual([]);
    expect(sites[0]).toMatchObject({
      id: "123net-dc1-southfield-mi",
      precision: "address",
      lat: 42.470952,
      lon: -83.238704,
      name: "123net-dc1-southfield-mi",
      locationSource: {
        address: override.address,
        sourceType: "operator",
        sourceUrl: override.sourceUrl,
        geocoder: "census",
      },
    });
    expect(sites[0]).not.toBe(before);
    expect(before).toEqual(site({ id: "123net-dc1-southfield-mi", lat: 42.47, lon: -83.24, precision: "approximate" }));
  });

  it("leaves an exact site untouched and warns", () => {
    const exact = site({ id: "kept-exact", lat: 40, lon: -77, precision: "exact" });
    const { sites, warnings } = applyAddressOverrides([exact], { "kept-exact": entry(41, -78, { upstreamLat: 40, upstreamLon: -77 }) });

    expect(warnings).toEqual([{ id: "kept-exact", reason: "exact" }]);
    expect(sites[0]).toBe(exact);
    expect(formatAddressOverrideWarning(warnings[0])).toBe("address override kept-exact: already exact; skipped");
  });

  it("warns on a missing id and still applies the others", () => {
    const kept = site({ id: "kept", lat: 40, lon: -77, precision: "approximate" });
    const { sites, warnings } = applyAddressOverrides([kept], {
      gone: entry(40, -77),
      kept: entry(40.001, -77.001, { upstreamLat: 40, upstreamLon: -77 }),
    });

    expect(warnings).toEqual([{ id: "gone", reason: "missing" }]);
    expect(sites.map((s) => [s.id, s.precision, s.lat])).toEqual([["kept", "address", 40.001]]);
    expect(formatAddressOverrideWarning(warnings[0])).toBe("address override gone: site is not in the registry; skipped");
  });

  it("is a no-op the second time, including when the address point is far from the old pin", () => {
    const before = site({ id: "far", lat: 40, lon: -77, precision: "approximate" });
    const overrides = { far: entry(41, -77, { upstreamLat: 40, upstreamLon: -77 }) };
    const once = applyAddressOverrides([before], overrides);
    const twice = applyAddressOverrides(once.sites, overrides);

    expect(once.warnings).toEqual([]);
    expect(twice.warnings).toEqual([]);
    expect(twice.sites).toEqual(once.sites);
  });

  it("keeps the upstream point when it has moved more than 100 m", () => {
    const moved = site({ id: "moved", lat: 41, lon: -77, precision: "approximate" });
    const { sites, warnings } = applyAddressOverrides([moved], { moved: entry(40.5, -77, { upstreamLat: 40, upstreamLon: -77 }) });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ id: "moved", reason: "moved" });
    if (warnings[0].reason === "moved") expect(warnings[0].meters).toBeGreaterThan(100_000);
    expect(sites[0]).toBe(moved);
    expect(formatAddressOverrideWarning(warnings[0])).toMatch(
      /^address override moved: coordinates moved \d+ m from the verified pin; keeping upstream precision$/,
    );
  });
});

describe("addressPinGaps", () => {
  const placed = entry(40, -77);
  const withAddress = (milesNorth: number): DataCenter => ({
    ...site({
      id: "placed",
      lat: placed.lat + (milesNorth / EARTH_RADIUS_MILES) * (180 / Math.PI),
      lon: placed.lon,
      precision: "address",
    }),
    locationSource: {
      address: placed.address,
      sourceType: placed.sourceType,
      sourceUrl: placed.sourceUrl,
      geocoder: "census",
    },
  });

  it("accepts a pin on the Census point and rejects one more than a mile away", () => {
    expect(addressPinGaps([withAddress(0)], { placed })).toEqual([]);
    expect(addressPinGaps([withAddress(1)], { placed })).toEqual([]);
    const far = addressPinGaps([withAddress(1.2)], { placed });
    expect(far).toHaveLength(1);
    expect(far[0].id).toBe("placed");
    expect(far[0].miles).toBeGreaterThan(MAX_ADDRESS_PIN_MI);
    expect(formatAddressPinGap(far[0])).toBe("address pin placed: pin is 1.20 mi from the Census point for its address");
  });

  it("rejects an address that is not the stored Census placement", () => {
    const shown = withAddress(0);
    const gaps = addressPinGaps([shown], {});
    expect(gaps).toEqual([{ id: "placed", miles: null }]);
    expect(formatAddressPinGap(gaps[0])).toBe("address pin placed: shows an address that is not its Census placement");
    expect(addressPinGaps([site({ id: "plain", lat: 1, lon: 2, precision: "approximate" })], {})).toEqual([]);
  });
});

describe("parseAddressOverrides", () => {
  it("reads one census address placement", () => {
    expect(parseAddressOverrides({ "site-a": entry(39.1, -77.2) })).toEqual({ "site-a": entry(39.1, -77.2) });
  });

  it("rejects unknown keys, a bad URL or source type, a non-census geocoder, and out-of-range coordinates", () => {
    expect(() => parseAddressOverrides({ "site-a": { ...entry(1, 2), quote: "no" } })).toThrow(/unexpected field/);
    expect(() => parseAddressOverrides({ "site-a": { ...entry(1, 2), sourceUrl: "javascript:alert(1)" } })).toThrow(/sourceUrl/);
    expect(() => parseAddressOverrides({ "site-a": { ...entry(1, 2), sourceType: "news" } })).toThrow(/sourceType/);
    expect(() => parseAddressOverrides({ "site-a": { ...entry(1, 2), geocoder: "photon" } })).toThrow(/geocoder/);
    expect(() => parseAddressOverrides({ "site-a": { ...entry(91, 2) } })).toThrow(/lat/);
    expect(() => parseAddressOverrides({ "site-a": { ...entry(1, 2), upstreamLon: 200 } })).toThrow(/upstreamLon/);
    expect(() => parseAddressOverrides([])).toThrow(/not an object/);
  });
});

describe("committed address overrides", () => {
  const overrides = JSON.parse(readFileSync("data/address-overrides.json", "utf8")) as Record<string, AddressOverride>;
  const centers = JSON.parse(readFileSync("data/data-centers.json", "utf8")) as DataCenter[];
  const byId = new Map(centers.map((d) => [d.id, d]));
  const pins = JSON.parse(readFileSync("public/data/sites.geojson", "utf8")) as {
    features: { properties: Record<string, unknown>; geometry: { coordinates: [number, number] } }[];
  };

  it("gives every non-exact override address precision, and the pins and detail files agree", () => {
    const pinById = new Map(parsePins(pins).map((p) => [p.id, p]));
    const rawById = new Map(pins.features.map((f) => [String(f.properties.id), f]));
    const details = new Map<string, Record<string, DataCenter>>();
    for (const [id, override] of Object.entries(overrides)) {
      const site = byId.get(id);
      expect(site, id).toBeTruthy();
      if (!site) continue;
      if (!details.has(site.state)) {
        details.set(site.state, JSON.parse(readFileSync(`public/data/sites/${site.state}.json`, "utf8")));
      }
      expect(details.get(site.state)![id]).toEqual(site);
      const pin = pinById.get(id)!;
      const raw = rawById.get(id)!;
      expect(pin.precision).toBe(site.precision);
      expect(pin.lat).toBe(round5(site.lat));
      expect(pin.lon).toBe(round5(site.lon));
      expect(raw.properties).not.toHaveProperty("locationSource");
      if (site.precision === "exact") {
        expect(site.locationSource).toBeUndefined();
        continue;
      }
      expect(site.precision).toBe("address");
      expect(site.lat).toBe(override.lat);
      expect(site.lon).toBe(override.lon);
      expect(site.locationSource).toEqual({
        address: override.address,
        sourceType: override.sourceType,
        sourceUrl: override.sourceUrl,
        geocoder: "census",
      });
    }
  });

  it("parses the committed file", () => {
    expect(Object.keys(parseAddressOverrides(overrides))).toHaveLength(526);
  });

  it("keeps every displayed address within a mile of its Census point", () => {
    const gaps = addressPinGaps(centers, overrides);
    expect(gaps).toEqual([]);
    for (const center of centers) {
      const address = center.locationSource?.address;
      if (!address) continue;
      const override = overrides[center.id];
      expect(haversineMiles(center.lat, center.lon, override.lat, override.lon), center.id).toBeLessThanOrEqual(1);
    }
  });

  it("counts address placements in the manifest", () => {
    const manifest = JSON.parse(readFileSync("data/manifest.json", "utf8")) as {
      dataCenters: { byPrecision: Record<string, number> };
    };
    const sites = JSON.parse(readFileSync("data/data-centers.json", "utf8")) as { precision: string }[];
    const counted = Object.fromEntries(
      ["exact", "address", "approximate", "representative_multi_site"].map((p) => [p, sites.filter((d) => d.precision === p).length]),
    );
    expect(manifest.dataCenters.byPrecision).toEqual(counted);
    // Every override placement is still in the file, alongside the merged street-address pins.
    expect(counted.address).toBeGreaterThanOrEqual(455);
  });
});
