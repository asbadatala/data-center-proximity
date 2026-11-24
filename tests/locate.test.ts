import { describe, expect, it } from "vitest";
import { PARCELS_ENABLED } from "../lib/features";
import parcels from "../public/data/parcels.json";
import type { ParcelPoint } from "../lib/domain";
import {
  approximateNote,
  FALLBACK_OPTIONS,
  isMac,
  locateDevice,
  LOCATION_LABEL,
  locationBlocker,
  locationErrorMessage,
  locationResult,
  PRECISE_OPTIONS,
} from "../lib/locate";

const DENIED = 1;
const UNAVAILABLE = 2;
const TIMEOUT = 3;

/** A geolocation stub that answers each call with the next scripted outcome: an error code or a position. */
function fakeGeolocation(...outcomes: (number | GeolocationPosition)[]) {
  const calls: PositionOptions[] = [];
  const geo = {
    getCurrentPosition(ok: PositionCallback, fail?: PositionErrorCallback | null, options?: PositionOptions) {
      calls.push(options!);
      const next = outcomes[calls.length - 1];
      if (next === undefined) throw new Error("unexpected extra request");
      queueMicrotask(() => (typeof next === "number" ? fail!({ code: next } as GeolocationPositionError) : ok(next)));
    },
  };
  return { geo, calls };
}

const position = (accuracy: number) =>
  ({ coords: { latitude: 39.1135, longitude: -77.564, accuracy }, timestamp: 0 }) as GeolocationPosition;

const homes = parcels.points as ParcelPoint[];
const LEESBURG = [39.1135, -77.564] as const;
const WASHINGTON_DC = [38.9072, -77.0369] as const;

describe.skipIf(PARCELS_ENABLED)("locationResult without the parcels layer", () => {
  it("counts every location as covered, whether or not homes are loaded", () => {
    expect(locationResult(40.71, -74.0, null)).toMatchObject({ status: "ok", address: LOCATION_LABEL, inCoverage: true });
    expect(locationResult(...WASHINGTON_DC, homes)).toMatchObject({ inCoverage: true });
  });
});

describe.skipIf(!PARCELS_ENABLED)("locationResult", () => {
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

describe("locateDevice", () => {
  it("accepts a recent cached fix and asks for high accuracy first", () => {
    expect(PRECISE_OPTIONS).toMatchObject({ enableHighAccuracy: true, maximumAge: 300_000 });
    expect(FALLBACK_OPTIONS).toMatchObject({ enableHighAccuracy: false, timeout: 20_000, maximumAge: 300_000 });
    expect(FALLBACK_OPTIONS.timeout).toBeGreaterThan(PRECISE_OPTIONS.timeout!);
  });

  it("returns the precise fix without a second request", async () => {
    const fix = position(20);
    const { geo, calls } = fakeGeolocation(fix);
    await expect(locateDevice(geo)).resolves.toBe(fix);
    expect(calls).toEqual([PRECISE_OPTIONS]);
  });

  it("retries with low accuracy when the precise fix is unavailable", async () => {
    const fix = position(3000);
    const { geo, calls } = fakeGeolocation(UNAVAILABLE, fix);
    await expect(locateDevice(geo)).resolves.toBe(fix);
    expect(calls).toEqual([PRECISE_OPTIONS, FALLBACK_OPTIONS]);
  });

  it("retries with low accuracy when the precise attempt times out", async () => {
    const fix = position(3000);
    const { geo, calls } = fakeGeolocation(TIMEOUT, fix);
    await expect(locateDevice(geo)).resolves.toBe(fix);
    expect(calls).toEqual([PRECISE_OPTIONS, FALLBACK_OPTIONS]);
  });

  it("never retries a denied permission", async () => {
    const { geo, calls } = fakeGeolocation(DENIED);
    await expect(locateDevice(geo)).rejects.toMatchObject({ code: DENIED });
    expect(calls).toEqual([PRECISE_OPTIONS]);
  });

  it.each([
    [UNAVAILABLE, UNAVAILABLE],
    [TIMEOUT, TIMEOUT],
    [UNAVAILABLE, TIMEOUT],
    [TIMEOUT, DENIED],
  ])("rejects with the fallback's error when both attempts fail (%i then %i)", async (first, second) => {
    const { geo, calls } = fakeGeolocation(first, second);
    await expect(locateDevice(geo)).rejects.toMatchObject({ code: second });
    expect(calls).toEqual([PRECISE_OPTIONS, FALLBACK_OPTIONS]);
  });
});

describe("isMac", () => {
  it("detects a Mac from the platform", () => {
    expect(isMac({ platform: "MacIntel", userAgent: "", maxTouchPoints: 0 })).toBe(true);
  });

  it("falls back to the user agent when the platform is empty", () => {
    expect(isMac({ platform: "", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" })).toBe(true);
  });

  it("does not mistake an iPad or other systems for a Mac", () => {
    expect(isMac({ platform: "MacIntel", userAgent: "", maxTouchPoints: 5 })).toBe(false);
    expect(isMac({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" })).toBe(false);
    expect(isMac({ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" })).toBe(false);
  });
});

describe("approximateNote", () => {
  it("stays quiet for a street-level fix", () => {
    expect(approximateNote(30)).toBeNull();
    expect(approximateNote(1000)).toBeNull();
  });

  it("states the radius in miles for a coarse fix", () => {
    expect(approximateNote(5000)).toBe("Approximate location (±3.1 mi)");
    expect(approximateNote(25_000)).toBe("Approximate location (±16 mi)");
  });
});

describe("locationErrorMessage", () => {
  it("tells the user how to re-enable a denied permission", () => {
    expect(locationErrorMessage(1, false)).toMatch(/site settings.*allow Location/);
    expect(locationErrorMessage(1, true)).toMatch(/site settings.*allow Location/);
  });

  it.each([2, 3])("points a Mac at System Settings when code %i survives the fallback", (code) => {
    expect(locationErrorMessage(code, true)).toMatch(/System Settings > Privacy & Security > Location Services/);
  });

  it.each([2, 3])("uses generic device wording elsewhere for code %i", (code) => {
    const message = locationErrorMessage(code, false);
    expect(message).toMatch(/location services are on/);
    expect(message).not.toMatch(/System Settings|Mac/);
  });
});
