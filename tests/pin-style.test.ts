import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DataCenterDetail from "../components/DataCenterDetail";
import { siteFeatures } from "../components/data-center-layers";
import { COORDINATE_PRECISIONS, distanceEnding, showsApproxDistance, type SitePin } from "../lib/domain";

const pin = (precision: SitePin["precision"]): SitePin => ({
  id: precision,
  name: "Fort Rock Data Center",
  status: "operational",
  reception: null,
  state: "OR",
  precision,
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
      expect(dialog.includes("to an approximate location"), precision).toBe(approximate);
    }
  });
});
