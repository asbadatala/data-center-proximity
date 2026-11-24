import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { latestPermits, parseDeqTable, parseGeneratorRows, parseGenerators } from "../scripts/lib/deq";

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
    // 40 emergency and 2 black start units to be built, and 9 emergency units permitted before.
    expect(permit("74242-2")).toEqual({
      generators: {
        emergency: { count: 49, kw: 134750 },
        nonEmergency: none,
        other: { count: 2, kw: 5500 },
        otherEquipment: true,
      },
    });
  });

  it("counts previously permitted tables that follow a footnote", () => {
    // 75 non-emergency units to be built, then 88 + 27 emergency units permitted before; fire pumps are skipped.
    expect(permit("74155-4")).toEqual({
      generators: { emergency: { count: 115, kw: 345000 }, nonEmergency: { count: 75, kw: 225000 }, other: none, otherEquipment: false },
    });
    // Two tables, with a footnote between them, of 48 units each.
    expect(permit("74321-2")).toEqual({
      generators: { emergency: { count: 192, kw: 689280 }, nonEmergency: none, other: none, otherEquipment: false },
    });
  });

  it("doesn't count equipment the permit replaces", () => {
    // "Equipment Being Replaced" lists two 1,825 kW units that are shut down once their replacements start.
    expect(permit("73355-21")).toEqual({
      generators: { emergency: { count: 41, kw: 97825 }, nonEmergency: none, other: none, otherEquipment: false },
    });
  });

  it("reads rows with spelled-out counts, no parentheses, and the engine and generator named separately", () => {
    // "Three Caterpillar engine generator sets, each with model 3412C diesel engine and model SR4B generator".
    expect(permit("73233-8")).toEqual({
      generators: { emergency: { count: 41, kw: 94650 }, nonEmergency: none, other: none, otherEquipment: false },
    });
    expect(permit("72375-9")).toEqual({
      generators: { emergency: { count: 23, kw: 48550 }, nonEmergency: none, other: none, otherEquipment: false },
    });
  });

  it("takes the first rating of a row that lists one per manufacturer", () => {
    // 140 + 120 non-emergency units, each "3,000 ekW (Cummins) ... 3,000 ekW (Caterpillar)", and 13 emergency units.
    expect(permit("74212-3")).toEqual({
      generators: { emergency: { count: 13, kw: 11500 }, nonEmergency: { count: 260, kw: 780000 }, other: none, otherEquipment: false },
    });
  });

  it("leaves unlabeled units in 'other' when the permit also has non-emergency ones", () => {
    expect(permit("73860-16")).toEqual({
      generators: { emergency: { count: 67, kw: 164250 }, nonEmergency: { count: 26, kw: 71500 }, other: { count: 2, kw: 5000 }, otherEquipment: false },
    });
  });

  it("gives up on a scan whose text layer lists descriptions apart from their ratings", () => {
    // Column-ordered text: "Five (5) Caterpillar diesel" comes before the first rating and "fired engine generator sets" after.
    expect(permit("72296-5")).toEqual({ unreadable: "description separated from its rating before 2,000 kWe" });
    // Six rows' descriptions run together before the first rating, which would otherwise count as one generator.
    expect(permit("73199-3")).toEqual({ unreadable: "rows run together before 2000 kW" });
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

describe("parseGeneratorRows", () => {
  // The same tables as tesseract reads them from the page images, one printed line at a time.
  const scan = (id: string) => parseGeneratorRows(fixture(`permits/ocr-${id}.txt`));
  const none = { count: 0, kw: 0 };

  it("counts rows that each start with their count", () => {
    expect(scan("74181-1")).toEqual({
      generators: { emergency: { count: 46, kw: 114000 }, nonEmergency: none, other: none, otherEquipment: false },
    });
    expect(scan("74265-3")).toEqual({
      generators: { emergency: { count: 121, kw: 272250 }, nonEmergency: none, other: none, otherEquipment: false },
    });
  });

  it("gives up when a row's start was garbled, which would drop its generators", () => {
    // "Sixty-two 62)MTU" lost its parenthesis, so its rating lands in the row above.
    expect(scan("74232-2")).toEqual({ unreadable: expect.stringMatching(/^OCR /) });
    // "Thirty (130)" became "hirty (130)" and the 937 bhp engines fell into the previous row.
    expect(scan("74163-9")).toEqual({ unreadable: expect.stringMatching(/^OCR /) });
  });
});

