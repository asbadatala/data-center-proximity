import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DataCenterDetail from "../components/DataCenterDetail";
import { distanceFromSearchSentence, pointSentence, type SitePin } from "../lib/domain";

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
  it("says the searched address and the data center in separate lines", () => {
    const address = html("address", 1.2);
    expect(address).toContain(distanceFromSearchSentence("address"));
    expect(address).toContain(pointSentence("address"));
    expect(address).not.toContain("to an approximate location");
    expect(address).not.toContain("Placed from a street address.");
  });

  it("calls a city or county pin this data center's approximate location", () => {
    const rough = html("approximate", 4);
    expect(rough).toContain(distanceFromSearchSentence("approximate"));
    expect(rough).toContain("This data center is listed at city or county level.");
  });

  it("points a searched pin at the distance card for air quality and the next sites", () => {
    expect(html("exact", 0.4)).toContain(
      "Air quality at your address and the next closest data centers are on the distance card.",
    );
    expect(html("exact", null)).not.toContain("distance card");
  });
});
