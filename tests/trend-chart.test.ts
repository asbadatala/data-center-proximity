import { describe, expect, it } from "vitest";
import { niceTicks, trendDomain } from "../components/TrendChart";

describe("niceTicks", () => {
  it("steps by 1, 2 or 5 times a power of ten, and reaches past the top", () => {
    expect(niceTicks(0, 9.7)).toEqual([0, 5, 10]);
    expect(niceTicks(0, 6.2)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0, 58)).toEqual([0, 20, 40, 60]);
  });
});

describe("trendDomain", () => {
  it("starts at zero and takes in a limit near the values", () => {
    const d = trendDomain([7.4, 6.3, 8.2, 7.3, 6.8], 9);
    expect(d.ticks[0]).toBe(0);
    expect(d.showLimit).toBe(true);
    expect(d.top).toBeGreaterThanOrEqual(9);
  });

  it("leaves out a limit far above the values, so the line isn't squashed flat", () => {
    const d = trendDomain([5.3, 5.5, 5.3, 5.8, 5.1], 53);
    expect(d.showLimit).toBe(false);
    expect(d.top).toBeLessThan(10);
  });

  it("ignores missing years", () => {
    const d = trendDomain([null, 4, null, 3], 5);
    expect(d.showLimit).toBe(true);
    expect(d.top).toBeGreaterThanOrEqual(5);
    expect(d.ticks.every(Number.isFinite)).toBe(true);
  });
});
