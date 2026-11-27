/**
 * Live check of "What does this mean for me?" against the real model. Not part of `npm test`.
 *
 *   vercel env pull
 *   npm run eval:meaning
 *
 * Exits 2 when no gateway credential is present, 1 when a location misses, 0 when all match.
 * The model only phrases facts gathered in our code. The checks look for banned phrases
 * and for a few facts that must survive into the prose.
 */
import { hasBannedPhrase, gatherMeaning, writeMeaning } from "../lib/meaning";
import { siteFacts } from "../lib/meaning-facts";
import { loadRegistry } from "../lib/registry";

const registry = loadRegistry();

type Place = {
  name: string;
  lat: number;
  lon: number;
  check: (text: string, nearestStatus: string, within25: number) => boolean;
};

const places: Place[] = [
  { name: "Ashburn, VA", lat: 39.0438, lon: -77.4874, check: (text) => /operat/i.test(text) && /\d/.test(text) },
  { name: "Leesburg, VA", lat: 39.115, lon: -77.563, check: (text) => /\d/.test(text) && /mile|mi\b/i.test(text) },
  { name: "downtown Austin, TX", lat: 30.2672, lon: -97.7431, check: (text) => /operat/i.test(text) },
  { name: "Indianapolis Pike Township", lat: 39.9242, lon: -86.2031, check: (text) => /cancel/i.test(text) },
  { name: "Jordan, MT", lat: 47.3211, lon: -106.9103, check: (text, _status, within25) => within25 < 3 && /\d/.test(text) },
  { name: "Ely, NV", lat: 39.2475, lon: -114.888, check: (text) => /\d/.test(text) },
  { name: "Columbus, OH", lat: 39.9612, lon: -82.9988, check: (text) => /\d/.test(text) },
  { name: "rural North Dakota", lat: 47.5, lon: -100.5, check: (text) => /\d/.test(text) },
];

async function main() {
  if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL_OIDC_TOKEN) {
    console.log("PENDING: no AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN. The live eval was not run.");
    process.exit(2);
  }

  let failed = 0;
  for (const place of places) {
    const preview = siteFacts(registry, place.lat, place.lon);
    const within25 = preview.counts.find((count) => count.withinMi === 25)!;
    const total = within25.operating + within25.underConstructionOrProposed + within25.cancelled;
    const facts = await gatherMeaning(place.lat, place.lon);
    const written = await writeMeaning(facts);
    const text = written.ok ? [written.summary, ...written.takeaways].join("\n") : "";
    const streamsOk = !facts.streams.included || facts.streams.count > 0 || /stream/i.test(text);
    const ok =
      written.ok &&
      written.takeaways.length >= 3 &&
      written.takeaways.length <= 5 &&
      written.basedOn.length > 0 &&
      !hasBannedPhrase(text) &&
      streamsOk &&
      place.check(text, preview.nearest[0].status, total);
    if (ok) {
      console.log(`ok  ${place.name}`);
      continue;
    }
    failed += 1;
    console.log(`MISS ${place.name}`);
    console.log(`  nearest ${preview.nearest[0].status} ${preview.nearest[0].miles} mi; within 25: ${total}`);
    console.log(`  actual ${JSON.stringify(written)}`);
  }
  console.log(`${places.length - failed}/${places.length} matched`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
