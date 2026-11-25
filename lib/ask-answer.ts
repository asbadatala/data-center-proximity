import { applyQuery, type AskOrigin } from "./apply-query";
import type { AskOk, AskResult } from "./ask-types";
import { geocodePlace, placeNotFoundMessage } from "./place-geocode";
import { queryChips, type MapQuery } from "./map-query";
import { loadRegistry } from "./registry";

/** Geocodes a near query, then filters the registry. The model is not called here. */
export async function answerQuery(query: MapQuery, signal?: AbortSignal): Promise<{ body: AskResult; cache: boolean }> {
  let origin: AskOrigin | null = null;
  if (query.mode === "near") {
    origin = await geocodePlace(query.place, signal);
    if (!origin) return { body: { status: "clarify", message: placeNotFoundMessage(query.place) }, cache: false };
  }

  const applied = applyQuery(loadRegistry(), query, origin);
  const body: AskOk = {
    status: "ok",
    query,
    origin,
    chips: queryChips(query, origin?.label ?? null),
    total: applied.total,
    radiusUsesApproximatePoints: applied.radiusUsesApproximatePoints,
    omittedUnknownCapacity: applied.omittedUnknownCapacity,
    sites: applied.matches.map(({ site, miles }) => ({
      id: site.id,
      name: site.name,
      operator: site.operator,
      status: site.status,
      reception: site.reception,
      facilityType: site.facilityType,
      city: site.city,
      county: site.county,
      state: site.state,
      lat: site.lat,
      lon: site.lon,
      precision: site.precision,
      capacityMw: site.capacityMw,
      miles,
    })),
  };
  return { body, cache: true };
}
