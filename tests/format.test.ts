import { describe, expect, it } from "vitest";
import { showsApproxDistance } from "../lib/domain";
import {
  DISTANCE_EXPANSION,
  DISTANCE_LABEL,
  DISTANCE_METRIC,
  distanceHeadline,
  formatAddress,
  formatMiles,
  formatMonitorName,
  formatSourceAddress,
  isApproximateOrigin,
  placeName,
  withinSummary,
} from "../lib/format";

describe("distanceHeadline", () => {
  it("expands DTDC as Distance To Data Center and keeps the number neutral", () => {
    expect(DISTANCE_METRIC).toBe("DTDC");
    expect(DISTANCE_EXPANSION).toBe("Distance To Data Center");
    expect(DISTANCE_LABEL).toBe("Distance To Data Center (DTDC)");
    expect(distanceHeadline("1.2 mi")).toBe("Distance To Data Center: 1.2 mi");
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
});
