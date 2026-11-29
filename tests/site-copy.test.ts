import { describe, expect, it } from "vitest";
import { capacityText, pointNote, previewFacts, statusSentence, type DataCenter } from "../lib/domain";

const site = (over: Partial<DataCenter>): Pick<DataCenter, "operator" | "status" | "reception" | "capacityMw"> => ({
  operator: "CloudHQ",
  status: "operational",
  reception: null,
  capacityMw: 144,
  ...over,
});

describe("statusSentence", () => {
  it("is the status alone, with no trailing period, when reception isn't set", () => {
    expect(statusSentence(site({}))).toBe("Operating");
    expect(statusSentence(site({ status: "cancelled" }))).toBe("Cancelled or withdrawn");
    expect(statusSentence(site({ status: "denied_under_appeal" }))).toBe("Denied (under appeal)");
  });

  it("joins reception the way the rest of the sheet joins facts", () => {
    expect(statusSentence(site({ status: "proposed", reception: "contested" }))).toBe("Proposed · Contested");
    expect(statusSentence(site({ status: "operational", reception: "opposed" }))).toBe("Operating · Opposed");
    expect(statusSentence(site({ reception: "supported" }))).toBe("Operating · Supported");
    expect(statusSentence(site({ reception: "mixed" }))).toBe("Operating · Mixed reception");
    expect(statusSentence(site({ reception: "litigation" }))).toBe("Operating · In litigation");
  });
});

describe("previewFacts", () => {
  it("joins operator, status, reception and capacity when they are set", () => {
    expect(previewFacts(site({ status: "proposed", reception: "contested" }))).toBe("CloudHQ · Proposed · Contested · 144 MW");
  });

  it("leaves capacity off when the registry doesn't state it", () => {
    expect(previewFacts(site({ capacityMw: null, reception: null }))).toBe("CloudHQ · Operating");
  });

  it("says when the operator isn't stated", () => {
    expect(previewFacts(site({ operator: "" }))).toBe("Operator not stated · Operating · 144 MW");
  });
});

describe("capacityText", () => {
  it("states megawatts, or that the source left them out", () => {
    expect(capacityText(144)).toBe("144 MW");
    expect(capacityText(36.4)).toBe("36.4 MW");
    expect(capacityText(null)).toBe("Not stated in source");
  });
});

describe("pointNote", () => {
  it("says only what the registry says about the map point", () => {
    expect(pointNote("exact")).toBe("Map point is the exact site");
    expect(pointNote("approximate")).toBe("Map point is approximate");
    expect(pointNote("address")).toBe("Map point is from a street address");
    expect(pointNote("representative_multi_site")).toBe("Map point is shared by several sites");
  });
});

