import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PinPreview from "../components/PinPreview";
import dataCenters from "../data/data-centers.json";
import { previewFacts, type DataCenter } from "../lib/domain";
import { parsePins, pinsGeoJson } from "../lib/sites";

const mustang = (dataCenters as DataCenter[]).find((d) => d.id === "beale-project-mustang-claremore-ok")!;

describe("the pin popup", () => {
  it("shows the site's operator from the pin, not a missing-details line", () => {
    const [pin] = parsePins(pinsGeoJson([mustang]));
    const html = renderToStaticMarkup(createElement(PinPreview, { sites: [pin], milesFrom: () => null, onOpen: () => {} }));
    expect(html).toContain(previewFacts(mustang));
    expect(html).not.toContain("Details not loaded");
  });
});
