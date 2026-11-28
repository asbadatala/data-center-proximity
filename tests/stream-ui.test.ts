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
  const year = (uses: { use: string; status: "F" | "N" | "I" | "X" }[]) =>
    detailMarkup({ latest: { ...approved, cycle: 2026, category: "5", uses } });

  it("lists impaired uses before ones that meet standards, badge beside the name", () => {
    // Richland Creek, TN05130202314_2000, EPA-approved 2026.
    const html = year([
      { use: "Fish and Aquatic Life", status: "N" },
      { use: "Recreation", status: "N" },
      { use: "Irrigation", status: "F" },
      { use: "Livestock Watering and Wildlife", status: "F" },
    ]);
    const fish = html.indexOf("Fish and aquatic life");
    const swimming = html.indexOf("Swimming and recreation");
    const irrigation = html.indexOf("Irrigation");
    const livestock = html.indexOf("Livestock watering and wildlife");
    expect(fish).toBeGreaterThanOrEqual(0);
    expect(fish).toBeLessThan(swimming);
    expect(swimming).toBeLessThan(irrigation);
    expect(irrigation).toBeLessThan(livestock);
    expect(html).toContain("EPA-approved 2026 assessment · Category 5");
    expect(html).not.toContain("justify-between");
    expect(html).not.toContain("Not enough data");
    expect(html).not.toContain('scope="col"');
  });

  it("collapses uses with no data under the scored ones", () => {
    // Pike Cr., MO_2815.00: one impaired use and five without data.
    const html = year([
      { use: "Irrigation", status: "I" },
      { use: "SECONDARY CONTACT RECREATION", status: "I" },
      { use: "Human Health Protection", status: "I" },
      { use: "Livestock and Wildlife Protection", status: "I" },
      { use: "Warm Water Habitat", status: "N" },
      { use: "Unclassified with General Criteria Protections", status: "I" },
    ]);
    const list = html.slice(html.indexOf('aria-label="Assessed uses"'), html.indexOf("</ul>"));
    expect(list).toContain("Warm water habitat");
    expect(list).toContain("Impaired");
    expect(list).not.toContain("Irrigation");
    expect(html).toContain("Not enough data: Irrigation, Secondary contact recreation, +3 more");
    expect(html).toContain("<details");
    expect(html).toContain("Human health protection");
    expect(html).toContain("Unclassified with general criteria protections");
    expect(html).toContain("EPA-approved 2026 assessment · Category 5");
  });

  it("uses a plain sentence when every use lacks data", () => {
    const html = detailMarkup({
      latest: {
        ...approved,
        cycle: 2026,
        category: "5",
        causes: [],
        sources: [],
        uses: [
          { use: "Irrigation", status: "I" },
          { use: "Wildlife", status: "I" },
          { use: "Agriculture", status: "X" },
        ],
      },
    });
    expect(html).toContain("Not enough data for irrigation and wildlife. Not assessed for farm use.");
    expect(html).not.toContain('aria-label="Assessed uses"');
    expect(html).not.toContain("<details");
    expect(html).not.toContain("Meets standards");
    expect(html).not.toContain("bg-red-50");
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
