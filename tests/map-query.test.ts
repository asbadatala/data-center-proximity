import { describe, expect, it } from "vitest";
import {
  ASK_QUESTION_MAX,
  DEFAULT_RADIUS_MI,
  draftToQuery,
  mapQuerySchema,
  normalizeQuestion,
  queryChips,
  withoutChip,
  type MapQuery,
  type ModelDraft,
} from "../lib/map-query";

const emptyDraft = (): ModelDraft => ({
  supported: true,
  place: null,
  radius_mi: null,
  states: [],
  county: null,
  status: [],
  operator: null,
  reception: [],
  facility_type: null,
  capacity_mw_min: null,
  capacity_mw_max: null,
  sort: null,
  limit: null,
});

describe("mapQuerySchema", () => {
  it("accepts a place with a radius and rejects a radius with no place", () => {
    const near = mapQuerySchema.safeParse({
      mode: "near",
      place: "Columbus, Ohio",
      radius_mi: 20,
      sort: "distance",
      states: [],
      county: null,
      status: ["operational"],
      operator: null,
      reception: [],
      facility_type: null,
      capacity_mw_min: 100,
      capacity_mw_max: null,
      limit: 50,
    });
    expect(near.success).toBe(true);

    const radiusWithoutPlace = mapQuerySchema.safeParse({
      mode: "near",
      radius_mi: 20,
      sort: "distance",
      states: [],
      county: null,
      status: [],
      operator: null,
      reception: [],
      facility_type: null,
      capacity_mw_min: null,
      capacity_mw_max: null,
      limit: 50,
    });
    expect(radiusWithoutPlace.success).toBe(false);

    const catalogSortedByDistance = mapQuerySchema.safeParse({
      mode: "catalog",
      sort: "distance",
      states: ["TX"],
      county: null,
      status: [],
      operator: null,
      reception: [],
      facility_type: null,
      capacity_mw_min: null,
      capacity_mw_max: null,
      limit: 50,
    });
    expect(catalogSortedByDistance.success).toBe(false);
  });

  it("rejects a capacity minimum above the maximum", () => {
    const parsed = mapQuerySchema.safeParse({
      mode: "catalog",
      sort: "capacity",
      states: [],
      county: null,
      status: [],
      operator: null,
      reception: [],
      facility_type: null,
      capacity_mw_min: 200,
      capacity_mw_max: 50,
      limit: 50,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("draftToQuery", () => {
  it("turns an operating-sites question into a near query", () => {
    const result = draftToQuery({
      ...emptyDraft(),
      place: " Columbus ",
      radius_mi: 20,
      status: ["operating"],
      capacity_mw_min: 100,
      sort: "distance",
    });
    expect(result).toEqual({
      ok: true,
      query: {
        mode: "near",
        place: "Columbus",
        radius_mi: 20,
        sort: "distance",
        states: [],
        county: null,
        status: ["operational"],
        operator: null,
        reception: [],
        facility_type: null,
        capacity_mw_min: 100,
        capacity_mw_max: null,
        limit: 50,
      },
    });
  });

  it("maps a state, a proposed status, and contested reception without a place", () => {
    const result = draftToQuery({
      ...emptyDraft(),
      states: ["Texas"],
      status: ["proposed"],
      reception: ["contested"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query).toMatchObject({
      mode: "catalog",
      sort: "capacity",
      states: ["TX"],
      status: ["proposed"],
      reception: ["contested"],
    });
  });

  it("uses capacity sort and a short limit for a largest-operator question", () => {
    const result = draftToQuery({
      ...emptyDraft(),
      operator: " microsoft ",
      sort: "capacity",
      limit: 10,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query).toMatchObject({ mode: "catalog", sort: "capacity", operator: "microsoft", limit: 10 });
  });

  it("fills 25 miles when a place arrives without a radius", () => {
    const result = draftToQuery({ ...emptyDraft(), place: "Ashburn, Virginia" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query).toMatchObject({ mode: "near", place: "Ashburn, Virginia", radius_mi: DEFAULT_RADIUS_MI, sort: "distance" });
  });

  it("refuses a radius that names no place", () => {
    expect(draftToQuery({ ...emptyDraft(), radius_mi: 10, sort: "distance" })).toEqual({ ok: false, reason: "needs_place" });
  });

  it("refuses an unsupported question even if other fields are filled", () => {
    expect(draftToQuery({ ...emptyDraft(), supported: false, states: ["TX"] })).toEqual({ ok: false, reason: "unsupported" });
  });

  it("drops unknown state and status words and refuses a capacity range that is upside down", () => {
    const dropped = draftToQuery({ ...emptyDraft(), states: ["Narnia", "Ohio"], status: ["rumored", "permitted"] });
    expect(dropped.ok).toBe(true);
    if (!dropped.ok) return;
    expect(dropped.query).toMatchObject({ states: ["OH"], status: ["permitted"] });

    expect(draftToQuery({ ...emptyDraft(), capacity_mw_min: 80, capacity_mw_max: 10 })).toEqual({ ok: false, reason: "unusable" });
  });
});

describe("normalizeQuestion", () => {
  it("collapses whitespace and rejects an empty, huge, or unsafe question", () => {
    expect(normalizeQuestion("  Operating   sites  ")).toEqual({
      ok: true,
      question: "Operating sites",
      cacheKey: "operating sites",
    });
    expect(normalizeQuestion("   ").ok).toBe(false);
    expect(normalizeQuestion("a".repeat(ASK_QUESTION_MAX + 1)).ok).toBe(false);
    expect(normalizeQuestion("sites <script>").ok).toBe(false);
  });
});

describe("query chips", () => {
  const near: MapQuery = {
    mode: "near",
    place: "Columbus",
    radius_mi: 20,
    sort: "capacity",
    states: ["TX"],
    county: "Franklin",
    status: ["operational", "proposed"],
    operator: "Microsoft",
    reception: ["contested"],
    facility_type: "data_center",
    capacity_mw_min: 100,
    capacity_mw_max: null,
    limit: 10,
  };

  it("summarizes each part of the filter in plain words", () => {
    expect(queryChips(near, "Columbus, OH").map((chip) => chip.label)).toEqual([
      "Within 20 mi of Columbus, OH",
      "Texas",
      "Franklin County",
      "Operating",
      "Proposed",
      "Operator: Microsoft",
      "Contested",
      "Data centers",
      "100 MW or more",
      "Largest capacity",
    ]);
  });

  it("removes one constraint and turns a place-only filter into nothing", () => {
    const withoutTexas = withoutChip(near, "state:TX");
    expect(withoutTexas?.states).toEqual([]);

    const placeOnly: MapQuery = {
      mode: "near",
      place: "Columbus",
      radius_mi: 20,
      sort: "distance",
      states: [],
      county: null,
      status: [],
      operator: null,
      reception: [],
      facility_type: null,
      capacity_mw_min: null,
      capacity_mw_max: null,
      limit: 50,
    };
    expect(withoutChip(placeOnly, "place")).toBeNull();
  });

  it("keeps other filters when the place is cleared, and distance sort is the only one left", () => {
    const cleared = withoutChip(near, "place");
    expect(cleared).toMatchObject({ mode: "catalog", sort: "capacity", operator: "Microsoft" });
    const backToDistance = withoutChip(near, "sort");
    expect(backToDistance).toMatchObject({ mode: "near", sort: "distance" });
  });
});
