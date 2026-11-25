import { describe, expect, it } from "vitest";
import type { DataCenter } from "../lib/domain";
import {
  applyPrecisionOverrides,
  formatPrecisionOverrideWarning,
  parsePrecisionOverrides,
  pinMoveMeters,
  type PrecisionOverride,
} from "../scripts/lib/precision-overrides";

const site = (partial: Pick<DataCenter, "id" | "lat" | "lon" | "precision">): DataCenter => ({
  name: partial.id,
  operator: "Example",
  status: "operational",
  reception: null,
  facilityType: "data_center",
  city: "Ashburn",
  county: "Loudoun",
  state: "VA",
  capacityMw: null,
  sourceConfidence: "reported",
  sourceCount: 1,
  recordUpdated: "2026-11-01",
  profileUrl: "",
  ...partial,
});

const verified = (lat: number, lon: number, extra: Record<string, unknown> = {}): PrecisionOverride =>
  ({
    precision: "exact",
    verifiedVia: "pin verified within 500 m of building, Nov 2026",
    verifiedOn: "2026-11-25",
    lat,
    lon,
    ...extra,
  }) as PrecisionOverride;

describe("applyPrecisionOverrides", () => {
  it("sets precision to exact and leaves the coordinates unchanged", () => {
    const before = site({ id: "coresite-la1", lat: 34.0478871, lon: -118.2555541, precision: "approximate" });
    const { sites, warnings } = applyPrecisionOverrides([before], { "coresite-la1": verified(before.lat, before.lon) });

    expect(warnings).toEqual([]);
    expect(sites[0]).toMatchObject({ id: "coresite-la1", precision: "exact", lat: 34.0478871, lon: -118.2555541, name: "coresite-la1" });
    expect(sites[0]).not.toBe(before);
    expect(before.precision).toBe("approximate");
  });

  it("skips a missing id with a warning and still applies the others", () => {
    const kept = site({ id: "kept", lat: 40, lon: -77, precision: "approximate" });
    const { sites, warnings } = applyPrecisionOverrides([kept], {
      gone: verified(40, -77),
      kept: verified(40, -77),
    });

    expect(warnings).toEqual([{ id: "gone", reason: "missing" }]);
    expect(sites.map((s) => [s.id, s.precision])).toEqual([["kept", "exact"]]);
    expect(formatPrecisionOverrideWarning(warnings[0])).toBe("precision override gone: site is not in the registry; skipped");
  });

  it("keeps the upstream precision when the pin has moved more than 100 m", () => {
    const moved = site({ id: "moved", lat: 40, lon: -77, precision: "approximate" });
    const { sites, warnings } = applyPrecisionOverrides([moved], { moved: verified(41, -77) });

    expect(warnings).toHaveLength(1);
    expect(warnings[0].reason).toBe("moved");
    expect(warnings[0]).toMatchObject({ id: "moved" });
    if (warnings[0].reason === "moved") expect(warnings[0].meters).toBeGreaterThan(100_000);
    expect(sites[0]).toEqual(moved);
    expect(formatPrecisionOverrideWarning(warnings[0])).toMatch(
      /^precision override moved: coordinates moved \d+ m from the verified pin; keeping upstream precision$/,
    );
  });

  it("still applies when the upstream pin is within 100 m, and does not copy the verified point onto the site", () => {
    const before = site({ id: "near", lat: 39, lon: -77, precision: "address" });
    const shift = 50 / 111_320;
    const { sites, warnings } = applyPrecisionOverrides([before], { near: verified(before.lat + shift, before.lon) });

    expect(pinMoveMeters(before.lat, before.lon, before.lat + shift, before.lon)).toBeLessThan(100);
    expect(warnings).toEqual([]);
    expect(sites[0].precision).toBe("exact");
    expect(sites[0].lat).toBe(before.lat);
    expect(sites[0].lon).toBe(before.lon);
  });
});

describe("parsePrecisionOverrides", () => {
  it("reads a verified exact pin", () => {
    expect(parsePrecisionOverrides({ "site-a": verified(39.1, -77.2) })).toEqual({
      "site-a": verified(39.1, -77.2),
    });
  });

  it("rejects an outside attribute, a non-exact label, and a bad date", () => {
    expect(() => parsePrecisionOverrides({ "site-a": { ...verified(1, 2), osmLat: 1 } })).toThrow(/unexpected field/);
    expect(() => parsePrecisionOverrides({ "site-a": { ...verified(1, 2), precision: "approximate" } })).toThrow(/precision must be "exact"/);
    expect(() => parsePrecisionOverrides({ "site-a": { ...verified(1, 2), verifiedOn: "2026-02-31" } })).toThrow(/verifiedOn/);
    expect(() => parsePrecisionOverrides([])).toThrow(/not an object/);
  });
});
