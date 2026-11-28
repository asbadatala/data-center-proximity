import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LayersMenu from "../components/LayersMenu";
import StreamDetail from "../components/StreamDetail";
import StreamPopup from "../components/StreamPopup";
import { segmentLabel, setStreamPopupHidden } from "../components/stream-popup";
import type { Waterbody } from "../lib/attains";
import type { StreamProperties } from "../lib/environment";
import type { StreamAssessment, StreamAssessments } from "../lib/stream-assessments";
import { applyStreamResult, beginStreamPopup } from "../lib/stream-popup-state";
import MethodologyPage from "../app/methodology/page";

const data: StreamAssessments = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-rest", "stream-assessments-sample.json"), "utf8"));
const sfbr = data.units["VAN-A09R_SOR01A04"];

const broadRun = (id: string): StreamProperties => ({
  id,
  name: "Broad Run",
  org: "21VASWCB",
  category: "5",
  causes: "bacteria (pathogens)",
  cycle: 2026,
});

function popupText(props: StreamProperties, assessment: typeof sfbr | null = sfbr): string {
  const click = { props, miles: null, lngLat: [0, 0] as [number, number] };
  const opened = beginStreamPopup(null, click);
  const found: Waterbody = assessment
    ? { status: "ok", source: "rest", asOf: "2026-11-24", org: props.org, assessment }
    : { status: "unavailable" };
  const model = applyStreamResult(opened, opened.token, { ok: true, found })!;
  return renderToStaticMarkup(createElement(StreamPopup, { model, onDetails: () => {}, onRetry: () => {} }));
}

const layers = (streams: boolean) =>
  renderToStaticMarkup(createElement(LayersMenu, { layers: { basemap: "default", sites: true, streams }, onChange: () => {} }));

describe("stream segments that share a name", () => {
  it("names the assessment unit in the popup so two Broad Runs can be told apart", () => {
    expect(segmentLabel("VAN-A09R_BRB01A00")).toBe("Segment VAN-A09R_BRB01A00");
    expect(segmentLabel("VAN-A19R_BRU02A00")).not.toBe(segmentLabel("VAN-A09R_BRB01A00"));
    expect(popupText(broadRun("VAN-A09R_BRB01A00"))).toContain("Segment VAN-A09R_BRB01A00");
    expect(popupText(broadRun("VAN-A19R_BRU02A00"))).toContain("Segment VAN-A19R_BRU02A00");
    expect(popupText(broadRun("VAN-A09R_BRB01A00"), null)).toContain("Segment VAN-A09R_BRB01A00");
  });

  it("names the same segment in the detail dialog", () => {
    if (sfbr.latest.status !== "awaiting" || !sfbr.approved) throw new Error("fixture should be awaiting EPA approval");
    const html = renderToStaticMarkup(
      createElement(StreamDetail, {
        id: "VAN-A09R_BRB01A00",
        name: "Broad Run",
        org: "21VASWCB",
        asOf: "2026-11-24",
        assessment: {
          latest: { ...sfbr.latest, tmdl: { ...sfbr.latest.tmdl, scheduled: 2020 } },
          approved: sfbr.approved,
        },
        milesFromHome: null,
        onClose: () => {},
      }),
    );
    const text = html.replaceAll("&#x27;", "'").replaceAll("&apos;", "'");
    expect(text).toContain("Broad Run");
    expect(text).toContain("Segment VAN-A09R_BRB01A00");
    expect(text).toContain("The state scheduled one for 2020; it hasn't been completed yet.");
  });
});

function detailMarkup(assessment: StreamAssessment, name = "Richland Creek"): string {
  return renderToStaticMarkup(
    createElement(StreamDetail, {
      id: "GA-RICHLAND",
      name,
      org: "21GAEPD",
      asOf: "2026-11-24",
      assessment,
      milesFromHome: null,
      onClose: () => {},
    }),
  );
}

describe("uses when one assessment year is published", () => {
  const approved = sfbr.approved;
  if (!approved) throw new Error("fixture should include an EPA-approved cycle");

  it("puts each use beside its status and the year in the caption", () => {
    const html = detailMarkup({ latest: { ...approved, cycle: 2026 } });
    expect(html).toContain("EPA-approved 2026 assessment · Category 5");
    expect(html).not.toContain("EPA category 5 in 2026.");
    expect(html).not.toContain('scope="col"');
    expect(html).not.toContain("table-fixed");
    expect(html).toContain("w-max");
    expect(html).toContain("<dt");
    expect(html).toContain("Swimming and recreation");
    expect(html).toContain("Impaired");
    expect(html).toContain("Meets standards");
  });

  it("names an unapproved cycle in that same caption", () => {
    if (sfbr.latest.status !== "awaiting") throw new Error("fixture should be awaiting EPA approval");
    const html = detailMarkup({ latest: sfbr.latest, approved: null });
    expect(html).toContain("2026 assessment awaiting EPA approval · Category 5");
    expect(html).not.toContain('scope="col"');
  });
});

describe("uses when two assessment years are published", () => {
  it("keeps the year columns and the category line", () => {
    if (!sfbr.approved) throw new Error("fixture should include an EPA-approved cycle");
    const html = detailMarkup({ latest: sfbr.latest, approved: sfbr.approved }, "South Fork Broad Run");
    expect(html).toContain("EPA category 5 in 2026, 5 in 2024.");
    expect(html).toContain('scope="col"');
    expect(html).toContain("Awaiting EPA");
    expect(html).toContain("Changed since 2024");
    expect(html).toContain("table-fixed");
  });
});

describe("the stream popup behind the detail dialog", () => {
  it("hides the map popup while the dialog is open and shows it again after", () => {
    const popup = { hidden: false };
    const card = { closest: (sel: string) => (sel === ".maplibregl-popup" ? popup : null) };
    const root = { querySelector: (sel: string) => (sel === "[data-testid=stream-popup]" ? card : null) };
    setStreamPopupHidden(true, root as unknown as ParentNode);
    expect(popup.hidden).toBe(true);
    setStreamPopupHidden(false, root as unknown as ParentNode);
    expect(popup.hidden).toBe(false);
  });
});

describe("finding the impaired streams layer", () => {
  it("leaves streams off, with no hint on the map", () => {
    const html = layers(false);
    expect(html).not.toContain("Impaired streams are in Layers");
    expect(html).toContain("Impaired streams");
  });

  it("says streams show at neighborhood level once the layer is on", () => {
    const html = layers(true);
    expect(html).not.toContain("Impaired streams are in Layers");
    expect(html).toContain("shown at neighborhood level");
    expect(html).not.toContain("shown when you zoom in");
    expect(html).not.toContain("street level");
  });

  it("describes the methodology zoom as neighborhood level", () => {
    const html = renderToStaticMarkup(createElement(MethodologyPage) as ReactNode);
    expect(html).toContain("Zoom in to neighborhood level");
    expect(html).not.toContain("street level");
  });
});
