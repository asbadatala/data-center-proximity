import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LayersMenu from "../components/LayersMenu";
import StreamDetail from "../components/StreamDetail";
import { segmentLabel, setStreamPopupHidden, streamPopupContent } from "../components/stream-popup";
import type { StreamProperties } from "../lib/environment";
import type { StreamAssessments } from "../lib/stream-assessments";
import MethodologyPage from "../app/methodology/page";

const data: StreamAssessments = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-rest", "stream-assessments-sample.json"), "utf8"));
const sfbr = data.units["VAN-A09R_SOR01A04"];

class FakeNode {
  className = "";
  textContent = "";
  children: FakeNode[] = [];
  dataset: Record<string, string> = {};
  append(...nodes: FakeNode[]) {
    this.children.push(...nodes);
  }
  setAttribute() {}
  addEventListener() {}
}

const texts = (node: FakeNode): string[] => [node.textContent, ...node.children.flatMap(texts)].filter(Boolean);

function installDocument() {
  globalThis.document = { createElement: () => new FakeNode() } as unknown as Document;
}

const broadRun = (id: string): StreamProperties => ({
  id,
  name: "Broad Run",
  org: "21VASWCB",
  category: "5",
  causes: "bacteria (pathogens)",
  cycle: 2026,
});

function popupText(props: StreamProperties, assessment: typeof sfbr | null = sfbr): string[] {
  installDocument();
  return texts(streamPopupContent(props, null, assessment) as unknown as FakeNode);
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

describe("finding the impaired streams layer", () => {
  it("labels the layers control while streams are off, and leaves them off", () => {
    const html = layers(false);
    expect(html).toContain("Impaired streams are in Layers");
    expect(html).toContain("Impaired streams");
  });

  it("drops the label once the layer is on, and says streams show at neighborhood level", () => {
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
