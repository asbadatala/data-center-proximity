import { describe, expect, it } from "vitest";
import parcels from "../public/data/parcels.json";
import type { ParcelPoint } from "../lib/domain";
import { LOCATION_LABEL, locationBlocker, locationErrorMessage, locationResult } from "../lib/locate";

const homes = parcels.points as ParcelPoint[];
const LEESBURG = [39.1135, -77.564] as const;
const WASHINGTON_DC = [38.9072, -77.0369] as const;

describe("locationResult", () => {
  it("labels the point as the user's location and keeps the coordinates", () => {
    expect(locationResult(...LEESBURG, homes)).toEqual({
      status: "ok",
      address: LOCATION_LABEL,
      lat: LEESBURG[0],
      lon: LEESBURG[1],
      countyFips: null,
      countyName: null,
      inCoverage: true,
    });
  });

  it.each([
    ["Purcellville", 39.1368, -77.7147],
    ["Nokesville", 38.698, -77.58],
    ["Great Falls", 39.0, -77.29],
    ["Manassas", 38.7509, -77.4753],
  ])("counts %s as covered", (_, lat, lon) => {
    expect(locationResult(lat, lon, homes)).toMatchObject({ inCoverage: true });
  });

  it.each([
    ["Washington, DC", ...WASHINGTON_DC],
    ["Bethesda, MD", 38.98, -77.1],
    ["Warrenton", 38.7135, -77.7953],
    ["New York City", 40.71, -74.0],
  ])("counts %s as outside coverage", (_, lat, lon) => {
    expect(locationResult(lat, lon, homes)).toMatchObject({ inCoverage: false });
  });

  it("falls back to the coverage box before the homes load", () => {
    expect(locationResult(...LEESBURG, null)).toMatchObject({ inCoverage: true });
    expect(locationResult(40.71, -74.0, null)).toMatchObject({ inCoverage: false });
  });
});

describe("locationBlocker", () => {
  it("allows a secure page with geolocation", () => {
    expect(locationBlocker({ isSecureContext: true, hasGeolocation: true })).toBeNull();
  });

  it("explains an insecure page before anything else", () => {
    expect(locationBlocker({ isSecureContext: false, hasGeolocation: false })).toMatch(/https/);
  });

  it("explains a browser without geolocation", () => {
    expect(locationBlocker({ isSecureContext: true, hasGeolocation: false })).toMatch(/can't share your location/);
  });
});

describe("locationErrorMessage", () => {
  it("tells the user how to re-enable a denied permission", () => {
    expect(locationErrorMessage(1)).toMatch(/site settings.*allow Location/);
  });

  it("distinguishes a timeout from an unavailable position", () => {
    expect(locationErrorMessage(3)).toMatch(/too long/);
    expect(locationErrorMessage(2)).toMatch(/location services/);
  });
});
