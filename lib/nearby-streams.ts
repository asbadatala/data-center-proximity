import { attainsQueryUrl, toImpairedStreams } from "./attains";
import { milesToLines } from "./geo";

/** Impaired-stream lookup radius. The map service is queried for the box around this circle. */
export const STREAM_RADIUS_MI = 5;
const STREAM_LIMIT = 5;
const TIMEOUT_MS = 4_000;
const MILES_PER_DEG = 69;

export type NearbyStream = {
  name: string;
  miles: number;
  category: string;
  causes: string;
};

export type StreamFacts =
  | { included: true; withinMi: typeof STREAM_RADIUS_MI; count: number; nearest: NearbyStream[] }
  | { included: false; reason: string };

const NOT_INCLUDED = "Impaired streams from EPA ATTAINS were not included.";

function envelope(lat: number, lon: number, miles: number): [[number, number], [number, number]] {
  const dLat = miles / MILES_PER_DEG;
  const dLon = miles / (MILES_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return [
    [lon - dLon, lat - dLat],
    [lon + dLon, lat + dLat],
  ];
}

/**
 * Category 4 and 5 segments within {@link STREAM_RADIUS_MI} miles, closest first.
 * A failure of the map service is reported as not included. It never throws.
 */
export async function nearbyStreams(lat: number, lon: number, fetchImpl: typeof fetch = fetch): Promise<StreamFacts> {
  const url = attainsQueryUrl(envelope(lat, lon, STREAM_RADIUS_MI), { offset: 0.001 });
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json", "User-Agent": "HowClose/0.1 (nearby streams; https://howclose.vercel.app)" },
    });
  } catch {
    return { included: false, reason: NOT_INCLUDED };
  }
  if (!res.ok) return { included: false, reason: NOT_INCLUDED };

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { included: false, reason: NOT_INCLUDED };
  }

  let features;
  try {
    features = toImpairedStreams(body as Parameters<typeof toImpairedStreams>[0]).features;
  } catch {
    return { included: false, reason: NOT_INCLUDED };
  }

  const nearest = features
    .map((feature) => ({
      name: feature.properties.name,
      miles: Math.round(milesToLines(lat, lon, feature.geometry.coordinates) * 10) / 10,
      category: feature.properties.category,
      causes: feature.properties.causes,
    }))
    .filter((stream) => stream.miles <= STREAM_RADIUS_MI)
    .sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name))
    .slice(0, STREAM_LIMIT);

  return { included: true, withinMi: STREAM_RADIUS_MI, count: nearest.length, nearest };
}
