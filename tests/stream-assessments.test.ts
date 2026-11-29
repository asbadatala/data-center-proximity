import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  approvedCycle,
  causeLabel,
  compareCauses,
  compareUses,
  headline,
  problems,
  reportUrl,
  resolvedCauses,
  sourceLabels,
  tmdlSummary,
  type Cycle,
  type StreamAssessments,
} from "../lib/stream-assessments";

const data: StreamAssessments = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-rest", "stream-assessments-sample.json"), "utf8"));
const sfbr = data.units["VAN-A09R_SOR01A04"];
const piney = data.units["VAN-A01R_PIA01A00"];
const approved = approvedCycle(sfbr)!;

// Two real units (see tests/fixtures/attains-rest), in the format scripts/build-environment.ts writes.
describe("stream assessment sidecar", () => {
  it("marks the newest cycle as awaiting approval and keeps the approved one beside it", () => {
    expect(sfbr.latest).toMatchObject({ cycle: 2026, status: "awaiting" });
    expect(approved).toMatchObject({ cycle: 2024, status: "approved" });
  });

  it("links How's My Waterway for each cycle", () => {
    expect(reportUrl(data.org, "VAN-A09R_SOR01A04", 2026)).toBe("https://mywaterway.epa.gov/waterbody-report/21VASWCB/VAN-A09R_SOR01A04/2026");
  });
});

describe("problems", () => {
  it("lists each impaired use as its own short phrase, the swimming cause named", () => {
    expect(problems(sfbr.latest)).toEqual(["Not safe for swimming (E. coli)", "Aquatic life impaired"]);
  });

  it("is empty when no use is impaired", () => {
    expect(problems({ ...sfbr.latest, uses: [{ use: "Wildlife", status: "F" }] })).toEqual([]);
  });
});

describe("headline", () => {
  it("names the swimming cause and the other impaired uses in plain words", () => {
    expect(headline(sfbr.latest)).toBe("Not safe for swimming (E. coli) · Aquatic life impaired");
  });

  it("falls back to the EPA category when no use is impaired", () => {
    expect(headline({ ...sfbr.latest, uses: [{ use: "Wildlife", status: "F" }] })).toBe("Listed as impaired by EPA (category 5)");
  });

  it("caps a long list", () => {
    const uses = ["Recreation", "Aquatic Life", "Fish Consumption", "Wildlife"].map((use) => ({ use, status: "N" as const }));
    expect(headline({ ...sfbr.latest, uses })).toMatch(/ · \+2 more$/);
  });
});

describe("comparing the newest cycle with the newest approved one", () => {
  it("flags only the uses whose status changed", () => {
    const rows = compareUses(sfbr.latest, approved);
    expect(rows.filter((r) => r.changed)).toEqual([{ use: "Fish Consumption", latest: "I", approved: "F", changed: true }]);
    expect(rows.find((r) => r.use === "Recreation")).toEqual({ use: "Recreation", latest: "N", approved: "N", changed: false });
  });

  it("flags nothing when there is no approved cycle to compare", () => {
    expect(compareUses(sfbr.latest, null).some((r) => r.changed)).toBe(false);
  });

  it("marks new causes and lists resolved ones", () => {
    const withNew: Cycle = { ...sfbr.latest, causes: [...sfbr.latest.causes, { name: "SEDIMENT", uses: ["Aquatic Life"], since: 2026 }] };
    expect(compareCauses(withNew, approved).map((c) => [c.name, c.isNew])).toEqual([
      ["BENTHIC MACROINVERTEBRATES BIOASSESSMENTS", false],
      ["ESCHERICHIA COLI (E. COLI)", false],
      ["SEDIMENT", true],
    ]);
    expect(resolvedCauses({ ...sfbr.latest, causes: [] }, approved)).toHaveLength(2);
  });
});

describe("sources and cleanup plan", () => {
  it("labels the map service's cause groups, keeping acronyms as written", () => {
    expect(["PCBs", "PFAS", "pH", "low oxygen"].map(causeLabel)).toEqual(["PCBs", "PFAS", "pH", "Low oxygen"]);
  });

  it("shows an unknown source as Unknown", () => {
    expect(sourceLabels(sfbr.latest)).toEqual(["Unknown"]);
  });

  it("names no TMDL when the actions service returned none, and shows its schedule instead", () => {
    expect(tmdlSummary(sfbr.latest, 2026)).toEqual({ title: "No cleanup plan (TMDL) yet", detail: ["The state scheduled one for 2026", "High priority"] });
  });

  it("says a scheduled year that has passed has not been completed", () => {
    const past = { ...sfbr.latest, tmdl: { ...sfbr.latest.tmdl, scheduled: 2020 } };
    expect(tmdlSummary(past, 2026)).toEqual({
      title: "No cleanup plan (TMDL) yet",
      detail: ["The state scheduled one for 2020; it hasn't been completed yet.", "High priority"],
    });
  });

  it("keeps a current or future scheduled year as a schedule", () => {
    const future = { ...sfbr.latest, tmdl: { ...sfbr.latest.tmdl, scheduled: 2030 } };
    expect(tmdlSummary(future, 2026).detail[0]).toBe("The state scheduled one for 2030");
    expect(tmdlSummary(sfbr.latest, 2026).detail[0]).toBe("The state scheduled one for 2026");
  });

  it("does not call an approved plan unfinished when an older year is still on the record", () => {
    expect(tmdlSummary({ ...piney.latest, tmdl: { ...piney.latest.tmdl, scheduled: 2018 } }, 2026).title).toBe("Cleanup plan (TMDL) approved");
  });

  it("names the TMDL the actions service returned", () => {
    expect(tmdlSummary(piney.latest)).toEqual({ title: "Cleanup plan (TMDL) approved", detail: ["Piney Run Watershed, approved 2004"] });
  });
});
