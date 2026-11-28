import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DataCenterDetail from "../components/DataCenterDetail";
import { CANCELLED_PIN, DENIED_PIN, pinCirclePaint, siteFeatures } from "../components/data-center-layers";
import { COORDINATE_PRECISIONS, distanceEnding, PIN_COLOR, showsApproxDistance, type SitePin } from "../lib/domain";

const pin = (precision: SitePin["precision"]): SitePin => ({
  id: precision,
  name: "Fort Rock Data Center",
  operator: "Fort Rock",
  status: "operational",
  reception: null,
  state: "OR",
  precision,
  capacityMw: null,
  lat: 44.048037,
  lon: -121.327212,
});

describe("precision label and pin style", () => {
  it("uses one rule for the distance sentence and the solid dot", () => {
    for (const precision of COORDINATE_PRECISIONS) {
      const approximate = showsApproxDistance(precision);
      const feature = siteFeatures([pin(precision)]).features[0];
      expect(feature.properties?.solid, precision).toBe(approximate ? 0 : 1);
      expect(distanceEnding(precision), precision).toBe(approximate ? ", to an approximate location." : ".");
      const dialog = renderToStaticMarkup(
        createElement(DataCenterDetail, { site: pin(precision), milesFromHome: 0, onClose: () => {} }),
      );
      expect(dialog.includes("approximate location"), precision).toBe(approximate);
    }
  });
});

describe("cancelled pins", () => {
  it("keeps the status on the feature and paints that status gray and lighter", () => {
    const feature = siteFeatures([pin("exact")]).features[0];
    expect(feature.properties).toMatchObject({ solid: 1, status: "operational" });
    const cancelled = siteFeatures([{ ...pin("approximate"), status: "cancelled" }]).features[0];
    expect(cancelled.properties).toMatchObject({ solid: 0, status: "cancelled" });

    const paint = pinCirclePaint(false);
    // MapLibre only allows a zoom expression as the whole property, so the status check sits inside each stop.
    for (const expr of [paint["circle-color"], paint["circle-opacity"], paint["circle-stroke-color"]]) {
      expect(expr[0]).toBe("step");
      expect(expr[1]).toEqual(["zoom"]);
    }
    const color = JSON.stringify(paint["circle-color"]);
    expect(color).toContain(CANCELLED_PIN);
    expect(color).toContain(DENIED_PIN);
    expect(color).toContain(PIN_COLOR);
    expect(JSON.stringify(paint["circle-stroke-color"])).toContain(CANCELLED_PIN);
    expect(JSON.stringify(paint["circle-opacity"])).toContain("0.5");
    expect(JSON.stringify(pinCirclePaint(true)["circle-opacity"])).toContain("0.75");
  });
});
