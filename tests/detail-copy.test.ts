import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DataCenterDetail from "../components/DataCenterDetail";
import type { SitePin } from "../lib/domain";
import { formatMiles } from "../lib/format";

const site = (precision: SitePin["precision"]): SitePin => ({
  id: "iad14",
  name: "Digital Realty Northern Virginia IAD14",
  operator: "Digital Realty",
  status: "operational",
  reception: null,
  state: "VA",
  precision,
  capacityMw: null,
  lat: 39.05,
  lon: -77.49,
});

const html = (precision: SitePin["precision"], miles: number | null) =>
  renderToStaticMarkup(createElement(DataCenterDetail, { site: site(precision), milesFromHome: miles, onClose: () => {} })).replaceAll(
    "&#x27;",
    "'",
  );

describe("DataCenterDetail", () => {
  it("shows the distance as a number alone, with no sentence under it", () => {
    for (const precision of ["exact", "address", "approximate"] as const) {
      const page = html(precision, 1.2);
      expect(page).toContain("1.2 mi");
      expect(page).not.toContain("in a straight line");
      expect(page).not.toContain("address you searched");
    }
    expect(html("approximate", 4)).toContain("≈");
    expect(html("exact", 4)).not.toContain("≈");
  });

  it("rounds approximate pin distances the same way as the result list", () => {
    const miles = 0.15;
    expect(html("approximate", miles)).toContain(formatMiles(miles, true));
    expect(html("exact", miles)).toContain(formatMiles(miles));
    expect(html("approximate", miles)).not.toContain(formatMiles(miles));
  });

  it("doesn't point back at the distance card, since the list already is the way here", () => {
    expect(html("exact", 0.4)).not.toContain("distance card");
    expect(html("exact", null)).not.toContain("Distance");
  });
});
