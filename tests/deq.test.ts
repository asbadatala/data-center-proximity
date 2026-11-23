import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { latestPermits, parseDeqTable, parseGenerators } from "../scripts/lib/deq";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("parseDeqTable", () => {
  // Rows trimmed from an Internet Archive copy of DEQ's "Issued air permits for data centers" page.
  const rows = parseDeqTable(fixture("deq-table.html"));

  it("reads every permit row", () => {
    expect(rows).toHaveLength(10);
    expect(rows.find((r) => r.registration === "74247-1")).toEqual({
      facility: "Aligned Data Centers IAD03",
      registration: "74247-1",
      issued: "2023-01-06",
      program: "Article 6 - mNSR",
      locality: "Loudoun Co.",
      jurisdiction: "loudoun",
      pdfUrl: "https://www.deq.virginia.gov/home/showpublisheddocument/25992/638633943624630000",
    });
  });

  it("removes stray spaces from registration numbers", () => {
    expect(rows.map((r) => r.registration)).toContain("74063-5");
  });

  it("leaves jurisdictions outside the covered area unset", () => {
    expect(rows.filter((r) => r.jurisdiction === null).map((r) => r.locality)).toEqual(["Russell Co.", "Wise Co."]);
  });

  it("keeps only the most recent permit for each registration", () => {
    const latest = latestPermits(rows);
    expect(latest.filter((r) => r.registration.startsWith("73370-")).map((r) => r.registration)).toEqual(["73370-16"]);
    expect(latest).toHaveLength(rows.length - 2);
  });
});

describe("parseGenerators", () => {
  // Equipment tables from real permit PDFs, as pdf.js extracts them.
  const permit = (id: string) => parseGenerators(fixture(`permits/${id}.txt`));
  const none = { count: 0, kw: 0 };

  it("counts a plain table of emergency generators", () => {
    expect(permit("74247-1")).toEqual({
      generators: { emergency: { count: 50, kw: 146000 }, nonEmergency: none, other: none, otherEquipment: false },
    });
  });

  it("separates emergency and non-emergency generators", () => {
    expect(permit("73946-6")).toEqual({
      generators: {
        emergency: { count: 38, kw: 96300 },
        nonEmergency: { count: 48, kw: 192000 },
        other: none,
        otherEquipment: false,
      },
    });
    expect(permit("74301-1")).toEqual({
      generators: {
        emergency: { count: 7, kw: 9000 },
        nonEmergency: { count: 166, kw: 456500 },
        other: none,
        otherEquipment: false,
      },
    });
  });

  it("adds up reference number ranges across many rows", () => {
    expect(permit("74161-5")).toEqual({
      generators: { emergency: { count: 159, kw: 362100 }, nonEmergency: none, other: none, otherEquipment: false },
    });
  });

  it("keeps black start units apart and notes turbines without counting them", () => {
    expect(permit("74242-2")).toEqual({
      generators: {
        emergency: { count: 40, kw: 110000 },
        nonEmergency: none,
        other: { count: 2, kw: 5500 },
        otherEquipment: true,
      },
    });
  });

  it("gives up when the permit's own numbers disagree", () => {
    expect(permit("74232-2")).toEqual({ unreadable: "reference ranges cover 60 units but the row says 62" });
  });

  it("gives up when table rows run together", () => {
    expect(permit("73162-3")).toEqual({ unreadable: "rows run together before 2060 kW" });
  });

  it("gives up without an equipment table", () => {
    expect(parseGenerators("This permit has no table.")).toEqual({ unreadable: expect.any(String) });
  });
});
