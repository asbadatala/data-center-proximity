import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PrecisionNote from "../components/PrecisionNote";
import { precisionNote } from "../lib/domain";

const html = (precision: "exact" | "address" | "approximate" | "representative_multi_site") =>
  renderToStaticMarkup(createElement(PrecisionNote, { precision }));

describe("precisionNote", () => {
  it("returns the address copy", () => {
    expect(precisionNote("address")).toBe("This data center was placed from a street address");
  });
});

describe("PrecisionNote", () => {
  it("uses an address sentence instead of the miles caveat", () => {
    const address = html("address");
    expect(address).toContain("This data center was placed from a street address");
    expect(address).toContain("Usually within a few hundred feet of the building.");
    expect(address).not.toContain("Approximate");
    expect(address).not.toContain("off by miles");
  });

  it("keeps the miles caveat for a city or county point and for a multi-site point", () => {
    expect(html("approximate")).toContain("Distances to it can be off by miles.");
    expect(html("representative_multi_site")).toContain("Distances to it can be off by miles.");
  });

  it("renders nothing for an exact site", () => {
    expect(html("exact")).toBe("");
  });
});
