import { describe, expect, it } from "vitest";
import { showsApproxDistance } from "../lib/domain";
import { DISTANCE_EXPANSION, DISTANCE_LABEL, DISTANCE_METRIC, distanceHeadline, formatAddress, withinSummary } from "../lib/format";

describe("distanceHeadline", () => {
  it("expands DTDC as Distance To Data Center and keeps the number neutral", () => {
    expect(DISTANCE_METRIC).toBe("DTDC");
    expect(DISTANCE_EXPANSION).toBe("Distance To Data Center");
    expect(DISTANCE_LABEL).toBe("Distance To Data Center (DTDC)");
    expect(distanceHeadline("1.2 mi")).toBe("Distance To Data Center: 1.2 mi");
    expect(distanceHeadline("1.2 mi")).not.toMatch(/\babout\b/i);
    expect(distanceHeadline("0.30 mi")).not.toMatch(/\b(grade|score|safe|risky|good|bad|[A-F])\b/i);
  });

  it("marks only city-level and multi-site points with ≈", () => {
    expect(showsApproxDistance("approximate")).toBe(true);
    expect(showsApproxDistance("representative_multi_site")).toBe(true);
    expect(showsApproxDistance("exact")).toBe(false);
    expect(showsApproxDistance("address")).toBe(false);
  });
});

describe("formatAddress", () => {
  it("turns the geocoder's capitals into a readable address", () => {
    expect(formatAddress("1 HARRISON ST SE, LEESBURG, VA, 20175")).toBe("1 Harrison St SE, Leesburg, VA 20175");
  });

  it("keeps directions, ordinals and ZIP+4 readable", () => {
    expect(formatAddress("4100 N 1ST ST, ARLINGTON, VA, 22203-1234")).toBe("4100 N 1st St, Arlington, VA 22203-1234");
  });

  it("leaves mixed-case labels alone", () => {
    expect(formatAddress("Your location")).toBe("Your location");
  });
});

describe("withinSummary", () => {
  it("counts sites within 1 and 3 miles", () => {
    expect(withinSummary([0.4, 0.9, 1, 2.5, 3, 3.1, 8])).toBe("3 data centers within 1 mile, 5 within 3 miles");
  });

  it("uses the singular for one nearby site", () => {
    expect(withinSummary([0.5, 4])).toBe("1 data center within 1 mile, 1 within 3 miles");
  });

  it("says none within 1 mile when the closest is farther", () => {
    expect(withinSummary([2.1, 2.5, 9])).toBe("None within 1 mile, 2 within 3 miles");
  });

  it("says none within 3 miles when every site is farther", () => {
    expect(withinSummary([3.2, 10])).toBe("No data centers within 3 miles");
    expect(withinSummary([])).toBe("No data centers within 3 miles");
  });
});
