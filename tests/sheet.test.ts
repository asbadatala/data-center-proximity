import { describe, expect, it } from "vitest";
import { nearestSnap, snapHeights, stepSnap, tapSnap } from "../lib/sheet";

describe("snapHeights", () => {
  it("splits a phone viewport into peek, half and nearly full", () => {
    expect(snapHeights(844, 140)).toEqual({ peek: 140, half: 422, full: 788 });
  });

  it("never makes half or full shorter than peek on a tiny viewport", () => {
    expect(snapHeights(200, 140)).toEqual({ peek: 140, half: 140, full: 144 });
  });
});

describe("nearestSnap", () => {
  const heights = snapHeights(844, 140);

  it("snaps a released drag to the closest height", () => {
    expect(nearestSnap(heights, 100)).toBe("peek");
    expect(nearestSnap(heights, 300)).toBe("half");
    expect(nearestSnap(heights, 700)).toBe("full");
  });
});

describe("stepSnap and tapSnap", () => {
  it("steps one height at a time and stops at the ends", () => {
    expect(stepSnap("peek", 1)).toBe("half");
    expect(stepSnap("full", 1)).toBe("full");
    expect(stepSnap("peek", -1)).toBe("peek");
  });

  it("grows on tap and collapses from full", () => {
    expect(tapSnap("peek")).toBe("half");
    expect(tapSnap("half")).toBe("full");
    expect(tapSnap("full")).toBe("peek");
  });
});
