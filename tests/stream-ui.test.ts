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
import type { StreamAssessments } from "../lib/stream-assessments";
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

function popupText(props: StreamProperties, assessment: typeof sfbr | null = sfbr, miles: number | null = null): string {
  const click = { props, miles, lngLat: [0, 0] as [number, number] };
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

describe("finding the impaired waters layer", () => {
  it("leaves streams off, with no hint on the map", () => {
    const html = layers(false);
    expect(html).not.toContain("Impaired streams are in Layers");
    expect(html).toContain("Impaired waters");
  });

  it("keeps the explanation behind an info icon once the layer is on, not in a paragraph", () => {
    const html = layers(true);
    expect(html).not.toContain("Impaired streams are in Layers");
    expect(html).toContain('aria-label="About impaired waters"');
    expect(html).toContain('href="/methodology#impaired-waters"');
    expect(html).not.toContain("shown at neighborhood level");
    expect(html).not.toContain("street level");
  });

  it("describes the methodology zoom as neighborhood level", () => {
    const html = renderToStaticMarkup(createElement(MethodologyPage) as ReactNode);
    expect(html).toContain("Zoom in to neighborhood level");
    expect(html).not.toContain("street level");
  });
});

describe("the streams zoom note", () => {
  const panel = (streams: boolean, streamsTooFar: boolean) =>
    renderToStaticMarkup(createElement(LayersMenu, { layers: { basemap: "default", sites: true, streams }, onChange: () => {}, streamsTooFar }));

  it("sits under the Impaired waters toggle when the layer is on and the map is too far out", () => {
    expect(panel(true, true)).toContain("Zoom in closer to see them");
  });

  it("is gone once the map is close enough, or while the layer is off", () => {
    expect(panel(true, false)).not.toContain("Zoom in closer");
    expect(panel(false, true)).not.toContain("Zoom in closer");
  });
});

describe("the stream popup", () => {
  it("leads with the distance as a number, and lists each problem on its own line", () => {
    const html = popupText(broadRun("VAN-A09R_BRB01A00"), sfbr, 4.1);
    expect(html).toContain('data-testid="stream-distance"');
    expect(html).toContain("4.1 miles away");
    expect(html.indexOf("4.1 miles away")).toBeLessThan(html.indexOf("Broad Run"));
    expect(html).not.toContain("from the address you searched");
    expect(html).toContain('aria-label="Problems"');
  });

  it("has no distance when nothing was searched", () => {
    expect(popupText(broadRun("VAN-A09R_BRB01A00"))).not.toContain('data-testid="stream-distance"');
  });
});
