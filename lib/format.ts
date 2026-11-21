export function formatMiles(miles: number): string {
  if (miles < 0.01) return "0 mi";
  if (miles < 1) return `${miles.toFixed(2)} mi`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function placeName(d: { city: string; county: string; state: string }): string {
  const county = d.county && !/county|city|columbia/i.test(d.county) ? `${d.county} County` : d.county;
  return [d.city, county, d.state].filter(Boolean).join(", ");
}
