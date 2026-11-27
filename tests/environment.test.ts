import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import EnvironmentalContext from "../components/EnvironmentalContext";
import airPermitsJson from "../data/air-permits.json";
import dataCenters from "../data/data-centers.json";
import {
  airPermitDetail,
  airPermitLine,
  airPermitStatus,
  complianceSentence,
  formatMw,
  generatorClaim,
  plainPermitMatch,
  generatorSentence,
  OUTSIDE_PERMIT_COVERAGE,
  type AirPermitsDataset,
  type AirRecord,
} from "../lib/environment";
import { DATA_CENTER_STATUSES, type DataCenter } from "../lib/domain";
import { formatDate } from "../lib/format";

const none = { count: 0, kw: 0 };
const airPermits = airPermitsJson as AirPermitsDataset;

describe("generatorSentence", () => {
  it("describes what the permit allows, not what is emitted", () => {
    expect(
      generatorSentence({ emergency: { count: 50, kw: 146000 }, nonEmergency: none, other: none, otherEquipment: false }),
    ).toBe("Permitted to run 50 emergency generators (146 MW).");
  });

  it("lists every kind of generator", () => {
    expect(
      generatorSentence({
        emergency: { count: 1, kw: 2500 },
        nonEmergency: { count: 48, kw: 192000 },
        other: { count: 2, kw: 5500 },
        otherEquipment: false,
      }),
    ).toBe(
      "Permitted to run 1 emergency generator (2.5 MW), 48 non-emergency generators (192 MW) and 2 other generators (5.5 MW).",
    );
  });

  it("doesn't call unlabeled generators 'other' when they're the only ones", () => {
    expect(generatorSentence({ emergency: none, nonEmergency: none, other: { count: 3, kw: 6000 }, otherEquipment: false })).toBe(
      "Permitted to run 3 generators (6 MW).",
    );
  });

  it("is null when the permit lists no generators", () => {
    expect(generatorSentence({ emergency: none, nonEmergency: none, other: none, otherEquipment: true })).toBeNull();
  });
});

describe("airPermitStatus", () => {
  const record = (confidence: "exact" | "likely", registration: string | null) =>
    ({ confidence, reason: "", permit: registration ? { registration } : null, echo: null }) as AirRecord;

  it("is not_checked outside the covered jurisdictions, and has no line", () => {
    const status = airPermitStatus("operational", undefined);
    expect(status).toEqual({ kind: "not_checked" });
    expect(airPermitLine(status)).toBeNull();
  });

  it("is matched when any record exists, exact if any record is", () => {
    expect(airPermitStatus("operational", [record("likely", "74169-2"), record("exact", "74247-1")])).toEqual({
      kind: "matched",
      confidence: "exact",
      registrations: ["74169-2", "74247-1"],
    });
    expect(airPermitLine(airPermitStatus("operational", [record("exact", "74247-1")]))).toBe("Virginia air permit 74247-1");
    expect(airPermitLine(airPermitStatus("operational", [record("likely", "74169-2")]))).toBe(
      "Possible Virginia air permit match, 74169-2",
    );
    expect(airPermitLine(airPermitStatus("operational", [record("exact", null)]))).toBe("EPA air facility matched, no Virginia permit");
  });

  it("calls an unmatched site that isn't built planned, and says why none is expected", () => {
    expect(airPermitStatus("proposed", [])).toEqual({ kind: "not_built", stage: "proposed" });
    expect(airPermitLine(airPermitStatus("proposed", []))).toBe("Planned, no air permit filed yet");
    expect(airPermitLine(airPermitStatus("permitted", []))).toBe("Planned, no air permit filed yet");
    expect(airPermitLine(airPermitStatus("under_construction", []))).toBe("No air permit filed yet");
    expect(airPermitLine(airPermitStatus("cancelled", []))).toBe("No air permit on file");
    expect(airPermitDetail(airPermitStatus("proposed", []))).toBe("Air permits come later, so none is expected yet.");
  });

  it("never says an operating site has no permit, only that none was found under this operator", () => {
    const status = airPermitStatus("operational", []);
    expect(status).toEqual({ kind: "operating_unmatched" });
    expect(airPermitLine(status)).toBe("No public air permit found under this operator");
    expect(airPermitDetail(status)).toMatch(/may exist under another name/);
    expect(airPermitDetail(status)).not.toMatch(/none is expected/);
  });

  it("gives every unmatched site in the real data a line, and splits them into planned and operating", () => {
    const sites = dataCenters as DataCenter[];
    const unmatched = sites.filter((d) => airPermits.sites[d.id]?.length === 0);
    const kinds = unmatched.map((d) => airPermitStatus(d.status, airPermits.sites[d.id]).kind);
    expect(kinds.filter((k) => k === "not_built").length).toBeGreaterThan(0);
    expect(kinds.filter((k) => k === "operating_unmatched").length).toBeGreaterThan(0);
    for (const d of unmatched) expect(airPermitLine(airPermitStatus(d.status, airPermits.sites[d.id]))).toMatch(/no (public )?air permit/i);
    for (const d of sites.filter((d) => !(d.id in airPermits.sites))) {
      expect(airPermitLine(airPermitStatus(d.status, airPermits.sites[d.id]))).toBeNull();
    }
  });

  it("covers every status", () => {
    for (const status of DATA_CENTER_STATUSES) expect(airPermitLine(airPermitStatus(status, []))).toMatch(/^(Planned|No air permit|No public)/);
  });
});

describe("plainPermitMatch", () => {
  it("says who filed the permit and how far that address is, without the mapped jargon", () => {
    expect(plainPermitMatch("same operator (Digital Realty), mapped 0.18 mi apart", "Digital Loudoun Pkwy Center N LLC")).toBe(
      "Permit filed under Digital Loudoun Pkwy Center N LLC, which has the same operator, and the permit address is 0.18 mi from this site",
    );
  });

  it("explains a building code and a shared name in the same plain way", () => {
    expect(plainPermitMatch("building code LC1, mapped 0.11 mi apart", "Iskander (LC-1A)")).toBe(
      "Permit filed under Iskander (LC-1A), which is for building LC1, and the permit address is 0.11 mi from this site",
    );
    expect(plainPermitMatch('same operator (Corscale) and name word "crossing"', "Corscale Crossing LLC")).toBe(
      'Permit filed under Corscale Crossing LLC, which has the same operator and shares the name “crossing”',
    );
  });

  it("keeps a county-only match honest when there is no separate distance", () => {
    expect(
      plainPermitMatch("the only CloudHQ site and the only CloudHQ air facility in Prince William County", "CloudHQ LLC"),
    ).toBe(
      "Permit filed under CloudHQ LLC. It is the only CloudHQ site and the only CloudHQ air facility in Prince William County",
    );
  });
});

describe("EnvironmentalContext", () => {
  it("explains a likely permit in plain words, and keeps it unconfirmed", () => {
    const html = renderToStaticMarkup(
      createElement(EnvironmentalContext, { dc: { id: "digital-realty-northern-virginia-iad14-va", status: "operational" } }),
    );
    expect(html).toContain(
      "Possible match, not confirmed: Permit filed under Digital Loudoun Pkwy Center N LLC, which has the same operator, and the permit address is 0.18 mi from this site.",
    );
    expect(html).not.toContain("mapped");
  });
});

describe("generatorClaim", () => {
  it("keeps an exact match to the generator sentence", () => {
    expect(generatorClaim("Permitted to run 50 emergency generators (146 MW).", null)).toBe(
      "Permitted to run 50 emergency generators (146 MW).",
    );
  });

  it("puts a possible-match caveat on the same line as the generator claim", () => {
    expect(generatorClaim("Permitted to run 115 emergency generators (345 MW).", "building code LC1, mapped 0.11 mi apart")).toBe(
      "Permitted to run 115 emergency generators (345 MW). Possible match, not confirmed: building code LC1, mapped 0.11 mi apart.",
    );
  });

  it("says when the generator count could not be read", () => {
    expect(generatorClaim(null, null)).toBe("The generator count couldn't be read reliably from the permit.");
  });
});

describe("complianceSentence", () => {
  it("says a clean record in plain words, including the latest inspection", () => {
    expect(
      complianceSentence({ quartersInViolation: 0, inspections: 6, lastInspection: "2026-08-21", formalActions: 0, penaltiesUsd: 0 }),
    ).toBe("In compliance for the last 12 quarters. 6 inspections in 5 years (latest Aug 21, 2026), no enforcement actions, $0 penalties.");
  });

  it("counts quarters out of compliance, and a single inspection", () => {
    expect(
      complianceSentence({ quartersInViolation: 1, inspections: 1, lastInspection: "2026-03-06", formalActions: 2, penaltiesUsd: 1500 }),
    ).toBe(
      "Out of compliance in 1 of the last 12 quarters. 1 inspection in 5 years (latest Mar 6, 2026), 2 enforcement actions, $1,500 in penalties.",
    );
  });

  it("omits a latest date when there has been no inspection", () => {
    expect(
      complianceSentence({ quartersInViolation: 0, inspections: 0, lastInspection: null, formalActions: 0, penaltiesUsd: 0 }),
    ).toBe("In compliance for the last 12 quarters. No inspections in 5 years, no enforcement actions, $0 penalties.");
  });
});

describe("outside permit coverage", () => {
  it("is one sentence, with no county list", () => {
    expect(OUTSIDE_PERMIT_COVERAGE).toBe("Permit records weren't matched for sites outside Northern Virginia.");
    expect(OUTSIDE_PERMIT_COVERAGE).not.toMatch(/Loudoun/);
  });
});

describe("formatMw", () => {
  it("rounds large totals and keeps a decimal for small ones", () => {
    expect(formatMw(362100)).toBe("362 MW");
    expect(formatMw(2060)).toBe("2.1 MW");
    expect(formatMw(9000)).toBe("9 MW");
  });
});

describe("formatDate", () => {
  it("formats ISO dates without a timezone shift", () => {
    expect(formatDate("2023-01-06")).toBe("Jan 6, 2023");
  });
});
