import { describe, expect, it } from "vitest";
import type { DataCenter } from "../lib/domain";
import { brands, joinFacilities, matchSite, siteCodes, siteJurisdiction } from "../scripts/lib/air-match";
import type { DeqRow } from "../scripts/lib/deq";
import type { EchoRow } from "../scripts/lib/echo";

const site = (over: Partial<DataCenter>): DataCenter => ({
  id: "site",
  name: "",
  operator: "",
  status: "operational",
  reception: null,
  facilityType: "data_center",
  city: "Ashburn",
  county: "Loudoun",
  state: "VA",
  lat: 39.0,
  lon: -77.45,
  precision: "exact",
  capacityMw: null,
  sourceConfidence: "",
  sourceCount: null,
  recordUpdated: "",
  profileUrl: "",
  ...over,
});

const permit = (facility: string, registration: string, jurisdiction: DeqRow["jurisdiction"] = "loudoun"): DeqRow => ({
  facility,
  registration,
  issued: "2024-01-01",
  program: "Article 6 - mNSR",
  locality: "Loudoun Co.",
  jurisdiction,
  pdfUrl: null,
});

const echo = (name: string, sourceId: string, lat: number | null, lon: number | null, street = `${name} ST`): EchoRow => ({
  name,
  sourceId,
  street,
  city: "ASHBURN",
  registryId: `id-${sourceId}`,
  fips: "51107",
  naics: ["518210"],
  sics: [],
  lat,
  lon,
  status: "Operating",
  classification: "Synthetic Minor Emissions",
  complianceStatus: "No Violation Identified",
  quartersInViolation: 0,
  inspections: 0,
  lastInspection: null,
  formalActions: 0,
  lastFormalAction: null,
  penaltiesUsd: 0,
  lastPenalty: null,
});

// 0.1 mile of latitude.
const TENTH_MILE = 0.1 / 69.09;

describe("siteCodes", () => {
  it("reads building codes in their many spellings", () => {
    expect([...siteCodes("Aligned IAD-03")]).toEqual(["iad3"]);
    expect([...siteCodes("SI NVA01A, LLC")]).toEqual(["nva1a", "nva1"]);
    expect([...siteCodes("Amazon Data Services Inc IAD-110/111/112")]).toEqual(["iad110", "iad111", "iad112"]);
    expect(siteCodes("Microsoft Corp - Leesburg Data Center (IAD01-02-03)")).toEqual(new Set(["iad1", "iad2", "iad3"]));
  });

  it("ignores model numbers and plain words", () => {
    expect([...siteCodes("Caterpillar 16V4000 C175-16 Route 7")]).toEqual([]);
  });
});

describe("brands", () => {
  it("knows the names operators file permits under", () => {
    expect([...brands("VADATA Inc MEG Four")]).toEqual(["Amazon"]);
    expect([...brands("SI NVA01 ABS, LLC")]).toEqual(["STACK"]);
    expect([...brands("Cloud HQ")]).toEqual(["CloudHQ"]);
    expect([...brands("Level 3 Communications Herndon Gateway")]).toEqual(["Lumen"]);
  });
});

describe("joinFacilities", () => {
  it("joins ECHO to DEQ by the registration number in the source id, then by name", () => {
    const facilities = joinFacilities(
      [permit("Aligned Data Centers IAD03", "74247-1"), permit("Equinix LLC", "73199-3")],
      [echo("ALIGNED DATA CENTERS IAD03", "VA0000005110774247", 38.97, -77.46), echo("EQUINIX, LLC", "VA0000005110700123", 39, -77.4)],
    );
    expect(facilities.map((f) => [f.permit?.registration, f.echo?.name, f.joinedBy])).toEqual([
      ["74247-1", "ALIGNED DATA CENTERS IAD03", "registration number"],
      ["73199-3", "EQUINIX, LLC", "name"],
    ]);
  });

  it("drops coordinates that several facilities share", () => {
    const [a, b] = joinFacilities([], [echo("A DATA", "1", 38.79, -77.53, "1 A ST"), echo("B DATA", "2", 38.79, -77.53, "2 B ST")]);
    expect([a.point, b.point]).toEqual([null, null]);
  });

  it("keeps unpermitted ECHO facilities only if they're data processing", () => {
    const other = { ...echo("PRINT SHOP", "3", 39, -77), naics: ["323111"] };
    expect(joinFacilities([], [echo("NTT VA1", "4", 39, -77), other]).map((f) => f.echo?.name)).toEqual(["NTT VA1"]);
  });
});

describe("matchSite", () => {
  const aligned = joinFacilities([permit("Aligned Data Centers IAD03", "74247-1")], [
    echo("ALIGNED DATA CENTERS IAD03", "VA0000005110774247", 39.0 + TENTH_MILE, -77.45),
  ]);

  it("is exact with the same operator and building code", () => {
    const [m] = matchSite(site({ name: "Aligned IAD-03", operator: "Aligned Data Centers" }), aligned);
    expect(m.confidence).toBe("exact");
    expect(m.reason).toBe("same operator (Aligned) and building code IAD3");
    expect(m.miles).toBeCloseTo(0.1, 2);
  });

  it("downgrades a building code match more than 3 miles away", () => {
    const [m] = matchSite(site({ name: "Aligned IAD-03", operator: "Aligned", lat: 39.1, precision: "approximate" }), aligned);
    expect(m.confidence).toBe("likely");
    expect(m.reason).toMatch(/but mapped 6\.\d mi apart/);
  });

  it("is only likely with the same operator and nearby precise points", () => {
    const [m] = matchSite(site({ name: "Aligned IAD-01", operator: "Aligned" }), aligned);
    expect(m).toMatchObject({ confidence: "likely", reason: "same operator (Aligned), mapped 0.10 mi apart" });
  });

  it("never matches on distance alone when the registry point is approximate", () => {
    const sites = [site({ name: "Aligned IAD-01", operator: "Aligned", precision: "approximate" }), site({ id: "b", name: "Aligned IAD-02", operator: "Aligned" })];
    expect(matchSite(sites[0], aligned, sites)).toEqual([]);
  });

  it("doesn't match a different operator next door", () => {
    expect(matchSite(site({ name: "PowerHouse ABX-1", operator: "PowerHouse" }), aligned)).toEqual([]);
  });

  it("matches an operator's only site and only facility in a county as likely", () => {
    const facilities = joinFacilities([permit("Cloud HQ", "74107-6", "prince_william")], []);
    const mcc = site({ name: "CloudHQ Manassas MCC Campus", operator: "CloudHQ", county: "Prince William", precision: "approximate" });
    expect(matchSite(mcc, facilities, [mcc])).toMatchObject([
      { confidence: "likely", reason: "the only CloudHQ site and the only CloudHQ air facility in Prince William County" },
    ]);
    const another = site({ id: "other", name: "CloudHQ Bristow", operator: "CloudHQ", county: "Prince William" });
    expect(matchSite(mcc, facilities, [mcc, another])).toEqual([]);
  });

  it("rejects name matches more than 3 miles apart", () => {
    const facilities = joinFacilities([], [echo("SABEY INTERGATE ASHBURN", "5", 39.1, -77.45)]);
    expect(matchSite(site({ name: "Sabey Intergate.Ashburn", operator: "Sabey", precision: "approximate" }), facilities)).toEqual([]);
  });

  it("prefers exact matches over likely ones", () => {
    const facilities = joinFacilities(
      [permit("Aligned Data Centers IAD03", "74247-1"), permit("Aligned Energy Data Centers (Ashburn), LLC", "74169-2")],
      [echo("ALIGNED DATA CENTERS IAD03", "VA0000005110774247", 39.0, -77.45), echo("ALIGNED ENERGY", "VA0000005110774169", 39.0, -77.4501)],
    );
    expect(matchSite(site({ name: "Aligned IAD-03", operator: "Aligned" }), facilities).map((m) => m.facility.permit?.registration)).toEqual([
      "74247-1",
    ]);
  });
});

describe("siteJurisdiction", () => {
  it("covers the five jurisdictions DEQ permits are read for", () => {
    expect(siteJurisdiction(site({ county: "Prince William County" }))).toBe("prince_william");
    expect(siteJurisdiction(site({ county: "", city: "Manassas Park" }))).toBe("manassas_park");
    expect(siteJurisdiction(site({ county: "Montgomery", state: "MD" }))).toBeNull();
    expect(siteJurisdiction(site({ county: "Culpeper" }))).toBeNull();
  });
});
