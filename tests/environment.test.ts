import { describe, expect, it } from "vitest";
import { formatMw, generatorSentence } from "../lib/environment";
import { formatDate } from "../lib/format";

const none = { count: 0, kw: 0 };

describe("generatorSentence", () => {
  it("describes what the permit allows, not what is emitted", () => {
    expect(
      generatorSentence({ emergency: { count: 50, kw: 146000 }, nonEmergency: none, other: none, otherEquipment: false }),
    ).toBe("Permitted to run 50 emergency generators (146 MW).");
  });

  it("lists every kind of generator", () => {
    expect(
      generatorSentence({
        emergency: { count: 1, kw: 2500 },
        nonEmergency: { count: 48, kw: 192000 },
        other: { count: 2, kw: 5500 },
        otherEquipment: false,
      }),
    ).toBe(
      "Permitted to run 1 emergency generator (2.5 MW), 48 non-emergency generators (192 MW) and 2 other generators (5.5 MW).",
    );
  });

  it("doesn't call unlabeled generators 'other' when they're the only ones", () => {
    expect(generatorSentence({ emergency: none, nonEmergency: none, other: { count: 3, kw: 6000 }, otherEquipment: false })).toBe(
      "Permitted to run 3 generators (6 MW).",
    );
  });

  it("is null when the permit lists no generators", () => {
    expect(generatorSentence({ emergency: none, nonEmergency: none, other: none, otherEquipment: true })).toBeNull();
  });
});

describe("formatMw", () => {
  it("rounds large totals and keeps a decimal for small ones", () => {
    expect(formatMw(362100)).toBe("362 MW");
    expect(formatMw(2060)).toBe("2.1 MW");
    expect(formatMw(9000)).toBe("9 MW");
  });
});

describe("formatDate", () => {
  it("formats ISO dates without a timezone shift", () => {
    expect(formatDate("2023-01-06")).toBe("Jan 6, 2023");
  });
});
