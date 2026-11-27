import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AppMenu from "../components/AppMenu";
import { CANCELLED_PIN } from "../components/data-center-layers";
import FiltersMenu from "../components/FiltersMenu";
import LayersMenu from "../components/LayersMenu";
import { DATA_CENTER_STATUSES, type DataCenterStatus } from "../lib/domain";

describe("settings copy", () => {
  it("counts every tracked site and shows a swatch for cancelled ones", () => {
    const html = renderToStaticMarkup(createElement(AppMenu, { siteCount: 2535, basemap: "default" }));
    expect(html).toContain("2,535 tracked data centers");
    expect(html).not.toContain("operating and planned");
    expect(html).toContain("Cancelled or withdrawn");
    expect(html).toContain(CANCELLED_PIN);
  });
});

describe("filter counts", () => {
  it("puts thousands separators on the status counts", () => {
    const counts = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
    counts.operational = 1257;
    counts.cancelled = 170;
    const html = renderToStaticMarkup(
      createElement(FiltersMenu, {
        selected: new Set(DATA_CENTER_STATUSES),
        counts,
        disputedOnly: false,
        disputedCount: 1528,
        onToggle: () => {},
        onDisputedOnlyChange: () => {},
        onReset: () => {},
      }),
    );
    expect(html).toContain("1,257");
    expect(html).toContain("1,528");
    expect(html).not.toContain(">1257<");
  });
});

describe("layers sheet", () => {
  it("anchors to the bottom of the screen, the way Filters and Settings do", () => {
    const html = renderToStaticMarkup(
      createElement(LayersMenu, { layers: { basemap: "default", sites: true, streams: false }, onChange: () => {} }),
    );
    expect(html).toContain("top-auto");
    expect(html).toContain("bottom-0");
  });
});
