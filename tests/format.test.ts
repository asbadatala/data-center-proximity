import { describe, expect, it } from "vitest";
import { withinSummary } from "../lib/format";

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
