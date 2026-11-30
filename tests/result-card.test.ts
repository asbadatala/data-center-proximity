import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ResultCard from "../components/ResultCard";
import type { SitePin } from "../lib/domain";
import type { GeocodeResult } from "../lib/geocode";
import { LOCATION_LABEL } from "../lib/locate";

const result: GeocodeResult = {
  status: "ok",
  address: "1 HARRISON ST SE, LEESBURG, VA, 20175",
  lat: 39.11,
  lon: -77.56,
  countyFips: "51107",
  countyName: "Loudoun County",
};

function pin(precision: SitePin["precision"], name: string): SitePin {
  return {
    id: `${precision}-${name}`,
    name,
    operator: "Example Operator",
    status: "operational",
    reception: null,
    state: "VA",
    precision,
    capacityMw: null,
    lat: 39.05,
    lon: -77.5,
  };
}

function markup(precision: SitePin["precision"]) {
  return renderToStaticMarkup(
    createElement(ResultCard, {
      result,
      ranked: [
        { site: pin(precision, "Near Campus"), miles: 1.2 },
        { site: pin("exact", "Far Campus"), miles: 4 },
      ],
      onOpen: () => {},
      onDismiss: () => {},
    }),
  );
}

function section(html: string) {
  return html.slice(html.indexOf("<section"), html.indexOf("</section>"));
}

describe("ResultCard", () => {
  it("lists the nearest sites closest first, each a name and a distance that opens it", () => {
    const html = markup("approximate");
    const card = section(html);
    expect(html).toContain('aria-label="Nearest data centers"');
    expect(card.indexOf("Near Campus")).toBeLessThan(card.indexOf("Far Campus"));
    // Two site rows, plus the air quality info icon.
    expect(card.match(/<button/g)).toHaveLength(3);
    expect(card).toContain('aria-label="About air quality readings"');
    expect(card).toContain("1.2 mi");
    expect(card).toContain("4.0 mi");
    expect(card).toContain("≈");
    expect(card).toContain("approximately");
    // No second step: no details button, no status or capacity, no Next closest heading.
    expect(card).not.toContain("Show distance details");
    expect(card).not.toContain("Next closest");
    expect(card).not.toContain("Operating");
    expect(card).not.toContain("nearest-capacity");
    expect(html).not.toContain("result-details-title");
    const heading = html.slice(html.indexOf('id="result-heading"'), html.indexOf("</h2>"));
    expect(heading).toContain("1 Harrison St SE, Leesburg, VA 20175");
    expect(html).toContain('aria-label="Clear result"');
    // No radius summary, and each row ends in a chevron that says it opens.
    expect(card).not.toMatch(/within \d+ miles?/);
    expect(card.match(/M9 6l6 6-6 6/g)).toHaveLength(2);
  });

  it("keeps air quality folded away, not loaded until opened", () => {
    const card = section(markup("exact"));
    expect(card).toMatch(/<details[^>]*data-testid="air-quality"/);
    expect(card).toContain("Air quality near this address");
    expect(card).not.toContain("nearest-monitor");
  });

  it("names the device location as the point air quality is measured from", () => {
    const html = renderToStaticMarkup(
      createElement(ResultCard, {
        result: { ...result, address: LOCATION_LABEL },
        ranked: [{ site: pin("exact", "Near Campus"), miles: 1.2 }],
        onOpen: () => {},
        onDismiss: () => {},
      }),
    );
    expect(html).toContain("Air quality near your location");
  });

  it("shows at most five sites", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ site: pin("exact", `Site ${i}`), miles: i + 1 }));
    const html = renderToStaticMarkup(createElement(ResultCard, { result, ranked: many, onOpen: () => {}, onDismiss: () => {} }));
    expect(html).toContain("Site 4");
    expect(html).not.toContain("Site 5");
  });

  it("says a ZIP result is a ZIP on the same visible line as any other address", () => {
    const html = renderToStaticMarkup(
      createElement(ResultCard, {
        result: {
          status: "ok",
          address: "ZIP code 20147",
          lat: 39.0419,
          lon: -77.4781,
          countyFips: null,
          countyName: null,
        },
        ranked: [{ site: pin("exact", "Near Campus"), miles: 1.2 }],
        onOpen: () => {},
        onDismiss: () => {},
      }),
    );
    const heading = html.slice(html.indexOf('id="result-heading"'), html.indexOf("</h2>"));
    expect(heading).toContain("ZIP code 20147");
  });

  it("rounds a ZIP centroid to a tenth and marks the distance approximate even for an exact site", () => {
    const html = renderToStaticMarkup(
      createElement(ResultCard, {
        result: {
          status: "ok",
          address: "ZIP code 20147",
          lat: 39.0419,
          lon: -77.4781,
          countyFips: null,
          countyName: null,
        },
        ranked: [{ site: pin("exact", "Near Campus"), miles: 0.15 }],
        onOpen: () => {},
        onDismiss: () => {},
      }),
    );
    const card = section(html);
    expect(card).toContain("≈");
    expect(card).toContain("0.2");
    expect(card).not.toContain("0.15");
  });

  it("drops the approx mark for an exact pin and an address pin", () => {
    for (const precision of ["exact", "address"] as const) {
      const row = section(markup(precision));
      const first = row.slice(row.indexOf("Near Campus"), row.indexOf("Far Campus"));
      expect(first).not.toContain("≈");
    }
  });
});
