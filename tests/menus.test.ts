import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CANCELLED_PIN, DENIED_PIN } from "../components/data-center-layers";
import LayersMenu from "../components/LayersMenu";
import MapCredit from "../components/MapCredit";
import { DATA_CENTER_STATUSES, type DataCenterStatus } from "../lib/domain";

describe("what moved out of Settings", () => {
  const all = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 1])) as Record<DataCenterStatus, number>;
  const html = renderToStaticMarkup(
    createElement(LayersMenu, { layers: { basemap: "default", sites: true, streams: true }, onChange: () => {}, filters: filters(all) }),
  );

  it("puts the theme and an About link in Layers", () => {
    expect(html).toContain('aria-label="Theme"');
    expect(html).toContain('href="/methodology"');
    expect(html).toContain("About this map");
  });

  it("draws each status's map dot beside it, and explains the hollow dot", () => {
    expect(html).toContain(CANCELLED_PIN);
    expect(html).toContain(DENIED_PIN);
    expect(html).toContain("A hollow dot is an approximate location.");
  });

  it("puts the streams note behind an info icon instead of a paragraph", () => {
    expect(html).toContain('aria-label="About impaired waters"');
    expect(html).toMatch(/role="tooltip" hidden=""/);
    expect(html).not.toContain("shown at neighborhood level");
  });

  it("links the map credit to the sources on the methodology page", () => {
    const credit = renderToStaticMarkup(createElement(MapCredit, { basemap: "default" }));
    expect(credit).toContain('href="/methodology#sources"');
    expect(credit).toContain("How Close · © OpenStreetMap · Sue registry");
  });
});

describe("filter counts", () => {
  it("puts thousands separators on the status counts", () => {
    const counts = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
    counts.operational = 1257;
    counts.cancelled = 170;
    const html = renderToStaticMarkup(
      createElement(LayersMenu, { layers: { basemap: "default", sites: true, streams: false }, onChange: () => {}, filters: filters(counts) }),
    );
    expect(html).toContain("1,257");
    expect(html).not.toContain(">1257<");
  });
});

const filters = (counts: Record<DataCenterStatus, number>, selected: Set<DataCenterStatus> = new Set(DATA_CENTER_STATUSES)) => ({
  shown: 2107,
  selected,
  counts,
  onToggle: () => {},
});

describe("status filters in the layers panel", () => {
  const zero = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
  const panel = (sites: boolean, selected?: Set<DataCenterStatus>) =>
    renderToStaticMarkup(
      createElement(LayersMenu, { layers: { basemap: "default", sites, streams: false }, onChange: () => {}, filters: filters(zero, selected) }),
    );

  it("sits under Data centers while that layer is on, folded away until opened", () => {
    const html = panel(true);
    expect(html).toContain('aria-label="Data center statuses" aria-expanded="false"');
    expect(html).toMatch(/<div[^>]*hidden=""[^>]*><fieldset>/);
    expect(html).not.toContain(">Status<");
    expect(html.indexOf("Data centers")).toBeLessThan(html.indexOf("Operating"));
    expect(html.indexOf("Operating")).toBeLessThan(html.indexOf("Impaired waters"));
    expect(html).not.toContain("contested");
  });

  it("puts the number of sites on the map beside Data centers", () => {
    const html = panel(true);
    expect(html.slice(html.indexOf("Data centers"), html.indexOf("Operating"))).toContain("2,107");
  });

  it("hides with the layer, and the button never counts filters", () => {
    const some = new Set(DATA_CENTER_STATUSES.filter((s) => s !== "cancelled"));
    expect(panel(false, some)).not.toContain("Operating");
    expect(panel(false, some)).not.toContain("Data center statuses");
    expect(panel(true, some)).toContain('aria-label="Map layers"');
    expect(panel(true, some)).not.toContain("filter on");
  });
});

describe("layers sheet", () => {
  it("anchors to the bottom of the screen on a phone", () => {
    const html = renderToStaticMarkup(
      createElement(LayersMenu, { layers: { basemap: "default", sites: true, streams: false }, onChange: () => {} }),
    );
    expect(html).toContain("top-auto");
    expect(html).toContain("bottom-0");
  });
});
