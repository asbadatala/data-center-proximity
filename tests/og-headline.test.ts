import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import type { DataCenter } from "../lib/domain";
import type { GeocodeResult } from "../lib/geocode";
import { ogHeadline } from "../lib/og-headline";
import { siteUrl } from "../lib/site";

const sites = dataCenters as DataCenter[];
const ok = (over: Partial<Extract<GeocodeResult, { status: "ok" }>>): GeocodeResult => ({
  status: "ok",
  address: "20686 TALLY HO CT, ASHBURN, VA, 20147",
  lat: 39.0436,
  lon: -77.482,
  countyFips: "51107",
  countyName: "Loudoun County",
  ...over,
});

describe("ogHeadline", () => {
  it("leads a covered address with the nearest site and how far", () => {
    const h = ogHeadline(ok({}), sites);
    expect(h.kind).toBe("nearest");
    if (h.kind !== "nearest") return;
    expect(h.address).toBe("20686 Tally Ho Ct, Ashburn, VA 20147");
    expect(h.site.name).toMatch(/^Equinix Ashburn Campus/);
    expect(h.milesText).toBe("0.30 mi");
    expect(h.band).toBe(1);
    expect(h.within).toBe("2 data centers within 1 mile, 31 within 3 miles");
  });

  it("answers an address anywhere in the country", () => {
    const h = ogHeadline(ok({ address: "555 WALNUT ST, ABILENE, TX, 79601", lat: 32.4541, lon: -99.7312, countyFips: "48441" }), sites);
    expect(h).toMatchObject({ kind: "nearest", address: "555 Walnut St, Abilene, TX 79601", milesText: "4.4 mi" });
    if (h.kind === "nearest") expect(h.site).toMatchObject({ name: "Stargate Abilene", precision: "approximate" });
  });

  it("falls back to the site's own preview when the address wasn't found", () => {
    expect(ogHeadline({ status: "no_match" }, sites)).toEqual({ kind: "site" });
    expect(ogHeadline({ status: "unavailable", message: "down" }, sites)).toEqual({ kind: "site" });
  });
});

describe("siteUrl", () => {
  it("is the production domain in production and the deployment's own host in a preview", () => {
    const base = { VERCEL_PROJECT_PRODUCTION_URL: "data-center-proximity.vercel.app", VERCEL_URL: "dcp-git-abc-team.vercel.app" };
    expect(siteUrl({ ...base, VERCEL_ENV: "production" }).href).toBe("https://data-center-proximity.vercel.app/");
    expect(siteUrl({ ...base, VERCEL_ENV: "preview" }).href).toBe("https://dcp-git-abc-team.vercel.app/");
  });

  it("is localhost off Vercel, on the port the server was started with", () => {
    expect(siteUrl({}).href).toBe("http://localhost:3000/");
    expect(siteUrl({ PORT: "3100" }).href).toBe("http://localhost:3100/");
  });
});
