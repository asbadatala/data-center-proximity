import { describe, expect, it } from "vitest";
import { restoreShare } from "../lib/share";
import {
  approximateNote,
  FALLBACK_OPTIONS,
  isMac,
  locateDevice,
  LOCATION_LABEL,
  locationBlocker,
  locationErrorMessage,
  isWelcomeDismissed,
  locationResult,
  openingAction,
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

const LEESBURG = [39.1135, -77.564] as const;

const shared = (search: string) => restoreShare(search).action !== "clear";

describe("openingAction", () => {
  const bare = { hasSharedPlace: false, dismissed: false, attempted: false };

  it("locates quietly when a bare page already allowed location", () => {
    expect(openingAction({ ...bare, permission: "granted" })).toBe("locate");
    expect(openingAction({ ...bare, permission: "granted", dismissed: true })).toBe("locate");
  });

  it("offers a choice when location is not already allowed", () => {
    expect(openingAction({ ...bare, permission: "prompt" })).toBe("welcome");
    expect(openingAction({ ...bare, permission: "unknown" })).toBe("welcome");
  });

  it("stays quiet when location is blocked", () => {
    expect(openingAction({ ...bare, permission: "denied" })).toBe("quiet");
    expect(openingAction({ ...bare, permission: "denied", dismissed: false })).toBe("quiet");
  });

  it("stays quiet for a shared link, a remembered choice, or a second try", () => {
    expect(openingAction({ ...bare, hasSharedPlace: shared("/?q=Your+location&lat=39.1135&lon=-77.564"), permission: "granted" })).toBe(
      "quiet",
    );
    expect(openingAction({ ...bare, hasSharedPlace: shared("?q=1+Main+St"), permission: "prompt" })).toBe("quiet");
    expect(openingAction({ ...bare, hasSharedPlace: shared("?q=Your+location"), permission: "granted" })).toBe("quiet");
    expect(openingAction({ ...bare, permission: "prompt", dismissed: true })).toBe("quiet");
    expect(openingAction({ ...bare, permission: "granted", attempted: true })).toBe("quiet");
    expect(isWelcomeDismissed(null)).toBe(false);
    expect(isWelcomeDismissed("1")).toBe(true);
    expect(isWelcomeDismissed("yes")).toBe(false);
  });
});

describe("locationResult", () => {
  it("labels the point as the user's location and keeps the coordinates", () => {
    expect(locationResult(...LEESBURG)).toEqual({
      status: "ok",
      address: LOCATION_LABEL,
      lat: LEESBURG[0],
      lon: LEESBURG[1],
      countyFips: null,
      countyName: null,
    });
  });

  it("answers anywhere in the country, since the registry is national", () => {
    expect(locationResult(40.71, -74.0)).toMatchObject({ status: "ok", lat: 40.71, lon: -74.0 });
    expect(locationResult(61.218, -149.9).status).toBe("ok");
    expect(locationResult(21.307, -157.858).status).toBe("ok");
    expect(locationResult(18.466, -66.106).status).toBe("ok");
  });

  it("refuses a point outside the United States instead of a distance", () => {
    const outside = { status: "invalid", message: "How Close covers the US only." };
    expect(locationResult(51.5072, -0.1276)).toEqual(outside);
    expect(locationResult(36, -58)).toEqual(outside);
    expect(locationResult(Number.NaN, -77)).toEqual(outside);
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
  it("gives a short message for a denied permission", () => {
    expect(locationErrorMessage(DENIED, false)).toBe("Location access is turned off for this site.");
    expect(locationErrorMessage(DENIED, true)).toBe("Location access is turned off for this site.");
  });

  it("gives a short message when the device has no location", () => {
    expect(locationErrorMessage(UNAVAILABLE, false)).toBe("Your location is unavailable right now.");
    expect(locationErrorMessage(UNAVAILABLE, true)).toBe("Your Mac couldn't find your location.");
  });

  it("gives a short message when the request times out", () => {
    expect(locationErrorMessage(TIMEOUT, false)).toBe("Finding your location timed out. Try again.");
    expect(locationErrorMessage(TIMEOUT, true)).toBe("Finding your location timed out. Try again.");
  });
});
