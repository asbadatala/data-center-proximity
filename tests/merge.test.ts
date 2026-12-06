import { describe, expect, it } from "vitest";
import { precisionLine, type DataCenter } from "../lib/domain";
import { mapStatus, mergeSources, nameMatch, newSiteId, normalizeCounty, sameName, type SourceRecord } from "../scripts/lib/merge";
import { parseDcnm, parseEpochRows, parseOverpass, pointHash, withheldPointHashes } from "../scripts/lib/sources";
import { applyStatusOverrides } from "../scripts/lib/status-overrides";

// Ashburn, VA. 0.001° of latitude is about 111 m.
const LAT = 39.0;
const LON = -77.5;
const north = (m: number) => LAT + m / 111_195;

const site = (over: Partial<DataCenter> = {}): DataCenter => ({
  id: "sue-site",
  name: "Redwood Ashburn Campus",
  operator: "Example Corp",
  status: "operational",
  reception: null,
  facilityType: "data_center",
  city: "Ashburn",
  county: "Loudoun",
  state: "VA",
  lat: LAT,
  lon: LON,
  precision: "address",
  capacityMw: null,
  sourceConfidence: "reported",
  sourceCount: 1,
  recordUpdated: "2026-11-01",
  profileUrl: "https://suedatacenters.org/data-centers/sue-site",
  ...over,
});

const record = (over: Partial<SourceRecord> = {}): SourceRecord => ({
  source: "dcnm",
  id: "va-loudoun-record",
  url: "https://datacentersnearme.org/data-centers/va-loudoun-record",
  name: "Unrelated Building",
  operator: "",
  city: "Ashburn",
  county: "Loudoun County",
  state: "VA",
  point: { lat: LAT, lon: LON },
  basis: "street",
  status: "operational",
  capacityMw: null,
  updated: "2026-09-15",
  canAdd: true,
  ...over,
});

const merge = (base: DataCenter[], records: SourceRecord[], locked: string[] = [], overrides: [string, string][] = []) =>
  mergeSources(base, records, new Set(locked), new Map(overrides));

describe("same-site matching", () => {
  it("matches a record within 500 m of a precise pin in the same county, without a name", () => {
    const { sites, review } = merge([site()], [record({ point: { lat: north(450), lon: LON } })]);
    expect(sites).toHaveLength(1);
    expect(sites[0].sources?.map((s) => s.name)).toEqual(["SueDataCenters.org", "Data Centers Near Me"]);
    expect(review).toEqual([]);
  });

  it("matches within 3 km only with a name or operator match", () => {
    const named = merge([site()], [record({ name: "Redwood Ashburn Campus", point: { lat: north(2900), lon: LON } })]);
    expect(named.sites).toHaveLength(1);
    const operator = merge([site()], [record({ operator: "Example Corp", point: { lat: north(2900), lon: LON } })]);
    expect(operator.sites).toHaveLength(1);
  });

  it("sends a record 0.5–3 km away without a name match to review, and neither merges nor adds it", () => {
    const { sites, review } = merge([site()], [record({ point: { lat: north(1200), lon: LON } })]);
    expect(sites).toHaveLength(1);
    expect(sites[0].sources).toHaveLength(1);
    expect(review).toEqual([
      expect.objectContaining({ sourceId: "va-loudoun-record", candidateId: "sue-site", reason: "near_without_name" }),
    ]);
    expect(review[0]).not.toHaveProperty("lat");
  });

  it("does not merge a name match past 3 km to a precise pin", () => {
    const { sites, review } = merge([site()], [record({ name: "Redwood Ashburn Campus", point: { lat: north(3200), lon: LON } })]);
    expect(sites).toHaveLength(1);
    expect(review[0]?.reason).toBe("name_beyond_3km");
  });

  it("adds a record with no site nearby as a new site", () => {
    const { sites } = merge([site()], [record({ point: { lat: north(9000), lon: LON } })]);
    expect(sites.map((s) => s.id)).toEqual(["dcnm-va-loudoun-record", "sue-site"]);
    const added = sites[0];
    expect(added).toMatchObject({ precision: "address", pointFrom: { basis: "street", source: "Data Centers Near Me" } });
    expect(added.sources).toEqual([{ name: "Data Centers Near Me", id: "va-loudoun-record", url: record().url }]);
  });

  it("never matches across counties or states", () => {
    const other = merge([site()], [record({ county: "Fairfax County", name: "Redwood Ashburn Campus" })]);
    expect(other.sites).toHaveLength(2);
  });

  it("needs a name for an approximate pin even within 500 m, and merges a lone far name match in its county", () => {
    const approx = site({ precision: "approximate" });
    const near = merge([approx], [record({ point: { lat: north(200), lon: LON } })]);
    expect(near.review[0]?.reason).toBe("near_without_name");
    const far = merge([approx], [record({ name: "Redwood Ashburn Campus", point: { lat: north(15_000), lon: LON } })]);
    expect(far.sites).toHaveLength(1);
    expect(far.sites[0]).toMatchObject({ lat: north(15_000), precision: "address" });
  });

  it("sends several far name matches to review", () => {
    const base = [site({ id: "a", precision: "approximate" }), site({ id: "b", precision: "approximate", lat: north(100) })];
    const { review } = merge(base, [record({ name: "Redwood Ashburn Campus", point: { lat: north(20_000), lon: LON } })]);
    expect(review[0]?.reason).toBe("several_far_names");
  });

  it("matches on distinctive words, not operator, place, street or state words", () => {
    const at = { operator: "Amazon Web Services", city: "Mesa", county: "Maricopa", state: "AZ" };
    const aws = { ...at, operator: "Amazon (AWS)" };
    expect(nameMatch({ ...at, name: "AWS Laveen Data Center Campus" }, { ...aws, name: "AWS Mesa Campus" })).toBe(false);
    expect(nameMatch({ ...at, name: "Project Sassy" }, { ...at, name: "Project Sassy (Rome Campus)" })).toBe(true);
    expect(nameMatch({ ...at, name: "State Street Westborough" }, { ...at, name: "Crown Castle (474 Main Street)" })).toBe(false);
    expect(normalizeCounty("Chesapeake (independent city)")).toBe(normalizeCounty("Chesapeake city"));
    expect(normalizeCounty("Doña Ana County")).toBe("dona ana");
  });
});

describe("location winner", () => {
  it("takes the more precise point and keeps the existing one on a tie or a worse point", () => {
    const better = merge([site()], [record({ basis: "parcel", point: { lat: north(300), lon: LON } })]);
    expect(better.sites[0]).toMatchObject({ lat: north(300), precision: "exact", pointFrom: { basis: "parcel" } });
    const tie = merge([site()], [record({ basis: "street", point: { lat: north(300), lon: LON } })]);
    expect(tie.sites[0]).toMatchObject({ lat: LAT });
    expect(tie.sites[0].pointFrom).toBeUndefined();
    const worse = merge([site({ precision: "exact" })], [record({ basis: "rooftop", point: { lat: north(300), lon: LON } })]);
    expect(worse.sites[0].lat).toBe(LAT);
  });

  it("ranks parcel and exact over rooftop over street", () => {
    const { sites } = merge(
      [site({ precision: "approximate", name: "Redwood" })],
      [
        record({ id: "a", basis: "street", name: "Redwood", point: { lat: north(100), lon: LON } }),
        record({ id: "b", basis: "rooftop", name: "Redwood", point: { lat: north(200), lon: LON } }),
        record({ id: "c", basis: "parcel", name: "Redwood", point: { lat: north(300), lon: LON } }),
      ],
    );
    expect(sites[0]).toMatchObject({ lat: north(300), pointFrom: { id: "c", basis: "parcel" } });
  });

  it("drops a street-address source line once a better point replaces it", () => {
    const placed = site({
      locationSource: { address: "1 Main St", sourceType: "operator", sourceUrl: "https://x.test", geocoder: "census" },
    });
    const { sites } = merge([placed], [record({ basis: "rooftop", point: { lat: north(100), lon: LON } })]);
    expect(sites[0].locationSource).toBeUndefined();
  });

  it("never moves a site an override placed", () => {
    const { sites } = merge([site()], [record({ basis: "parcel", point: { lat: north(300), lon: LON } })], ["sue-site"]);
    expect(sites[0]).toMatchObject({ lat: LAT, precision: "address" });
    expect(sites[0].sources).toHaveLength(2);
  });

  it("fills capacity only when the site has none", () => {
    expect(merge([site()], [record({ capacityMw: 120 })]).sites[0].capacityMw).toBe(120);
    expect(merge([site({ capacityMw: 50 })], [record({ capacityMw: 120 })]).sites[0].capacityMw).toBe(50);
  });
});

describe("withheld coordinates", () => {
  const withheld = {
    slug: "al-lee-withheld",
    name: "Withheld Campus",
    state: "AL",
    county: "Lee County",
    city: "Auburn",
    status: null,
    statusWithheld: true,
    capacity: null,
    location: {
      lat: null,
      lng: null,
      precision: "street",
      coordinateSource: "cleanview",
      coordinateWithheld: true,
      point: { type: "Point", coordinates: [-85.513487, 32.601004] },
    },
  };

  it("never reads a withheld point, even the one still under location.point", () => {
    const [parsed] = parseDcnm({ projects: [withheld] });
    expect(parsed.point).toBeNull();
    const [withLatLng] = parseDcnm({ projects: [{ ...withheld, location: { ...withheld.location, lat: 32.6, lng: -85.5 } }] });
    expect(withLatLng.point).toBeNull();
  });

  it("skips a withheld record that matches nothing, and only credits one that matches a name", () => {
    const base = site({ state: "AL", county: "Lee", city: "Auburn", name: "Withheld Campus", lat: 32.7, lon: -85.4 });
    const [parsed] = parseDcnm({ projects: [withheld] });
    const unmatched = merge([site()], [parsed]);
    expect(unmatched.sites).toHaveLength(1);
    expect(unmatched.stats.dcnm?.withoutPointSkipped).toBe(1);
    const matched = merge([base], [parsed]);
    expect(matched.sites[0]).toMatchObject({ lat: 32.7, lon: -85.4 });
    expect(matched.sites[0].sources?.[1]?.id).toBe("al-lee-withheld");
  });

  // The filter and the guard are written separately, so a change upstream has to get past both.
  const leak = (location: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    ...withheld,
    status: "operational",
    statusWithheld: undefined,
    ...extra,
    sources: [{ attribution: "Cleanview (cleanview.co)" }],
    location: { lat: 32.601004, lng: -85.513487, precision: "street", ...location },
  });
  const variants: [string, ReturnType<typeof leak>][] = [
    ["the flag renamed", leak({ coordinatesWithheld: true })],
    ["the flag moved to the record", leak({}, { coordinateWithheld: true })],
    ["the flag gone, the source still Cleanview", leak({ coordinateSource: "Cleanview" })],
    ["only the basis naming Cleanview", leak({ coordinateSource: "directory", coordinateBasis: "cleanview listing" })],
  ];

  it.each(variants)("drops the point, and the guard still hashes it, with %s", (_, project) => {
    const [parsed] = parseDcnm({ projects: [project] });
    expect(parsed.point).toBeNull();
    expect(withheldPointHashes({ projects: [project] })).toContain(pointHash(32.601004, -85.513487));
  });

  it("stops the build when records cite Cleanview but no coordinate is marked", () => {
    const unmarked = leak({ coordinateSource: "osm" });
    expect(() => withheldPointHashes({ projects: [unmarked] })).toThrow(/flag has moved/);
    // A Cleanview citation alongside a point from elsewhere is fine once any record is still marked.
    expect(withheldPointHashes({ projects: [withheld, unmarked] })).toEqual([pointHash(32.601004, -85.513487)]);
  });

  it("hashes every withheld point for the dataset guard", () => {
    expect(withheldPointHashes({ projects: [withheld] })).toEqual([pointHash(32.601004, -85.513487)]);
  });
});

describe("status mapping", () => {
  it("maps source statuses onto the registry's", () => {
    expect(mapStatus("operating")).toBe("operational");
    expect(mapStatus("under_construction")).toBe("under_construction");
    expect(mapStatus("permitted")).toBe("permitted");
    expect(mapStatus("proposed")).toBe("proposed");
    expect(mapStatus("withdrawn")).toBe("cancelled");
    expect(mapStatus("rejected")).toBe("cancelled");
    expect(mapStatus(null)).toBeNull();
  });

  it("never changes a matched site's status, and skips a new record with no status", () => {
    expect(merge([site()], [record({ status: "cancelled" })]).sites[0].status).toBe("operational");
    expect(merge([site()], [record({ status: null, point: { lat: north(9000), lon: LON } })]).sites).toHaveLength(1);
  });

  it("leaves status overrides the last word", () => {
    const { sites } = merge([site({ status: "cancelled" })], [record({ status: "operational", basis: "parcel" })]);
    const corrected = applyStatusOverrides(sites, {
      "sue-site": { status: "denied_under_appeal", whenStatus: "cancelled", sourceUrl: "https://x.test/appeal", date: "2026-11-01" },
    });
    expect(corrected.sites[0].status).toBe("denied_under_appeal");
  });
});

describe("determinism", () => {
  const base = [site(), site({ id: "sue-2", name: "Second Site", lat: north(20_000), precision: "approximate" })];
  const records = [
    record({ id: "r1", basis: "parcel", point: { lat: north(100), lon: LON } }),
    record({ id: "r2", point: { lat: north(1500), lon: LON } }),
    record({ id: "r3", name: "Second Site", point: { lat: north(25_000), lon: LON } }),
    record({ id: "r4", point: { lat: north(40_000), lon: LON } }),
    record({ source: "osm", id: "way/1", basis: "rooftop", state: "", county: "", canAdd: false, point: { lat: north(50), lon: LON } }),
  ];

  // The build always merges onto a fresh Sue base, so running it twice means these inputs, merged again.
  it("gives the same output when run twice, and for any record order", () => {
    const once = merge(base, records);
    expect(merge(base, records)).toEqual(once);
    expect(merge([...base].reverse(), [...records].reverse())).toEqual(once);
    expect(merge(base, [records[2], records[4], records[0], records[3], records[1]])).toEqual(once);
    expect(once.sites.map((s) => s.id)).toEqual(["dcnm-r4", "sue-2", "sue-site"]);
    expect(once.review.map((r) => r.sourceId)).toEqual(["r2"]);
  });

  it("names a new site from its source and record id", () => {
    expect(newSiteId({ source: "dcnm", id: "VA Loudoun/Thing" })).toBe("dcnm-va-loudoun-thing");
  });
});

describe("source readers", () => {
  it("keeps Epoch's US rows with an address, and drops its confidence tags", () => {
    const rows = parseEpochRows([
      { Name: "Colossus 2", Country: "United States", Address: "5420 Tulane Rd, Memphis, TN 38109", Owner: "SpaceXAI #confident", "Current power (MW)": "1246" },
      { Name: "Abroad", Country: "Norway", Address: "1 Road, Oslo", Owner: "", "Current power (MW)": "" },
      { Name: "No address", Country: "United States", Address: "", Owner: "", "Current power (MW)": "" },
    ]);
    expect(rows).toEqual([{ name: "Colossus 2", owner: "SpaceXAI", powerMw: 1246, address: "5420 Tulane Rd, Memphis, TN 38109", state: "TN" }]);
  });

  it("reads named OSM features, a way as a building outline", () => {
    const parsed = parseOverpass({
      elements: [
        { type: "way", id: 7, center: { lat: 39, lon: -77 }, tags: { name: "DC One", operator: "Op" } },
        { type: "node", id: 8, lat: 39, lon: -77, tags: {} },
      ],
    });
    expect(parsed).toEqual([expect.objectContaining({ id: "way/7", basis: "rooftop", url: "https://www.openstreetmap.org/way/7" })]);
  });
});

describe("neighbors", () => {
  it("sends a record within 500 m with a different named operator to review", () => {
    const { sites, review } = merge([site()], [record({ operator: "Digital Realty", point: { lat: north(200), lon: LON } })]);
    expect(sites[0].sources).toHaveLength(1);
    expect(review[0]?.reason).toBe("near_without_name");
  });
});

describe("duplicates within one source", () => {
  const far = (m: number) => ({ lat: north(40_000 + m), lon: LON });
  it("folds a new record into another new one with the same name within 500 m, keeping the better point", () => {
    const { sites, stats } = merge(
      [site()],
      [
        record({ id: "va-loudoun-amazon-iad-500", name: "Amazon IAD-500", basis: "exact", point: far(0) }),
        record({ id: "va-loudoun-amazon-iad-500-501", name: "Amazon Data Services Inc - IAD-500/501", basis: "street", point: far(85) }),
      ],
    );
    const added = sites.filter((s) => s.id.startsWith("dcnm-"));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ lat: far(0).lat, pointFrom: { basis: "exact" } });
    expect(added[0].sources?.map((s) => s.id).sort()).toEqual(["va-loudoun-amazon-iad-500", "va-loudoun-amazon-iad-500-501"]);
    expect(stats.dcnm).toMatchObject({ added: 1, mergedWithinSource: 1 });
  });

  it("folds a near neighbor when merge-overrides says so", () => {
    const far = (m: number) => ({ lat: north(40_000 + m), lon: LON });
    const { sites, review } = merge(
      [site()],
      [
        record({ id: "a", name: "Evocative Emeryville (EM1)", point: far(0) }),
        record({ id: "b", name: "Evocative, LLC", point: far(120) }),
      ],
      [],
      [["dcnm\0b", "dcnm-a"]],
    );
    expect(sites.filter((s) => s.id.startsWith("dcnm-"))).toHaveLength(1);
    expect(sites[0].sources?.map((s) => s.id).sort()).toEqual(["a", "b"]);
    expect(review).toEqual([]);
  });

  it("keeps neighbors with different names or numbers apart, and sends them to review", () => {
    const { sites, review } = merge(
      [site()],
      [
        record({ id: "a", name: "Coloblox ATL1", point: far(0) }),
        record({ id: "b", name: "Coloblox ATL3", point: far(300) }),
      ],
    );
    expect(sites.filter((s) => s.id.startsWith("dcnm-"))).toHaveLength(2);
    expect(review).toEqual([expect.objectContaining({ sourceId: "b", candidateId: "dcnm-a", reason: "near_new_site" })]);
  });

  it("never folds two county-center points, which only say the source didn't know the site", () => {
    const { sites } = merge(
      [site()],
      [record({ id: "a", name: "Massena Load", basis: "county", point: far(0) }), record({ id: "b", name: "Massena Load", basis: "county", point: far(0) })],
    );
    expect(sites.filter((s) => s.id.startsWith("dcnm-"))).toHaveLength(2);
  });

  it("matches exact names on every distinctive word", () => {
    const at = { operator: "", city: "", county: "Loudoun", state: "VA" };
    expect(sameName({ ...at, name: "Amazon IAD-500" }, { ...at, name: "Amazon Data Services Inc - IAD-500/501" })).toBe(true);
    expect(sameName({ ...at, name: "Cayuga Data" }, { ...at, name: "Cayuga Compute" })).toBe(false);
    expect(sameName({ ...at, name: "QTS DFW1" }, { ...at, name: "QTS DFW2" })).toBe(false);
  });
});

describe("precision line source", () => {
  it("names the hand check or the permit, not the registry, for a pin an override placed", () => {
    expect(precisionLine({ precision: "exact", checkedBy: "Checked by hand" })).toBe("Exact point · Checked by hand");
    expect(precisionLine({ precision: "exact", checkedBy: "Permit" })).toBe("Exact point · Permit");
    expect(precisionLine({ precision: "approximate" })).toBe("Approximate · SueDataCenters.org");
    expect(precisionLine({ precision: "address", locationSource: { address: "1 Main", sourceType: "operator", sourceUrl: "", geocoder: "census" } })).toBe(
      "Street address · Census geocoder",
    );
  });
});
