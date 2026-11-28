import { describe, expect, it } from "vitest";
import { capacityText, distanceFromSearchSentence, pointSentence, previewFacts, statusSentence, type DataCenter } from "../lib/domain";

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

describe("pointSentence", () => {
  it("names the data center, so a street-address pin is not read as the searched address", () => {
    expect(pointSentence("exact")).toBe("Exact site location.");
    expect(pointSentence("approximate")).toBe(
      "This data center is listed at city or county level. Distances to it can be off by miles.",
    );
    expect(pointSentence("address")).toBe(
      "This data center was placed from a street address. Usually within a few hundred feet of the building.",
    );
    expect(pointSentence("representative_multi_site")).toBe(
      "This point stands for several data centers. Distances to it can be off by miles.",
    );
  });
});

describe("distanceFromSearchSentence", () => {
  it("keeps the searched address and a rough data center in separate roles", () => {
    expect(distanceFromSearchSentence("exact")).toBe("in a straight line from the address you searched.");
    expect(distanceFromSearchSentence("address")).toBe("in a straight line from the address you searched.");
    expect(distanceFromSearchSentence("approximate")).toBe(
      "in a straight line from the address you searched to this data center's approximate location.",
    );
    expect(distanceFromSearchSentence("representative_multi_site")).toBe(
      "in a straight line from the address you searched to this data center's approximate location.",
    );
  });
});
