import { describe, expect, it } from "vitest";
import { classifiers, evenSample, polygonCentroid, sqlIn } from "../scripts/lib/parcels";

describe("land use classification", () => {
  it("maps Loudoun planning land uses", () => {
    expect(classifiers.loudoun({ LU_USE: "RES_SFD" })).toBe("owner");
    expect(classifiers.loudoun({ LU_USE: "RES_MFST" })).toBe("owner");
    expect(classifiers.loudoun({ LU_USE: "RES_MFA" })).toBe("rental");
    expect(classifiers.loudoun({ LU_USE: "COM_DATA_CENTER" })).toBeNull();
  });

  it("maps Fairfax descriptions regardless of stray whitespace", () => {
    expect(classifiers.fairfax({ LUC_DESC: "Single-family, Detached " })).toBe("owner");
    expect(classifiers.fairfax({ LUC_DESC: "High rise apartments condo(=>9  comm)" })).toBe("owner");
    expect(classifiers.fairfax({ LUC_DESC: "Garden Apartments rental ( =<4 story)" })).toBe("rental");
    expect(classifiers.fairfax({ LUC_DESC: "Condominium Office (< = 4 stories)" })).toBeNull();
    expect(classifiers.fairfax({ LUC_DESC: null })).toBeNull();
  });

  it("maps Prince William use codes and skips homes held for data centers", () => {
    expect(classifiers.prince_william({ CAMA_USECODE: "011", UseDescription: "SFD Detached" })).toBe("owner");
    expect(classifiers.prince_william({ CAMA_USECODE: "041" })).toBe("owner");
    expect(classifiers.prince_william({ CAMA_USECODE: "050" })).toBe("rental");
    expect(classifiers.prince_william({ CAMA_USECODE: "011", UseDescription: "DataCenter - SFD Detached" })).toBeNull();
    expect(classifiers.prince_william({ CAMA_USECODE: "092" })).toBeNull();
  });

  it("maps Manassas codes, with the R suffix meaning rental", () => {
    expect(classifiers.manassas({ USE_CODE: "205" })).toBe("owner");
    expect(classifiers.manassas({ USE_CODE: "205R" })).toBe("rental");
    expect(classifiers.manassas({ USE_CODE: "200C" })).toBe("rental");
    expect(classifiers.manassas({ USE_CODE: "101V" })).toBeNull();
  });

  it("maps Manassas Park land book classes", () => {
    expect(classifiers.manassas_park({ taxStateCl: "10" })).toBe("owner");
    expect(classifiers.manassas_park({ taxStateCl: "42" })).toBe("rental");
    expect(classifiers.manassas_park({ taxStateCl: "41" })).toBeNull();
  });
});

describe("evenSample", () => {
  it("returns everything when there are fewer ids than requested", () => {
    expect(evenSample([3, 1, 2], 10)).toEqual([1, 2, 3]);
  });

  it("returns the requested count, spread across the range, regardless of input order", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const a = evenSample(ids, 10);
    const b = evenSample([...ids].reverse(), 10);
    expect(a).toHaveLength(10);
    expect(a).toEqual(b);
    expect(a[0]).toBe(1);
    expect(a[9]).toBeGreaterThan(900);
  });
});

describe("polygonCentroid", () => {
  it("finds the center of a square", () => {
    const square = [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]];
    expect(polygonCentroid(square)).toEqual([1, 1]);
  });

  it("uses the largest ring of a multi-part parcel", () => {
    const rings = [
      [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
      [[10, 10], [14, 10], [14, 14], [10, 14], [10, 10]],
    ];
    expect(polygonCentroid(rings)).toEqual([12, 12]);
  });

  it("returns null for empty or degenerate geometry", () => {
    expect(polygonCentroid([])).toBeNull();
    expect(polygonCentroid([[[0, 0], [1, 1]]])).toBeNull();
  });
});

describe("sqlIn", () => {
  it("quotes and escapes values", () => {
    expect(sqlIn("F", ["a", "o'b"])).toBe("F IN ('a','o''b')");
  });
});
