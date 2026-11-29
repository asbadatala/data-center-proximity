import { describe, expect, it } from "vitest";
import dataCenters from "../data/data-centers.json";
import { showsApproxDistance, type DataCenter } from "../lib/domain";
import {
  DISTANCE_LABEL,
  distanceHeadline,
  formatAddress,
  formatMiles,
  formatMonitorName,
  formatSourceAddress,
  isApproximateOrigin,
  milesAway,
  placeName,
  withinSummary,
} from "../lib/format";
import { dropCancelledUnlessOnly, EARTH_RADIUS_MILES, excludedCancelledMiles, haversineMiles, nearest } from "../lib/geo";

const places = dataCenters as DataCenter[];

function milesNorth(lat: number, lon: number, miles: number) {
  const delta = miles / EARTH_RADIUS_MILES;
  const phi = (lat * Math.PI) / 180;
  const next = Math.asin(Math.sin(phi) * Math.cos(delta) + Math.cos(phi) * Math.sin(delta));
  return { lat: (next * 180) / Math.PI, lon };
}

describe("distanceHeadline", () => {
  it("labels a distance as Distance and keeps the number neutral", () => {
    expect(DISTANCE_LABEL).toBe("Distance");
    expect(distanceHeadline("1.2 mi")).toBe("Distance: 1.2 mi");
    expect(distanceHeadline("1.2 mi")).not.toMatch(/\babout\b/i);
    expect(distanceHeadline("0.30 mi")).not.toMatch(/\b(grade|score|safe|risky|good|bad|[A-F])\b/i);
  });

  it("marks only city-level and multi-site points with ≈", () => {
    expect(showsApproxDistance("approximate")).toBe(true);
    expect(showsApproxDistance("representative_multi_site")).toBe(true);
    expect(showsApproxDistance("exact")).toBe(false);
    expect(showsApproxDistance("address")).toBe(false);
  });
});

describe("formatMiles", () => {
  it("keeps a street-address distance to the hundredth under a mile", () => {
    expect(formatMiles(0.15)).toBe("0.15 mi");
    expect(formatMiles(0.004)).toBe("0 mi");
    expect(formatMiles(1.24)).toBe("1.2 mi");
    expect(formatMiles(10.4)).toBe("10 mi");
  });

  it("rounds an approximate origin to tenths under 10 miles and whole miles after that", () => {
    expect(formatMiles(0.15, true)).toBe("0.2 mi");
    expect(formatMiles(0.14, true)).toBe("0.1 mi");
    expect(formatMiles(0.04, true)).toBe("0 mi");
    expect(formatMiles(1.24, true)).toBe("1.2 mi");
    expect(formatMiles(9.96, true)).toBe("10 mi");
    expect(formatMiles(10.4, true)).toBe("10 mi");
    expect(formatMiles(15.6, true)).toBe("16 mi");
  });
});

describe("isApproximateOrigin", () => {
  it("is a ZIP centroid, and not a street address or a device location", () => {
    expect(isApproximateOrigin("ZIP code 20147")).toBe(true);
    expect(isApproximateOrigin("zip code 20147-2201")).toBe(true);
    expect(isApproximateOrigin("1 Harrison St SE, Leesburg, VA 20175")).toBe(false);
    expect(isApproximateOrigin("Your location")).toBe(false);
  });
});

describe("placeName", () => {
  it("keeps city, county and state when they name different places", () => {
    expect(placeName({ city: "Leesburg", county: "Loudoun", state: "VA" })).toBe("Leesburg, Loudoun County, VA");
  });

  it("doesn't add County to a borough, census area, municipality or parish", () => {
    expect(placeName({ city: "", county: "North Slope Borough", state: "AK" })).toBe("North Slope Borough, AK");
    expect(placeName({ city: "", county: "Chugach Census Area", state: "AK" })).toBe("Chugach Census Area, AK");
    expect(placeName({ city: "Anchorage", county: "Municipality of Anchorage", state: "AK" })).toBe("Anchorage, Municipality of Anchorage, AK");
    expect(placeName({ city: "", county: "Caddo Parish", state: "LA" })).toBe("Caddo Parish, LA");
    // A bare name still gets it, including one that only contains a kind word.
    expect(placeName({ city: "", county: "Hillsborough", state: "FL" })).toBe("Hillsborough County, FL");
  });

  it("drops the district name when the state is already DC", () => {
    expect(placeName({ city: "Washington", county: "District of Columbia", state: "DC" })).toBe("Washington, DC");
    expect(placeName({ city: "District of Columbia", county: "District of Columbia", state: "DC" })).toBe("District of Columbia");
    expect(placeName({ city: "Washington", county: "", state: "DC" })).toBe("Washington, DC");
  });
});

describe("formatSourceAddress", () => {
  it("strips a leading location label and leaves the street wording alone", () => {
    expect(formatSourceAddress("Location: 1099 14th St. NW")).toBe("1099 14th St. NW");
    expect(formatSourceAddress("Address: 100 NE 80th Terrace")).toBe("100 NE 80th Terrace");
    expect(formatSourceAddress("Facility location: 400 76th St SW")).toBe("400 76th St SW");
    expect(formatSourceAddress("1099 14th St. NW, Washington, D.C. 20005")).toBe("1099 14th St. NW, Washington, D.C. 20005");
    expect(formatSourceAddress("10605 W. 84th Terrace, Overland Park, KS 66214")).toBe(
      "10605 W. 84th Terrace, Overland Park, KS 66214",
    );
  });
});

describe("formatMonitorName", () => {
  it("title-cases shouted words and leaves mixed-case words and short codes", () => {
    expect(formatMonitorName("FAIRHOPE, Alabama")).toBe("Fairhope, Alabama");
    expect(formatMonitorName("Newark PARKING LOT LAIRD CAMPUS")).toBe("Newark Parking LOT Laird Campus");
    expect(formatMonitorName("FORT COLLINS - CSU - Edison")).toBe("Fort Collins - CSU - Edison");
    expect(formatMonitorName("CHILDREN'S PARK NCore")).toBe("Children's Park NCore");
    expect(formatMonitorName("McAdory")).toBe("McAdory");
    expect(formatMonitorName("Broad Run High School")).toBe("Broad Run High School");
  });
});

describe("formatAddress", () => {
  it("turns the geocoder's capitals into a readable address", () => {
    expect(formatAddress("1 HARRISON ST SE, LEESBURG, VA, 20175")).toBe("1 Harrison St SE, Leesburg, VA 20175");
  });

  it("keeps directions, ordinals and ZIP+4 readable", () => {
    expect(formatAddress("4100 N 1ST ST, ARLINGTON, VA, 22203-1234")).toBe("4100 N 1st St, Arlington, VA 22203-1234");
  });

  it("leaves mixed-case labels alone", () => {
    expect(formatAddress("Your location")).toBe("Your location");
  });
});

describe("withinSummary", () => {
  it("counts sites within 1 and 3 miles", () => {
    expect(withinSummary([0.4, 0.9, 1, 2.5, 3, 3.1, 8])).toBe("3 data centers within 1 mile, 5 within 3 miles");
  });

  it("uses the singular for one nearby site", () => {
    expect(withinSummary([0.5, 4])).toBe("1 data center within 1 mile, 1 within 3 miles");
  });

  it("says none within 1 mile when the closest is farther", () => {
    expect(withinSummary([2.1, 2.5, 9])).toBe("None within 1 mile, 2 within 3 miles");
  });

  it("says none within 3 miles when every site is farther", () => {
    expect(withinSummary([3.2, 10])).toBe("No data centers within 3 miles");
    expect(withinSummary([])).toBe("No data centers within 3 miles");
  });

  it("qualifies an empty radius only when a cancelled site was excluded inside it", () => {
    expect(withinSummary([3.2, 10], [0.4])).toBe("No operating or planned data centers within 3 miles");
    expect(withinSummary([], [1])).toBe("No operating or planned data centers within 3 miles");
    expect(withinSummary([2.1, 2.5, 9], [0.4])).toBe("No operating or planned data centers within 1 mile, 2 within 3 miles");
    expect(withinSummary([2.1, 2.5, 9], [2])).toBe("None within 1 mile, 2 within 3 miles");
    expect(withinSummary([4], [8])).toBe("No data centers within 3 miles");
  });

  it("keeps the plain wording at Rock Springs, where no cancelled site is inside 3 miles", () => {
    const rockSprings = { lat: 41.5875, lon: -109.2029 };
    const pool = dropCancelledUnlessOnly(places);
    const ranked = nearest(rockSprings.lat, rockSprings.lon, pool, places.length);
    const excluded = excludedCancelledMiles(rockSprings.lat, rockSprings.lon, places);
    expect(ranked[0].miles).toBeGreaterThan(3);
    expect(excluded.some((miles) => miles <= 3)).toBe(false);
    expect(withinSummary(ranked.map((r) => r.miles), excluded)).toBe("No data centers within 3 miles");
  });

  it("does not call a point 2 miles from Servistar empty of operating or planned centers", () => {
    const site = places.find((d) => d.id === "servistar-westfield-ma")!;
    const there = milesNorth(site.lat, site.lon, 2);
    const pool = dropCancelledUnlessOnly(places);
    const ranked = nearest(there.lat, there.lon, pool, places.length);
    const excluded = excludedCancelledMiles(there.lat, there.lon, places);
    expect(haversineMiles(there.lat, there.lon, site.lat, site.lon)).toBeCloseTo(2, 5);
    expect(ranked.filter((r) => r.miles <= 1)).toEqual([]);
    expect(ranked.filter((r) => r.miles <= 3).map((r) => r.site.id)).toEqual([site.id]);
    expect(excluded.some((miles) => miles <= 1)).toBe(false);
    expect(withinSummary(ranked.map((r) => r.miles), excluded)).toBe("None within 1 mile, 1 within 3 miles");
  });
});

describe("milesAway", () => {
  it("spells out the unit for the popup headline, singular for exactly one", () => {
    expect(milesAway(781.2)).toBe("781 miles away");
    expect(milesAway(0.88)).toBe("0.88 miles away");
    expect(milesAway(1, true)).toBe("1 mile away");
    expect(milesAway(1.04)).toBe("1.0 miles away");
  });
});
