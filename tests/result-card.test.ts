import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ResultCard from "../components/ResultCard";
import type { SitePin } from "../lib/domain";
import type { GeocodeResult } from "../lib/geocode";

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
  it("keeps the distance answer on one button and leaves the rest closed", () => {
    const html = markup("approximate");
    const card = section(html);
    expect(card.match(/<button/g)).toHaveLength(1);
    expect(card).toContain('aria-label="Show distance details"');
    expect(card).toContain('Distance To Data Center (<abbr title="Distance To Data Center" class="no-underline">DTDC</abbr>)');
    expect(card).not.toContain("DTDC · Distance to Data Center");
    expect(card).toContain("≈");
    expect(card).toContain("approximately");
    expect(card).toContain("Near Campus");
    expect(card).toContain('data-testid="result-name"');
    expect(card).toMatch(/data-testid="result-name" class="[^"]*line-clamp-2/);
    expect(card).not.toContain("truncate font-medium");
    expect(card).toContain('data-testid="result-capacity"');
    expect(card).toMatch(/data-testid="result-capacity" class="[^"]*\bblock\b/);
    expect(card).toContain('data-testid="result-details-arrow"');
    expect(card).toMatch(/data-testid="result-details-arrow" class="[^"]*\bsize-11\b/);
    expect(card).toContain("M9 6l6 6-6 6");
    const heading = html.slice(html.indexOf('id="result-heading"'), html.indexOf("</h2>"));
    expect(heading).toContain("1 Harrison St SE, Leesburg, VA 20175");
    expect(heading).toContain("truncate");
    expect(heading).not.toContain("sr-only");
    expect(card).not.toContain("M6 9l6 6 6-6");
    expect(card).not.toContain("Air quality nearby");
    expect(card).not.toContain("Approximate location");
    expect(card).not.toContain("precision-note");
    expect(card).not.toContain("nearest-monitor");
    expect(card).not.toContain("air-quality-toggle");
    expect(card).not.toContain("Next closest");
    expect(card).not.toContain("air-permit-line");
    expect(html).toContain('aria-label="Clear result"');
    expect(html).not.toContain("result-details-title");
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
    expect(heading).not.toContain("sr-only");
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
    expect(card).toContain("approximately");
    expect(card).toContain("0.2");
    expect(card).not.toContain("0.15");
  });

  it("drops the approx mark for an exact pin and an address pin", () => {
    for (const precision of ["exact", "address"] as const) {
      const card = section(markup(precision));
      expect(card).not.toContain("≈");
      expect(card).not.toContain("Approximate location");
      expect(card).not.toContain("Placed from a street address");
      expect(card).not.toContain("Exact site location");
    }
  });
});
